#include "RectificationProcess.h"

#include "components/sensors/SensorManager/SensorManager.h"
#include "core/StatefulServices/OpenConnectHardwareSettingsService/OpenConnectHardwareConfig.h"
#include "core/StatefulServices/OpenConnectHardwareSettingsService/OpenConnectHardwareSettingsService.h"
#include "core/ReadOnlyMode/ReadOnlyMode.h"

// Только ради события `stage`: заголовок сокета тянет ESPAsyncWebServer, поэтому
// в RectificationProcess.h он не включён (см. forward declaration там).
#include <EventSocket.h>

#include <algorithm>
#include <cmath>
#include <cstring>
#include <cstdio>


/**
 *   SSVC Open Connect
 *
 *   A firmware for ESP32 to interface with SSVC 0059 distillation controller
 *   via UART protocol. Features a responsive SvelteKit web interface for
 *   monitoring and controlling the distillation process.
 *   https://github.com/SSVC0059/ssvc_open_connect
 *
 *   Copyright (C) 2024 SSVC Open Connect Contributors
 *
 *   This software is independent and not affiliated with SSVC0059 company.
 *   All Rights Reserved. This software may be modified and distributed under
 *   the terms of the LGPL v3 license. See the LICENSE file for details.
 *   
 *   Disclaimer: Use at your own risk. High voltage safety precautions required.
 **/


RectificationProcess::RectificationProcess()
  : pid(0),
    pidChecked(false),
    currentStage(RectificationStage::EMPTY),
    previousStage(RectificationStage::EMPTY),
    currentProcessStatus(ProcessState::IDLE),
    metric(), _ssvcConnector(nullptr),
    _ssvcSettings(nullptr),
    _ssvcMqttSettingsService(nullptr),
    eventReceived(false)
{
  memset(startTime, 0, sizeof(startTime));
  memset(endTime, 0, sizeof(endTime));
}

void RectificationProcess::setEventSocket(EventSocket* socket)
{
  // Сеттер только запоминает указатель. Регистрация имени события — в begin(),
  // чтобы не требовать от владельца строгого порядка «set → register».
  _eventSocket = socket;
}

void RectificationProcess::begin(SsvcConnector& connector,
                                 SsvcSettings& settings,
                                 SsvcMqttSettingsService& ssvcMqttSettingsService) {
  _ssvcConnector = &connector;
  _ssvcSettings = &settings;
  _ssvcMqttSettingsService = &ssvcMqttSettingsService;
  _spiRamAllocator.setTag(TAG);

  // Событие регистрируется до старта задачи разбора: клиент, подключившийся
  // сразу после запуска сервера, не должен получить «unregistered event».
  if (_eventSocket != nullptr)
  {
    _eventSocket->registerEvent("stage");
    // Догоняющая отправка при подписке. Без неё поздний клиент не узнал бы
    // текущую стадию до следующего перехода, а переход может случиться через
    // часы. Отправляем только этому клиенту: подписка не должна рассылать
    // снимок всем. Кадр собирается под `mutex`, потому что update-задача
    // пишет те же поля из другого контекста.
    _eventSocket->onSubscribe("stage", [this](const String& originId) {
      if (xSemaphoreTake(mutex, pdMS_TO_TICKS(200)) == pdTRUE)
      {
        publishStageState(originId.c_str(), true);
        xSemaphoreGive(mutex);
      }
    });
  }

  // Базовое состояние (EMPTY/IDLE/pid=0) объявляем известным: догоняющая
  // отправка отдаёт его подписчику, а первый реальный переход будет отличаться.
  _stageBaselineReady = true;

  xTaskCreatePinnedToCore(
      update,
      "RectTelemetry",
      4096,
      this,
      (tskIDLE_PRIORITY),
      nullptr,
      1
  );

  xTaskCreatePinnedToCore(
      pressureSenderTask,
      "PressureSender",
      4096,
      this,
      (tskIDLE_PRIORITY),
      nullptr,
      1
  );
}

void RectificationProcess::setPressureState(const float gaugeMmhg, const bool valid,
                                            const float tankMmhgAct, const bool tankMmhgActSent) {
    // Короткая критическая секция вместо `mutex` ректификации: `writeTelemetryTo`
    // вызывается из задачи телеметрии, а она может ждать `mutex` в getStatus().
    // Два мьютекса в разном порядке — путь к взаимной блокировке.
    portENTER_CRITICAL(&_pressureMux);
    _pressure.gaugeMmhg = gaugeMmhg;
    _pressure.valid = valid;
    if (tankMmhgActSent) {
        _pressure.tankMmhgAct = tankMmhgAct;
        _pressure.tankMmhgActSent = true;
    }
    portEXIT_CRITICAL(&_pressureMux);
}

void RectificationProcess::resetPressureState() {
    portENTER_CRITICAL(&_pressureMux);
    _pressure = PressureState{};
    portEXIT_CRITICAL(&_pressureMux);
}

void RectificationProcess::clearPressureSent() {
    portENTER_CRITICAL(&_pressureMux);
    _pressure.tankMmhgAct = 0.0f;
    _pressure.tankMmhgActSent = false;
    portEXIT_CRITICAL(&_pressureMux);
}

[[noreturn]] void RectificationProcess::pressureSenderTask(void* pvParameters) {
    auto* self = static_cast<RectificationProcess*>(pvParameters);
    constexpr TickType_t xDelay = pdMS_TO_TICKS(5000); // 5 секунд

    /** Порог, мм рт. ст.: мельче — шум датчика, отправлять на SSVC нечего. */
    constexpr float kSendThresholdMmhg = 0.3f;

    while (true) {
        vTaskDelay(xDelay);

        // Судьба последней команды `tank_mmhg_act`: воркер мог отбросить уже
        // принятый SET (например, при включении режима «Только чтение»).
        // Тогда признак «отправлено» снимается, и значение повторится, когда
        // запись снова разрешена, — иначе при неизменном давлении оно терялось.
        if (self->_lastTankMmhgActCommandId != 0) {
            SsvcCommandStatus lastStatus;
            if (SsvcCommandsQueue::getQueue().getCommandStatus(self->_lastTankMmhgActCommandId,
                                                               lastStatus)) {
                if (lastStatus.state == SsvcCommandState::Rejected &&
                    lastStatus.reason != nullptr &&
                    std::strcmp(lastStatus.reason, "read_only") == 0) {
                    ESP_LOGW(TAG,
                             "tank_mmhg_act id=%u отклонён (read_only) — значение будет повторено",
                             static_cast<unsigned>(self->_lastTankMmhgActCommandId));
                    if (xSemaphoreTake(mutex, pdMS_TO_TICKS(200)) == pdTRUE) {
                        self->_lastSentTankMmhgActSet = false;
                        self->_lastSentTankMmhgAct = 0.0f;
                        xSemaphoreGive(mutex);
                    }
                    self->clearPressureSent();
                    self->_lastTankMmhgActCommandId = 0;
                } else if (lastStatus.state == SsvcCommandState::Done ||
                           lastStatus.state == SsvcCommandState::Timeout ||
                           lastStatus.state == SsvcCommandState::Sent ||
                           lastStatus.state == SsvcCommandState::Rejected) {
                    self->_lastTankMmhgActCommandId = 0;
                }
            } else {
                // Запись вытеснена из кольца журнала — отслеживание снимаем.
                self->_lastTankMmhgActCommandId = 0;
            }
        }

        // Поправку барометра читаем без удержания mutex ректификации: у
        // StatefulService своя блокировка, а два мьютекса в разном порядке —
        // путь к взаимной блокировке с обработчиком REST.
        float offsetMmhg = 0.0f;
        OpenConnectHardwareSettingsService::instance().read(
            [&offsetMmhg](OpenConnectHardwareConfig& cfg) {
                offsetMmhg = cfg.pressureOffsetMmhg;
            });

        // Снимок состояния под mutex: кадр разбирает задача update(), поля
        // читаются из другой задачи и без блокировки были бы гонкой. Признак
        // «уже отправляли» и последнее отправленное значение сбрасываются в
        // update() при новом процессе — читаем их здесь же, под той же защитой.
        float ssvcMmhg = 0.0f;
        bool running = false;
        bool sentBefore = false;
        float lastSentMmhg = 0.0f;
        if (xSemaphoreTake(mutex, pdMS_TO_TICKS(200)) != pdTRUE) {
            continue; // кадр занят — попробуем на следующем такте
        }
        ssvcMmhg = self->metric.common.mmhg;
        running = self->currentProcessStatus == ProcessState::RUNNING;
        sentBefore = self->_lastSentTankMmhgActSet;
        lastSentMmhg = self->_lastSentTankMmhgAct;
        xSemaphoreGive(mutex);

        // Датчик давления в зоне куба (сейчас это BMP581). Если его нет или
        // кадр невалиден, избыточное давление измерить нечем.
        float tankMmhg = 0.0f;
        const auto byZone = SensorManager::getInstance()
                                .getAllSensorsGroupedByZone(MeasuredValueType::PRESSURE);
        const auto it = byZone.find(SensorZone::TANK);
        if (it != byZone.end()) {
            for (const AbstractSensor* sensor : it->second) {
                if (sensor != nullptr && sensor->isDataValid() && sensor->getData() > 0.0f) {
                    tankMmhg = sensor->getData();
                    break;
                }
            }
        }

        // Избыточное давление = давление в кубе − атмосферное. Атмосферное берём
        // у барометра SSVC с калибровочной поправкой: именно это значение SSVC
        // считает опорным при пересчёте температуры кипения и к нему прибавляет
        // `tank_mmhg_act`. Формула вынесена в чистую функцию — она покрыта
        // нативным тестом.
        float gaugeMmhg = 0.0f;
        const bool measurable =
            RectificationParseUtils::computeTankGaugeMmhg(ssvcMmhg + offsetMmhg, tankMmhg, gaugeMmhg);

        // Публикуем измеренное значение для UI и MCP. Публикуем всегда, а
        // отправляем только пока идёт процесс: давление нужно видеть и в
        // дежурном режиме, а `tank_mmhg_act` в это время отправлять нечего.
        self->setPressureState(gaugeMmhg, measurable);

        if (!measurable || !running) {
            continue;
        }

        // Режим «Только чтение» запрещает любые SET, включая оперативное
        // давление: значение по-прежнему измеряется и показывается в UI, но в
        // SSVC не отправляется и не помечается как отправленное.
        if (ReadOnlyMode::isEnabled()) {
            continue;
        }

        // `tank_mmhg_act` перекрывает статическую настройку `tank_mmhg` до
        // перезагрузки SSVC. Пока избыточного давления нет и мы его ещё не
        // отправляли, ничего не шлём: иначе `tank_mmhg_act=0` обнулил бы
        // заданное в профиле давление на весь сеанс.
        const bool quiet = gaugeMmhg < kSendThresholdMmhg && !sentBefore;
        if (quiet) {
            ESP_LOGV(TAG, "Избыточное давление %.2f мм рт. ст. — ниже порога, отправка не нужна",
                     gaugeMmhg);
            continue;
        }
        if (sentBefore && std::fabs(gaugeMmhg - lastSentMmhg) < kSendThresholdMmhg) {
            continue; // значение не изменилось заметно
        }

        ESP_LOGD(TAG,
                 "Отправка давления в кубе в SSVC: %.1f мм рт. ст. (куб %.2f, атм %.2f + поправка %.2f)",
                 gaugeMmhg, tankMmhg, ssvcMmhg, offsetMmhg);
        // Запоминаем отправленное под `mutex` ректификации: признак сбрасывает
        // `update()` при старте нового процесса. Саму команду ставим в очередь
        // уже после — очередь асинхронная и может ждать до 1 с.
        bool claimed = false;
        if (xSemaphoreTake(mutex, pdMS_TO_TICKS(200)) == pdTRUE) {
            // Процесс могли завершить, пока считали давление.
            claimed = self->currentProcessStatus == ProcessState::RUNNING &&
                      !ReadOnlyMode::isEnabled();
            if (claimed) {
                self->_lastSentTankMmhgAct = gaugeMmhg;
                self->_lastSentTankMmhgActSet = true;
            }
            xSemaphoreGive(mutex);
        }
        if (!claimed) {
            continue;
        }

        char pressureCmd[48];
        std::snprintf(pressureCmd, sizeof(pressureCmd), "tank_mmhg_act=%.1f",
                      std::min(std::max(gaugeMmhg, 0.0f), 50.0f));
        uint32_t commandId = 0;
        const bool queued = SsvcCommandsQueue::getQueue().set(
            pressureCmd, ATTEMPT_COUNT, TIMEOUT, nullptr, &commandId);
        if (!queued) {
            // Очередь отвергла SET (read-only включился после claim или очередь
            // занята): снимаем признаки, чтобы значение не считалось отправленным.
            ESP_LOGW(TAG, "tank_mmhg_act не поставлен в очередь — повтор на следующем такте");
            if (xSemaphoreTake(mutex, pdMS_TO_TICKS(200)) == pdTRUE) {
                self->_lastSentTankMmhgActSet = false;
                self->_lastSentTankMmhgAct = 0.0f;
                xSemaphoreGive(mutex);
            }
            self->clearPressureSent();
            continue;
        }

        self->_lastTankMmhgActCommandId = commandId;
        // Диагностика для UI: показываем именно то, что ушло в SSVC.
        self->setPressureState(gaugeMmhg, true, gaugeMmhg, true);
    }
}

// Сопоставление строки "type" с этапами RectificationStage
RectificationProcess::RectificationStage
RectificationProcess::stringToRectificationStage(const std::string& stageStr)
{
  if (stageStr == "waiting")
    return RectificationStage::WAITING;
  if (stageStr == "tp1_waiting")
    return RectificationStage::TP1_WAITING;
  if (stageStr == "delayed_start")
    return RectificationStage::DELAYED_START;
  if (stageStr == "heads")
    return RectificationStage::HEADS;
  if (stageStr == "late_heads")
    return RectificationStage::LATE_HEADS;
  if (stageStr == "hearts")
    return RectificationStage::HEARTS;
  if (stageStr == "tails")
    return RectificationStage::TAILS;
  if (stageStr == "settings")
    return RectificationStage::SETTINGS;
  return RectificationStage::PARSE_ERROR;
}

std::string RectificationProcess::stageToString(RectificationStage stage)
{
  ESP_LOGV("SsvcOpenConnect", "stageToString: %d", static_cast<int>(stage));
  switch (stage)
  {
  case RectificationStage::EMPTY:
    return "empty";
  case RectificationStage::WAITING:
    return "waiting";
  case RectificationStage::TP1_WAITING:
    return "tp1_waiting";
  case RectificationStage::DELAYED_START:
    return "delayed_start";
  case RectificationStage::HEADS:
    return "heads";
  case RectificationStage::LATE_HEADS:
    return "late_heads";
  case RectificationStage::HEARTS:
    return "hearts";
  case RectificationStage::TAILS:
    return "tails";
  case RectificationStage::PARSE_ERROR:
    return "error";
  default:
    return "unknown";
  }
}

std::string RectificationProcess::translateRectificationStage(const std::string& stageStr)
{
  if (stageStr == "waiting")
    return "Дежурный режим";
  if (stageStr == "tp1_waiting")
    return "Ожидание нагрева колонны";
  if (stageStr == "delayed_start")
    return "Отложенный старт";
  if (stageStr == "heads")
    return "Головы";
  if (stageStr == "late_heads")
    return "Подголовники";
  if (stageStr == "hearts")
    return "Тело";
  if (stageStr == "tails")
    return "Хвосты";
  if (stageStr == "settings")
    return "<UNK>";
  return stageStr;
}

std::string
RectificationProcess::stateToString(RectificationProcess::ProcessState state)
{
  switch (state)
  {
  case ProcessState::RUNNING:
    return "running";
  case ProcessState::PAUSED:
    return "paused";
  case ProcessState::FINISHED:
    return "finished";
  case ProcessState::SKIPPED:
    return "skipped";
  case ProcessState::IDLE:
    return "idle";
  default:
    return "unknown";
  }
}

std::string
RectificationProcess::rectificationEventToString(RectificationEvent event)
{
  switch (event)
  {
  case RectificationEvent::HEADS_FINISHED:
    return "heads_finished";
  case RectificationEvent::HEARTS_FINISHED:
    return "hearts_finished";
  case RectificationEvent::TAILS_FINISHED:
    return "tails_finished";
  case RectificationEvent::DS_ERROR:
    return "ds_error";
  case RectificationEvent::DS_ERROR_STOP:
    return "ds_error_stop";
  case RectificationEvent::STABILIZATION_LIMIT:
    return "stabilization_limit";
  case RectificationEvent::REMOTE_STOP:
    return "remote_stop";
  case RectificationEvent::MANUALLY_CLOSED:
    return "manually_closed";
  case RectificationEvent::MANUALLY_OPENED:
    return "manually_opened";
  default:
    return "unknown_event"; 
  }
}


RectificationProcess::RectificationEvent
RectificationProcess::stringToRectificationEvent(std::string& eventString)
{
  if (eventString == "heads_finished")
  {
    return RectificationEvent::HEADS_FINISHED;
  }
  else if (eventString == "hearts_finished")
  {
    return RectificationEvent::HEARTS_FINISHED;
  }
  else if (eventString == "tails_finished")
  {
    return RectificationEvent::TAILS_FINISHED;
  }
  else if (eventString == "ds_error_stop")
  {
    return RectificationEvent::DS_ERROR_STOP;
  }
  else if (eventString == "stabilization_limit")
  {
    return RectificationEvent::STABILIZATION_LIMIT;
  }
  else if (eventString == "remote_stop")
  {
    return RectificationEvent::REMOTE_STOP;
  }
  else if (eventString == "manually_closed")
  {
    return RectificationEvent::MANUALLY_CLOSED;
  }
  else if (eventString == "manually_opened")
  {
    return RectificationEvent::MANUALLY_OPENED;
  }
  else if (eventString == "ds_error")
  {
    return RectificationEvent::DS_ERROR;
  }
  return RectificationEvent::PARSE_ERROR;
}

std::string RectificationProcess::rectificationEventToDescription(
  RectificationEvent event)
{
  switch (event)
  {
  case RectificationEvent::HEADS_FINISHED:
    return "Завершен этап отбора голов";
  case RectificationEvent::HEARTS_FINISHED:
    return "Завершен этап отбора тела";
  case RectificationEvent::TAILS_FINISHED:
    return "Завершен этап отбора хвостов";
  case RectificationEvent::DS_ERROR:
    return "Ошибка датчика температуры";
  case RectificationEvent::DS_ERROR_STOP:
    return "Выключение оборудования (реле) из-за ошибки датчика. Срабатывает через 180 секунд, если ошибка текущего датчика не исчезнет.";
  case RectificationEvent::STABILIZATION_LIMIT:
    return "Превышен лимит времени стабилизации";
  case RectificationEvent::REMOTE_STOP:
    return "Получена удаленная команда остановки, процесс остановлен";
  case RectificationEvent::MANUALLY_CLOSED:
    return "Включено ручное управление клапаном текущего этапа, клапан закрыт";
  case RectificationEvent::MANUALLY_OPENED:
    return "Включено ручное управление клапаном текущего этапа, клапан открыт";
  default:
    return "Неизвестное событие"; // Для неизвестных значений
  }
}

void RectificationProcess::update(void* pvParameters)
{
  auto* self = static_cast<RectificationProcess*>(pvParameters);
  const char* taskName = pcTaskGetName(nullptr);
  ESP_LOGV(TAG,
           "Запуск задачи подготовки данных ректификации");
  std::string currentEvent;

  while (true)
  {
    UBaseType_t stackWaterMark = uxTaskGetStackHighWaterMark(nullptr);
    ESP_LOGV("SsvcOpenConnect", "Task %s: Stack high water mark: %u", taskName,
             stackWaterMark);

    const EventBits_t bits =
      xEventGroupWaitBits(eventGroup,
                          BIT0,
                          pdTRUE, 
                          pdFALSE, 
                          portMAX_DELAY);

    if (bits & BIT0)
    {
      // Снимок кадра берётся до общей критической секции: getLastMessage() сам
      // синхронизируется с задачей телеметрии, а повторный захват того же
      // нерекурсивного mutex внутри секции не проходил (таймаут 1 с) — кадр
      // читался пустым и разбор JSON всегда падал.
      const std::string message = self->_ssvcConnector->getLastMessage();
      ESP_LOGV(TAG, "Received message: %s", message.c_str());

      if (xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) == pdTRUE)
      {
        JsonDocument telemetry(&self->_spiRamAllocator);
        DeserializationError error = deserializeJson(telemetry, message);
        if (error)
        {
          ESP_LOGE(TAG, "Ошибка десериализации JSON");
          xSemaphoreGive(mutex);
          continue;
        }

        // Для начала очистим от старых данных
        std::string type = telemetry["type"];
        ESP_LOGV(TAG, "Тип этапа: %s", type.c_str());
        //          Определение текущего этапа
        const RectificationStage _currentStage = stringToRectificationStage(type);

        if (_currentStage == RectificationStage::SETTINGS)
        {
          ESP_LOGW(TAG, "Открыты настройки");
          xSemaphoreGive(mutex);
          continue;
        }
        else
        {
          self->metric = {};
        }
        // Контроль уникального идентификатора процесса
        if (telemetry["pid"].is<int>())
        {
          //        Значение PID в телеметрии приходит только в
          //        момент работы процесса.
          const int newPid = telemetry["pid"].as<int>();
          ESP_LOGV(TAG, "PID: %d", newPid);
          //      Попадание в условие означает что запускается новый
          //      процесс
          if (self->pid != newPid && newPid != 0)
          {
            ESP_LOGV(TAG, "Новый PID: %d", newPid);
            // Проверка наличия сохраненного pid
            if (!self->pidChecked || self->pidChecked && self->pid != newPid)
            {
              ESP_LOGV(TAG, "Проверка сохраненного PID");
              constexpr int savedPid = 0;
              // self->_ssvcMqttSettingsService.read(
              //   [&](OpenConnectSettingsManager& settings)
              //   {
              //     savedPid = settings.pid;
              //   });
              if (savedPid != 0)
              {
                ESP_LOGV(TAG, "Сохраненный PID: %d",
                         savedPid);
                if (savedPid != newPid)
                {
                  ESP_LOGV(TAG,
                           "Сохраненный PID не совпадает с новым PID");
                  // self->_ssvcMqttSettingsService.update(
                  //   [&](OpenConnectSettingsManager& settings)
                  //   {
                  //     settings.pid = newPid; // turn on the lights
                  //     return StateUpdateResult::CHANGED; // notify
                  //     // StatefulService by
                  //     // returning CHANGED
                  //   },
                  //   "rprocess");
                }
              }
              self->pidChecked = true;
            }
            self->pid = newPid;
            self->currentProcessStatus = ProcessState::RUNNING;

            time_t now = time(nullptr);
            struct tm timeInfo{};
            localtime_r(&now, &timeInfo);
            strftime(self->startTime, 25, "%Y-%m-%d %H:%M:%S", &timeInfo);
            memset(self->endTime, 0, sizeof(endTime));

            self->flowVolumeValves = {};
            self->rectificationStageStates = {};

            self->previousStage = RectificationStage::EMPTY;
            // Новый процесс — отправленное значение прошлого процесса к нему
            // не относится. Само давление остаётся: оно измеряется по
            // датчикам непрерывно и от номера процесса не зависит.
            self->_lastSentTankMmhgActSet = false;
            self->_lastSentTankMmhgAct = 0.0f;
            self->_lastTankMmhgActCommandId = 0;
            self->resetPressureState();
          }
          else
          {
            ESP_LOGV(TAG, "Процесс уже идет.");
          }
        }
        else
        {
          //        В телеметрии PID не пришел, значит процесс не
          //        идет
          if (_currentStage == RectificationStage::WAITING)
          {
            // Pid был установлен ранее, а теперь отсутствует и режим waiting -
            // Завершен процесс
            if (self->pid != 0)
            {
              // Pid процесса больше не приходит. Значит процесс ректификации
              // окончен
              self->pid = 0;
              self->currentProcessStatus = ProcessState::FINISHED;
              time_t now = time(nullptr);
              struct tm timeInfo{};
              localtime_r(&now, &timeInfo);
              strftime(self->endTime, 25, "%Y-%m-%d %H:%M:%S", &timeInfo);
            }
            else
            {
              self->currentProcessStatus = ProcessState::IDLE;
              memset(self->startTime, 0, sizeof(startTime));
              memset(self->endTime, 0, sizeof(endTime));
            }
          }
          else
          {
            ESP_LOGV(TAG, "Процесс не идет.");
          }
        }

        // Отработка изменения этапа и заполнение таблицы
        // прохождения этапов
        if (self->currentStage != _currentStage)
        {
          // Необходимо отработать вхождение в настройки SSVC кнопками
          // И получения ответа type = settings
          ESP_LOGV(TAG, "Этап изменен: %s",
                   stageToString(_currentStage).c_str());
          // Заполнение таблицы прохождения этапов
          self->rectificationStageStates[self->previousStage] =
            ProcessState::FINISHED;
          self->previousStage = self->currentStage;
          self->currentStage = _currentStage;
          self->rectificationStageStates[self->currentStage] =
            ProcessState::RUNNING;
        }
        else
        {
          ESP_LOGV(TAG, "Этап не изменен: %s",
                   stageToString(_currentStage).c_str());
        }

        if (_currentStage == RectificationStage::PARSE_ERROR)
        {
          ESP_LOGE(TAG, "Ошибка получения типа этапа");
          // Выше стадия уже могла стать PARSE_ERROR (stageToString → "error").
          // REST это покажет, значит и поток событий должен увидеть переход,
          // хотя разбор кадра дальше не идёт.
          self->emitStageIfChanged();
          xSemaphoreGive(mutex);
          continue;
        }
        ESP_LOGV(TAG, "currentStage: %s",
                 stageToString(_currentStage).c_str());
        // Обновление состояний этапов

        // Обновление состояния
        bool hasStartTime = isNonEmptyString(self->startTime);
        bool hasEndTime = isNonEmptyString(self->endTime);

        //   Отработка поступивших событий
        if (telemetry["event"].is<std::string>())
        {
          auto event = telemetry["event"].as<std::string>();
          self->metric.event = stringToRectificationEvent(event);
          self->startEventHandler(event);
          currentEvent = event;
          self->eventReceived = true;
          ESP_LOGV("SsvcSettings", "Обновлен event: %s", event.c_str());
        }

        if (self->eventReceived && !telemetry["event"].is<std::string>())
        {
          self->eventReceived = false;
          self->endEventHandler(currentEvent);
          currentEvent = "";
        }

        // Все изменения stage/status/event/pid этого кадра уже применены (блок
        // выше и ветки PID/стадии), поэтому эмиссия здесь видит итоговое
        // состояние ровно как его увидит /rest/telemetry. Событие уходит только
        // при фактической смене — повторных кадров «раз в 2 с» нет.
        self->emitStageIfChanged();

        ESP_LOGV(TAG, "startTime: %s", self->startTime);
        ESP_LOGV(TAG, "EndTime: %s", self->endTime);

        // Заполняем таблицу состояния этапов

        self->rectificationStageStates[self->currentStage] =
          RectificationProcess::ProcessState::RUNNING;
        if (self->rectificationStageStates[self->previousStage] ==
          RectificationProcess::ProcessState::RUNNING)
        {
          self->rectificationStageStates[self->previousStage] =
            RectificationProcess::ProcessState::FINISHED;
        }
        if (self->rectificationStageStates[self->previousStage] ==
          RectificationProcess::ProcessState::IDLE)
        {
          self->rectificationStageStates[self->previousStage] =
            RectificationProcess::ProcessState::SKIPPED;
        }

        self->metric.type = telemetry["type"].as<std::string>();
        self->metric.common.mmhg =
          telemetry["common"]["mmhg"].as<float>();
        self->metric.common.tp1 = telemetry["common"]["tp1"].as<float>();
        self->metric.common.tp2 = telemetry["common"]["tp2"].as<float>();
        self->metric.common.relay = telemetry["common"]["relay"].as<int>() != 0;
        self->metric.common.signal =
          telemetry["common"]["signal"].as<int>() != 0;
        self->metric.common.cfg_chgd =
          telemetry["common"]["cfg_chgd"].as<bool>();
        self->metric.common.tts =
          telemetry["common"]["tts"] | 0;

        // Избыточное давление в кубе считает pressureSenderTask: там же читается
        // калибровочная поправка барометра. Здесь только сбрасываем признак
        // достоверности, пока задача не принесла первое измерение.
        //
        // Раньше здесь бралась база `initial_pressure` — снимок давления в момент
        // старта процесса, — и величина считалась как `current - initial`: это
        // не давление в кубе, а дрейф датчика за процесс. SSVC ждёт от
        // `tank_mmhg_act` поправку над атмосферным давлением, которую он
        // прибавляет к барометру.

        // Выводим значения полей common в лог. Давления здесь нет: оно живёт
        // в `_pressure` (PressureState), а не в `metric` — см. комментарий у
        // структуры.
        ESP_LOGV("Telemetry",
                 "Metric Common - mmhg: %.2f, tp1: %.2f, tp2: %.2f, relay: %d, signal: %d",
                 self->metric.common.mmhg, self->metric.common.tp1,
                 self->metric.common.tp2, self->metric.common.relay,
                 self->metric.common.signal);

        if (telemetry["tp1_target"].is<float>())
        {
          const auto tp1_target = telemetry["tp1_target"].as<float>();
          ESP_LOGV("SsvcSettings", "tp1_target: %f", tp1_target);
          self->metric.tp1_target = tp1_target;
          ESP_LOGV("SsvcSettings", "Обновлен tp1_target: %f",
                   self->metric.tp1_target);
        }

        if (telemetry["tp2_target"].is<float>())
        {
          self->metric.tp2_target = telemetry["tp2_target"].as<float>();
          ESP_LOGV("SsvcSettings", "Обновлен tp2_target: %f",
                   self->metric.tp2_target);
        }

        if (telemetry["countdown"].is<std::string>())
        {
          self->metric.countdown = telemetry["countdown"].as<std::string>();
          ESP_LOGV("SsvcSettings", "Обновлен countdown: %s",
                   self->metric.countdown.c_str());
        }

        if (telemetry["release"].is<std::string>())
        {
          self->metric.release = telemetry["release"].as<std::string>();
          ESP_LOGV("SsvcSettings", "Обновлен release: %s",
                   self->metric.release.c_str());
        }

        if (telemetry["time"].is<std::string>())
        {
          self->metric.time = telemetry["time"].as<std::string>();
          ESP_LOGV("SsvcSettings", "Обновлен time: %s",
                   self->metric.time.c_str());
        }

        if (telemetry["open"].is<float>())
        {
          self->metric.open = telemetry["open"].as<float>();
          ESP_LOGV("SsvcSettings", "Обновлен open: %f", self->metric.open);
        }

        if (telemetry["period"].is<int>())
        {
          self->metric.period = telemetry["period"].as<int>();
          ESP_LOGV("SsvcSettings", "Обновлен period: %d", self->metric.period);
        }

        if (telemetry["tank_mmhg"].is<float>())
        {
          self->metric.tank_mmhg = telemetry["tank_mmhg"].as<float>();
          ESP_LOGV("SsvcSettings", "Обновлен tank_mmhg: %.2f",
                   self->metric.tank_mmhg);
        }

        if (telemetry["tp1_sap"].is<float>())
        {
          self->metric.tp1_sap = telemetry["tp1_sap"].as<float>();
          ESP_LOGV("SsvcSettings", "Обновлен tp1_sap: %f",
                   self->metric.tp1_sap);
        }

        if (telemetry["tp2_sap"].is<float>())
        {
          self->metric.tp2_sap = telemetry["tp2_sap"].as<float>();
          ESP_LOGV("SsvcSettings", "Обновлен tp2_sap: %f",
                   self->metric.tp2_sap);
        }

        if (telemetry["hysteresis"].is<float>())
        {
          self->metric.hysteresis = telemetry["hysteresis"].as<float>();
          ESP_LOGV("SsvcSettings", "Обновлен hysteresis: %f",
                   self->metric.hysteresis);
        }

        if (telemetry["v1"].is<int>())
        {
          self->metric.v1 = telemetry["v1"].as<int>();
          ESP_LOGV("SsvcSettings", "Обновлен v1: %d", self->metric.v1);
        }

        if (telemetry["v2"].is<int>())
        {
          self->metric.v2 = telemetry["v2"].as<int>();
          ESP_LOGV("SsvcSettings", "Обновлен v2: %d", self->metric.v2);
        }

        if (telemetry["v3"].is<int>())
        {
          self->metric.v3 = telemetry["v3"].as<int>();
          ESP_LOGV("SsvcSettings", "Обновлен v3: %d", self->metric.v3);
        }

        if (telemetry["alc"].is<float>())
        {
          self->metric.alc = telemetry["alc"].as<float>();
          ESP_LOGV("SsvcSettings", "Обновлен alc: %f", self->metric.alc);
        }

        if (telemetry["stop"].is<int>())
        {
          self->metric.stop = telemetry["stop"].as<int>() == 1;
          ESP_LOGV("SsvcSettings", "Обновлен stop: %u", self->metric.stop);
        }

        if (telemetry["stops"].is<unsigned char>())
        {
          self->metric.stops = telemetry["stops"].as<unsigned char>();
          ESP_LOGV("SsvcSettings", "Обновлен stops: %u", self->metric.stops);
        }

        if (telemetry["preempt_cnt"].is<unsigned int>() ||
            telemetry["preempt_cnt"].is<int>())
        {
          self->metric.preempt_cnt = telemetry["preempt_cnt"].as<unsigned int>();
          ESP_LOGV("SsvcSettings", "Обновлен preempt_cnt: %u",
                   self->metric.preempt_cnt);
        }

        // Пересчет количества отобранного продукта
        self->recalculateFlowVolume(telemetry["v1"], telemetry["v2"],
                                    telemetry["v3"]);

        ESP_LOGV(TAG, "LastMessage %s", message.c_str());
        xSemaphoreGive(mutex);
      }
      else
      {
        ESP_LOGE(TAG,
                 "Не удалось захватить мьютекс для _message");
        return;
      }
    }
  }
}

void RectificationProcess::startEventHandler(const std::string& event)
{
  if (event == "manually_closed" || event == "manually_opened")
  {
    currentProcessStatus = ProcessState::PAUSED;
  }
  else if (event == "remote_stop")
  {
    currentProcessStatus = ProcessState::STOPPED;
  }
  else if (event == "heads_finished")
  {
    rectificationStageStates[RectificationStage::HEADS] =
      ProcessState::FINISHED;
  }
  else if (event == "late_heads_finished")
  {
    rectificationStageStates[RectificationStage::LATE_HEADS] =
      ProcessState::FINISHED;
  }
  else if (event == "hearts_finished")
  {
    rectificationStageStates[RectificationStage::HEARTS] =
      ProcessState::FINISHED;
  }
  else if (event == "tails_finished")
  {
    rectificationStageStates[RectificationStage::TAILS] =
      ProcessState::FINISHED;
  }
  else if (event == "ds_error" || event == "ds_error_stop")
  {
    currentProcessStatus = ProcessState::PROCESS_ERROR;
  }
}

void RectificationProcess::endEventHandler(const std::string& currentEvent)
{
  if (currentEvent == "manually_closed" || currentEvent == "manually_opened")
  {
    currentProcessStatus = ProcessState::RUNNING;
  }
  else if (currentEvent == "ds_error" || currentEvent == "ds_error_stop")
  {
    currentProcessStatus = ProcessState::RUNNING;
  }
}

void RectificationProcess::emitStageIfChanged()
{
  // nullptr — штатно (тесты, сборка без сокета): молча выходим, ничего не
  // меняя в разборе и в REST.
  if (_eventSocket == nullptr || !_stageBaselineReady)
  {
    return;
  }

  if (currentStage == _lastEmittedStage &&
      currentProcessStatus == _lastEmittedStatus &&
      metric.event == _lastEmittedEvent &&
      pid == _lastEmittedPid)
  {
    return;
  }

  _lastEmittedStage = currentStage;
  _lastEmittedStatus = currentProcessStatus;
  _lastEmittedEvent = metric.event;
  _lastEmittedPid = pid;

  // Вызывается из задачи разбора под `mutex`; сеттер/подписка туда не пишут.
  publishStageState("", false);
}

void RectificationProcess::publishStageState(const char* originId,
                                             const bool onlyToSameOrigin)
{
  if (_eventSocket == nullptr)
  {
    return;
  }

  // Кадр ~100 Б, поэтому строим его на внутренней куче: PSRAM-аллокатор для
  // такого размера дороже, чем сам кадр. Буфер живёт до конца emitEvent.
  JsonDocument document;
  JsonObject data = document.to<JsonObject>();
  data["stage"] = stageToString(currentStage);
  data["status"] = stateToString(currentProcessStatus);
  // Пустая строка при отсутствии события — как пустые startTime/endTime в
  // /rest/telemetry; новых имён значений не вводим.
  data["event"] = metric.event == RectificationEvent::EMPTY
                    ? std::string()
                    : rectificationEventToString(metric.event);
  data["pid"] = pid;
  data["observed_at"] = millis();

  // emitEvent потокобезопасен по списку подписок, но AsyncWebSocket::binary()
  // здесь вызывается не из loop-задачи: это известное ограничение, см. docs.
  _eventSocket->emitEvent("stage", data, originId, onlyToSameOrigin);
}

bool RectificationProcess::getSnapshot(Snapshot& out)
{
  if (xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) != pdTRUE) {
    ESP_LOGW(TAG, "getSnapshot: mutex timeout");
    return false;
  }
  out.metric = metric;
  out.state = currentProcessStatus;
  strncpy(out.startTime, startTime, sizeof(out.startTime) - 1);
  out.startTime[sizeof(out.startTime) - 1] = '\0';
  strncpy(out.endTime, endTime, sizeof(out.endTime) - 1);
  out.endTime[sizeof(out.endTime) - 1] = '\0';
  out.flowVolumeValves = flowVolumeValves;
  xSemaphoreGive(mutex);
  return true;
}

void RectificationProcess::writeTelemetryTo(const JsonVariant telemetry)
{

    telemetry["type"] = metric.type;

    if (pid != 0)
    {
      telemetry["pid"] = pid;
    }

    if (strlen(startTime) > 0)
    {
      telemetry["start_time"] = startTime;
    }
    if (strlen(endTime) > 0)
    {
      telemetry["end_time"] = endTime;
    }
    if (metric.tank_mmhg != 0)
    {
      telemetry["tank_mmhg"] = metric.tank_mmhg;
    }

    if (metric.tp1_target != 0)
    {
      telemetry["tp1_target"] = metric.tp1_target;
    }
    if (metric.tp2_target != 0)
    {
      telemetry["tp2_target"] = metric.tp2_target;
    }

    if (!metric.countdown.empty())
    {
      telemetry["countdown"] = metric.countdown;
    }

    if (!metric.release.empty())
    {
      telemetry["release"] = metric.release;
    }

    if (!metric.time.empty())
    {
      telemetry["time"] = metric.time;
    }

    if (metric.open > 0)
    {
      telemetry["open"] = metric.open;
    }
    if (metric.period > 0)
    {
      telemetry["period"] = metric.period;
    }

    if (metric.period > 0)
    {
      const int valveOpen = static_cast<int>(
        std::round((100.0 * metric.open / metric.period) * 100.0));
      telemetry["valveOpen"] = valveOpen;
      int volumeSpeed = 0;
      if (calculateVolumeSpeed(valveOpen, volumeSpeed))
      {
        telemetry["volumeSpeed"] = volumeSpeed;
      }
    }
    if (metric.v1 > 0)
    {
      telemetry["v1"] = metric.v1;
    }

    if (metric.v2 > 0)
    {
      telemetry["v2"] = metric.v2;
    }

    if (metric.v3 > 0)
    {
      telemetry["v3"] = metric.v3;
    }

    telemetry["stop"] = metric.stop;
    telemetry["stops"] = metric.stops;
    if (metric.type == "hearts" || metric.preempt_cnt > 0)
    {
      telemetry["preempt_cnt"] = metric.preempt_cnt;
    }

    JsonObject common = telemetry["common"].to<JsonObject>();
    if (metric.common.mmhg)
    {
      common["mmhg"] = metric.common.mmhg;
    }
    // Коррекция каждого датчика выбирается по его собственному tpN_sap:
    // ноль в tp1_sap не должен подменять сырое значение ТД2.
    const auto temps = RectificationParseUtils::selectTelemetryTemperatures(
      metric.common.tp1, metric.tp1_sap, metric.common.tp2, metric.tp2_sap);
    common["tp1"] = temps.tp1;
    common["tp2"] = temps.tp2;
    common["relay"] = metric.common.relay;
    common["signal"] = metric.common.signal;
    if (metric.common.cfg_chgd)
    {
      common["cfg_chgd"] = true;
    }
    if (metric.common.tts > 0)
    {
      common["tts"] = metric.common.tts;
    }
    common["heatingOn"] = isHeatingOn();
    common["overclockingOn"] = isOverclockingOn();
    {
        // Снимок под критической секцией: задачу давления не ждём, `metric` тут
        // не при чём — `update()` очищает его на каждом кадре SSVC.
        PressureState pressure;
        portENTER_CRITICAL(&_pressureMux);
        pressure = _pressure;
        portEXIT_CRITICAL(&_pressureMux);

        // Избыточное давление отдаём только когда оно измерено: ноль без
        // датчика в кубе читался бы как «давление равно атмосферному», а это
        // разные вещи.
        if (pressure.valid) {
            common["relative_pressure"] = pressure.gaugeMmhg;
        }
        // Диагностика: что именно мы отправили в SSVC как tank_mmhg_act.
        if (pressure.tankMmhgActSent) {
            common["tank_mmhg_act"] = pressure.tankMmhgAct;
        }
    }


    telemetry["hysteresis"] = metric.hysteresis;

    // TODO Вопрос по отправке каждый раз данных по уже прошедшим отборам сомнительный
    // Пока оставлю так как есть. Затем возможно переделаю. На получение через POST
    const JsonObject volume = telemetry["volume"].to<JsonObject>();
    volume["heads"]       = flowVolumeValves[RectificationStage::HEADS];
    volume["hearts"]      = flowVolumeValves[RectificationStage::HEARTS];
    if (SsvcSettings::init().isSupportTails()) {
      volume["tails"]       = flowVolumeValves[RectificationStage::TAILS];
    } else {
      volume["late_heads"]  = flowVolumeValves[RectificationStage::LATE_HEADS];
    }


    // Сообщение о событии и прочее уведомление
    if (metric.event != RectificationEvent::EMPTY)
    {
      telemetry["event"] = rectificationEventToString(metric.event);
      // TODO В информацию пока заводим только обработку event. В
      // последствии это нужно будет расширить
      telemetry["info"] = rectificationEventToDescription(metric.event);
    }

    if (metric.alc != 0)
    {
      telemetry["alc"] = metric.alc;
    }

}

bool RectificationProcess::getStatus(JsonVariant status) {
  if (xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) == pdTRUE) {

    status["stage"] = stageToString(currentStage);
    status["status"] = stateToString(currentProcessStatus);
    status["startTime"] = startTime;
    status["endTime"] = endTime;

    const auto stages = status["stages"].to<JsonObject>();
    for (auto &rectificationStageState : rectificationStageStates) {
      auto &stage =
          rectificationStageState.first; // Ключ (тип RectificationStage)
      const auto &state =
          rectificationStageState.second; // Значение (тип RectificationState)
      if (stage != RectificationStage::EMPTY) {
        stages[stageToString(stage)] = stateToString(state);
      }
    }

    xSemaphoreGive(mutex);
    char buffer[512]; // Размер подберите под ваши нужды
    const size_t len = serializeJson(status, buffer, sizeof(buffer));

    if (len >= sizeof(buffer)) {
      ESP_LOGV("RectificationProcess", "JSON truncated! Needed %d bytes", len);
    }

    // Выводим результат
    ESP_LOGV("RectificationProcess", "JSON: %.*s", len, buffer);
    return true;
  }
  return false;
}

bool RectificationProcess::isHeatingOn() const
{
  // Добавляем проверку указателя
  if (_ssvcSettings == nullptr) {
    return false;
  }
  const bool relay_inverted = _ssvcSettings->getRelayInverted();
  return relay_inverted ? !metric.common.relay : metric.common.relay;
}

bool RectificationProcess::isOverclockingOn() const
{
  if (_ssvcSettings == nullptr) {
    return false;
  }
  const bool signal_inverted = _ssvcSettings->getSignalInverted();
  return signal_inverted ? metric.common.signal : !metric.common.signal;
}

void RectificationProcess::recalculateFlowVolume(const int v1, const int v2, const int v3)
{
  const std::array<int, 3> bw = _ssvcSettings->getValveBw();
  ESP_LOGV(TAG, "Valve Bw: [%d, %d, %d]", bw[0], bw[1],
           bw[2]);
  int value = 0;
  if (currentStage == RectificationStage::HEADS)
  {
    value = (bw[0] * v1) / 3600;
  }
  else if (currentStage == RectificationStage::HEARTS)
  {
    value = (bw[1] * v2) / 3600;
  }
  else if (currentStage == RectificationStage::TAILS ||
    currentStage == RectificationStage::LATE_HEADS)
  {
    value = (bw[2] * v3) / 3600;
  }
  else
  {
    return;
  }
  ESP_LOGV(TAG, "Отобранный объем: %d мл", value);
  flowVolumeValves[currentStage] = value;

  for (auto& _flowVolumeValves : flowVolumeValves)
  {
    auto& stage = _flowVolumeValves.first;
    const auto& _value =
      _flowVolumeValves.second; 
    ESP_LOGV("Volume", "Processing stage: %s, current value: %d",
             stageToString(stage).c_str(), _value);
  }
}

bool RectificationProcess::calculateVolumeSpeed(int valveOpen,
                                                int& volumeSpeed) const
{
  std::array<int, 3> bw = _ssvcSettings->getValveBw();
  if (currentStage == RectificationStage::HEADS && bw[0] != 0)
  {
    volumeSpeed = (bw[0] * valveOpen) / 10000;
    return true;
  }
  else if (currentStage == RectificationStage::HEARTS && bw[1] != 0)
  {
    volumeSpeed = (bw[1] * valveOpen) / 10000;
    return true;
  }
  else if ((currentStage == RectificationStage::LATE_HEADS ||
      currentStage == RectificationStage::TAILS) &&
    bw[2] != 0)
  {
    volumeSpeed = (bw[2] * valveOpen) / 10000;
    return true;
  }
  else
  {
    return false;
  }
}

bool RectificationProcess::isNonEmptyString(const char* str)
{
  return str && str[0] != '\0';
}
