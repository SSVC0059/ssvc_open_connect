#include "WifiDiagnostics.h"

#include "commons/SafeJsonText.h"

#include <algorithm>
#include <cstdio>
#include <cstring>

WifiDiagnostics& WifiDiagnostics::instance()
{
    static WifiDiagnostics diagnostics;
    return diagnostics;
}

void WifiDiagnostics::begin()
{
#if !FT_DEBUG_LOG
    return;
#else
    if (_begun) {
        return;
    }
    _begun = true;

    // Регистрация до WiFi.begin(): иначе первый connect/disconnect не попадёт
    // в историю. Обработчик можно ставить до инициализации Wi-Fi.
    WiFi.onEvent(onWiFiEvent);

    esp_timer_create_args_t args{};
    args.callback = &rssiTimerCallback;
    args.arg = this;
    args.name = "wifi-diag";
    if (esp_timer_create(&args, &_rssiTimer) == ESP_OK && _rssiTimer != nullptr) {
        esp_timer_start_periodic(_rssiTimer, 10ULL * 1000ULL * 1000ULL);
    } else {
        _rssiTimer = nullptr;
    }

    sampleRssi();
#endif
}

void WifiDiagnostics::onWiFiEvent(WiFiEvent_t event, WiFiEventInfo_t info)
{
    WifiDiagnostics& self = instance();

    switch (event) {
    case ARDUINO_EVENT_WIFI_STA_START:
        portENTER_CRITICAL(&self._mux);
        ++self._staStartCount;
        portEXIT_CRITICAL(&self._mux);
        break;

    case ARDUINO_EVENT_WIFI_STA_STOP:
        portENTER_CRITICAL(&self._mux);
        ++self._staStopCount;
        portEXIT_CRITICAL(&self._mux);
        break;

    case ARDUINO_EVENT_WIFI_STA_CONNECTED:
        portENTER_CRITICAL(&self._mux);
        ++self._connectCount;
        self._hasConnected = true;
        self._connectedAtMs = millis();
        self._lastChannel = info.wifi_sta_connected.channel;
        portEXIT_CRITICAL(&self._mux);
        break;

    case ARDUINO_EVENT_WIFI_STA_DISCONNECTED: {
        DisconnectRecord record;
        record.t_ms = millis();
        record.reason = info.wifi_sta_disconnected.reason;
        record.rssi = info.wifi_sta_disconnected.rssi;
        portENTER_CRITICAL(&self._mux);
        record.channel = self._lastChannel;
        portEXIT_CRITICAL(&self._mux);

        std::size_t ssidLen = info.wifi_sta_disconnected.ssid_len;
        if (ssidLen > sizeof(record.ssid) - 1) {
            ssidLen = sizeof(record.ssid) - 1;
        }
        std::memcpy(record.ssid, info.wifi_sta_disconnected.ssid, ssidLen);
        record.ssid[ssidLen] = '\0';

        std::snprintf(record.bssid, sizeof(record.bssid), "%02X:%02X:%02X:%02X:%02X:%02X",
                      info.wifi_sta_disconnected.bssid[0], info.wifi_sta_disconnected.bssid[1],
                      info.wifi_sta_disconnected.bssid[2], info.wifi_sta_disconnected.bssid[3],
                      info.wifi_sta_disconnected.bssid[4], info.wifi_sta_disconnected.bssid[5]);
        self.rememberDisconnect(record);
        break;
    }

    case ARDUINO_EVENT_WIFI_STA_GOT_IP:
        portENTER_CRITICAL(&self._mux);
        ++self._gotIpCount;
        self._lastIp = info.got_ip.ip_info.ip.addr;
        self._hasIp = true;
        portEXIT_CRITICAL(&self._mux);
        break;

    case ARDUINO_EVENT_WIFI_STA_LOST_IP:
        portENTER_CRITICAL(&self._mux);
        ++self._lostIpCount;
        self._hasIp = false;
        portEXIT_CRITICAL(&self._mux);
        break;

    case ARDUINO_EVENT_WIFI_SCAN_DONE: {
        ScanRecord record;
        record.t_ms = millis();
        record.status = static_cast<uint8_t>(info.wifi_scan_done.status);
        record.found = info.wifi_scan_done.number;
        self.rememberScan(record);
        break;
    }

    case ARDUINO_EVENT_WIFI_AP_START:
        portENTER_CRITICAL(&self._mux);
        ++self._apStartCount;
        portEXIT_CRITICAL(&self._mux);
        break;

    case ARDUINO_EVENT_WIFI_AP_STOP:
        portENTER_CRITICAL(&self._mux);
        ++self._apStopCount;
        portEXIT_CRITICAL(&self._mux);
        break;

    default:
        break;
    }
}

void WifiDiagnostics::rssiTimerCallback(void* arg)
{
    auto* self = static_cast<WifiDiagnostics*>(arg);
    if (self != nullptr) {
        self->sampleRssi();
    }
}

void WifiDiagnostics::sampleRssi()
{
    if (WiFi.status() != WL_CONNECTED) {
        return;
    }
    const int value = WiFi.RSSI();
    // Положительный/нулевой RSSI — отсутствие данных, а не уровень сигнала.
    if (value >= 0) {
        return;
    }
    const int8_t rssi = static_cast<int8_t>(value);

    portENTER_CRITICAL(&_mux);
    if (!_hasRssi) {
        _rssiMin = rssi;
        _rssiMax = rssi;
        _hasRssi = true;
    } else {
        _rssiMin = std::min(_rssiMin, rssi);
        _rssiMax = std::max(_rssiMax, rssi);
    }
    _rssiSum += rssi;
    ++_rssiCount;

    _rssiSamples[_rssiSampleNext].t_ms = millis();
    _rssiSamples[_rssiSampleNext].rssi = rssi;
    _rssiSampleNext = (_rssiSampleNext + 1) % kRssiSamples;
    if (_rssiSampleCount < kRssiSamples) {
        ++_rssiSampleCount;
    }
    portEXIT_CRITICAL(&_mux);
}

void WifiDiagnostics::rememberDisconnect(const DisconnectRecord& record)
{
    portENTER_CRITICAL(&_mux);
    ++_disconnectCount;
    _disconnects[_disconnectNext] = record;
    _disconnectNext = (_disconnectNext + 1) % kDisconnectHistory;
    if (_disconnectCountHistory < kDisconnectHistory) {
        ++_disconnectCountHistory;
    }
    portEXIT_CRITICAL(&_mux);
}

void WifiDiagnostics::rememberScan(const ScanRecord& record)
{
    portENTER_CRITICAL(&_mux);
    ++_scanCount;
    if (record.status != 0) {
        ++_scanFailCount;
    }
    if (record.found == 0) {
        ++_scanEmptyCount;
    }
    _scans[_scanNext] = record;
    _scanNext = (_scanNext + 1) % kScanHistory;
    if (_scanCountHistory < kScanHistory) {
        ++_scanCountHistory;
    }
    portEXIT_CRITICAL(&_mux);
}

void WifiDiagnostics::fillJson(JsonObject& out) const
{
    uint32_t connectCount = 0;
    uint32_t disconnectCount = 0;
    uint32_t gotIpCount = 0;
    uint32_t lostIpCount = 0;
    uint32_t scanCount = 0;
    uint32_t scanFailCount = 0;
    uint32_t scanEmptyCount = 0;
    uint32_t staStartCount = 0;
    uint32_t staStopCount = 0;
    uint32_t apStartCount = 0;
    uint32_t apStopCount = 0;
    uint32_t connectedAtMs = 0;
    uint32_t lastIp = 0;
    bool hasConnected = false;
    bool hasIp = false;
    uint8_t lastChannel = 0;

    DisconnectRecord disconnects[kDisconnectHistory];
    std::size_t disconnectHistoryCount = 0;
    ScanRecord scans[kScanHistory];
    std::size_t scanHistoryCount = 0;
    RssiSample samples[kRssiSamples];
    std::size_t sampleCount = 0;
    int8_t rssiMin = 0;
    int8_t rssiMax = 0;
    int32_t rssiSum = 0;
    uint32_t rssiCount = 0;
    bool hasRssi = false;

    portENTER_CRITICAL(&_mux);
    connectCount = _connectCount;
    disconnectCount = _disconnectCount;
    gotIpCount = _gotIpCount;
    lostIpCount = _lostIpCount;
    scanCount = _scanCount;
    scanFailCount = _scanFailCount;
    scanEmptyCount = _scanEmptyCount;
    staStartCount = _staStartCount;
    staStopCount = _staStopCount;
    apStartCount = _apStartCount;
    apStopCount = _apStopCount;
    connectedAtMs = _connectedAtMs;
    lastIp = _lastIp;
    hasConnected = _hasConnected;
    hasIp = _hasIp;
    lastChannel = _lastChannel;

    disconnectHistoryCount = _disconnectCountHistory;
    const std::size_t disconnectStart =
        (_disconnectNext + kDisconnectHistory - _disconnectCountHistory) % kDisconnectHistory;
    for (std::size_t i = 0; i < disconnectHistoryCount; ++i) {
        disconnects[i] = _disconnects[(disconnectStart + i) % kDisconnectHistory];
    }

    scanHistoryCount = _scanCountHistory;
    const std::size_t scanStart = (_scanNext + kScanHistory - _scanCountHistory) % kScanHistory;
    for (std::size_t i = 0; i < scanHistoryCount; ++i) {
        scans[i] = _scans[(scanStart + i) % kScanHistory];
    }

    sampleCount = _rssiSampleCount;
    const std::size_t sampleStart =
        (_rssiSampleNext + kRssiSamples - _rssiSampleCount) % kRssiSamples;
    for (std::size_t i = 0; i < sampleCount; ++i) {
        samples[i] = _rssiSamples[(sampleStart + i) % kRssiSamples];
    }
    rssiMin = _rssiMin;
    rssiMax = _rssiMax;
    rssiSum = _rssiSum;
    rssiCount = _rssiCount;
    hasRssi = _hasRssi;
    portEXIT_CRITICAL(&_mux);

    const wl_status_t status = WiFi.status();
    const wifi_mode_t mode = WiFi.getMode();
    const String stationSsid = WiFi.SSID();

    out["status"] = statusName(status);
    out["mode"] = modeName(mode);
    out["ssid"] = diagnostics_text::sanitizeControls(stationSsid.c_str());
    out["bssid"] = WiFi.BSSIDstr();
    out["rssi"] = WiFi.RSSI();
    out["channel"] = WiFi.channel();
    out["ip"] = WiFi.localIP().toString();
    out["gateway"] = WiFi.gatewayIP().toString();
    out["subnet"] = WiFi.subnetMask().toString();
    out["dns"] = WiFi.dnsIP().toString();
    out["hostname"] = WiFi.getHostname();
    out["mac"] = WiFi.macAddress();
    out["tx_power"] = WiFi.getTxPower();
    out["last_channel"] = lastChannel;

    if (mode == WIFI_MODE_AP || mode == WIFI_MODE_APSTA) {
        JsonObject ap = out["ap"].to<JsonObject>();
        ap["ssid"] = diagnostics_text::sanitizeControls(WiFi.softAPSSID().c_str());
        ap["ip"] = WiFi.softAPIP().toString();
        ap["stations"] = WiFi.softAPgetStationNum();
    }

    out["connect_count"] = connectCount;
    out["disconnect_count"] = disconnectCount;
    out["got_ip_count"] = gotIpCount;
    out["lost_ip_count"] = lostIpCount;
    out["scan_count"] = scanCount;
    out["scan_fail_count"] = scanFailCount;
    out["scan_empty_count"] = scanEmptyCount;
    out["sta_start_count"] = staStartCount;
    out["sta_stop_count"] = staStopCount;
    out["ap_start_count"] = apStartCount;
    out["ap_stop_count"] = apStopCount;
    out["connected_since_ms"] =
        (status == WL_CONNECTED && hasConnected)
            ? diagnostics_text::ageMs(millis(), connectedAtMs)
            : -1;
    if (hasIp) {
        out["last_ip"] = IPAddress(lastIp).toString();
    }

    if (hasRssi) {
        out["rssi_min"] = rssiMin;
        out["rssi_max"] = rssiMax;
        out["rssi_avg"] = rssiCount > 0 ? static_cast<float>(rssiSum) / rssiCount : 0.0f;
    }
    out["rssi_samples_count"] = rssiCount;
    JsonArray rssiHistory = out["rssi_history"].to<JsonArray>();
    for (std::size_t i = 0; i < sampleCount; ++i) {
        JsonObject item = rssiHistory.add<JsonObject>();
        item["t_ms"] = samples[i].t_ms;
        item["age_ms"] = diagnostics_text::ageMs(millis(), samples[i].t_ms);
        item["rssi"] = samples[i].rssi;
    }

    if (disconnectHistoryCount > 0) {
        const DisconnectRecord& latest = disconnects[disconnectHistoryCount - 1];
        JsonObject last = out["last_disconnect"].to<JsonObject>();
        last["t_ms"] = latest.t_ms;
        last["age_ms"] = diagnostics_text::ageMs(millis(), latest.t_ms);
        last["reason"] = latest.reason;
        last["reason_name"] = reasonName(latest.reason);
        last["rssi"] = latest.rssi;
        last["channel"] = latest.channel;
        last["ssid"] = diagnostics_text::sanitizeControls(latest.ssid);
        // latest — const-ссылка: const char(&)[18] ArduinoJson не копирует.
        last["bssid"] = static_cast<const char*>(latest.bssid);
    }

    JsonArray history = out["disconnect_history"].to<JsonArray>();
    for (std::size_t i = 0; i < disconnectHistoryCount; ++i) {
        JsonObject item = history.add<JsonObject>();
        item["t_ms"] = disconnects[i].t_ms;
        item["age_ms"] = diagnostics_text::ageMs(millis(), disconnects[i].t_ms);
        item["reason"] = disconnects[i].reason;
        item["reason_name"] = reasonName(disconnects[i].reason);
        item["rssi"] = disconnects[i].rssi;
        item["channel"] = disconnects[i].channel;
        item["ssid"] = diagnostics_text::sanitizeControls(disconnects[i].ssid);
        item["bssid"] = disconnects[i].bssid;
    }

    JsonArray scanHistory = out["scan_history"].to<JsonArray>();
    for (std::size_t i = 0; i < scanHistoryCount; ++i) {
        JsonObject item = scanHistory.add<JsonObject>();
        item["t_ms"] = scans[i].t_ms;
        item["age_ms"] = diagnostics_text::ageMs(millis(), scans[i].t_ms);
        item["status"] = scans[i].status;
        item["found"] = scans[i].found;
    }
}

WifiDiagnostics::Summary WifiDiagnostics::summary() const
{
    Summary summary;
    uint32_t disconnectCount = 0;
    DisconnectRecord latest;
    bool hasDisconnect = false;

    portENTER_CRITICAL(&_mux);
    disconnectCount = _disconnectCount;
    if (_disconnectCountHistory > 0) {
        const std::size_t latestIndex =
            (_disconnectNext + kDisconnectHistory - 1) % kDisconnectHistory;
        latest = _disconnects[latestIndex];
        hasDisconnect = true;
    }
    portEXIT_CRITICAL(&_mux);

    std::snprintf(summary.status, sizeof(summary.status), "%s", statusName(WiFi.status()));
    std::snprintf(summary.ssid, sizeof(summary.ssid), "%s", WiFi.SSID().c_str());
    summary.rssi = WiFi.RSSI();
    summary.disconnectCount = disconnectCount;
    if (hasDisconnect) {
        summary.lastReason = latest.reason;
        std::snprintf(summary.lastReasonName, sizeof(summary.lastReasonName), "%s",
                      reasonName(latest.reason));
        summary.lastDisconnectAgeMs = diagnostics_text::ageMs(millis(), latest.t_ms);
    }
    return summary;
}

const char* WifiDiagnostics::statusName(wl_status_t status)
{
    switch (status) {
    case WL_IDLE_STATUS:
        return "idle";
    case WL_NO_SSID_AVAIL:
        return "no_ssid";
    case WL_SCAN_COMPLETED:
        return "scan_completed";
    case WL_CONNECTED:
        return "connected";
    case WL_CONNECT_FAILED:
        return "connect_failed";
    case WL_CONNECTION_LOST:
        return "connection_lost";
    case WL_DISCONNECTED:
        return "disconnected";
    case WL_NO_SHIELD:
        return "no_shield";
#ifdef WL_STOPPED
    case WL_STOPPED:
        return "stopped";
#endif
    default:
        return "unknown";
    }
}

const char* WifiDiagnostics::modeName(wifi_mode_t mode)
{
    switch (mode) {
    case WIFI_MODE_NULL:
        return "off";
    case WIFI_MODE_STA:
        return "sta";
    case WIFI_MODE_AP:
        return "ap";
    case WIFI_MODE_APSTA:
        return "ap_sta";
    default:
        return "unknown";
    }
}

const char* WifiDiagnostics::reasonName(uint8_t reason)
{
    switch (reason) {
    case 1:
        return "unspecified";
    case 2:
        return "auth_expire";
    case 3:
        return "auth_leave";
    case 4:
        return "assoc_expire";
    case 5:
        return "assoc_toomany";
    case 6:
        return "not_authed";
    case 7:
        return "not_assoced";
    case 8:
        return "assoc_leave";
    case 9:
        return "assoc_not_authed";
    case 13:
        return "ie_invalid";
    case 14:
        return "mic_failure";
    case 15:
        return "4way_handshake_timeout";
    case 16:
        return "group_key_update_timeout";
    case 17:
        return "ie_in_4way_differs";
    case 18:
        return "group_cipher_invalid";
    case 19:
        return "pairwise_cipher_invalid";
    case 20:
        return "akmp_invalid";
    case 23:
        return "802_1x_auth_failed";
    case 24:
        return "cipher_suite_rejected";
    case 200:
        return "beacon_timeout";
    case 201:
        return "no_ap_found";
    case 202:
        return "auth_fail";
    case 203:
        return "assoc_fail";
    case 204:
        return "handshake_timeout";
    case 205:
        return "connection_fail";
    case 206:
        return "ap_tsf_reset";
    case 207:
        return "roaming";
    default:
        return "unknown";
    }
}
