#ifndef RECTIFICATION_PROCESS_H
#define RECTIFICATION_PROCESS_H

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

#include "map"
#include "ArduinoJson.h"
#include "core/SsvcCommandsQueue.h"
#include "core/SsvcConnector.h"
#include "core/SsvcSettings/SsvcSettings.h"
#include <Arduino.h>

#include "core/StatefulServices/OpenConnectSettingsService/ssvcMqttSettings.h"
#include "commons/JsonSpiRamAllocator.h"
#include "core/rectification/RectificationTypes.h"
#include "core/rectification/RectificationParseUtils.h"

#define TEMP_GRAPH_ARRAY_SIZE 720
#define PERIOD_GRAPH_SEC 20

extern portMUX_TYPE ssvcMux;

// Сокет объявлен, а не включён: EventSocket.h тянет ESPAsyncWebServer и нужен
// только в .cpp, а этот заголовок используется и там, где сокета нет вовсе.
class EventSocket;

class RectificationProcess
{
public:

  using ProcessState = RectificationTypes::ProcessState;
  using RectificationEvent = RectificationTypes::Event;
  using RectificationStage = RectificationTypes::Stage;

  struct Common
  {
    float mmhg;
    float tp1;
    float tp2;
    bool relay;
    bool signal;
    bool cfg_chgd;
    int tts;
  };

  /**
   * Состояние датчика давления в кубе.
   *
   * Живёт отдельно от `Metrics`, потому что `update()` очищает `metric = {}` на
   * каждом кадре SSVC: поля, которые пишет задача давления, там бы просто
   * стирались до попадания в `/rest/telemetry`.
   *
   * Пишет `pressureSenderTask`, читает `writeTelemetryTo` из задачи телеметрии —
   * обе стороны под `_pressureMux` (короткая критическая секция, без вложенных
   * мьютексов, поэтому взаимная блокировка невозможна).
   */
  struct PressureState
  {
    /** Избыточное давление в кубе, мм рт. ст.: давление в кубе − атмосферное (SSVC + поправка). */
    float gaugeMmhg = 0.0f;
    /** true, если избыточное давление измерено: есть валидный датчик давления в зоне куба. */
    bool valid = false;
    /** Последнее значение, поставленное в очередь как `tank_mmhg_act`. */
    float tankMmhgAct = 0.0f;
    bool tankMmhgActSent = false;
  };

  struct Metrics
  {
    std::string type;
    float tp1_target;
    float tp2_target;
    std::string countdown;
    Common common;
    std::string release;
    std::string time;
    float open;
    unsigned int period;
    float tank_mmhg;
    float tp1_sap;
    float tp2_sap;
    float hysteresis;
    unsigned int v1;
    unsigned int v2;
    unsigned int v3;
    float alc;
    bool stop;
    unsigned char stops;
    unsigned int preempt_cnt;
    RectificationEvent event;
  };

  //
  // Удаляем конструкторы копирования и присваивания
  RectificationProcess(const RectificationProcess&) = delete;
  RectificationProcess& operator=(const RectificationProcess&) = delete;

  static RectificationProcess& rectController() {
    static RectificationProcess instance;
    return instance;
  }


  void begin(SsvcConnector& connector, SsvcSettings& settings,
                 SsvcMqttSettingsService& ssvcMqttSettingsService);

  /**
   * @brief Куда отправлять событие `stage` (канал /ws/events).
   *
   * nullptr — штатное состояние (юнит-тест, сборка без веб-сокета): событие
   * просто не отправляется, разбор UART и REST продолжают работать как раньше.
   * Регистрация имени события делается в begin(): сокет к этому моменту уже
   * запущен (ESP32SvelteKit::begin() стартует _socket раньше сервисов), а
   * SsvcOpenConnect::begin() вызывает сеттер до begin().
   */
  void setEventSocket(EventSocket* socket);


  void writeTelemetryTo(JsonVariant telemetry);
  bool getStatus(JsonVariant status);

  static std::string translateRectificationStage(const std::string& stageStr);

  /** Copy of the live rectification state, safe to read from other tasks. */
  struct Snapshot {
    Metrics metric;
    ProcessState state = ProcessState::IDLE;
    char startTime[25]{};
    char endTime[25]{};
    std::map<RectificationStage, int> flowVolumeValves;
  };

  /**
   * Takes the shared `mutex` (as getStatus() does) and copies the live std::string /
   * std::map state into `out`, so callers from another task (e.g. the VK messenger
   * worker) never read containers while the RectTelemetry task is mutating them.
   * On mutex timeout `out` is left untouched and false is returned.
   */
  bool getSnapshot(Snapshot& out);

  std::string errorSet;

private:
  // Приватный конструктор
  RectificationProcess();

  /**
   * Последнее избыточное давление, поставленное в очередь как `tank_mmhg_act`.
   *
   * Нужно, чтобы не повторять одну и ту же команду каждые 5 с и чтобы не
   * отправить `0` вместо заданного в профиле давления, пока датчик в кубе
   * ещё не дал валидного измерения. Пишет и читает только задача
   * pressureSenderTask.
   */
  float _lastSentTankMmhgAct = 0.0f;
  bool _lastSentTankMmhgActSet = false;
  /** id последней команды `tank_mmhg_act` в журнале очереди (0 — не отслеживаем). */
  uint32_t _lastTankMmhgActCommandId = 0;

  /** Снимок состояния давления: см. PressureState о том, почему не в `metric`. */
  PressureState _pressure;
  portMUX_TYPE _pressureMux = portMUX_INITIALIZER_UNLOCKED;

  /** Публикует состояние давления для телеметрии (короткая критическая секция). */
  void setPressureState(const float gaugeMmhg, const bool valid,
                        const float tankMmhgAct = 0.0f, const bool tankMmhgActSent = false);

  /** Сбрасывает состояние давления при старте нового процесса. */
  void resetPressureState();

  /** Снимает признак «отправлено» в телеметрии (команда не дошла до SSVC). */
  void clearPressureSent();

  static void update(void* pvParameters);
  [[noreturn]] static void pressureSenderTask(void* pvParameters);

  int pid;
  boolean pidChecked = false; // флаг проверки PID

  RectificationStage currentStage; // Предыдущий этап
  RectificationStage previousStage; // текущий этап
  //    Хранение результатов отбора клапанами на каждом их этапов
  std::map<RectificationStage, int> flowVolumeValves;

  // Хранение результатов прохождения этапов ректификации
  std::map<RectificationStage, ProcessState> rectificationStageStates;

  ProcessState currentProcessStatus;

  char startTime[25]{};
  char endTime[25]{};

  Metrics metric;

  SsvcConnector* _ssvcConnector;
  SsvcSettings* _ssvcSettings;
  SsvcMqttSettingsService* _ssvcMqttSettingsService;
  static RectificationProcess* _rectificationProcess;
  JsonSpiRamAllocator _spiRamAllocator;

  static RectificationStage
  stringToRectificationStage(const std::string& stageStr);
  static RectificationEvent
  stringToRectificationEvent(std::string& eventString);
  static std::string rectificationEventToString(RectificationEvent event);
  static std::string rectificationEventToDescription(RectificationEvent event);
  static std::string stageToString(RectificationStage stage);

  static std::string stateToString(ProcessState state);

  bool eventReceived = false;

  void startEventHandler(const std::string&);

  void endEventHandler(const std::string& currentEvent);

  // --- Событие `stage` для /ws/events ---------------------------------------
  // Эмиссия привязана к смене значений, а не к таймеру: кадр уходит ровно
  // тогда, когда stage/status/event/pid отличаются от отправленных в прошлый
  // раз. Сравниваем enum'ы и pid, а не строки: так нет ни динамических буферов,
  // живущих дольше кадра, ни лишних аллокаций на каждом кадре UART.
  void emitStageIfChanged();
  // Формирует и отправляет кадр из текущих полей. Вызывающий держит `mutex`.
  void publishStageState(const char* originId, bool onlyToSameOrigin);

  EventSocket* _eventSocket = nullptr;

  RectificationStage _lastEmittedStage = RectificationStage::EMPTY;
  ProcessState _lastEmittedStatus = ProcessState::IDLE;
  RectificationEvent _lastEmittedEvent = RectificationEvent::EMPTY;
  int _lastEmittedPid = 0;
  // false до begin(): базовое состояние (EMPTY/IDLE) считается уже известным
  // клиентам (его отдаёт догоняющая отправка при подписке), поэтому первый
  // разобранный кадр не порождает «переход из ничего».
  bool _stageBaselineReady = false;

  bool isHeatingOn() const;

  bool isOverclockingOn() const;

  void recalculateFlowVolume(int v1, int v2, int v3);

  bool calculateVolumeSpeed(int valveOpen, int& volumeSpeed) const;

  static bool isNonEmptyString(const char* str);

  static constexpr auto TAG = "RectificationProcess";
};

#endif // RECTIFICATION_PROCESS_H
