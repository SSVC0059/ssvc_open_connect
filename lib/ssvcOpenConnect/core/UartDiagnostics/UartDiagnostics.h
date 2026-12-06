#ifndef SSVC_OPEN_CONNECT_UART_DIAGNOSTICS_H
#define SSVC_OPEN_CONNECT_UART_DIAGNOSTICS_H

/**
 * Счётчики и короткая история событий UART-тракта SSVC.
 *
 * Модуль намеренно не знает про SsvcConnector: вызовы стоят в точках приёма,
 * разбора и отправки. Это позволяет читать диагностику из HTTP-задачи, не
 * затрагивая состояние соединения.
 */

#include <Arduino.h>
#include <ArduinoJson.h>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <mutex>

class UartDiagnostics {
public:
    static constexpr uint32_t kErrorThreshold = 5;
    static constexpr std::size_t kParseHistory = 8;
    static constexpr std::size_t kLinkHistory = 8;

    struct ParseErrorRecord {
        uint32_t t_ms{0};
        char error[40]{};
        char frame[160]{};
    };

    struct LinkEventRecord {
        uint32_t t_ms{0};
        char reason[24]{};
        bool lost{false};
    };

    struct Stats {
        uint32_t rxBytes{0};
        uint32_t txBytes{0};
        uint32_t framesOk{0};
        uint32_t parseErrors{0};
        uint32_t silenceSteps{0};
        uint32_t silenceStepsBlocked{0};
        uint32_t linkLost{0};
        uint32_t linkRecovered{0};
        uint32_t driverErrors{0};
        uint32_t oversizeFrames{0};
        uint32_t frameTimeouts{0};
        uint32_t partialFrameDrops{0};
        uint32_t discardedBytes{0};
        /// Пустые и пробельные строки, пропущенные между кадрами. Отдельный
        /// счётчик, чтобы видеть, присылает ли SSVC лишние переводы строки.
        uint32_t blankLines{0};
        uint32_t backlogLast{0};
        uint32_t backlogMax{0};
        uint32_t txCommands{0};
        uint32_t txWriteFailures{0};
        uint32_t txDrainTimeouts{0};
        uint32_t currentErrorCounter{0};
        int32_t lastRxAgeMs{-1};
        int32_t lastValidFrameAgeMs{-1};
        int32_t lastParseErrorAgeMs{-1};
        int32_t lastLinkLostAgeMs{-1};
        int32_t lastLinkRecoveredAgeMs{-1};
        int32_t lastDriverErrorAgeMs{-1};
        int32_t lastDriverError{-1};
        bool hasLastParseError{false};
    };

    static UartDiagnostics& instance();

    void onRxBytes(std::size_t bytes);
    void onBacklog(std::size_t bytes);
    void onDriverError(int code);
    void onSilenceStep(int currentErrorCounter, bool logBlocked);
    void onPartialFrameTimeout(std::size_t droppedBytes);
    void onOversizeFrame();
    /// Пустая или пробельная строка между кадрами: не кадр и не ошибка разбора.
    void onBlankLine();
    void onDiscardedBytes(std::size_t bytes);
    void onFrameTimeout();
    void onParseError(const char* error, const char* frame, int currentErrorCounter = -1);
    void onValidFrame();
    void onLinkLost(const char* reason);
    void onLinkRecovered();
    void onTx(std::size_t requestedBytes, ssize_t writtenBytes, bool drained);

    void fillJson(JsonObject& out) const;
    Stats stats() const;

private:
    UartDiagnostics() = default;

    static int32_t ageMs(bool hasValue, uint32_t timestampMs);
    void rememberParseError(const char* error, const char* frame);
    void rememberLinkEvent(const char* reason, bool lost);

    std::atomic<uint32_t> _rxBytes{0};
    std::atomic<uint32_t> _txBytes{0};
    std::atomic<uint32_t> _framesOk{0};
    std::atomic<uint32_t> _parseErrors{0};
    std::atomic<uint32_t> _silenceSteps{0};
    std::atomic<uint32_t> _silenceStepsBlocked{0};
    std::atomic<uint32_t> _linkLost{0};
    std::atomic<uint32_t> _linkRecovered{0};
    std::atomic<uint32_t> _driverErrors{0};
    std::atomic<uint32_t> _oversizeFrames{0};
    std::atomic<uint32_t> _frameTimeouts{0};
    std::atomic<uint32_t> _partialFrameDrops{0};
    std::atomic<uint32_t> _discardedBytes{0};
    std::atomic<uint32_t> _blankLines{0};
    std::atomic<uint32_t> _backlogLast{0};
    std::atomic<uint32_t> _backlogMax{0};
    std::atomic<uint32_t> _txCommands{0};
    std::atomic<uint32_t> _txWriteFailures{0};
    std::atomic<uint32_t> _txDrainTimeouts{0};
    std::atomic<uint32_t> _currentErrorCounter{0};
    std::atomic<int32_t> _lastDriverError{-1};

    std::atomic<uint32_t> _lastRxMs{0};
    std::atomic<bool> _hasRx{false};
    std::atomic<uint32_t> _lastValidFrameMs{0};
    std::atomic<bool> _hasValidFrame{false};
    std::atomic<uint32_t> _lastParseErrorMs{0};
    std::atomic<bool> _hasParseError{false};
    std::atomic<uint32_t> _lastLinkLostMs{0};
    std::atomic<bool> _hasLinkLost{false};
    std::atomic<uint32_t> _lastLinkRecoveredMs{0};
    std::atomic<bool> _hasLinkRecovered{false};
    std::atomic<uint32_t> _lastDriverErrorMs{0};
    std::atomic<bool> _hasDriverError{false};

    mutable std::mutex _historyMutex;
    ParseErrorRecord _parseHistory[kParseHistory]{};
    std::size_t _parseCount{0};
    std::size_t _parseNext{0};
    LinkEventRecord _linkHistory[kLinkHistory]{};
    std::size_t _linkCount{0};
    std::size_t _linkNext{0};
};

#endif // SSVC_OPEN_CONNECT_UART_DIAGNOSTICS_H
