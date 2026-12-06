#include "DebugHandler.h"

#include "commons/JsonSpiRamAllocator.h"
#include "core/DebugLog/DebugLog.h"
#include "core/Diagnostics/DiagnosticsReport.h"

#include <Arduino.h>
#include <Features.h>

#ifndef BUILD_TARGET
#define BUILD_TARGET "unknown"
#endif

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

    const std::string text = DebugLog::instance().snapshotText(kLogTailBytes);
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
    DiagnosticsReport::buildJson(doc, true, 16 * 1024);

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
