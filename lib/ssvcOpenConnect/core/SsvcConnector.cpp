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

#include "SsvcConnector.h"
#include "core/ReadOnlyMode/ReadOnlyMode.h"
#include "SsvcOpenConnect.h"
#include "core/AlarmMonitor/AlarmMonitor.h"
#include "core/SsvcLogProtocol/SsvcLogProtocol.h"
#include "core/UartDiagnostics/UartDiagnostics.h"

#include <esp_intr_alloc.h>

// Инициализация статической переменной
SsvcConnector *SsvcConnector::_ssvcConnector = nullptr;

SsvcConnector::SsvcConnector() {
  // Конструктор только обнуляет состояние: UART-драйвер и задачи поднимаются в
  // begin(), после готовности зависимостей (см. SsvcOpenConnect::begin).
  uartCommunicationError = false;
  lastSettings = "";
  lastMessage = "";
}

SsvcConnector &SsvcConnector::getConnector() {
  if (!_ssvcConnector) {
    _ssvcConnector = new SsvcConnector();
  }
  return *_ssvcConnector; // Возвращаем указатель на экземпляр
}

bool SsvcConnector::begin() {
  if (_linkState == LinkState::Ready) {
    return true; // Инициализация идемпотентна
  }
  if (_linkState == LinkState::Failed) {
    return false; // Повторять заведомо неудачную инициализацию не пробуем
  }

  ESP_LOGI("SsvcConnector", "begin: инициализация UART-тракта");
  if (!InitUartDriver()) {
    _linkState = LinkState::Failed;
    ESP_LOGE("SsvcConnector", "begin: InitUartDriver failed -> Failed");
    return false;
  }
  if (!initSsvcController()) {
    _linkState = LinkState::Failed;
    ESP_LOGE("SsvcConnector", "begin: initSsvcController failed -> Failed");
    return false;
  }

  _linkState = LinkState::Ready;
  ESP_LOGI("SsvcConnector", "begin: тракт готов (Ready)");
  return true;
}

bool SsvcConnector::InitUartDriver() {
#if BOARD_KINCONY_KC868_A6
  constexpr int kUartIntrFlags = ESP_INTR_FLAG_LOWMED;
  const char *kBoardTag = "KC868-A6";
#else
  constexpr int kUartIntrFlags = ESP_INTR_FLAG_LEVEL3;
  const char *kBoardTag = "default";
#endif
  constexpr uint32_t kRxRingBytes = SSVC_OPEN_CONNECT_BUF_SIZE * 2;
  constexpr int kTxBuf = 0;
  constexpr int kQueueSize = 0;

  ESP_LOGI("SsvcConnector",
           "InitUartDriver: start board=%s uart=%d TX=%d RX=%d link=TTL/RS485-transceiver",
           kBoardTag, static_cast<int>(SSVC_OPEN_CONNECT_UART_NUM),
           static_cast<int>(SSVC_OPEN_CONNECT_UART_TX),
           static_cast<int>(SSVC_OPEN_CONNECT_UART_RX));
  ESP_LOGI(
      "SsvcConnector",
      "InitUartDriver: buffers rx_ring=%u tx_driver=%d event_queue=%d "
      "uart_intr_flags=0x%x (%s)",
      static_cast<unsigned>(kRxRingBytes), kTxBuf, kQueueSize, kUartIntrFlags,
#if BOARD_KINCONY_KC868_A6
      "LOWMED (WiFi/PHY friendly)"
#else
      "LEVEL3"
#endif
  );

  // Idle TTL RX high helps when the line would otherwise float before the transceiver drives it.
  ESP_LOGD("SsvcConnector", "InitUartDriver: gpio_set_pull_mode(RX=%d, PULLUP_ONLY)",
           static_cast<int>(SSVC_OPEN_CONNECT_UART_RX));
  gpio_set_pull_mode(SSVC_OPEN_CONNECT_UART_RX, GPIO_PULLUP_ONLY);

  constexpr uart_config_t uart_config = {.baud_rate = 115200,
                                         .data_bits = UART_DATA_8_BITS,
                                         .parity = UART_PARITY_DISABLE,
                                         .stop_bits = UART_STOP_BITS_1,
                                         .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
                                         .rx_flow_ctrl_thresh = 0,
                                         .source_clk = UART_SCLK_APB};
  ESP_LOGI("SsvcConnector",
           "InitUartDriver: uart_param_config baud=%d data=%d parity=%d stop=%d "
           "flow=%d rx_thresh=%d src_clk=%d (APB)",
           uart_config.baud_rate, static_cast<int>(uart_config.data_bits),
           static_cast<int>(uart_config.parity),
           static_cast<int>(uart_config.stop_bits),
           static_cast<int>(uart_config.flow_ctrl),
           static_cast<int>(uart_config.rx_flow_ctrl_thresh),
           static_cast<int>(uart_config.source_clk));

  esp_err_t ret = uart_param_config(SSVC_OPEN_CONNECT_UART_NUM, &uart_config);
  if (ret != ESP_OK) {
    ESP_LOGE("SsvcConnector",
             "InitUartDriver: uart_param_config FAILED uart=%d err=%s (0x%x)",
             static_cast<int>(SSVC_OPEN_CONNECT_UART_NUM), esp_err_to_name(ret),
             static_cast<unsigned>(ret));
    return false;
  }
  ESP_LOGI("SsvcConnector", "InitUartDriver: uart_param_config OK");

  ESP_LOGI("SsvcConnector",
           "InitUartDriver: uart_set_pin tx=%d rx=%d rts=%d cts=%d (NO_CHANGE=-1)",
           static_cast<int>(SSVC_OPEN_CONNECT_UART_TX),
           static_cast<int>(SSVC_OPEN_CONNECT_UART_RX), UART_PIN_NO_CHANGE,
           UART_PIN_NO_CHANGE);
  ret = uart_set_pin(SSVC_OPEN_CONNECT_UART_NUM, SSVC_OPEN_CONNECT_UART_TX,
                     SSVC_OPEN_CONNECT_UART_RX, UART_PIN_NO_CHANGE,
                     UART_PIN_NO_CHANGE);
  if (ret != ESP_OK) {
    ESP_LOGE("SsvcConnector",
             "InitUartDriver: uart_set_pin FAILED err=%s (0x%x)", esp_err_to_name(ret),
             static_cast<unsigned>(ret));
    return false;
  }
  ESP_LOGI("SsvcConnector", "InitUartDriver: uart_set_pin OK");

  ESP_LOGD("SsvcConnector", "InitUartDriver: gpio_set_pull_mode(TX=%d, PULLUP_ONLY)",
           static_cast<int>(SSVC_OPEN_CONNECT_UART_TX));
  gpio_set_pull_mode(SSVC_OPEN_CONNECT_UART_TX, GPIO_PULLUP_ONLY);

  // KinCony + RS485: default intr allocation coexists better with WiFi/PHY during boot than
  // high-priority LEVEL3 (reduces TG1WDT / IRQ storms when RX is noisy or WiFi is calibrating).

  ESP_LOGI("SsvcConnector",
           "InitUartDriver: uart_driver_install(rx=%u tx=%d queue=%d queue_hdl=null "
           "intr_flags=0x%x)",
           static_cast<unsigned>(kRxRingBytes), kTxBuf, kQueueSize, kUartIntrFlags);
  ret = uart_driver_install(SSVC_OPEN_CONNECT_UART_NUM, kRxRingBytes, kTxBuf,
                            kQueueSize, nullptr, kUartIntrFlags);
  if (ret != ESP_OK) {
    ESP_LOGE("SsvcConnector",
             "InitUartDriver: uart_driver_install FAILED err=%s (0x%x)",
             esp_err_to_name(ret), static_cast<unsigned>(ret));
    return false;
  }
  ESP_LOGI("SsvcConnector", "InitUartDriver: uart_driver_install OK");

  uart_flush_input(SSVC_OPEN_CONNECT_UART_NUM);
  ESP_LOGI("SsvcConnector",
           "InitUartDriver: uart_flush_input done (RX FIFO cleared), driver ready");

#if BOARD_KINCONY_KC868_A6
  // Let RF/PHY and RS485 transceiver settle before the telemetry task polls RX (avoids early WDT).
  constexpr uint32_t kPostUartSettleMs = 150;
  ESP_LOGI("SsvcConnector",
           "InitUartDriver: vTaskDelay(%ums) for PHY/RS485 settle", static_cast<unsigned>(kPostUartSettleMs));
  vTaskDelay(pdMS_TO_TICKS(kPostUartSettleMs));
  ESP_LOGI("SsvcConnector", "InitUartDriver: settle delay done");
#endif

  ESP_LOGI("SsvcConnector", "InitUartDriver: драйвер готов");
  return true;
}

// CRON
bool SsvcConnector::initSsvcController() {
  ESP_LOGV("SsvcConnector", "start _telemetry task");
  //     Запуск сбора телеметрии
  TaskHandle_t telemetryTask = nullptr;
  const BaseType_t created = xTaskCreatePinnedToCore(
      SsvcConnector::_telemetry, // Function that should be called
      "TelemetryTask",           // Name of the task (for debugging)
      4096,                      // Stack size (bytes)
      this,                      // Pass reference to this class instance
      (tskIDLE_PRIORITY + 1),    // task priority
      &telemetryTask,            // Task handle
      1                          // Pin to application core
  );
  // Отказ создания задачи виден как Failed: без приёмника UART тракт нерабочий.
  if (created != pdPASS || telemetryTask == nullptr) {
    ESP_LOGE("SsvcConnector", "initSsvcController: не удалось создать TelemetryTask");
    return false;
  }
  ESP_LOGI("SsvcConnector", "initSsvcController: TelemetryTask запущена");
  return true;
}

// Короткое блочное чтение: RX не должен просыпаться редко. Тишина учитывается
// отдельным шагом — иначе частота опроса напрямую задавала бы порог потери связи.
constexpr uint32_t UART_READ_TIMEOUT_MS = 200;
constexpr uint32_t kSilenceStepMs = 1000;
// Дренаж TX короткий: кадр уходит за единицы миллисекунд, а полное ожидание
// блокировало единственный воркер очереди команд.
constexpr uint32_t kTxDrainTimeoutMs = 50;
// Сколько байт без '\n' допустимо отбросить, прежде чем признать, что поток
// потерял границу кадра, и возобновить приём.
constexpr std::size_t kMaxDiscardedBytes = 4096;

[[noreturn]] void SsvcConnector::_telemetry(void *pvParameters) {
  auto *self = static_cast<SsvcConnector *>(pvParameters);
  // Аккумулятор строки живёт между проходами: неполный хвост кадра не теряется
  // и не разбирается как новый кадр.
  constexpr std::size_t kMaxLineBytes = 1024;
  constexpr std::size_t kRxChunkBytes = 128;
  constexpr unsigned kFrameTimeoutMs = 5000;
  constexpr int kErrorThreshold = static_cast<int>(UartDiagnostics::kErrorThreshold);
  static char lineBuffer[kMaxLineBytes];
  std::size_t lineLength = 0;
  bool discardingOversize = false;
  std::size_t discardedBytes = 0;
  // Время первого байта незавершённого кадра: нужно, чтобы тишина на линии
  // сбрасывала «зависшую» половину строки, а не отключала детекцию обрыва.
  uint32_t partialSinceMs = 0;
  int errorCounter = 0;
  uint32_t lastSilenceMs = millis();
  // Буфер чтения переживает проходы внешнего цикла: байты, оставшиеся после
  // '\n' в уже прочитанном блоке, обрабатываются до следующего чтения. Иначе
  // при нескольких кадрах в одном блоке начало следующего кадра молча терялось.
  uint8_t rxChunk[kRxChunkBytes];
  int rxLen = 0;
  int rxPos = 0;

  while (true) {
    // Зависшая сессия переводится в ошибку независимо от потока байтов.
    SsvcLogProtocol::getTransfer().checkTimeout(millis());

    // Заполненность кольцевого буфера — только диагностика: ring 8192 больше
    // порога SSVC_OPEN_CONNECT_BUF_SIZE, поэтому данные не выбрасываются.
    std::size_t buffered = 0;
    uart_get_buffered_data_len(SSVC_OPEN_CONNECT_UART_NUM, &buffered);
    UartDiagnostics::instance().onBacklog(buffered);
    if (buffered > SSVC_OPEN_CONNECT_BUF_SIZE) {
      ESP_LOGW("SsvcConnector", "UART backlog: %u байт", static_cast<unsigned>(buffered));
    }

    // Полная строка собирается из блоков; парсеру передаётся только она.
    bool lineReady = false;
    const TickType_t frameStart = xTaskGetTickCount();

    while (!lineReady) {
      // Чтение выполняется только когда текущий блок исчерпан: непрочитанный
      // остаток (байты после '\n' в том же блоке) не выбрасывается, а
      // разбирается в следующем проходе.
      if (rxPos >= rxLen) {
        rxLen = uart_read_bytes(SSVC_OPEN_CONNECT_UART_NUM, rxChunk, sizeof(rxChunk),
                                pdMS_TO_TICKS(UART_READ_TIMEOUT_MS));
        rxPos = 0;
        if (rxLen < 0) {
          // Ошибка драйвера — не тишина: считать её «нет данных» значит подменять
          // причину потери связи и растить счётчик по неверному основанию.
          UartDiagnostics::instance().onDriverError(static_cast<int>(rxLen));
          ESP_LOGE("SsvcConnector", "uart_read_bytes: ошибка драйвера (%d)",
                   static_cast<int>(rxLen));
          break;
        }
        if (rxLen > 0) {
          UartDiagnostics::instance().onRxBytes(static_cast<std::size_t>(rxLen));
        }
        if (rxLen == 0) {
          // Тишина на RX: сессия проверяется по таймауту, а связь — по числу секунд
          // тишины (шаг учёта отделён от частоты коротких чтений).
          SsvcLogProtocol::getTransfer().checkTimeout(millis());
          // Незавершённый кадр не должен отключать детекцию обрыва: без сброса
          // lineLength остаётся ненулевым, счётчик тишины не растёт и
          // UART_LINK_LOST не поднимается.
          if (lineLength != 0 && millis() - partialSinceMs >= kFrameTimeoutMs) {
            ESP_LOGW("SsvcConnector", "Неполный кадр отброшен по тишине RX");
            UartDiagnostics::instance().onPartialFrameTimeout(lineLength);
            lineLength = 0;
          }
          if (lineLength == 0 && millis() - lastSilenceMs >= kSilenceStepMs) {
            lastSilenceMs = millis();
            // Во время GET_LOG телеметрия штатно приостановлена, и пауза до
            // TRANSFER_TIMEOUT_MS (10 с) — норма. Иначе детектор тишины за 5 с
            // поднимал ложный UART_LINK_LOST и мешал самой передаче журнала.
            const bool logBlocked = SsvcLogProtocol::getTransfer().isBlocked();
            if (!logBlocked) {
              ++errorCounter;
            }
            UartDiagnostics::instance().onSilenceStep(errorCounter, logBlocked);
            if (!logBlocked && errorCounter >= kErrorThreshold && !self->uartCommunicationError) {
              ESP_LOGW("SsvcConnector", "uartCommunicationError=true (тишина RX)");
              SsvcCommandsQueue::getQueue().scheduleUartRetryTimer();
              UartDiagnostics::instance().onLinkLost("silence");
              AlarmMonitor::getInstance().raiseHardwareFault(HardwareFaultCode::UART_LINK_LOST, 0,
                                                             "ssvc_uart");
              self->uartCommunicationError = true;
            }
          }
          break;
        }
      }

      // Выход по '\n' оставляет rxPos после перевода строки, поэтому остаток
      // блока сохраняется для следующего кадра.
      while (rxPos < rxLen) {
        const char symbol = static_cast<char>(rxChunk[rxPos++]);

        if (discardingOversize) {
          // Хвост слишком длинного/зависшего кадра отбрасывается до перевода
          // строки, но не бесконечно: поток без '\n' не должен глушить приём.
          if (symbol == '\n') {
            if (discardedBytes > 0) {
              UartDiagnostics::instance().onDiscardedBytes(discardedBytes);
            }
            discardingOversize = false;
            discardedBytes = 0;
            lineLength = 0;
          } else if (++discardedBytes > kMaxDiscardedBytes) {
            ESP_LOGW("SsvcConnector",
                     "Отброшено %u байт без перевода строки: приём возобновлён",
                     static_cast<unsigned>(discardedBytes));
            UartDiagnostics::instance().onDiscardedBytes(discardedBytes);
            discardingOversize = false;
            discardedBytes = 0;
          }
          continue;
        }

        if (symbol == '\r') {
          continue;
        }
        if (symbol == '\n') {
          lineReady = true;
          break;
        }
        if (lineLength >= sizeof(lineBuffer) - 1) {
          ESP_LOGW("SsvcConnector", "Кадр длиннее %u байт: хвост отброшен",
                   static_cast<unsigned>(sizeof(lineBuffer)));
          UartDiagnostics::instance().onOversizeFrame();
          UartDiagnostics::instance().onDiscardedBytes(lineLength);
          lineLength = 0;
          discardingOversize = true;
          discardedBytes = 0;
          continue;
        }
        if (lineLength == 0) {
          partialSinceMs = millis();
        }
        lineBuffer[lineLength++] = symbol;
      }

      // Deadline кадра не продлевается новыми байтами: склейка мусора в одну
      // «строку» не может длиться бесконечно.
      if (!lineReady && (xTaskGetTickCount() - frameStart) > pdMS_TO_TICKS(kFrameTimeoutMs)) {
        ESP_LOGW("SsvcConnector", "Кадр не завершён за %d мс", kFrameTimeoutMs);
        UartDiagnostics::instance().onFrameTimeout();
        // Незавершённый кадр и уже отброшенный хвост — это потерянные байты.
        if (lineLength > 0) {
          UartDiagnostics::instance().onDiscardedBytes(lineLength);
        }
        if (discardedBytes > 0) {
          UartDiagnostics::instance().onDiscardedBytes(discardedBytes);
        }
        lineLength = 0;
        discardingOversize = true;
        discardedBytes = 0;
        break;
      }
    }

    if (!lineReady) {
      continue;
    }

    lineBuffer[lineLength] = '\0';

    // Пустая и пробельная строка — не кадр. SSVC может прислать лишний '\n'
    // между кадрами, а deserializeJson("") и deserializeJson(" \n") возвращают
    // EmptyInput. Считать это ошибкой разбора нельзя: пять таких строк подряд
    // поднимали ложный UART_LINK_LOST с аварийным уведомлением, хотя обмен при
    // этом исправен.
    const char* data = lineBuffer;
    bool hasNonSpace = false;
    for (const char* symbol = data; *symbol != '\0'; ++symbol) {
      if (*symbol != ' ' && *symbol != '\t') {
        hasNonSpace = true;
        break;
      }
    }
    if (!hasNonSpace) {
      // Пустая строка — не кадр и не ошибка. Счётчик показывает, присылает ли
      // SSVC лишние переводы строки: по нему видно, чья это особенность.
      UartDiagnostics::instance().onBlankLine();
      continue;
    }

    JsonDocument doc;
    DeserializationError error = deserializeJson(doc, data);
    if (error) {
      // Кадры лог-сессии не считаются потерей связи: телеметрия в это время
      // штатно приостановлена. Порог — по подряд идущим ошибкам.
      const bool countsTowardsFault = !SsvcLogProtocol::getTransfer().isBlocked();
      if (countsTowardsFault) {
        ++errorCounter;
      }

      // Печатается и сам кадр: без него неясно, что пришло — мусор, обрезанная
      // строка или не-JSON ответ устройства (ограничено 200 символами).
      // Текущий счётчик передаётся сюда же: порог может сработать раньше шага
      // тишины, и тогда диагностика должна показывать реальное значение.
      UartDiagnostics::instance().onParseError(error.c_str(), data, errorCounter);
      ESP_LOGE("SsvcConnector", "Ошибка десериализации: %s (кадр: %.200s)", error.c_str(), data);

      if (countsTowardsFault) {
        if (errorCounter >= kErrorThreshold) {
          if (!self->uartCommunicationError) {
            ESP_LOGW("SsvcConnector",
                     "uartCommunicationError=true (errors=%d, threshold=%d)",
                     errorCounter, kErrorThreshold);
            SsvcCommandsQueue::getQueue().scheduleUartRetryTimer();
            UartDiagnostics::instance().onLinkLost("parse_errors");
            AlarmMonitor::getInstance().raiseHardwareFault(
                HardwareFaultCode::UART_LINK_LOST, 0, "ssvc_uart");
          }
          self->uartCommunicationError = true;
        }
      }
    } else {
      errorCounter = 0;
      UartDiagnostics::instance().onValidFrame();

      // Классификация выполняется до общего mailbox и подробного лога: файловые
      // кадры идут только в Transfer и не тратят время на печать payload.
      const bool isLogFrame = doc["request"] == "GET_LOG" || doc["type"] == "file";

      if (!isLogFrame) {
        ESP_LOGV("SsvcConnector", "Начало вывода данных");
        ESP_LOGV("SsvcConnector", "%s", data);
        ESP_LOGV("SsvcConnector", "Конец вывода данных");
        // Обычный кадр при дренировании означает, что поток отменённого файла
        // закончился: сессия освобождается, не дожидаясь таймаута.
        SsvcLogProtocol::getTransfer().completeDrain("telemetry_resumed", false);
      }

      if (!isLogFrame && xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) == pdTRUE) {
        self->lastMessage = std::string(data);
        ESP_LOGV("SsvcConnector", "lastMessage: %s", self->lastMessage.c_str());
        xSemaphoreGive(mutex); // Копирование данных
      } else if (!isLogFrame) {
        ESP_LOGE("SsvcConnector",
                 "Не удалось захватить мьютекс для lastMessage");
      }

      // SSVC появился после ошибки связи — запрашиваем настройки и версию, но
      // не вклиниваемся в активную лог-сессию: она сама освободит транзакцию.
      // Флаг ошибки нельзя снимать, пока fault не очищен: иначе валидный кадр,
      // пришедший во время GET_LOG, оставлял активный UART_LINK_LOST навсегда
      // (следующий кадр уже не видел uartCommunicationError=true).
      if (self->uartCommunicationError) {
        if (!SsvcLogProtocol::getTransfer().isBlocked()) {
          ESP_LOGI("SsvcConnector", "SSVC connected, requesting settings and version");
          // Связь восстановлена — это новый сеанс: приветствие с версиями будет
          // отправлено на первый успешный VERSION, даже если версии не менялись.
          SsvcOpenConnect::resetHelloSession();
          SsvcCommandsQueue::getQueue().getSettings();
          SsvcCommandsQueue::getQueue().version();
          AlarmMonitor::getInstance().clearHardwareFault("ssvc_uart", 0);
          UartDiagnostics::instance().onLinkRecovered();
          self->uartCommunicationError = false;
        }
      }
      if (doc["type"] == "response") {
        // request сохраняется вместе с payload: Queue сверяет ответ с активной
        // командой, а не полагается на «OK» в произвольном кадре.
        const std::string responseRequest =
            doc["request"].is<const char*>() ? std::string(doc["request"].as<const char*>())
                                             : std::string();
        if (doc["request"] == "GET_LOG") {
          auto &transfer = SsvcLogProtocol::getTransfer();
          const SsvcLogProtocol::Status before = transfer.status();
          transfer.consume(data, millis());
          // Лог-кадры намеренно не печатаются целиком, но при переводе сессии в
          // ошибку кадр нужен: иначе причина (invalid_start, unexpected_file)
          // видна только кодом, без исходных данных.
          if (before != SsvcLogProtocol::Status::ERROR &&
              transfer.status() == SsvcLogProtocol::Status::ERROR) {
            ESP_LOGW("SsvcConnector", "GET_LOG: %s (кадр: %.200s)",
                     transfer.error().c_str(), data);
          }
        } else if (doc["request"] == "GET_SETTINGS" && doc["result"] == "OK") {
          ESP_LOGV("SsvcConnector", "GET_SETTINGS: SEND BIT10");
          xEventGroupSetBits(eventGroup, BIT10);
        } else if (doc["request"] == "GET_SETTINGS") {
          // Ответ без успеха: настройки из него не загружаются, команда
          // завершается как ошибка устройства, а не подменой payload.
          ESP_LOGW("SsvcConnector", "GET_SETTINGS: результат %s",
                   doc["result"] | "?");
          xEventGroupSetBits(eventGroup, BIT1);
        } else if (doc["request"] == "VERSION") {
          ESP_LOGV("SsvcConnector", "result: SEND BIT11 start");
          self->storeResponse(std::string(data), responseRequest);
          xEventGroupSetBits(eventGroup, BIT11);
          ESP_LOGV("SsvcConnector", "result: SEND BIT11 -end");

        } else if (doc["result"] == "OK") {
          ESP_LOGV("SsvcConnector", "result: SEND BIT9 start");
          self->storeResponse(std::string(data), responseRequest);
          xEventGroupSetBits(eventGroup, BIT9);
          ESP_LOGV("SsvcConnector", "result: SEND BIT9 -end");
        } else {
          ESP_LOGV("SsvcConnector", "ERROR send command");
          xEventGroupSetBits(eventGroup, BIT1);
        }
        // Кадры лог-сессии в MQTT не публикуются: это служебный обмен.
        if (!isLogFrame) {
          (void)MqttBridge::getInstance().publish(
            MQTT_RSP_TOPIC,
            data,
            1,
            true);
        }
      } else if (doc["type"] == "file") {
        auto &transfer = SsvcLogProtocol::getTransfer();
        const SsvcLogProtocol::Status before = transfer.status();
        transfer.consume(data, millis());
        if (before != SsvcLogProtocol::Status::ERROR &&
            transfer.status() == SsvcLogProtocol::Status::ERROR) {
          ESP_LOGW("SsvcConnector", "GET_LOG: %s (кадр: %.200s)",
                   transfer.error().c_str(), data);
        }
      } else {
        if (doc["common"]["cfg_chgd"]) {
          ESP_LOGV("SsvcConnector",
                   "Изменены настройки SSVC на устройстве кнопками");
          SsvcCommandsQueue::getQueue().getSettings();
        }
        // Телеметрия и всё остальное
        xEventGroupSetBits(eventGroup, BIT0);
      }
    }

    // Кадр обработан — аккумулятор строки начинает следующий кадр с нуля.
    // Без сброса байты всех последующих кадров дописывались к предыдущему,
    // пока не срабатывал порог 1024 («хвост отброшен»).
    lineLength = 0;

    // Паузу задаёт само чтение (uart_read_bytes с таймаутом): фиксированная
    // задержка на кадр больше не тормозит поток файла и backlog.
    taskYIELD();
  }
}

bool SsvcConnector::sendCommand(const char *command) {
  // Defense-in-depth: штатный путь SET идёт через очередь, но публичный
  // sendCommand не должен пропустить SET в режиме «Только чтение».
  if (command != nullptr && ReadOnlyMode::isEnabled() &&
      (strncmp(command, "SET ", 4) == 0 || strncmp(command, "SET\n", 4) == 0 ||
       strncmp(command, "SET\r", 4) == 0)) {
    ESP_LOGW("SsvcConnector", "sendCommand: SET отклонён — включён режим только чтения");
    return false;
  }
  // Защита от команд через частично созданный singleton: до Ready тракт не
  // используется, а отказ виден вызывающему как false.
  if (_ssvcConnector == nullptr || !_ssvcConnector->isReady()) {
    ESP_LOGE("SsvcConnector", "sendCommand: UART не готов, команда отклонена");
    return false;
  }
  // Копия через strdup не нужна: uart_write_bytes копирует данные в буфер
  // драйвера до возврата, а malloc/free на каждую команду фрагментировал кучу.
  const std::size_t length = std::strlen(command);
  ESP_LOGD("SsvcConnector", "Отправка команды SSVC: %s", command);
  const ssize_t bytes_written =
      uart_write_bytes(SSVC_OPEN_CONNECT_UART_NUM, command, length);
  const bool result = (bytes_written == static_cast<ssize_t>(length));
  ESP_LOGD("sendCommand", "result: %s", result ? "true" : "false");
  // Полное ожидание отправки блокировало единственный воркер очереди: ответ
  // всё равно принимается по собственному таймауту команды.
  const bool drained =
      uart_wait_tx_done(SSVC_OPEN_CONNECT_UART_NUM, pdMS_TO_TICKS(kTxDrainTimeoutMs)) == ESP_OK;
  if (!drained) {
    ESP_LOGW("SsvcConnector", "sendCommand: TX не завершён за %u мс",
             static_cast<unsigned>(kTxDrainTimeoutMs));
  }
  UartDiagnostics::instance().onTx(length, bytes_written, drained);
  return result;
}

namespace {
/**
 * Выполняет чтение под общим mutex.
 *
 * Снимок строки берётся целиком под блокировкой: возврат ссылки или чтение без
 * mutex давали гонку с задачей телеметрии. Пустой результат — признак неудачи
 * захвата, вызывающий обязан обработать его как «снимок недоступен».
 */
template <typename Getter>
std::string withMutex(Getter&& getter, const char* what) {
  std::string snapshot;
  if (xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) == pdTRUE) {
    snapshot = getter();
    xSemaphoreGive(mutex);
  } else {
    ESP_LOGE("SsvcConnector", "%s: не удалось захватить мьютекс", what);
  }
  return snapshot;
}
} // namespace

void SsvcConnector::storeResponse(const std::string& payload, const std::string& request) {
  if (xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) == pdTRUE) {
    lastResponse = payload;
    lastResponseRequest = request;
    xSemaphoreGive(mutex);
  } else {
    ESP_LOGE("SsvcConnector", "storeResponse: не удалось захватить мьютекс");
  }
}

std::string SsvcConnector::getLastMessage() {
  return withMutex([this] { return lastMessage; }, "getLastMessage");
}

std::string SsvcConnector::getLastResponse() {
  return withMutex([this] { return lastResponse; }, "getLastResponse");
}

std::string SsvcConnector::getLastResponseRequest() {
  return withMutex([this] { return lastResponseRequest; }, "getLastResponseRequest");
}

void SsvcConnector::getResponseSnapshot(std::string& payload, std::string& request) {
  if (xSemaphoreTake(mutex, pdMS_TO_TICKS(1000)) == pdTRUE) {
    payload = lastResponse;
    request = lastResponseRequest;
    xSemaphoreGive(mutex);
  } else {
    ESP_LOGE("SsvcConnector", "getResponseSnapshot: не удалось захватить мьютекс");
    payload.clear();
    request.clear();
  }
}
