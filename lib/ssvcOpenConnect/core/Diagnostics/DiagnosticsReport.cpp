#include "DiagnosticsReport.h"

#include "core/AlarmMonitor/AlarmMonitor.h"
#include "core/DebugLog/DebugLog.h"
#include "core/SsvcCommandsQueue.h"
#include "core/SsvcConnector.h"
#include "core/SsvcLogProtocol/SsvcLogProtocol.h"
#include "core/SsvcSettings/SsvcSettings.h"
#include "core/StatefulServices/OpenConnectHardwareSettingsService/OpenConnectHardwareSettingsService.h"
#include "core/UartDiagnostics/UartDiagnostics.h"
#include "core/WifiDiagnostics/WifiDiagnostics.h"
#include "commons/SafeJsonText.h"

#include <Arduino.h>
#include <ESPFS.h>
#include <Features.h>
#include <WiFi.h>
#include <cstdio>
#include <ctime>
#include <esp_core_dump.h>
#include <esp_heap_caps.h>
#include <esp_idf_version.h>
#include <esp_system.h>
#include <freertos/task.h>
#include <sstream>

// Задаётся только в ночной CI-сборке через PLATFORMIO_BUILD_FLAGS.
// В обычных и локальных сборках поле отсутствует.
#ifndef BUILD_ID
#define BUILD_ID ""
#endif

namespace {

const char* linkStateName(const SsvcConnector::LinkState state)
{
    switch (state) {
    case SsvcConnector::LinkState::NotReady:
        return "not_ready";
    case SsvcConnector::LinkState::Ready:
        return "ready";
    case SsvcConnector::LinkState::Failed:
        return "failed";
    default:
        return "unknown";
    }
}

const char* logStatusName(const SsvcLogProtocol::Status status)
{
    switch (status) {
    case SsvcLogProtocol::Status::IDLE:
        return "idle";
    case SsvcLogProtocol::Status::QUEUED_LIST:
        return "queued_list";
    case SsvcLogProtocol::Status::WAITING_LIST:
        return "waiting_list";
    case SsvcLogProtocol::Status::LIST_RECEIVED:
        return "list_received";
    case SsvcLogProtocol::Status::QUEUED_FILE:
        return "queued_file";
    case SsvcLogProtocol::Status::WAITING_START:
        return "waiting_start";
    case SsvcLogProtocol::Status::RECEIVING:
        return "receiving";
    case SsvcLogProtocol::Status::COMPLETED:
        return "completed";
    case SsvcLogProtocol::Status::ERROR:
        return "error";
    case SsvcLogProtocol::Status::DRAINING:
        return "draining";
    default:
        return "unknown";
    }
}

const char* hardwareFaultCodeName(const HardwareFaultCode code)
{
    switch (code) {
    case HardwareFaultCode::NONE:
        return "none";
    case HardwareFaultCode::I2C_NACK:
        return "i2c_nack";
    case HardwareFaultCode::I2C_BUS_DOWN:
        return "i2c_bus_down";
    case HardwareFaultCode::DEVICE_NOT_PRESENT:
        return "device_not_present";
    case HardwareFaultCode::UART_LINK_LOST:
        return "uart_link_lost";
    default:
        return "unknown";
    }
}

#if defined(INCLUDE_uxTaskGetSystemState) && INCLUDE_uxTaskGetSystemState
const char* taskStateName(const eTaskState state)
{
    switch (state) {
    case eRunning:
        return "running";
    case eReady:
        return "ready";
    case eBlocked:
        return "blocked";
    case eSuspended:
        return "suspended";
    case eDeleted:
        return "deleted";
    case eInvalid:
        return "invalid";
    default:
        return "unknown";
    }
}
#endif

const char* resetReasonName(const esp_reset_reason_t reason)
{
    switch (reason) {
    case ESP_RST_UNKNOWN:
        return "unknown";
    case ESP_RST_POWERON:
        return "power_on";
    case ESP_RST_EXT:
        return "external_pin";
    case ESP_RST_SW:
        return "software";
    case ESP_RST_PANIC:
        return "panic";
    case ESP_RST_INT_WDT:
        return "interrupt_watchdog";
    case ESP_RST_TASK_WDT:
        return "task_watchdog";
    case ESP_RST_WDT:
        return "watchdog";
    case ESP_RST_DEEPSLEEP:
        return "deep_sleep";
    case ESP_RST_BROWNOUT:
        return "brownout";
    case ESP_RST_SDIO:
        return "sdio";
// ESP_RST_* — элементы enum, а не макросы, поэтому #ifdef для них всегда ложен.
// USB и JTAG появились в IDF 5.2, EFUSE/PWR_GLITCH/CPU_LOCKUP — в 5.3.
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 2, 0)
    case ESP_RST_USB:
        return "usb";
    case ESP_RST_JTAG:
        return "jtag";
#endif
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 3, 0)
    case ESP_RST_EFUSE:
        return "efuse";
    case ESP_RST_PWR_GLITCH:
        return "power_glitch";
    case ESP_RST_CPU_LOCKUP:
        return "cpu_lockup";
#endif
    default:
        return "unknown";
    }
}

std::string redactedText(const std::string& input, std::size_t maxLength)
{
    if (input.empty() || maxLength == 0) {
        return std::string();
    }
    const std::string truncated =
        input.size() > maxLength ? input.substr(0, maxLength) : input;
    char buffer[768];
    DebugLogRing::redactLine(truncated.c_str(), truncated.size(), buffer, sizeof(buffer));
    return std::string(buffer);
}

} // namespace

namespace DiagnosticsReport {

void buildJson(JsonDocument& doc, bool full, std::size_t logBytes, bool* logBusy)
{
    if (logBusy != nullptr) {
        *logBusy = false;
    }
    JsonObject root = doc.to<JsonObject>();
    root["schema"] = 1;
    root["generated_by"] = "SSVC OpenConnect";
    root["generated_at_ms"] = static_cast<uint32_t>(millis());

    // ---------------- firmware ----------------
    JsonObject firmware = root["firmware"].to<JsonObject>();
    firmware["version"] = APP_VERSION;
    firmware["target"] = BUILD_TARGET;
    if (BUILD_ID[0] != '\0') {
        firmware["build_id"] = BUILD_ID;
    }
    firmware["build_date"] = __DATE__;
    firmware["build_time"] = __TIME__;
    firmware["sdk_version"] = ESP.getSdkVersion();
    char arduinoVersion[24];
    std::snprintf(arduinoVersion, sizeof(arduinoVersion), "v%d.%d.%d",
                  ESP_ARDUINO_VERSION_MAJOR, ESP_ARDUINO_VERSION_MINOR,
                  ESP_ARDUINO_VERSION_PATCH);
    firmware["arduino_version"] = arduinoVersion;
    firmware["chip_model"] = ESP.getChipModel();
    firmware["chip_revision"] = ESP.getChipRevision();
    firmware["chip_cores"] = ESP.getChipCores();
    firmware["cpu_freq_mhz"] = ESP.getCpuFreqMHz();
    firmware["flash_chip_size"] = ESP.getFlashChipSize();
    firmware["flash_chip_speed"] = ESP.getFlashChipSpeed();
    firmware["sketch_size"] = ESP.getSketchSize();
    firmware["free_sketch_space"] = ESP.getFreeSketchSpace();
    firmware["reset_reason"] = resetReasonName(esp_reset_reason());
    firmware["reset_reason_code"] = static_cast<int>(esp_reset_reason());
    firmware["uptime_ms"] = static_cast<uint32_t>(millis());
    const time_t epoch = time(nullptr);
    if (epoch > 1600000000) {
        firmware["epoch"] = static_cast<long>(epoch);
    }

    JsonObject features = firmware["features"].to<JsonObject>();
    features["security"] = FT_ENABLED(FT_SECURITY) != 0;
    features["mqtt"] = FT_ENABLED(FT_MQTT) != 0;
    features["ntp"] = FT_ENABLED(FT_NTP) != 0;
    features["coredump"] = FT_ENABLED(FT_COREDUMP) != 0;
    features["analytics"] = FT_ENABLED(FT_ANALYTICS) != 0;
    features["telegram_bot"] = FT_ENABLED(FT_TELEGRAM_BOT) != 0;
    features["vk_bot"] = FT_ENABLED(FT_VK_BOT) != 0;
    features["diagnostics"] = FT_ENABLED(FT_DEBUG_LOG) != 0;

    // ---------------- system ----------------
    JsonObject system = root["system"].to<JsonObject>();
    system["free_heap"] = ESP.getFreeHeap();
    system["min_free_heap"] = ESP.getMinFreeHeap();
    system["max_alloc_heap"] = ESP.getMaxAllocHeap();
    system["total_heap"] = ESP.getHeapSize();
    system["free_internal"] = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
    system["largest_internal_block"] = heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL);
    if (psramFound()) {
        system["psram_size"] = ESP.getPsramSize();
        system["free_psram"] = ESP.getFreePsram();
        system["used_psram"] = ESP.getPsramSize() - ESP.getFreePsram();
        system["largest_psram_block"] = heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM);
    }
    system["fs_total"] = ESPFS.totalBytes();
    system["fs_used"] = ESPFS.usedBytes();
    system["core_temp"] = temperatureRead();

    std::size_t coreDumpAddress = 0;
    std::size_t coreDumpSize = 0;
    const esp_err_t coreDumpResult = esp_core_dump_image_get(&coreDumpAddress, &coreDumpSize);
    JsonObject coreDump = system["core_dump"].to<JsonObject>();
    coreDump["available"] = coreDumpResult == ESP_OK && coreDumpSize > 0;
    if (coreDumpResult == ESP_OK && coreDumpSize > 0) {
        coreDump["size"] = coreDumpSize;
        coreDump["address"] = coreDumpAddress;
    }

    if (full) {
        system["task_count"] = uxTaskGetNumberOfTasks();
#if defined(INCLUDE_uxTaskGetSystemState) && INCLUDE_uxTaskGetSystemState
        TaskStatus_t tasks[24];
        const UBaseType_t taskCount =
            uxTaskGetSystemState(tasks, static_cast<UBaseType_t>(24), nullptr);
        JsonArray taskArray = system["tasks"].to<JsonArray>();
        const UBaseType_t limit = taskCount < 24 ? taskCount : 24;
        for (UBaseType_t i = 0; i < limit; ++i) {
            JsonObject item = taskArray.add<JsonObject>();
            item["name"] = tasks[i].pcTaskName != nullptr ? tasks[i].pcTaskName : "?";
            item["state"] = taskStateName(tasks[i].eCurrentState);
            item["priority"] = tasks[i].uxCurrentPriority;
            item["stack_high_water"] = tasks[i].usStackHighWaterMark;
            item["number"] = tasks[i].xTaskNumber;
        }
        system["tasks_truncated"] = taskCount > 24;
#endif
    }

    // ---------------- uart ----------------
    SsvcConnector& connector = SsvcConnector::getConnector();
    JsonObject uart = root["uart"].to<JsonObject>();
    uart["link_state"] = linkStateName(connector.linkState());
    uart["error"] = connector.uartCommunicationError.load();
    UartDiagnostics::instance().fillJson(uart);
    if (full) {
        const std::string lastMessage = redactedText(connector.getLastMessage(), 512);
        // Ответ и запрос читаются одним снимком: иначе между двумя вызовами
        // телеметрия успевает записать новый ответ и в отчёт попадает пара
        // «предыдущий ответ — новая команда».
        std::string rawResponse;
        std::string rawRequest;
        connector.getResponseSnapshot(rawResponse, rawRequest);
        const std::string lastResponse = redactedText(rawResponse, 512);
        const std::string lastRequest = redactedText(rawRequest, 128);
        if (!lastMessage.empty()) {
            uart["last_message"] = lastMessage;
        }
        if (!lastResponse.empty()) {
            uart["last_response"] = lastResponse;
        }
        if (!lastRequest.empty()) {
            uart["last_response_request"] = lastRequest;
        }
    }

    // ---------------- wifi ----------------
    JsonObject wifi = root["wifi"].to<JsonObject>();
    WifiDiagnostics::instance().fillJson(wifi);

    // ---------------- commands ----------------
    JsonObject commands = root["commands"].to<JsonObject>();
    SsvcCommandsQueue::getQueue().fillDiagnosticsJson(commands);

    // ---------------- log transfer ----------------
    auto& transfer = SsvcLogProtocol::getTransfer();
    const SsvcLogProtocol::Snapshot transferSnapshot = transfer.snapshot();
    JsonObject logTransfer = root["log_transfer"].to<JsonObject>();
    logTransfer["status"] = logStatusName(transferSnapshot.status);
    logTransfer["blocked"] = transfer.isBlocked();
    logTransfer["file_session"] = transfer.isFileSession();
    logTransfer["generation"] = transferSnapshot.generation;
    logTransfer["process"] = transferSnapshot.processNumber;
    logTransfer["total_chunks"] = transferSnapshot.totalChunks;
    logTransfer["received_chunks"] = transferSnapshot.receivedChunks;
    logTransfer["data_bytes"] = transferSnapshot.dataBytes;
    if (transferSnapshot.status == SsvcLogProtocol::Status::IDLE) {
        logTransfer["last_activity_age_ms"] = -1;
    } else {
        logTransfer["last_activity_age_ms"] =
            diagnostics_text::ageMs(millis(), transfer.lastActivityMs());
    }
    if (!transferSnapshot.fileName.empty()) {
        logTransfer["file_name"] = transferSnapshot.fileName;
    }
    if (!transferSnapshot.error.empty()) {
        logTransfer["error"] = transferSnapshot.error;
    }
    if (full && !transferSnapshot.files.empty()) {
        JsonArray files = logTransfer["files"].to<JsonArray>();
        for (const auto& file : transferSnapshot.files) {
            files.add(file);
        }
    }

    // ---------------- faults ----------------
    JsonArray faults = root["faults"].to<JsonArray>();
    for (const auto& fault : AlarmMonitor::getInstance().getActiveHardwareFaults()) {
        JsonObject item = faults.add<JsonObject>();
        item["role"] = fault.role;
        item["address"] = fault.i2c_addr;
        item["code"] = static_cast<int>(fault.code);
        item["code_name"] = hardwareFaultCodeName(fault.code);
    }

    // ---------------- config (только полный отчёт) ----------------
    if (full) {
        JsonObject config = root["config"].to<JsonObject>();

        JsonObject hardware = config["hardware"].to<JsonObject>();
        OpenConnectHardwareSettingsService::instance().read(
            [&hardware](OpenConnectHardwareConfig& settings) {
                OpenConnectHardwareConfig::read(settings, hardware);
            });

        JsonObject ssvc = config["ssvc"].to<JsonObject>();
        SsvcSettings::init().fillSettings(ssvc);

        JsonObject network = config["network"].to<JsonObject>();
        network["wifi_ssid"] = diagnostics_text::sanitizeControls(WiFi.SSID().c_str());
        network["wifi_bssid"] = WiFi.BSSIDstr();
        network["wifi_channel"] = WiFi.channel();
        network["wifi_ip"] = WiFi.localIP().toString();
        network["wifi_gateway"] = WiFi.gatewayIP().toString();
        network["wifi_subnet"] = WiFi.subnetMask().toString();
        network["wifi_dns"] = WiFi.dnsIP().toString();
        network["hostname"] = WiFi.getHostname();
        network["mac"] = WiFi.macAddress();
        network["mqtt_feature"] = FT_ENABLED(FT_MQTT) != 0;
        network["security_feature"] = FT_ENABLED(FT_SECURITY) != 0;
        // Пароли Wi-Fi/MQTT, JWT secret, Telegram/VK токены сюда не попадают.
    }

    // ---------------- log ----------------
    JsonObject log = root["log"].to<JsonObject>();
    DebugLog::instance().fillJson(log);
    if (full && logBytes > 0) {
        std::string text;
        const DebugLog::SnapshotStatus status = DebugLog::instance().snapshotText(text, logBytes);
        if (status == DebugLog::SnapshotStatus::Ok) {
            log["text"] = text;
        } else if (status == DebugLog::SnapshotStatus::Busy) {
            if (logBusy != nullptr) {
                *logBusy = true;
            }
        } else {
            log["text_unavailable"] = true;
        }
    }

    JsonArray notes = root["notes"].to<JsonArray>();
    notes.add("Лог хранится в RAM и теряется при перезагрузке устройства.");
    notes.add("Секреты Wi-Fi/MQTT/JWT/Telegram/VK в отчёт не включаются.");
    notes.add("Для разбора падений используйте reset_reason и core_dump.");
}

std::string buildLogHeader()
{
    const DebugLog::Stats log = DebugLog::instance().stats();
    const UartDiagnostics::Stats uart = UartDiagnostics::instance().stats();
    const WifiDiagnostics::Summary wifi = WifiDiagnostics::instance().summary();
    SsvcConnector& connector = SsvcConnector::getConnector();

    std::ostringstream out;
    out << "# SSVC OpenConnect debug log\n";
    out << "# firmware=" << APP_VERSION << " target=" << BUILD_TARGET;
    if (BUILD_ID[0] != '\0') {
        out << " build=" << BUILD_ID;
    }
    out << " uptime_ms=" << static_cast<uint32_t>(millis())
        << " reset=" << resetReasonName(esp_reset_reason()) << "\n";
    out << "# log: entries=" << log.entries << " capacity=" << log.capacity
        << " dropped=" << log.dropped << " overwritten=" << log.overwritten
        << " level=" << log.level << "\n";
    out << "# uart: link=" << linkStateName(connector.linkState())
        << " error=" << (connector.uartCommunicationError.load() ? "true"
                                                                                          : "false")
        << " rx=" << uart.rxBytes << " tx=" << uart.txBytes << " frames=" << uart.framesOk
        << " parse_errors=" << uart.parseErrors << " silence_steps=" << uart.silenceSteps
        << " blank_lines=" << uart.blankLines
        << " link_lost=" << uart.linkLost << " link_recovered=" << uart.linkRecovered
        << " last_rx_age_ms=" << uart.lastRxAgeMs << "\n";
    out << "# wifi: status=" << wifi.status << " ssid=" << wifi.ssid << " rssi=" << wifi.rssi
        << " disconnects=" << wifi.disconnectCount;
    if (wifi.lastReason >= 0) {
        out << " last_reason=" << wifi.lastReasonName << "(" << wifi.lastReason << ")"
            << " last_disconnect_age_ms=" << wifi.lastDisconnectAgeMs;
    } else {
        out << " last_reason=none";
    }
    out << "\n# --- log ---\n";
    return out.str();
}

} // namespace DiagnosticsReport
