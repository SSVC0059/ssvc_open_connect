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

#include "SensorCoordinator.h"
#include "esp_log.h"
#include "components/sensors/SensorManager/SensorManager.h"
#include "core/AlarmMonitor/AlarmMonitor.h"
#include "core/StatefulServices/SensorDataService/SensorDataService.h"

#include <algorithm>


#define SENSOR_POLL_TIMER_NAME "SensorPollTimer"

SensorCoordinator& SensorCoordinator::getInstance() {
    static SensorCoordinator instance;
    return instance;
}

void SensorCoordinator::pollTimerCallback(const TimerHandle_t xTimer) {
    const auto self = static_cast<SensorCoordinator*>(pvTimerGetTimerID(xTimer));
    if (self) {
        // Вызываем основной метод оркестратора
        self->executePollCycle();
    }
}

void SensorCoordinator::startPolling(const uint32_t periodMs) {
    if (_pollTimerHandle) {
        ESP_LOGV(TAG, "Polling timer already created. Restarting.");
        xTimerStop(_pollTimerHandle, 0);
        xTimerChangePeriod(_pollTimerHandle, pdMS_TO_TICKS(periodMs), 0);
        xTimerStart(_pollTimerHandle, 0);
        return;
    }

    const TickType_t periodTicks = pdMS_TO_TICKS(periodMs);

    // 1. Создание таймера
    _pollTimerHandle = xTimerCreate(
        SENSOR_POLL_TIMER_NAME,
        periodTicks,
        pdTRUE,
        this,
        pollTimerCallback
    );

    if (_pollTimerHandle == nullptr) {
        ESP_LOGE(TAG, "Failed to create FreeRTOS Sensor Poll Timer!");
        return;
    }
    if (xTimerStart(_pollTimerHandle, 0) != pdPASS) {
        ESP_LOGE(TAG, "Failed to start FreeRTOS Sensor Poll Timer!");
    } else {
        ESP_LOGV(TAG, "FreeRTOS Sensor Poll Timer started, interval: %lu ms", periodMs);
    }
}

bool SensorCoordinator::registerPollingSubsystem(PollingSubsystem* subsystem) {
    if (!subsystem) {
        return false;
    }

    std::lock_guard<std::mutex> lock(_subsystemsMutex);
    if (std::find(_pollingSubsystems.begin(), _pollingSubsystems.end(), subsystem) !=
        _pollingSubsystems.end()) {
        // Повторное включение подсистемы не должно плодить дубликаты в цикле опроса.
        ESP_LOGW(TAG, "Polling subsystem '%s' is already registered", subsystem->getName().c_str());
        return true;
    }

    // initialize() вызывается здесь ровно один раз: подсистема не должна делать
    // это сама, иначе датчик инициализируется дважды (для BMP581 это означало
    // лишний soft reset уже настроенного сенсора).
    if (!subsystem->initialize()) {
        ESP_LOGE(TAG, "Polling subsystem '%s' failed to initialize", subsystem->getName().c_str());
        return false;
    }

    _pollingSubsystems.push_back(subsystem);
    return true;
}

bool SensorCoordinator::unregisterPollingSubsystem(PollingSubsystem* subsystem) {
    if (!subsystem) {
        return false;
    }

    // Ждём завершения текущего poll()-цикла: executePollCycle() держит тот же
    // мьютекс на время обхода, поэтому после возврата указатель больше не
    // используется координатором и объект можно освобождать.
    std::lock_guard<std::mutex> lock(_subsystemsMutex);
    const auto it = std::find(_pollingSubsystems.begin(), _pollingSubsystems.end(), subsystem);
    if (it == _pollingSubsystems.end()) {
        return false;
    }
    _pollingSubsystems.erase(it);
    return true;
}

void SensorCoordinator::executePollCycle() const
{
    {
        std::lock_guard<std::mutex> lock(_subsystemsMutex);
        if (_pollingSubsystems.empty()) {
            ESP_LOGV(TAG, "No polling subsystems registered. Skipping poll cycle.");
            return;
        }
        ESP_LOGV(TAG, "Sensor poll cycle started.");

        for (PollingSubsystem* subsystem : _pollingSubsystems) {
            subsystem->poll();
        }
    }

    // 3. Проверка порогов после каждого обновления данных
    AlarmMonitor::getInstance().checkAllSensors();

    // После того как данные собраны и опубликованы в SensorManager
    SensorManager::getInstance().processReadingsAndPublish();

    // ВАЖНО: Вызываем уведомление.
    // Т.к. метод const, нам нужно либо убрать const, либо использовать mutable для флага.
    // Рекомендую убрать const у executePollCycle, так как он меняет состояние системы.
    const_cast<SensorCoordinator*>(this)->notifyFirstScanDone();
}

// Добавьте реализацию методов
void SensorCoordinator::onFirstScanComplete(OnFirstScanCallback cb) {
    if (_firstScanDone) {
        cb(); // Если уже просканировали, вызываем сразу
    } else {
        _firstScanCallbacks.push_back(cb);
    }
}

void SensorCoordinator::notifyFirstScanDone() {
    if (!_firstScanDone) {
        _firstScanDone = true;
        for (auto& cb : _firstScanCallbacks) {
            if (cb) cb();
        }
        _firstScanCallbacks.clear(); // Очищаем память, так как событие разовое
    }
}
