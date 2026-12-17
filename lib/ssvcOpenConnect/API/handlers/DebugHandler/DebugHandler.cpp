#include "DebugHandler.h"

#include "commons/JsonSpiRamAllocator.h"
#include "core/DebugLog/DebugLog.h"
#include "core/Diagnostics/DiagnosticsReport.h"

#include <Arduino.h>
#include <Features.h>
#include <cstring>
#include <memory>
#include <string>

#ifndef BUILD_TARGET
#define BUILD_TARGET "unknown"
#endif

namespace {

struct DiagnosticBundleState {
    std::string report;
    std::string logHeader;
    std::string logText;
};

std::size_t copyBundleSegment(const std::string& source, std::size_t segmentStart,
                              std::size_t& cursor, uint8_t* buffer, std::size_t written,
                              std::size_t maxLen)
{
    if (written >= maxLen || cursor < segmentStart) {
        return written;
    }
    const std::size_t local = cursor - segmentStart;
    if (local >= source.size()) {
        return written;
    }
    const std::size_t room = maxLen - written;
    const std::size_t available = source.size() - local;
    const std::size_t count = available < room ? available : room;
    std::memcpy(buffer + written, source.data() + local, count);
    cursor += count;
    return written + count;
}

} // namespace

void DebugHandler::registerHandlers(AsyncWebServer& server, SecurityManager* securityManager)
{
#if FT_ENABLED(FT_DEBUG_LOG)
    // exact-матчеры: /rest/debug/log не должен перехватывать /rest/debug/log/download.
    server.on(AsyncURIMatcher::exact("/rest/debug/status"), HTTP_GET,
              securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) { getStatus(request); },
                  AuthenticationPredicates::IS_ADMIN));

    server.on(AsyncURIMatcher::exact("/rest/debug/log/download"), HTTP_GET,
              securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) { downloadLog(request); },
                  AuthenticationPredicates::IS_ADMIN));

    server.on(AsyncURIMatcher::exact("/rest/debug/log"), HTTP_GET,
              securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) { getLog(request); },
                  AuthenticationPredicates::IS_ADMIN));

    server.on(AsyncURIMatcher::exact("/rest/debug/log"), HTTP_DELETE,
              securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) { clearLog(request); },
                  AuthenticationPredicates::IS_ADMIN));

    server.on(AsyncURIMatcher::exact("/rest/debug/report"), HTTP_GET,
              securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) { getReport(request); },
                  AuthenticationPredicates::IS_ADMIN));

    server.on(AsyncURIMatcher::exact("/rest/debug/bundle"), HTTP_GET,
              securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) { getBundle(request); },
                  AuthenticationPredicates::IS_ADMIN));
#else
    (void)server;
    (void)securityManager;
#endif
}

void DebugHandler::getStatus(AsyncWebServerRequest* request)
{
    JsonSpiRamAllocator allocator;
    JsonDocument doc(&allocator);
    DiagnosticsReport::buildJson(doc, false, 0);

    String json;
    serializeJson(doc, json);
    if (json.length() == 0) {
        request->send(500, "application/json", R"({"error":"report_failed"})");
        return;
    }
    auto* response = request->beginResponse(200, "application/json", json);
    response->addHeader("Cache-Control", "no-store");
    request->send(response);
}

void DebugHandler::getLog(AsyncWebServerRequest* request)
{
    sendLog(request, request->hasParam("download"));
}

void DebugHandler::downloadLog(AsyncWebServerRequest* request)
{
    sendLog(request, true);
}

void DebugHandler::clearLog(AsyncWebServerRequest* request)
{
    DebugLog::instance().clear();
    auto* response = request->beginResponse(200, "application/json", R"({"cleared":true})");
    response->addHeader("Cache-Control", "no-store");
    request->send(response);
}

void DebugHandler::getReport(AsyncWebServerRequest* request)
{
    sendReport(request, request->hasParam("download"));
}

void DebugHandler::getBundle(AsyncWebServerRequest* request)
{
    sendBundle(request, request->hasParam("download"));
}

void DebugHandler::sendLog(AsyncWebServerRequest* request, bool download)
{
    if (!DebugLog::instance().ready()) {
        request->send(503, "application/json", R"({"error":"log_unavailable"})");
        return;
    }

    constexpr std::size_t kLogTailBytes = 32768;
    constexpr std::size_t kHeapReserve = 16 * 1024;
    const std::string header = DiagnosticsReport::buildLogHeader();

    // Проверка до сборки: snapshotText сам по себе выделяет до kLogTailBytes,
    // а String ниже — ещё примерно столько же. При нехватке памяти лучше
    // вернуть 503, чем упасть в bad_alloc и перезагрузиться.
    if (ESP.getFreeHeap() < kLogTailBytes + header.size() + kHeapReserve) {
        request->send(503, "application/json", R"({"error":"low_heap"})");
        return;
    }

    std::string text;
    const DebugLog::SnapshotStatus snapshotStatus =
        DebugLog::instance().snapshotText(text, kLogTailBytes);
    if (snapshotStatus != DebugLog::SnapshotStatus::Ok) {
        if (snapshotStatus == DebugLog::SnapshotStatus::Busy) {
            request->send(503, "application/json", R"({"error":"log_busy"})");
        } else {
            request->send(503, "application/json", R"({"error":"log_unavailable"})");
        }
        return;
    }
    const std::size_t needed = header.size() + text.size() + 1;
    // String копирует содержимое в response, поэтому нужен запас примерно 2x.
    if (ESP.getFreeHeap() < needed * 2 + kHeapReserve) {
        request->send(503, "application/json", R"({"error":"low_heap"})");
        return;
    }

    String body;
    body.reserve(needed);
    body += header.c_str();
    body += text.c_str();

    auto* response = request->beginResponse(200, "text/plain", body);
    response->addHeader("Cache-Control", "no-store");
    response->addHeader("X-Content-Type-Options", "nosniff");
    if (download) {
        const String filename = String("oc-debug-") + BUILD_TARGET + "-" + APP_VERSION + "-" +
                                String(millis() / 1000) + "s.log";
        response->addHeader("Content-Disposition",
                            String("attachment; filename=\"") + filename + "\"");
    }
    request->send(response);
}

void DebugHandler::sendReport(AsyncWebServerRequest* request, bool download)
{
    constexpr std::size_t kHeapReserve = 16 * 1024;
    // Минимум, при котором вообще имеет смысл строить отчёт.
    if (ESP.getFreeHeap() < 64 * 1024) {
        request->send(503, "application/json", R"({"error":"low_heap"})");
        return;
    }

    JsonSpiRamAllocator allocator;
    JsonDocument doc(&allocator);
    // 16 КБ хватает, чтобы увидеть последние события; полный лог отдаёт /debug/log.
    bool logBusy = false;
    DiagnosticsReport::buildJson(doc, true, 16 * 1024, &logBusy);
    if (logBusy) {
        request->send(503, "application/json", R"({"error":"log_busy"})");
        return;
    }

    // Точный размер считаем до сериализации: так heap-проверка соответствует
    // реальной нагрузке, а не фиксированному порогу.
    const std::size_t jsonSize = measureJsonPretty(doc);
    if (jsonSize == 0) {
        request->send(500, "application/json", R"({"error":"report_failed"})");
        return;
    }
    // String и копия тела ответа живут во внутренней RAM; JSON-документ — в PSRAM.
    if (ESP.getFreeHeap() < jsonSize * 2 + kHeapReserve) {
        request->send(503, "application/json", R"({"error":"low_heap"})");
        return;
    }

    String json;
    json.reserve(jsonSize);
    serializeJsonPretty(doc, json);
    if (json.length() == 0) {
        request->send(500, "application/json", R"({"error":"report_failed"})");
        return;
    }

    auto* response = request->beginResponse(200, "application/json", json);
    response->addHeader("Cache-Control", "no-store");
    response->addHeader("X-Content-Type-Options", "nosniff");
    if (download) {
        const String filename = String("oc-report-") + BUILD_TARGET + "-" + APP_VERSION + "-" +
                                String(millis() / 1000) + "s.json";
        response->addHeader("Content-Disposition",
                            String("attachment; filename=\"") + filename + "\"");
    }
    request->send(response);
}

void DebugHandler::sendBundle(AsyncWebServerRequest* request, bool download)
{
    constexpr std::size_t kLogTailBytes = 32768;
    constexpr std::size_t kHeapReserve = 16 * 1024;

    // Минимум, при котором вообще имеет смысл строить отчёт и хвост лога.
    if (ESP.getFreeHeap() < 64 * 1024) {
        request->send(503, "application/json", R"({"error":"low_heap"})");
        return;
    }

    auto state = std::make_shared<DiagnosticBundleState>();
    {
        JsonSpiRamAllocator allocator;
        JsonDocument doc(&allocator);
        // В едином файле лог идёт отдельным блоком после отчёта, поэтому
        // не дублируем его в log.text.
        DiagnosticsReport::buildJson(doc, true, 0);
        const std::size_t jsonSize = measureJsonPretty(doc);
        if (jsonSize == 0) {
            request->send(500, "application/json", R"({"error":"report_failed"})");
            return;
        }
        // Строка отчёта живёт во внутренней RAM; JSON-документ — в PSRAM
        // (при отсутствии PSRAM аллокатор кладёт его во внутреннюю RAM).
        if (ESP.getFreeHeap() < jsonSize * 2 + kHeapReserve) {
            request->send(503, "application/json", R"({"error":"low_heap"})");
            return;
        }
        state->report.reserve(jsonSize);
        if (serializeJsonPretty(doc, state->report) != jsonSize) {
            request->send(500, "application/json", R"({"error":"report_failed"})");
            return;
        }
    }

    state->logHeader = "\n\n";
    state->logHeader += DiagnosticsReport::buildLogHeader();

    bool logAvailable = true;
    if (!DebugLog::instance().ready()) {
        logAvailable = false;
        state->logText = "# log unavailable: RAM log is not initialized\n";
    } else {
        if (ESP.getFreeHeap() < kLogTailBytes + kHeapReserve) {
            request->send(503, "application/json", R"({"error":"low_heap"})");
            return;
        }
        const DebugLog::SnapshotStatus snapshotStatus =
            DebugLog::instance().snapshotText(state->logText, kLogTailBytes);
        if (snapshotStatus == DebugLog::SnapshotStatus::Busy) {
            request->send(503, "application/json", R"({"error":"log_busy"})");
            return;
        }
        if (snapshotStatus == DebugLog::SnapshotStatus::Unavailable) {
            logAvailable = false;
            state->logText = "# log unavailable: RAM log is not initialized\n";
        }
    }
    if (ESP.getFreeHeap() < kHeapReserve) {
        request->send(503, "application/json", R"({"error":"low_heap"})");
        return;
    }

    // Отдаём части потоково: держать в памяти ещё и полную копию ответа
    // (отчёт + лог) на ESP32 рискованно.
    auto* response = request->beginChunkedResponse(
        "text/plain; charset=utf-8",
        [state](uint8_t* buffer, std::size_t maxLen, std::size_t index) -> std::size_t {
            if (buffer == nullptr || maxLen == 0) {
                return 0;
            }
            const std::size_t reportStart = 0;
            const std::size_t headerStart = state->report.size();
            const std::size_t logStart = headerStart + state->logHeader.size();
            std::size_t cursor = index;
            std::size_t written = 0;
            written = copyBundleSegment(state->report, reportStart, cursor, buffer, written, maxLen);
            written = copyBundleSegment(state->logHeader, headerStart, cursor, buffer, written, maxLen);
            written = copyBundleSegment(state->logText, logStart, cursor, buffer, written, maxLen);
            return written;
        });
    response->addHeader("Cache-Control", "no-store");
    response->addHeader("X-Content-Type-Options", "nosniff");
    response->addHeader("X-Debug-Log-Status", logAvailable ? "ok" : "unavailable");
    if (download) {
        const String filename = String("oc-diagnostics-") + BUILD_TARGET + "-" + APP_VERSION + "-" +
                                String(millis() / 1000) + "s.txt";
        response->addHeader("Content-Disposition",
                            String("attachment; filename=\"") + filename + "\"");
    }
    request->send(response);
}
