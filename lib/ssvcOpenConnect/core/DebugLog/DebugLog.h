#ifndef SSVC_OPEN_CONNECT_DEBUG_LOG_H
#define SSVC_OPEN_CONNECT_DEBUG_LOG_H

/**
 * Отладочный лог устройства: RAM-кольцо + захват ESP_LOGx.
 *
 * Логи не пишутся во Flash: после перезагрузки кольцо пустое. Для разбора
 * падений остаются reset reason и core dump, для UART/Wi-Fi — структурированные
 * счётчики в DiagnosticsReport.
 */

#include "DebugLogRing.h"

#include <ArduinoJson.h>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <string>

#ifndef FT_DEBUG_LOG
#define FT_DEBUG_LOG 0
#endif

class DebugLog {
public:
    struct Stats {
        bool installed{false};
        bool psram{false};
        std::size_t entries{0};
        std::size_t capacity{0};
        uint32_t dropped{0};
        uint32_t overwritten{0};
        std::size_t pendingBytes{0};
        const char* level{"INFO"};
    };

    static DebugLog& instance();

    /**
     * Выделить кольцо и включить захват. Вызывать сразу после Serial.begin(),
     * до esp32sveltekit.begin(): иначе логи инициализации framework потеряются.
     */
    void begin();

    bool ready() const { return _ring.configured(); }
    static bool active();

    /// Вызывается из переопределённых ESP_LOGx и vprintf-хука ESP-IDF.
    static void captureRaw(const char* data, std::size_t len);

    enum class SnapshotStatus {
        Ok,
        Unavailable,
        Busy,
    };

    /**
     * Последние строки; maxBytes ограничивает хвост (0 — без ограничения).
     * Возвращает статус, чтобы HTTP-обработчик отличал пустой лог от
     * занятого или неинициализированного кольца и не отдавал неполный
     * снимок как успешный.
     */
    SnapshotStatus snapshotText(std::string& out, std::size_t maxBytes = 32768) const;

    /// Метаданные кольца (без текста).
    void fillJson(JsonObject& out) const;

    void clear();
    Stats stats() const;

private:
    DebugLog() = default;

    void appendLocked(const char* data, std::size_t len);
    void flushPendingLocked();
    void releaseStorage();

    DebugLogRing::Entry* _storage{nullptr};
    DebugLogRing _ring;
    SemaphoreHandle_t _mutex{nullptr};
    char _pending[DebugLogRing::kMaxLine]{};
    std::size_t _pendingLen{0};
    std::atomic<uint32_t> _dropped{0};
    bool _psram{false};
    bool _begun{false};

    static std::atomic<bool> s_active;
};

#endif // SSVC_OPEN_CONNECT_DEBUG_LOG_H
