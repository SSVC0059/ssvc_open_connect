#ifndef SSVC_OPEN_CONNECT_OPENCONNECTHANDLER_H
#define SSVC_OPEN_CONNECT_OPENCONNECTHANDLER_H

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

#include <ArduinoJson.h>
#include <ESPAsyncWebServer.h>
#include <AsyncJson.h>
#include <utility>

class OpenConnectHandler
{
    public:
        OpenConnectHandler();
        static void getInfo(AsyncWebServerRequest* request);
        static void getRelayCapabilities(AsyncWebServerRequest* request);
        static void getRelayMetadata(AsyncWebServerRequest* request);
        static void getRelayState(AsyncWebServerRequest* request);
        static void postRelayOverride(AsyncWebServerRequest* request, JsonVariant& json);
        static void getHardwareConfig(AsyncWebServerRequest* request);
        static void putHardwareConfig(AsyncWebServerRequest* request, JsonVariant& json);
        /** Общие настройки Open Connect (режим «Только чтение»). */
        static void getGeneralSettings(AsyncWebServerRequest* request);
        static void putGeneralSettings(AsyncWebServerRequest* request, JsonVariant& json);
        /** Активные аппаратные сбои (I²C, отсутствующее устройство) — для интерфейса. */
        static void getHardwareFaults(AsyncWebServerRequest* request);
        /**
         * Агрегированный снимок состояния: info + telemetry + status + sensor + faults
         * одним ответом. Только администратор — см. пояснение в .cpp.
         */
        static void getSnapshot(AsyncWebServerRequest* request);
        /**
         * Калибровка барометра SSVC по BMP581: смещение = BMP581 − SSVC.
         *
         * Оба датчика должны стоять в одной среде (воздух), давление должно быть
         * стабильным. Поправка сохраняется в конфиг оборудования.
         */
        static void postPressureCalibrate(AsyncWebServerRequest* request);
        static void getXkc25Status(AsyncWebServerRequest* request);
        static void postXkc25Calibrate(AsyncWebServerRequest* request, JsonVariant& json);
        /** Результат асинхронной проверки возврата (шаг verify_return). */
        static void getXkc25VerifyStatus(AsyncWebServerRequest* request);
};



#endif //SSVC_OPEN_CONNECT_OPENCONNECTHANDLER_H