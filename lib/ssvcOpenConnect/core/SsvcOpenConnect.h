#ifndef SSVC_OPEN_CONNECT_SSVCOPENCONNECT_H
#define SSVC_OPEN_CONNECT_SSVCOPENCONNECT_H

#include <memory>
#include "ESP32SvelteKit.h"
#include "EventSocket.h"
#include "SecurityManager.h"
#include "core/SsvcConnector.h"
#include "core/SsvcSettings/SsvcSettings.h"
#include "core/StatefulServices/SensorConfigService/SensorConfigService.h"
#include "core/SubsystemManager/SubsystemManager.h"
#include "core/profiles/ProfileService.h"
#include "API/HttpRequestHandler.h"
#include "rectification/RectificationProcess.h"
#include "components/sensors/SensorManager/SensorManager.h"
#include "components/subsystem/ThermalSubsystem.h"
#include "components/subsystem/SettingsSubsystem.h"
#include "commons/commons.h"
#include "MqttCommandHandler/MqttCommandHandler.h"
#include "core/StatefulServices/SensorDataService/SensorDataService.h"
#include "core/StatefulServices/TelemetryService/TelemetryService.h"
#include "core/StatefulServices/TelegramSettingsService/TelegramSettingsService.h"
#if FT_ENABLED(FT_VK_BOT)
#include "core/StatefulServices/VkSettingsService/VkSettingsService.h"
#include <components/subsystem/VkBotSubsystem.h>
#endif
#include "components/Led/StatusLed.h"
#include "components/subsystem/I2CBusSubsystem.h"

#if FT_ENABLED(FT_TELEGRAM_BOT)
#include <components/subsystem/TelegramBotSubsystem.h>
#endif
#include <ESP32Ping.h>

#include "core/AlarmSubscribers/Notification//NotificationSubscriber.h"
#include "core/AlarmSubscribers/HardwareFault/HardwareFaultLogSubscriber.h"
#include "core/AlarmSubscribers/PinOut/PinOutSubscriber.h"
#include "components/sensors/SensorCoordinator/SensorCoordinator.h"
#include "external/MqttBridge/MqttBridge.h"

#define TASK_AT_COMMAND_SEND_STACK_PERIOD 60
#define SENSOR_POLL_INTERVAL_MS 10000

class SsvcOpenConnect
{
public:
  static SsvcOpenConnect& getInstance();

  static void subsystemManager();
  void begin(AsyncWebServer& server, ESP32SvelteKit& esp32sveltekit, EventSocket* socket, SecurityManager* securityManager);

  ESP32SvelteKit* getESP32SvelteKit() const { return _esp32sveltekit; }
  SensorConfigService* getSensorConfigService() const { return _sensorConfigService; }
  TelegramSettingsService* getTelegramSettingsService() const { return _telegramSettingsService; }
#if FT_ENABLED(FT_VK_BOT)
  VkSettingsService* getVkSettingsService() const { return _vkSettingsService; }
#endif

  SsvcOpenConnect(const SsvcOpenConnect&) = delete;
  void operator=(const SsvcOpenConnect&) = delete;

  /**
   * Применить активный профиль SSVC, как только получены VERSION и первый
   * GET_SETTINGS. Идемпотентно: применяется один раз за загрузку.
   * @return true, если данные готовы (профиль применён или применение
   *         осознанно пропущено из-за режима «Только чтение»).
   */
  static bool maybeApplyBootSsvcProfile();

  /**
   * Сообщить, что VERSION или GET_SETTINGS только что обновили данные SSVC.
   * Если окно ожидания стартовой задачи уже истекло, запускает её заново
   * (поздний ответ не теряет отложенное применение активного профиля).
   */
  static void notifySsvcDataReady();

  /// Приветствие SSVC: пять STATUS с версиями. Отправляется один раз за сеанс
  /// связи, повторный ответ VERSION его не дублирует.
  static void sendHello();

  /// Начать новый сеанс связи: после потери и восстановления UART приветствие
  /// снова уместно, даже если версии не изменились.
  static void resetHelloSession();

private:
  SsvcOpenConnect() = default;

  AsyncWebServer* _server = nullptr;
  ESP32SvelteKit* _esp32sveltekit = nullptr;
  EventSocket* _socket = nullptr;
  SecurityManager* _securityManager = nullptr;
  PsychicMqttClient *_mqttClient  = nullptr;

  SsvcConnector& _ssvcConnector = SsvcConnector::getConnector();
  NotificationSubscriber* _notificationSubscriber = nullptr;
  HardwareFaultLogSubscriber* _hardwareFaultLogSubscriber = nullptr;
  PinOutSubscriber* _pinOutSubscriber = nullptr;

  SensorDataService* _sensorDataService = nullptr;
  SsvcMqttSettingsService* _ssvcMqttSettingsService = nullptr;
  AlarmThresholdService* _alarmThresholdService = nullptr;
  SensorConfigService* _sensorConfigService = nullptr;
  TelemetryService* _telemetryService = nullptr;
  ProfileService* _profileService = nullptr;
  TelegramSettingsService* _telegramSettingsService = nullptr;
#if FT_ENABLED(FT_VK_BOT)
  VkSettingsService* _vkSettingsService = nullptr;
#endif

  MqttCommandHandler* _mqttCommandHandler = nullptr;
  // AlarmMonitor* _alarmMonitor = nullptr;

  SsvcSettings& _ssvcSettings = SsvcSettings::init();
  RectificationProcess& rProcess = RectificationProcess::rectController();
  SensorManager& _sensorManager = SensorManager::getInstance();

  std::unique_ptr<HttpRequestHandler> httpRequestHandler = nullptr;
  std::unique_ptr<StatusLed> _statusLed;

  static constexpr auto TAG = "SsvcOpenConnect";
};

#endif // SSVC_OPEN_CONNECT_SSVCOPENCONNECT_H
