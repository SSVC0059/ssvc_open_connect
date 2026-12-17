#ifndef SSVC_OPEN_CONNECT_DIAGNOSTICS_REPORT_H
#define SSVC_OPEN_CONNECT_DIAGNOSTICS_REPORT_H

#include <ArduinoJson.h>
#include <cstddef>
#include <string>

namespace DiagnosticsReport {

/**
 * Заполнить JSON диагностики.
 *
 * @param full      true — полный отчёт (config, tasks, journal, log text);
 *                  false — компактный статус для вкладки.
 * @param logBytes  сколько байт хвоста лога добавить в full-отчёт (0 — не добавлять).
 * @param logBusy   необязательный выходной флаг: журнал занят и снимок снять не удалось.
 */
void buildJson(JsonDocument& doc, bool full, std::size_t logBytes = 0, bool* logBusy = nullptr);

/// Заголовок текстового лога: версия, uptime, UART/Wi-Fi/лог-статистика.
std::string buildLogHeader();

} // namespace DiagnosticsReport

#endif // SSVC_OPEN_CONNECT_DIAGNOSTICS_REPORT_H
