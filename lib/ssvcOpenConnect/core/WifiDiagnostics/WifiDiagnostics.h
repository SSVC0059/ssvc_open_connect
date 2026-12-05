#ifndef SSVC_OPEN_CONNECT_WIFI_DIAGNOSTICS_H
#define SSVC_OPEN_CONNECT_WIFI_DIAGNOSTICS_H

/**
 * Диагностика Wi-Fi: причина последнего disconnect, RSSI, история сканов.
 *
 * Обработчик события обязан быть коротким и не аллоцировать память: он
 * выполняется в задаче Wi-Fi. Поэтому история — POD-массивы под portMUX,
 * а JSON собирается уже в HTTP-задаче.
 */

#include <Arduino.h>
#include <ArduinoJson.h>
#include <WiFi.h>
#include <cstddef>
#include <esp_timer.h>
#include <freertos/FreeRTOS.h>

#ifndef FT_DEBUG_LOG
#define FT_DEBUG_LOG 0
#endif

class WifiDiagnostics {
public:
    static constexpr std::size_t kDisconnectHistory = 8;
    static constexpr std::size_t kScanHistory = 8;
    static constexpr std::size_t kRssiSamples = 60;

    struct DisconnectRecord {
        uint32_t t_ms{0};
        uint8_t reason{0};
        int8_t rssi{0};
        uint8_t channel{0};
        char ssid[33]{};
        char bssid[18]{};
    };

    struct ScanRecord {
        uint32_t t_ms{0};
        uint8_t status{0};
        uint16_t found{0};
    };

    struct RssiSample {
        uint32_t t_ms{0};
        int8_t rssi{0};
    };

    struct Summary {
        char status[24]{};
        char ssid[33]{};
        int32_t rssi{0};
        uint32_t disconnectCount{0};
        int32_t lastReason{-1};
        char lastReasonName[40]{};
        int32_t lastDisconnectAgeMs{-1};
    };

    static WifiDiagnostics& instance();

    /// Зарегистрировать обработчик и запустить сэмплирование RSSI.
    /// Вызывать до esp32sveltekit.begin(), иначе первичный connect не попадёт в историю.
    void begin();

    void fillJson(JsonObject& out) const;
    Summary summary() const;

    static const char* statusName(wl_status_t status);
    static const char* modeName(wifi_mode_t mode);
    static const char* reasonName(uint8_t reason);

private:
    WifiDiagnostics() = default;

    static void onWiFiEvent(WiFiEvent_t event, WiFiEventInfo_t info);
    static void rssiTimerCallback(void* arg);
    void sampleRssi();
    void rememberDisconnect(const DisconnectRecord& record);
    void rememberScan(const ScanRecord& record);

    mutable portMUX_TYPE _mux = portMUX_INITIALIZER_UNLOCKED;

    uint32_t _connectCount{0};
    uint32_t _disconnectCount{0};
    uint32_t _gotIpCount{0};
    uint32_t _lostIpCount{0};
    uint32_t _scanCount{0};
    uint32_t _scanFailCount{0};
    uint32_t _scanEmptyCount{0};
    uint32_t _staStartCount{0};
    uint32_t _staStopCount{0};
    uint32_t _apStartCount{0};
    uint32_t _apStopCount{0};

    bool _hasConnected{false};
    uint32_t _connectedAtMs{0};
    uint32_t _lastIp{0};
    bool _hasIp{false};
    uint8_t _lastChannel{0};

    DisconnectRecord _disconnects[kDisconnectHistory]{};
    std::size_t _disconnectCountHistory{0};
    std::size_t _disconnectNext{0};

    ScanRecord _scans[kScanHistory]{};
    std::size_t _scanCountHistory{0};
    std::size_t _scanNext{0};

    RssiSample _rssiSamples[kRssiSamples]{};
    std::size_t _rssiSampleCount{0};
    std::size_t _rssiSampleNext{0};
    int8_t _rssiMin{0};
    int8_t _rssiMax{0};
    int32_t _rssiSum{0};
    uint32_t _rssiCount{0};
    bool _hasRssi{false};

    esp_timer_handle_t _rssiTimer{nullptr};
    bool _begun{false};
};

#endif // SSVC_OPEN_CONNECT_WIFI_DIAGNOSTICS_H
