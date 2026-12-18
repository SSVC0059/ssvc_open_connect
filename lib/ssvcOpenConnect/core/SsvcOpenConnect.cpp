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

#include "SsvcOpenConnect.h"

#include "components/rtc/Ds3231RtcCoordinator.h"
#include "components/sensors/OneWireThermalSubsystem/OneWireThermalSubsystem.h"
#include "components/subsystem/AtmosphericSubsystem.h"
#include "components/subsystem/Lcd1602Subsystem.h"
#include "components/subsystem/Xkc25Subsystem.h"
#include "core/StatefulServices/OpenConnectHardwareSettingsService/OpenConnectHardwareConfig.h"
#include "core/StatefulServices/OpenConnectHardwareSettingsService/OpenConnectHardwareSettingsService.h"
#include "core/StatefulServices/OpenConnectGeneralSettingsService/OpenConnectGeneralSettingsService.h"
#include "core/ReadOnlyMode/ReadOnlyMode.h"
#include "core/RelayRuleEngine/RelayRuleEngine.h"
#include "core/RelayPortCoordinator/RelayPortCoordinator.h"
#include "core/UserRelayProfileBridge/UserRelayProfileBridge.h"
#include "core/SsvcConnector.h"
#include "core/TlsHeap/TlsHeapAllocator.h"
#include "external/telegramm/TelegramBotClient.h"

#include <atomic>

#ifndef FT_DEBUG_LOG
#define FT_DEBUG_LOG 0
#endif

namespace {
/// Приветствие уже отправлено в текущем сеансе связи. Раньше обработчик BIT11
/// вызывал sendHello() на каждый успешный VERSION: пять STATUS на ответ, и
/// серия ручных запросов версии (или повторы VERSION) раздувала очередь
/// десятками команд, ничего не сообщая пользователю. Признак снимается
/// восстановлением UART (resetHelloSession): после перезапуска SSVC
/// приветствие снова уместно.
std::atomic<bool> helloSent{false};
/// Активный профиль SSVC уже обработан в этой загрузке (применён или пропущен).
std::atomic<bool> bootProfileHandled{false};
/// Задача отложенного применения профиля сейчас выполняется.
std::atomic<bool> bootProfileTaskRunning{false};

void startBootProfileTask();

/**
 * Применение активного профиля SSVC после получения VERSION и первого
 * GET_SETTINGS.
 *
 * Раньше профиль применялся до чтения версии API и настроек контроллера:
 * сравнение шло с нулевым снимком, а очередь отбрасывала поля новее
 * минимальной версии API (formula=2, predec) как «неизвестные». В результате
 * после перезагрузки контроллер получал смесь профиля и старых значений.
 * Теперь профиль применяет эта задача (стек 8 КБ): обработчики GET_SETTINGS
 * и VERSION только обновляют снимок в CmdProcessor (4 КБ стека), а задача
 * раз в 100 мс проверяет готовность данных и применяет профиль. Так разбор
 * JSON профиля и отправка SET не выполняются на стеке CmdProcessor.
 */
void bootSsvcProfileApplyTask(void*) {
    constexpr uint32_t kMaxWaitMs = 120000;
    const uint32_t startMs = millis();
    while (millis() - startMs < kMaxWaitMs) {
        if (SsvcOpenConnect::maybeApplyBootSsvcProfile()) {
            bootProfileTaskRunning.store(false);
            vTaskDelete(nullptr);
            return;
        }
        vTaskDelay(pdMS_TO_TICKS(100));
    }
    if (!SsvcOpenConnect::maybeApplyBootSsvcProfile()) {
        ESP_LOGW("SsvcOpenConnect",
                 "bootProfileApply: VERSION/GET_SETTINGS не получены за %u с — профиль SSVC не применён; "
                 "поздний ответ перезапустит применение",
                 static_cast<unsigned>(kMaxWaitMs / 1000));
    }
    bootProfileTaskRunning.store(false);
    vTaskDelete(nullptr);
}

void startBootProfileTask() {
    if (bootProfileHandled.load()) {
        return;
    }
    bool expected = false;
    if (!bootProfileTaskRunning.compare_exchange_strong(expected, true)) {
        return;
    }
    if (xTaskCreate(bootSsvcProfileApplyTask, "bootProfileApply", 8192, nullptr,
                    tskIDLE_PRIORITY + 1, nullptr) != pdPASS) {
        bootProfileTaskRunning.store(false);
        ESP_LOGE("SsvcOpenConnect", "begin: не удалось создать задачу bootProfileApply");
    }
}
} // namespace


SsvcOpenConnect& SsvcOpenConnect::getInstance() {
    static SsvcOpenConnect instance;
    return instance;
}

void SsvcOpenConnect::begin(AsyncWebServer& server,
                            ESP32SvelteKit& esp32sveltekit,
                            EventSocket* socket,
                            SecurityManager* securityManager)
{
    ESP_LOGI(TAG, "begin: starting SSVC OpenConnect");

    // До первого TLS-соединения (Telegram, VK, OTA): крупные блоки mbedTLS
    // уходят в PSRAM, чтобы включение мессенджера не отбирало всю internal RAM.
    tls_heap::installPsramAllocator();

    // Отсутствие PSRAM должно быть видно пользователю не только в журнале:
    // без неё TLS-буферы остаются в internal RAM, и включение Telegram может
    // упереться в нехватку памяти. Обработчик регистрируется до запуска
    // подсистем, потому что проверка выполняется при их включении.
    // Указатель статический: тип обработчика — обычная функция без захвата.
    static ESP32SvelteKit* sSvelteKitForReports = nullptr;
    sSvelteKitForReports = &esp32sveltekit;
    tls_heap::setReporter([](const char* title, const char* detail) {
        if (sSvelteKitForReports == nullptr) {
            return;
        }
        if (NotificationService* notifications = sSvelteKitForReports->getNotificationService()) {
            notifications->pushNotification(String(title) + ": " + detail, PUSHERROR);
        }
    });

    ESP_LOGD(TAG, "begin: enter (server=%p svelte=%p socket=%p)",
             static_cast<void*>(&server), static_cast<void*>(&esp32sveltekit),
             static_cast<void*>(socket));

    _server = &server;
    _esp32sveltekit = &esp32sveltekit;
    _socket = socket;
    _securityManager = securityManager;
    _mqttClient = _esp32sveltekit->getMqttClient();

    // Режим «Только чтение» должен быть прочитан до первого SET: очередь
    // команд и применение активного профиля при старте проверяют этот флаг.
    ESP_LOGD(TAG, "begin: OpenConnectGeneralSettingsService");
    OpenConnectGeneralSettingsService::instance().begin(_esp32sveltekit->getFS());

    // Канал /ws/events для push-событий. Сокет уже запущен внутри
    // ESP32SvelteKit::begin() (там _socket.begin() идёт раньше сервисов),
    // поэтому компоненты могут регистрировать имена в своих begin()/
    // initialize() ниже. nullptr допустим: события тогда просто не эмитятся,
    // REST и опрос датчиков ведут себя как раньше.
    rProcess.setEventSocket(_socket);
    AlarmMonitor::getInstance().setEventSocket(_socket);

    // Явная инициализация UART-тракта и очереди команд: раньше драйвер поднимался
    // из конструктора Connector, то есть до готовности зависимостей. Теперь
    // неудачная инициализация видна как Failed, а команды не идут через
    // частично созданный singleton.
    if (!_ssvcConnector.begin()) {
        ESP_LOGE(TAG, "begin: UART-тракт не готов (Failed)");
    }
    if (!SsvcCommandsQueue::getQueue().begin()) {
        ESP_LOGE(TAG, "begin: очередь команд не готова (Failed)");
    }

    ESP_LOGD(TAG, "begin: StatusLed");
    _statusLed = std::make_unique<StatusLed>(&esp32sveltekit);
    _statusLed->begin(NEO_GRB);

    _profileService = ProfileService::getInstance();

    // Инициализируем сервисы, которые являются наблюдателями, и подписываем их на ProfileService
    ESP_LOGD(TAG, "begin: MQTT/Telegram/Alarm/Sensor services construct");
    _ssvcMqttSettingsService = new SsvcMqttSettingsService(_server, _esp32sveltekit);
    _telegramSettingsService = new TelegramSettingsService(_server, _esp32sveltekit);
    TelegramSettingsService::setInstance(_telegramSettingsService);
#if FT_ENABLED(FT_VK_BOT)
    _vkSettingsService = new VkSettingsService(_server, _esp32sveltekit);
    VkSettingsService::setInstance(_vkSettingsService);
#endif
    _alarmThresholdService = new AlarmThresholdService(_server, _esp32sveltekit);
    _sensorDataService = new SensorDataService(_server, _esp32sveltekit);
    SensorDataService::setInstance(_sensorDataService);
    _sensorConfigService = new SensorConfigService(_server, _esp32sveltekit);

    // Подписываем наблюдателей до вызова _profileService->begin()
    _profileService->subscribe(&_ssvcSettings);
    _profileService->subscribe(_telegramSettingsService);
#if FT_ENABLED(FT_VK_BOT)
    _profileService->subscribe(_vkSettingsService);
#endif
    _profileService->subscribe(&UserRelayProfileBridge::instance());
    // Если _ssvcMqttSettingsService и _alarmThresholdService также являются IProfileObserver,
    // их тоже нужно подписать здесь.
    // _profileService->subscribe(_ssvcMqttSettingsService); // Раскомментировать, если это наблюдатель
    _profileService->subscribe(_alarmThresholdService);

    // Теперь вызываем begin() для ProfileService
    ESP_LOGD(TAG, "begin: ProfileService::begin");
    _profileService->begin(_esp32sveltekit->getFS());

    ESP_LOGD(TAG, "begin: OpenConnectHardwareSettingsService");
    OpenConnectHardwareSettingsService::instance().begin(_esp32sveltekit->getFS());

#if !PINOUT_USE_GPIO
    OpenConnectHardwareSettingsService::instance().read([&](OpenConnectHardwareConfig& cfg) {
        RelayPortCoordinator::getInstance().configure(cfg.relayPcf8574Addresses);
    });
#endif

    // Теперь вызываем begin() для остальных сервисов
    ESP_LOGD(TAG, "begin: Telegram/Alarm/SensorData/SensorConfig begin");
    _telegramSettingsService->begin();
#if FT_ENABLED(FT_VK_BOT)
    _vkSettingsService->begin();
#endif
    _alarmThresholdService->begin();
    _sensorDataService->begin();
    _sensorConfigService->begin();

    // Статусное сообщение Telegram показывает пороги датчиков, поэтому клиенту
    // нужен доступ к их сервису. Указатель ставится после begin(): к этому
    // моменту пороги уже прочитаны из /config/alarms.json.
    TelegramBotClient::bot().setAlarmThresholdService(_alarmThresholdService);

    ESP_LOGD(TAG, "begin: AlarmMonitor::initialize");
    AlarmMonitor::getInstance().initialize(_alarmThresholdService);

    RelayRuleEngine::getInstance().begin();
    // Настройки SSVC из профиля отложены до ответа VERSION/GET_SETTINGS:
    // остальные наблюдатели (мессенджеры, пороги, реле) применяются сразу.
    if (!_profileService->applyActiveProfileObservers("ssvcSettings")) {
        ESP_LOGW(TAG, "applyActiveProfileObservers: skipped or failed (no active profile)");
    }

#if !PINOUT_USE_GPIO
    _esp32sveltekit->getFeatureService()->addFeature(String("openConnectUserRelays"), true);
#endif

    // Вкладка «Диагностика» в UI показывается только если прошивка собрана с логом.
    _esp32sveltekit->getFeatureService()->addFeature(String("diagnostics"),
                                                     FT_ENABLED(FT_DEBUG_LOG));

    ESP_LOGD(TAG, "begin: SensorCoordinator + OneWire (pin=%u)",
             static_cast<unsigned>(OneWireThermalSubsystem::ONEWIRE_PIN));
    SensorCoordinator::getInstance().registerPollingSubsystem(
        &OneWireThermalSubsystem::getInstance()
    );

    ESP_LOGD(TAG, "begin: SensorCoordinator::startPolling");
    SensorCoordinator::getInstance().startPolling(SENSOR_POLL_INTERVAL_MS);

    _sensorConfigService->addUpdateHandler([&](const String& originId) {
        _sensorDataService->triggerZoneDataRecalculation();
        AlarmMonitor::getInstance().checkAllSensors();
    });

    SensorCoordinator::getInstance().onFirstScanComplete([]() {
        ESP_LOGI("SsvcOpenConnect", "First sensor scan complete. Running initial alarm check.");
        AlarmMonitor::getInstance().checkAllSensors();
    });

    ESP_LOGD(TAG, "begin: Notification + hardware-fault log subscribers");
    _notificationSubscriber = new NotificationSubscriber(_esp32sveltekit);
    _hardwareFaultLogSubscriber = new HardwareFaultLogSubscriber();

    ESP_LOGD(TAG, "begin: RectificationProcess::begin");
    rProcess.begin(
      _ssvcConnector, _ssvcSettings, *_ssvcMqttSettingsService);

    ESP_LOGD(TAG, "begin: TelemetryService");
    _telemetryService = new TelemetryService(_server, _esp32sveltekit, rProcess);
    _telemetryService->begin();

    ESP_LOGD(TAG, "begin: HttpRequestHandler");
    httpRequestHandler = std::make_unique<HttpRequestHandler>(*_server, _securityManager, _profileService, _esp32sveltekit->getFS());
    httpRequestHandler->begin();

    ESP_LOGD(TAG, "begin: delay 2s then SSVC getSettings/version");
    vTaskDelay(pdMS_TO_TICKS(2000));
    const SsvcCommandsQueue* queue = &SsvcCommandsQueue::getQueue();
    queue->getSettings();
    queue->version();
    // Активный профиль SSVC применяем после ответов на эти команды в
    // отдельной задаче (8 КБ стека): обработчики BIT10/BIT11 только
    // обновляют снимок настроек.
    startBootProfileTask();

    ESP_LOGD(TAG, "begin: MqttBridge + MqttCommandHandler");
    MqttBridge::getInstance(_esp32sveltekit->getMqttSettingsService());

    const auto commandHandler = new MqttCommandHandler();
    commandHandler->begin();

    ESP_LOGD(TAG, "begin: subsystemManager() (blocks until WiFi)");
    this->subsystemManager();

    ESP_LOGI(TAG, "begin: done");
}

void SsvcOpenConnect::notifySsvcDataReady() {
    if (bootProfileHandled.load()) {
        return;
    }
    SsvcSettings& settings = SsvcSettings::init();
    if (settings.getSsvcApiVersionCode() == 0 || !settings.hasLoadedSettings()) {
        return;
    }
    startBootProfileTask();
}

bool SsvcOpenConnect::maybeApplyBootSsvcProfile() {
    SsvcSettings& settings = SsvcSettings::init();
    if (settings.getSsvcApiVersionCode() == 0 || !settings.hasLoadedSettings()) {
        return false;
    }
    if (bootProfileHandled.load()) {
        return true;
    }

    // Режим «Только чтение» проверяем до отметки «обработано»: если профиль
    // должен быть пропущен, это осознанное решение, повторять его не нужно.
    if (ReadOnlyMode::isEnabled()) {
        if (!bootProfileHandled.exchange(true)) {
            ESP_LOGI(TAG, "bootProfileApply: режим только чтения — профиль SSVC не применён");
        }
        return true;
    }

    if (bootProfileHandled.exchange(true)) {
        return true;
    }

    if (!ProfileService::getInstance()->applyActiveProfileObserver("ssvcSettings")) {
        // Профиль не прочитан или наблюдатель отказал — снимаем отметку, чтобы
        // фоновая задача повторила попытку до истечения окна ожидания.
        bootProfileHandled.store(false);
        ESP_LOGW(TAG, "bootProfileApply: не удалось применить активный профиль SSVC");
        return false;
    }

    if (ReadOnlyMode::isEnabled()) {
        ESP_LOGW(TAG, "bootProfileApply: режим только чтения включился во время применения — профиль SSVC не отправлен");
    } else {
        // Настройки SSVC активного профиля дошли до контроллера — снимаем
        // признак «не применён», если профиль был сохранён в режиме чтения.
        ProfileService::getInstance()->markActiveProfileApplied();
        ESP_LOGI(TAG, "bootProfileApply: активный профиль SSVC применён после VERSION/GET_SETTINGS");
    }
    return true;
}

void SsvcOpenConnect::sendHello() {
    // exchange, а не чтение с последующей записью: одновременно приветствие
    // отправляет только один обработчик, остальные ответы VERSION пропускаются.
    if (helloSent.exchange(true)) {
        return;
    }
    SsvcCommandsQueue& queue = SsvcCommandsQueue::getQueue();
    // Очередь переполнена или тракт не готов — приветствие не ушло. Признак
    // возвращается, чтобы следующий ответ VERSION попробовал снова: иначе
    // одно неудачное приветствие терялось бы до обрыва связи.
    if (!queue.status("Привет!")) {
        ESP_LOGW(TAG, "sendHello: приветствие не поставлено в очередь");
        helloSent.store(false);
        return;
    }
    const std::string version = SsvcSettings::init().getSsvcVersion();
    queue.status(std::string("SSVC: ") + version);
    const std::string versionApi = SsvcSettings::init().getSsvcApiVersion();
    queue.status((String("API: ") + versionApi.c_str()).c_str());
    queue.status("OpenConnect");
    const std::string versionOC = APP_VERSION;
    queue.status("v:  " + versionOC);
}

void SsvcOpenConnect::resetHelloSession() {
    helloSent.store(false);
}

void SsvcOpenConnect::subsystemManager()
{
    ESP_LOGI(TAG, "[SUBSYSTEM_MANAGER] Initializing subsystem manager");

    auto& subsystemManager = SubsystemManager::instance();
    ESP_LOGD(TAG, "[SUBSYSTEM_MANAGER] SubsystemManager instance obtained");

    subsystemManager.registerSubsystem<SettingsSubsystem>();
    subsystemManager.registerSubsystem<ThermalSubsystem>();
    subsystemManager.registerSingleton<I2CBusSubsystem>();

    bool pressureHardwareOn = true;
    bool lcd1602HardwareOn = false;
    bool xkc25HardwareOn = false;
    OpenConnectHardwareSettingsService::instance().read([&](OpenConnectHardwareConfig& cfg) {
        pressureHardwareOn = cfg.pressureSensorEnabled;
        lcd1602HardwareOn = cfg.lcd1602Enabled;
        for (const auto& sensor : cfg.xkc25Sensors) {
            if (sensor.enabled) {
                xkc25HardwareOn = true;
                break;
            }
        }
    });

    if (pressureHardwareOn) {
        subsystemManager.registerSubsystem<AtmosphericSubsystem>();
    }
    if (lcd1602HardwareOn) {
        subsystemManager.registerSubsystem<Lcd1602Subsystem>();
    }
    if (xkc25HardwareOn) {
        subsystemManager.registerSubsystem<Xkc25Subsystem>();
    }

    #if FT_ENABLED(FT_TELEGRAM_BOT)
        subsystemManager.registerSubsystem<TelegramBotSubsystem>();
    #endif
    #if FT_ENABLED(FT_VK_BOT)
        subsystemManager.registerSubsystem<VkBotSubsystem>();
    #endif
    ESP_LOGD(TAG, "[SUBSYSTEM_MANAGER] Subsystems registered");

    subsystemManager.setInitialState("settings", true);
    subsystemManager.setInitialState("thermal", true);
    subsystemManager.setInitialState("i2c_bus", true);
    if (pressureHardwareOn) {
        subsystemManager.setInitialState("atm_sensor", true);
    }
    if (lcd1602HardwareOn) {
        subsystemManager.setInitialState("lcd1602_display", true);
    }
    if (xkc25HardwareOn) {
        subsystemManager.setInitialState("xkc25_sensor", true);
    }

    // Messengers (telegram_bot, vk_bot): state only from NVS via UI toggle — no setInitialState.

    ESP_LOGD(TAG, "[SUBSYSTEM_MANAGER] Starting subsystem manager...");
    subsystemManager.begin();
    ESP_LOGI(TAG, "[SUBSYSTEM_MANAGER] Initialization complete");

    Ds3231RtcCoordinator::instance().bootstrapAfterI2c();

    {
        SsvcOpenConnect& app = SsvcOpenConnect::getInstance();
        if (app._pinOutSubscriber == nullptr) {
            ESP_LOGI(TAG, "[SUBSYSTEM_MANAGER] PinOutSubscriber (I2C bus ready)");
            app._pinOutSubscriber = new PinOutSubscriber();
        }
    }

    bool ipShow = false;
    while (!ipShow) {
        if (WiFi.isConnected()) {
            ipShow = true;
            SsvcCommandsQueue::getQueue().status( WiFi.localIP().toString().c_str());
        }
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}
