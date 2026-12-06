#include "UartDiagnostics.h"

#include "commons/SafeJsonText.h"
#include "core/DebugLog/DebugLogRing.h"

#include <cstdio>
#include <cstring>

namespace {

/// Кадр UART попадает в отчёт как есть только после маскирования секретов:
/// ошибочный кадр может содержать настройки, которые не должны утекать.
const char* redactedFrame(const char* frame, char* buffer, std::size_t capacity)
{
    if (frame == nullptr || buffer == nullptr || capacity == 0) {
        return "";
    }
    DebugLogRing::redactLine(frame, std::strlen(frame), buffer, capacity);
    return buffer;
}

} // namespace

UartDiagnostics& UartDiagnostics::instance()
{
    static UartDiagnostics diagnostics;
    return diagnostics;
}

int32_t UartDiagnostics::ageMs(bool hasValue, uint32_t timestampMs)
{
    if (!hasValue) {
        return -1;
    }
    return diagnostics_text::ageMs(millis(), timestampMs);
}

void UartDiagnostics::onRxBytes(std::size_t bytes)
{
    if (bytes == 0) {
        return;
    }
    _rxBytes.fetch_add(static_cast<uint32_t>(bytes));
    _lastRxMs.store(millis());
    _hasRx.store(true);
}

void UartDiagnostics::onBacklog(std::size_t bytes)
{
    const uint32_t value = static_cast<uint32_t>(bytes);
    _backlogLast.store(value);
    uint32_t previous = _backlogMax.load();
    while (value > previous &&
           !_backlogMax.compare_exchange_weak(previous, value)) {
    }
}

void UartDiagnostics::onDriverError(int code)
{
    _driverErrors.fetch_add(1);
    _lastDriverError.store(code);
    _lastDriverErrorMs.store(millis());
    _hasDriverError.store(true);
}

void UartDiagnostics::onSilenceStep(int currentErrorCounter, bool logBlocked)
{
    _silenceSteps.fetch_add(1);
    if (logBlocked) {
        _silenceStepsBlocked.fetch_add(1);
    }
    _currentErrorCounter.store(static_cast<uint32_t>(currentErrorCounter));
}

void UartDiagnostics::onPartialFrameTimeout(std::size_t droppedBytes)
{
    _partialFrameDrops.fetch_add(1);
    _discardedBytes.fetch_add(static_cast<uint32_t>(droppedBytes));
}

void UartDiagnostics::onOversizeFrame()
{
    _oversizeFrames.fetch_add(1);
}

void UartDiagnostics::onDiscardedBytes(std::size_t bytes)
{
    _discardedBytes.fetch_add(static_cast<uint32_t>(bytes));
}

void UartDiagnostics::onBlankLine()
{
    _blankLines.fetch_add(1);
}

void UartDiagnostics::onFrameTimeout()
{
    _frameTimeouts.fetch_add(1);
}

void UartDiagnostics::onParseError(const char* error, const char* frame, int currentErrorCounter)
{
    _parseErrors.fetch_add(1);
    // Порог ошибок разбора может сработать раньше шага тишины (5 битых кадров
    // приходят быстрее, чем за 5 секунд). Без этого UI показывал 0/5 в момент
    // поднятия UART_LINK_LOST.
    if (currentErrorCounter >= 0) {
        _currentErrorCounter.store(static_cast<uint32_t>(currentErrorCounter));
    }
    _lastParseErrorMs.store(millis());
    _hasParseError.store(true);
    rememberParseError(error, frame);
}

void UartDiagnostics::onValidFrame()
{
    _framesOk.fetch_add(1);
    _currentErrorCounter.store(0);
    _lastValidFrameMs.store(millis());
    _hasValidFrame.store(true);
}

void UartDiagnostics::onLinkLost(const char* reason)
{
    _linkLost.fetch_add(1);
    _lastLinkLostMs.store(millis());
    _hasLinkLost.store(true);
    rememberLinkEvent(reason, true);
}

void UartDiagnostics::onLinkRecovered()
{
    _linkRecovered.fetch_add(1);
    _lastLinkRecoveredMs.store(millis());
    _hasLinkRecovered.store(true);
    rememberLinkEvent("recovered", false);
}

void UartDiagnostics::onTx(std::size_t requestedBytes, ssize_t writtenBytes, bool drained)
{
    _txCommands.fetch_add(1);
    if (writtenBytes > 0) {
        _txBytes.fetch_add(static_cast<uint32_t>(writtenBytes));
    }
    if (writtenBytes < 0 || static_cast<std::size_t>(writtenBytes) != requestedBytes) {
        _txWriteFailures.fetch_add(1);
    }
    if (!drained) {
        _txDrainTimeouts.fetch_add(1);
    }
}

void UartDiagnostics::rememberParseError(const char* error, const char* frame)
{
    ParseErrorRecord record;
    record.t_ms = millis();
    std::snprintf(record.error, sizeof(record.error), "%s", error != nullptr ? error : "?");
    std::snprintf(record.frame, sizeof(record.frame), "%s", frame != nullptr ? frame : "");

    const std::lock_guard<std::mutex> lock(_historyMutex);
    _parseHistory[_parseNext] = record;
    _parseNext = (_parseNext + 1) % kParseHistory;
    if (_parseCount < kParseHistory) {
        ++_parseCount;
    }
}

void UartDiagnostics::rememberLinkEvent(const char* reason, bool lost)
{
    LinkEventRecord record;
    record.t_ms = millis();
    record.lost = lost;
    std::snprintf(record.reason, sizeof(record.reason), "%s",
                  reason != nullptr ? reason : (lost ? "lost" : "recovered"));

    const std::lock_guard<std::mutex> lock(_historyMutex);
    _linkHistory[_linkNext] = record;
    _linkNext = (_linkNext + 1) % kLinkHistory;
    if (_linkCount < kLinkHistory) {
        ++_linkCount;
    }
}

void UartDiagnostics::fillJson(JsonObject& out) const
{
    out["rx_bytes"] = _rxBytes.load();
    out["tx_bytes"] = _txBytes.load();
    out["frames_ok"] = _framesOk.load();
    out["parse_errors"] = _parseErrors.load();
    out["silence_steps"] = _silenceSteps.load();
    out["silence_steps_blocked"] = _silenceStepsBlocked.load();
    out["link_lost"] = _linkLost.load();
    out["link_recovered"] = _linkRecovered.load();
    out["driver_errors"] = _driverErrors.load();
    out["oversize_frames"] = _oversizeFrames.load();
    out["frame_timeouts"] = _frameTimeouts.load();
    out["partial_frame_drops"] = _partialFrameDrops.load();
    out["discarded_bytes"] = _discardedBytes.load();
    out["blank_lines"] = _blankLines.load();
    out["backlog_last"] = _backlogLast.load();
    out["backlog_max"] = _backlogMax.load();
    out["tx_commands"] = _txCommands.load();
    out["tx_write_failures"] = _txWriteFailures.load();
    out["tx_drain_timeouts"] = _txDrainTimeouts.load();
    out["current_error_counter"] = _currentErrorCounter.load();
    out["threshold"] = kErrorThreshold;

    out["last_rx_age_ms"] =
        ageMs(_hasRx.load(), _lastRxMs.load());
    out["last_valid_frame_age_ms"] = ageMs(_hasValidFrame.load(),
                                           _lastValidFrameMs.load());
    out["last_parse_error_age_ms"] = ageMs(_hasParseError.load(),
                                            _lastParseErrorMs.load());
    out["last_link_lost_age_ms"] = ageMs(_hasLinkLost.load(),
                                         _lastLinkLostMs.load());
    out["last_link_recovered_age_ms"] =
        ageMs(_hasLinkRecovered.load(),
              _lastLinkRecoveredMs.load());
    out["last_driver_error_age_ms"] = ageMs(_hasDriverError.load(),
                                             _lastDriverErrorMs.load());
    out["last_driver_error"] = _lastDriverError.load();

    ParseErrorRecord parseHistory[kParseHistory];
    LinkEventRecord linkHistory[kLinkHistory];
    std::size_t parseCount = 0;
    std::size_t linkCount = 0;
    {
        const std::lock_guard<std::mutex> lock(_historyMutex);
        parseCount = _parseCount;
        linkCount = _linkCount;
        const std::size_t parseStart =
            (_parseNext + kParseHistory - _parseCount) % kParseHistory;
        const std::size_t linkStart = (_linkNext + kLinkHistory - _linkCount) % kLinkHistory;
        for (std::size_t i = 0; i < parseCount; ++i) {
            parseHistory[i] = _parseHistory[(parseStart + i) % kParseHistory];
        }
        for (std::size_t i = 0; i < linkCount; ++i) {
            linkHistory[i] = _linkHistory[(linkStart + i) % kLinkHistory];
        }
    }

    if (parseCount > 0) {
        JsonObject last = out["last_parse_error"].to<JsonObject>();
        const ParseErrorRecord& record = parseHistory[parseCount - 1];
        char redacted[sizeof(record.frame)];
        last["t_ms"] = record.t_ms;
        last["age_ms"] = diagnostics_text::ageMs(millis(), record.t_ms);
        // record — const-ссылка, поэтому record.error имеет тип const char(&)[40].
        // ArduinoJson считает такую строку статической и сохраняет указатель,
        // а не копию; после выхода из fillJson() он вёл бы в мёртвый стек.
        last["error"] = static_cast<const char*>(record.error);
        last["frame"] = redactedFrame(record.frame, redacted, sizeof(redacted));
    }

    JsonArray parseErrors = out["parse_error_history"].to<JsonArray>();
    for (std::size_t i = 0; i < parseCount; ++i) {
        JsonObject item = parseErrors.add<JsonObject>();
        char redacted[sizeof(parseHistory[i].frame)];
        item["t_ms"] = parseHistory[i].t_ms;
        item["age_ms"] = diagnostics_text::ageMs(millis(), parseHistory[i].t_ms);
        item["error"] = parseHistory[i].error;
        item["frame"] = redactedFrame(parseHistory[i].frame, redacted, sizeof(redacted));
    }

    JsonArray linkEvents = out["link_events"].to<JsonArray>();
    for (std::size_t i = 0; i < linkCount; ++i) {
        JsonObject item = linkEvents.add<JsonObject>();
        item["t_ms"] = linkHistory[i].t_ms;
        item["age_ms"] = diagnostics_text::ageMs(millis(), linkHistory[i].t_ms);
        item["lost"] = linkHistory[i].lost;
        item["reason"] = linkHistory[i].reason;
    }
}

UartDiagnostics::Stats UartDiagnostics::stats() const
{
    Stats s;
    s.rxBytes = _rxBytes.load();
    s.txBytes = _txBytes.load();
    s.framesOk = _framesOk.load();
    s.parseErrors = _parseErrors.load();
    s.silenceSteps = _silenceSteps.load();
    s.silenceStepsBlocked = _silenceStepsBlocked.load();
    s.linkLost = _linkLost.load();
    s.linkRecovered = _linkRecovered.load();
    s.driverErrors = _driverErrors.load();
    s.oversizeFrames = _oversizeFrames.load();
    s.frameTimeouts = _frameTimeouts.load();
    s.partialFrameDrops = _partialFrameDrops.load();
    s.discardedBytes = _discardedBytes.load();
    s.blankLines = _blankLines.load();
    s.backlogLast = _backlogLast.load();
    s.backlogMax = _backlogMax.load();
    s.txCommands = _txCommands.load();
    s.txWriteFailures = _txWriteFailures.load();
    s.txDrainTimeouts = _txDrainTimeouts.load();
    s.currentErrorCounter = _currentErrorCounter.load();
    s.lastRxAgeMs =
        ageMs(_hasRx.load(), _lastRxMs.load());
    s.lastValidFrameAgeMs = ageMs(_hasValidFrame.load(),
                                  _lastValidFrameMs.load());
    s.lastParseErrorAgeMs = ageMs(_hasParseError.load(),
                                  _lastParseErrorMs.load());
    s.lastLinkLostAgeMs = ageMs(_hasLinkLost.load(),
                                _lastLinkLostMs.load());
    s.lastLinkRecoveredAgeMs = ageMs(_hasLinkRecovered.load(),
                                     _lastLinkRecoveredMs.load());
    s.lastDriverErrorAgeMs = ageMs(_hasDriverError.load(),
                                   _lastDriverErrorMs.load());
    s.lastDriverError = _lastDriverError.load();
    s.hasLastParseError = _hasParseError.load();
    return s;
}
