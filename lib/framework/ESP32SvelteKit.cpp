/**
 *   ESP32 SvelteKit
 *
 *   A simple, secure and extensible framework for IoT projects for ESP32 platforms
 *   with responsive Sveltekit front-end built with TailwindCSS and DaisyUI.
 *   https://github.com/theelims/ESP32-sveltekit
 *
 *   Copyright (C) 2018 - 2023 rjwats
 *   Copyright (C) 2025 theelims
 *
 *   All Rights Reserved. This software may be modified and distributed under
 *   the terms of the LGPL v3 license. See the LICENSE file for details.
 **/

#include <ESP32SvelteKit.h>

#include <cstring>

ESP32SvelteKit::ESP32SvelteKit(AsyncWebServer *server) : _server(server),
                                                         _featureService(server, &_socket),
                                                                                          _securitySettingsService(server, &ESPFS),
                                                                                          _wifiSettingsService(server, &ESPFS, &_securitySettingsService, &_socket),
                                                                                          _wifiScanner(server, &_securitySettingsService),
                                                                                          _wifiStatus(server, &_securitySettingsService),
                                                                                          _apSettingsService(server, &ESPFS, &_securitySettingsService),
                                                                                          _apStatus(server, &_securitySettingsService, &_apSettingsService),
#if FT_ENABLED(FT_ETHERNET)
                                                                                          _ethernetSettingsService(server, &ESPFS, &_securitySettingsService, &_socket),
                                                                                          _ethernetStatus(server, &_securitySettingsService),
#endif
// /ws/events отдаёт те же данные, что admin-only REST: telemetry (GET /rest/telemetry),
// stage и alarm. Фильтр IS_AUTHENTICATED пускал туда гостя и обходил границу прав,
// поэтому канал закрыт администратором: гость получает 401 на рукопожатии, как и на REST.
                                                                                          _socket(server, &_securitySettingsService, AuthenticationPredicates::IS_ADMIN),
                                                                                          _notificationService(&_socket),
#if FT_ENABLED(FT_NTP)
                                                                                          _ntpSettingsService(server, &ESPFS, &_securitySettingsService),
                                                                                          _ntpStatus(server, &_securitySettingsService),
#endif
#if FT_ENABLED(FT_UPLOAD_FIRMWARE)
                                                                                          _uploadFirmwareService(server, &_securitySettingsService, &_socket),
#endif
#if FT_ENABLED(FT_DOWNLOAD_FIRMWARE)
                                                                                          _downloadFirmwareService(server, &_securitySettingsService, &_socket),
#endif
#if FT_ENABLED(FT_MQTT)
                                                                                          _mqttSettingsService(server, &ESPFS, &_securitySettingsService),
                                                                                          _mqttStatus(server, &_mqttSettingsService, &_securitySettingsService),
#endif
#if FT_ENABLED(FT_SECURITY)
                                                                                          _authenticationService(server, &_securitySettingsService),
#endif
#if FT_ENABLED(FT_SLEEP)
                                                                                          _sleepService(server, &_securitySettingsService),
#endif
#if FT_ENABLED(FT_BATTERY)
                                                                                          _batteryService(&_socket),
#endif
#if FT_ENABLED(FT_ANALYTICS)
                                                                                          _analyticsService(&_socket),
#endif
                                                                                          _restartService(server, &_securitySettingsService),
                                                                                          _factoryResetService(server, &ESPFS, &_securitySettingsService),
#if FT_ENABLED(FT_COREDUMP)
                                                                                          _coreDump(server, &_securitySettingsService),
#endif
                                                                                          _systemStatus(server, &_securitySettingsService)
{
}

void ESP32SvelteKit::begin()
{
    ESP_LOGV(SVK_TAG, "Loading settings from files system");
    ESPFS.begin(true);

#if FT_ENABLED(FT_ETHERNET)
    _ethernetSettingsService.initEthernet();
#endif

    _wifiSettingsService.initWiFi();

#ifdef EMBED_WWW
    // Serve static resources from PROGMEM.
    //
    // Имена ассетов фиксированные (bundle.js, bundle.css) — хеши убраны
    // vite-plugin-littlefs из-за лимита LittleFS. Поэтому длительный immutable
    // кеш после OTA оставлял в браузере старый интерфейс (без новых вкладок и
    // режима «Только чтение») до ручного сброса кеша. Для HTML и JS/CSS
    // требуется перепроверка: `no-cache`.
    ESP_LOGV(SVK_TAG, "Registering routes from PROGMEM static resources");
    WWWData::registerRoutes(
        [&](const String &uri, const String &contentType, const uint8_t *content, size_t len)
        {
            _server->on(uri.c_str(), HTTP_GET, [contentType, content, len](AsyncWebServerRequest *request)
                        {
                AsyncWebServerResponse *response = request->beginResponse(200, contentType, content, len);
                response->addHeader("Content-Encoding", "gzip");
                // Имена без хеша: всегда перепроверяем, иначе после OTA браузер
                // продолжит исполнять старый bundle.js из кеша.
                response->addHeader("Cache-Control", "no-cache");
                request->send(response); });

            if (uri.equals("/index.html"))
            {
                _server->onNotFound([content, len](AsyncWebServerRequest *request)
                                    {
                    if (request->method() == HTTP_GET) {
                        AsyncWebServerResponse *response = request->beginResponse(200, "text/html", content, len);
                        response->addHeader("Content-Encoding", "gzip");
                        response->addHeader("Cache-Control", "no-cache");
                        request->send(response);
                    } else {
                        request->send(404);
                    } });
            }
        });
#else
    // Serve static resources from /www/
    ESP_LOGV(SVK_TAG, "Registering routes from FS /www/ static resources");
    _server->serveStatic("/_app/", ESPFS, "/www/_app/");
    _server->serveStatic("/favicon.png", ESPFS, "/www/favicon.png");
    _server->onNotFound([](AsyncWebServerRequest *request)
                        {
        if (request->method() == HTTP_GET) {
            request->send(ESPFS, "/www/index.html", "text/html");
        } else {
            request->send(404);
        } });
#endif

    // Serve static resources from /config/ if set by platformio.ini
#if SERVE_CONFIG_FILES
    _server->serveStatic("/config/", ESPFS, "/config/");
#endif

#if defined(ENABLE_CORS)
    // CORS — осознанный opt-in (сборки с суффиксом -cors). Набор заголовков полный:
    // без Allow-Methods браузер отклоняет preflight, даже если Allow-Headers есть.
    ESP_LOGV(SVK_TAG, "Enabling CORS headers");
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    DefaultHeaders::Instance().addHeader("Access-Control-Allow-Headers", "Accept, Content-Type, Authorization");
    // Fetch-спека запрещает сочетать Allow-Origin "*" с Allow-Credentials: true —
    // браузер отклоняет такой ответ целиком. Прошивка ходит с Bearer-токеном в
    // заголовке, cookies не нужны, поэтому при "*" credentials не отдаются. Если
    // клиенту нужны cookies/HTTP-auth, задайте конкретный origin:
    // -D CORS_ORIGIN=\"https://host\" — только тогда включается Allow-Credentials.
    if (strcmp(CORS_ORIGIN, "*") != 0) {
        DefaultHeaders::Instance().addHeader("Access-Control-Allow-Credentials", "true");
    } else {
        ESP_LOGW(SVK_TAG, "CORS_ORIGIN=\"*\": Allow-Credentials отключён (несовместимо со спецификацией)");
    }

    // Preflight для прикладных маршрутов /rest/*: они регистрируются напрямую через
    // _server.on(...) в HandlerRegistrator и собственного OPTIONS-обработчика не
    // имеют, поэтому раньше preflight уходил в catch-all 404 (WebHandlers.cpp).
    // Матчер с завершающей "*" — это префиксное совпадение (AsyncURIMatcher
    // Type::Prefix), а фильтр по методу гарантирует, что GET/POST/PUT/DELETE и
    // остальные маршруты не затрагиваются. Регистрация идёт до _server->begin(),
    // то есть preflight попадает сюда раньше любых прикладных обработчиков и 404.
    // Ответ 204 принципиально без аутентификации: браузерный preflight не несёт
    // Authorization (иначе он не смог бы пройти в принципе).
    _server->on("/rest/*", HTTP_OPTIONS, [](AsyncWebServerRequest *request)
                { request->send(204); });
#endif

    ESP_LOGV(SVK_TAG, "Starting MDNS");
    MDNS.begin(_wifiSettingsService.getHostname().c_str());
    MDNS.setInstanceName(_appName);
    MDNS.addService("http", "tcp", 80);
    MDNS.addService("ws", "tcp", 80);
    MDNS.addServiceTxt("http", "tcp", "Firmware Version", APP_VERSION);

#ifdef SERIAL_INFO
    Serial.printf("Running Firmware Version: %s\n", APP_VERSION);
#endif

    // Start the services
    _apStatus.begin();
    _socket.begin();
    _notificationService.begin();
    _apSettingsService.begin();
    _factoryResetService.begin();
    _featureService.begin();
    _restartService.begin();
    _systemStatus.begin();
    _wifiSettingsService.begin();
    _wifiScanner.begin();
    _wifiStatus.begin();
#if FT_ENABLED(FT_ETHERNET)
    _ethernetSettingsService.begin();
    _ethernetStatus.begin();
#endif


#if FT_ENABLED(FT_COREDUMP)
    _coreDump.begin();
#endif

#if FT_ENABLED(FT_UPLOAD_FIRMWARE)
    _uploadFirmwareService.begin();
#endif

#if FT_ENABLED(FT_DOWNLOAD_FIRMWARE)
    _downloadFirmwareService.begin();
#endif

#if FT_ENABLED(FT_NTP)
    _ntpSettingsService.begin();
    _ntpStatus.begin();
#endif

#if FT_ENABLED(FT_MQTT)
    _mqttSettingsService.begin();
    _mqttStatus.begin();
#endif

#if FT_ENABLED(FT_SECURITY)
    _authenticationService.begin();
    _securitySettingsService.begin();
#endif

#if FT_ENABLED(FT_SLEEP)
    _sleepService.begin();
    _sleepService.attachOnSleepCallback([&]()
                                        {   ESP_LOGI(SVK_TAG, "Attempting to stop server");
                                            _server->end();
                                            vTaskDelete(_loopTaskHandle);
                                            ESP_LOGI(SVK_TAG, "Server stopped"); });
#if FT_ENABLED(FT_MQTT)
    _sleepService.attachOnSleepCallback([&]()
                                        { _mqttSettingsService.disconnect(); });
#endif
#endif

#if FT_ENABLED(FT_BATTERY)
    _batteryService.begin();
#endif

#if FT_ENABLED(FT_ANALYTICS)
    _analyticsService.begin();
#endif

    _server->begin();

    // Start the loop task
    ESP_LOGV(SVK_TAG, "Starting loop task");
    xTaskCreatePinnedToCore(
        this->_loopImpl,            // Function that should be called
        "ESP32 SvelteKit Loop",     // Name of the task (for debugging)
        4096,                       // Stack size (bytes)
        this,                       // Pass reference to this class instance
        (tskIDLE_PRIORITY + 2),     // task priority
        &_loopTaskHandle,           // Task handle
        ESP32SVELTEKIT_RUNNING_CORE // Pin to application core
    );
}

void ESP32SvelteKit::_loop()
{
    TickType_t xLastWakeTime = xTaskGetTickCount();

    bool wifi = false;
    bool ap = false;
    bool event = false;
    bool mqtt = false;
#if FT_ENABLED(FT_ETHERNET)
    bool eth = false;
#endif
    bool wifi_eth_combined = false;

    while (1)
    {
        wifi_eth_combined = false;
        _wifiSettingsService.loop(); // 30 seconds
        _apSettingsService.loop();   // 10 seconds
#if FT_ENABLED(FT_MQTT)
        _mqttSettingsService.loop(); // 5 seconds
#endif
#if FT_ENABLED(FT_ANALYTICS)
        _analyticsService.loop();
#endif
#if FT_ENABLED(FT_ETHERNET)
        _ethernetSettingsService.loop();
        eth = _ethernetStatus.isConnected();
        if (eth) { wifi_eth_combined = true; }
#endif

        // Query the connectivity status
        wifi = _wifiStatus.isConnected();
        if (wifi) { wifi_eth_combined = true; }
        ap = _apStatus.isActive();
        event = _socket.getConnectedClients() > 0;
#if FT_ENABLED(FT_MQTT)
        mqtt = _mqttStatus.isConnected();
#endif
        if (wifi_eth_combined && mqtt)
        {
            _connectionStatus = ConnectionStatus::STA_MQTT;
        }
        else if (wifi_eth_combined)
        {
            _connectionStatus = event ? ConnectionStatus::STA_CONNECTED : ConnectionStatus::STA;
        }
        else if (ap)
        {
            _connectionStatus = event ? ConnectionStatus::AP_CONNECTED : ConnectionStatus::AP;
        }
        else
        {
            _connectionStatus = ConnectionStatus::OFFLINE;
        }

        // iterate over all loop functions
        for (auto &function : _loopFunctions)
        {
            function();
        }

#ifdef TELEPLOT_TASKS
        static int lastTime = 0;
        if (millis() - lastTime > 1000)
        {
            lastTime = millis();
            Serial.printf(">ESP32SveltekitTask:%i:%i\n", millis(), uxTaskGetStackHighWaterMark(NULL));
        }
#endif
        vTaskDelayUntil(&xLastWakeTime, ESP32SVELTEKIT_LOOP_INTERVAL / portTICK_PERIOD_MS);
    }
}
