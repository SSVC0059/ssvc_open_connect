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
    _rxBytes.fetch_add(static_cast<uint32_t>(bytes), std::memory_order_relaxed);
    _lastRxMs.store(millis(), std::memory_order_relaxed);
    _hasRx.store(true, std::memory_order_relaxed);
}

void UartDiagnostics::onBacklog(std::size_t bytes)
{
    const uint32_t value = static_cast<uint32_t>(bytes);
    _backlogLast.store(value, std::memory_order_relaxed);
    uint32_t previous = _backlogMax.load(std::memory_order_relaxed);
    while (value > previous &&
           !_backlogMax.compare_exchange_weak(previous, value, std::memory_order_relaxed)) {
    }
}

void UartDiagnostics::onDriverError(int code)
{
    _driverErrors.fetch_add(1, std::memory_order_relaxed);
    _lastDriverError.store(code, std::memory_order_relaxed);
    _lastDriverErrorMs.store(millis(), std::memory_order_relaxed);
    _hasDriverError.store(true, std::memory_order_relaxed);
}

void UartDiagnostics::onSilenceStep(int currentErrorCounter, bool logBlocked)
{
    _silenceSteps.fetch_add(1, std::memory_order_relaxed);
    if (logBlocked) {
        _silenceStepsBlocked.fetch_add(1, std::memory_order_relaxed);
    }
    _currentErrorCounter.store(static_cast<uint32_t>(currentErrorCounter),
                               std::memory_order_relaxed);
}

void UartDiagnostics::onPartialFrameTimeout(std::size_t droppedBytes)
{
    _partialFrameDrops.fetch_add(1, std::memory_order_relaxed);
    _discardedBytes.fetch_add(static_cast<uint32_t>(droppedBytes), std::memory_order_relaxed);
}

void UartDiagnostics::onOversizeFrame()
{
    _oversizeFrames.fetch_add(1, std::memory_order_relaxed);
}

void UartDiagnostics::onDiscardedBytes(std::size_t bytes)
{
    _discardedBytes.fetch_add(static_cast<uint32_t>(bytes), std::memory_order_relaxed);
}

void UartDiagnostics::onFrameTimeout()
{
    _frameTimeouts.fetch_add(1, std::memory_order_relaxed);
}

void UartDiagnostics::onParseError(const char* error, const char* frame, int currentErrorCounter)
{
    _parseErrors.fetch_add(1, std::memory_order_relaxed);
    // Порог ошибок разбора может сработать раньше шага тишины (5 битых кадров
    // приходят быстрее, чем за 5 секунд). Без этого UI показывал 0/5 в момент
    // поднятия UART_LINK_LOST.
    if (currentErrorCounter >= 0) {
        _currentErrorCounter.store(static_cast<uint32_t>(currentErrorCounter),
                                   std::memory_order_relaxed);
    }
    _lastParseErrorMs.store(millis(), std::memory_order_relaxed);
    _hasParseError.store(true, std::memory_order_relaxed);
    rememberParseError(error, frame);
}

void UartDiagnostics::onValidFrame()
{
    _framesOk.fetch_add(1, std::memory_order_relaxed);
    _currentErrorCounter.store(0, std::memory_order_relaxed);
    _lastValidFrameMs.store(millis(), std::memory_order_relaxed);
    _hasValidFrame.store(true, std::memory_order_relaxed);
}

void UartDiagnostics::onLinkLost(const char* reason)
{
    _linkLost.fetch_add(1, std::memory_order_relaxed);
    _lastLinkLostMs.store(millis(), std::memory_order_relaxed);
    _hasLinkLost.store(true, std::memory_order_relaxed);
    rememberLinkEvent(reason, true);
}

void UartDiagnostics::onLinkRecovered()
{
    _linkRecovered.fetch_add(1, std::memory_order_relaxed);
    _lastLinkRecoveredMs.store(millis(), std::memory_order_relaxed);
    _hasLinkRecovered.store(true, std::memory_order_relaxed);
    rememberLinkEvent("recovered", false);
}

void UartDiagnostics::onTx(std::size_t requestedBytes, ssize_t writtenBytes, bool drained)
{
    _txCommands.fetch_add(1, std::memory_order_relaxed);
    if (writtenBytes > 0) {
        _txBytes.fetch_add(static_cast<uint32_t>(writtenBytes), std::memory_order_relaxed);
    }
    if (writtenBytes < 0 || static_cast<std::size_t>(writtenBytes) != requestedBytes) {
        _txWriteFailures.fetch_add(1, std::memory_order_relaxed);
    }
    if (!drained) {
        _txDrainTimeouts.fetch_add(1, std::memory_order_relaxed);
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
    out["rx_bytes"] = _rxBytes.load(std::memory_order_relaxed);
    out["tx_bytes"] = _txBytes.load(std::memory_order_relaxed);
    out["frames_ok"] = _framesOk.load(std::memory_order_relaxed);
    out["parse_errors"] = _parseErrors.load(std::memory_order_relaxed);
    out["silence_steps"] = _silenceSteps.load(std::memory_order_relaxed);
    out["silence_steps_blocked"] = _silenceStepsBlocked.load(std::memory_order_relaxed);
    out["link_lost"] = _linkLost.load(std::memory_order_relaxed);
    out["link_recovered"] = _linkRecovered.load(std::memory_order_relaxed);
    out["driver_errors"] = _driverErrors.load(std::memory_order_relaxed);
    out["oversize_frames"] = _oversizeFrames.load(std::memory_order_relaxed);
    out["frame_timeouts"] = _frameTimeouts.load(std::memory_order_relaxed);
    out["partial_frame_drops"] = _partialFrameDrops.load(std::memory_order_relaxed);
    out["discarded_bytes"] = _discardedBytes.load(std::memory_order_relaxed);
    out["backlog_last"] = _backlogLast.load(std::memory_order_relaxed);
    out["backlog_max"] = _backlogMax.load(std::memory_order_relaxed);
    out["tx_commands"] = _txCommands.load(std::memory_order_relaxed);
    out["tx_write_failures"] = _txWriteFailures.load(std::memory_order_relaxed);
    out["tx_drain_timeouts"] = _txDrainTimeouts.load(std::memory_order_relaxed);
    out["current_error_counter"] = _currentErrorCounter.load(std::memory_order_relaxed);
    out["threshold"] = kErrorThreshold;

    out["last_rx_age_ms"] =
        ageMs(_hasRx.load(std::memory_order_relaxed), _lastRxMs.load(std::memory_order_relaxed));
    out["last_valid_frame_age_ms"] = ageMs(_hasValidFrame.load(std::memory_order_relaxed),
                                           _lastValidFrameMs.load(std::memory_order_relaxed));
    out["last_parse_error_age_ms"] = ageMs(_hasParseError.load(std::memory_order_relaxed),
                                            _lastParseErrorMs.load(std::memory_order_relaxed));
    out["last_link_lost_age_ms"] = ageMs(_hasLinkLost.load(std::memory_order_relaxed),
                                         _lastLinkLostMs.load(std::memory_order_relaxed));
    out["last_link_recovered_age_ms"] =
        ageMs(_hasLinkRecovered.load(std::memory_order_relaxed),
              _lastLinkRecoveredMs.load(std::memory_order_relaxed));
    out["last_driver_error_age_ms"] = ageMs(_hasDriverError.load(std::memory_order_relaxed),
                                             _lastDriverErrorMs.load(std::memory_order_relaxed));
    out["last_driver_error"] = _lastDriverError.load(std::memory_order_relaxed);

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
        last["error"] = record.error;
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
    s.rxBytes = _rxBytes.load(std::memory_order_relaxed);
    s.txBytes = _txBytes.load(std::memory_order_relaxed);
    s.framesOk = _framesOk.load(std::memory_order_relaxed);
    s.parseErrors = _parseErrors.load(std::memory_order_relaxed);
    s.silenceSteps = _silenceSteps.load(std::memory_order_relaxed);
    s.silenceStepsBlocked = _silenceStepsBlocked.load(std::memory_order_relaxed);
    s.linkLost = _linkLost.load(std::memory_order_relaxed);
    s.linkRecovered = _linkRecovered.load(std::memory_order_relaxed);
    s.driverErrors = _driverErrors.load(std::memory_order_relaxed);
    s.oversizeFrames = _oversizeFrames.load(std::memory_order_relaxed);
    s.frameTimeouts = _frameTimeouts.load(std::memory_order_relaxed);
    s.partialFrameDrops = _partialFrameDrops.load(std::memory_order_relaxed);
    s.discardedBytes = _discardedBytes.load(std::memory_order_relaxed);
    s.backlogLast = _backlogLast.load(std::memory_order_relaxed);
    s.backlogMax = _backlogMax.load(std::memory_order_relaxed);
    s.txCommands = _txCommands.load(std::memory_order_relaxed);
    s.txWriteFailures = _txWriteFailures.load(std::memory_order_relaxed);
    s.txDrainTimeouts = _txDrainTimeouts.load(std::memory_order_relaxed);
    s.currentErrorCounter = _currentErrorCounter.load(std::memory_order_relaxed);
    s.lastRxAgeMs =
        ageMs(_hasRx.load(std::memory_order_relaxed), _lastRxMs.load(std::memory_order_relaxed));
    s.lastValidFrameAgeMs = ageMs(_hasValidFrame.load(std::memory_order_relaxed),
                                  _lastValidFrameMs.load(std::memory_order_relaxed));
    s.lastParseErrorAgeMs = ageMs(_hasParseError.load(std::memory_order_relaxed),
                                  _lastParseErrorMs.load(std::memory_order_relaxed));
    s.lastLinkLostAgeMs = ageMs(_hasLinkLost.load(std::memory_order_relaxed),
                                _lastLinkLostMs.load(std::memory_order_relaxed));
    s.lastLinkRecoveredAgeMs = ageMs(_hasLinkRecovered.load(std::memory_order_relaxed),
                                     _lastLinkRecoveredMs.load(std::memory_order_relaxed));
    s.lastDriverErrorAgeMs = ageMs(_hasDriverError.load(std::memory_order_relaxed),
                                   _lastDriverErrorMs.load(std::memory_order_relaxed));
    s.lastDriverError = _lastDriverError.load(std::memory_order_relaxed);
    s.hasLastParseError = _hasParseError.load(std::memory_order_relaxed);
    return s;
}
