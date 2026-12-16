#include "AtmosphericSubsystem.h"
#include "core/SubsystemManager/SubsystemManager.h"
#include "core/StatefulServices/OpenConnectHardwareSettingsService/OpenConnectHardwareConfig.h"
#include "core/StatefulServices/OpenConnectHardwareSettingsService/OpenConnectHardwareSettingsService.h"
#include "components/sensors/SensorManager/SensorManager.h"
#include <esp_log.h>

#include "components/sensors/SensorCoordinator/SensorCoordinator.h"

void AtmosphericSubsystem::initialize() {
    _initialized = true;
    ESP_LOGI(TAG, "Atmospheric subsystem initialized");
}

void AtmosphericSubsystem::enable() {
    if (!_initialized || _enabled) return;

    I2CBusSubsystem& i2cBus = I2CBusSubsystem::getInstance();

    // Проверяем, что шина I2C активна. SubsystemManager должен был включить её раньше.
    if (!i2cBus.isActive()) {
        ESP_LOGW(TAG, "I2C_BUS is not active. AtmosphericSubsystem cannot start.");
        SubsystemManager::instance().disableSubsystem(getName()); // Отключаем себя
        return;
    }

    uint8_t sensorAddr = 0x47;
    OpenConnectHardwareSettingsService::instance().read([&](OpenConnectHardwareConfig& cfg) {
        sensorAddr = cfg.bmp581I2cAddress;
    });

    // Датчик создаётся один раз и переиспользуется при повторном включении:
    // disable() снимает его с опроса и помечает данные недействительными, но
    // не освобождает объект. Иначе повторный enable() создаёт второй датчик с
    // тем же адресом, SensorManager отклоняет дубликат, а SensorCoordinator
    // остаётся с указателем на уже удалённый объект (падение в Tmr Svc).
    const bool createdNow = (_sensor == nullptr);
    if (createdNow) {
        _sensor = new BMP581Sensor(sensorAddr, "Давление", &i2cBus);
    } else if (_sensor->getI2CAddress() != sensorAddr) {
        ESP_LOGW(TAG, "BMP581 address changed (0x%02X -> 0x%02X); reboot required",
                 static_cast<unsigned>(_sensor->getI2CAddress()),
                 static_cast<unsigned>(sensorAddr));
    }

    // initialize() выполняется ровно один раз внутри registerPollingSubsystem().
    // Раньше он вызывался здесь, а затем ещё раз координатором, из-за чего
    // датчик получал лишний soft reset сразу после настройки.
    if (!SensorCoordinator::getInstance().registerPollingSubsystem(_sensor)) {
        ESP_LOGE(TAG, "Failed to initialize BMP581 hardware. Disabling subsystem.");
        if (createdNow) {
            delete _sensor;
            _sensor = nullptr;
        }
        SubsystemManager::instance().disableSubsystem(getName());
        return;
    }

    if (createdNow && !SensorManager::getInstance().registerSensor(_sensor)) {
        ESP_LOGE(TAG, "Failed to register BMP581 sensor (address already in use). Disabling subsystem.");
        SensorCoordinator::getInstance().unregisterPollingSubsystem(_sensor);
        delete _sensor;
        _sensor = nullptr;
        SubsystemManager::instance().disableSubsystem(getName());
        return;
    }

    _enabled = true;
    ESP_LOGI(TAG, "BMP581 Sensor successfully started");
}

void AtmosphericSubsystem::disable() {
    if (!_enabled) return;
    _enabled = false;

    // Снимаем подсистему с цикла опроса до возврата из disable(); координатор
    // дождётся завершения уже идущего poll(), после чего объект можно спокойно
    // оставить в памяти до следующего enable().
    SensorCoordinator::getInstance().unregisterPollingSubsystem(_sensor);
    if (_sensor != nullptr) {
        _sensor->invalidateData();
    }
    ESP_LOGI(TAG, "Atmospheric subsystem disabled");
}