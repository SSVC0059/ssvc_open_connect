#include "DebugLog.h"

#include <Arduino.h>
#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <esp_heap_caps.h>
#include <esp_log.h>
#include <esp_timer.h>

// Arduino core (CONFIG_ARDUHAL_ESP_LOG=1) заменяет ESP_LOGx на log_i/log_w/log_e,
// а те — на log_printf. esp_log_set_vprintf такие вызовы не видит. --wrap=log_printf
// уже занят libesp_diagnostics, поэтому DebugLogCapture.h (подключается через
// -include) переопределяет сами ESP_LOGx и зовёт debug_log_capture_line().
namespace {
vprintf_like_t g_previous_vprintf = nullptr;

int formatForCapture(const char* format, va_list args, char* buffer, std::size_t capacity)
{
    if (format == nullptr || buffer == nullptr || capacity == 0) {
        return 0;
    }
    va_list copy;
    va_copy(copy, args);
    const int written = std::vsnprintf(buffer, capacity, format, copy);
    va_end(copy);
    if (written <= 0) {
        return 0;
    }
    return written < static_cast<int>(capacity) ? written : static_cast<int>(capacity - 1);
}

int idfVprintf(const char* format, va_list args)
{
    if (DebugLog::active()) {
        char buffer[288];
        const int length = formatForCapture(format, args, buffer, sizeof(buffer));
        if (length > 0) {
            DebugLog::captureRaw(buffer, static_cast<std::size_t>(length));
        }
    }
    return g_previous_vprintf != nullptr ? g_previous_vprintf(format, args) : 0;
}
} // namespace

std::atomic<bool> DebugLog::s_active{false};

DebugLog& DebugLog::instance()
{
    static DebugLog log;
    return log;
}

bool DebugLog::active()
{
    // Парный release-записи в begin(): по умолчанию у atomic.load() порядок
    // seq_cst, он включает и acquire-семантику.
    return s_active.load();
}

void DebugLog::begin()
{
#if !FT_DEBUG_LOG
    return;
#else
    if (_begun) {
        return;
    }
    _begun = true;

    constexpr std::size_t kPsramEntries = 256;
    constexpr std::size_t kInternalEntries = 64;
    std::size_t entries = kPsramEntries;

    _storage = static_cast<DebugLogRing::Entry*>(
        heap_caps_malloc(entries * sizeof(DebugLogRing::Entry), MALLOC_CAP_SPIRAM));
    if (_storage != nullptr) {
        _psram = true;
    } else {
        entries = kInternalEntries;
        _storage = static_cast<DebugLogRing::Entry*>(
            heap_caps_malloc(entries * sizeof(DebugLogRing::Entry), MALLOC_CAP_INTERNAL));
        _psram = false;
    }

    if (_storage == nullptr) {
        ESP_LOGE("DebugLog", "не удалось выделить буфер лога (%u записей)",
                 static_cast<unsigned>(kPsramEntries));
        return;
    }

    _ring.configure(_storage, entries);
    _mutex = xSemaphoreCreateMutex();
    if (_mutex == nullptr) {
        ESP_LOGE("DebugLog", "не удалось создать мьютекс лога");
        releaseStorage();
        return;
    }

    g_previous_vprintf = esp_log_set_vprintf(&idfVprintf);
    // CORE_DEBUG_LEVEL=3 компилирует I/W/E, но runtime-уровень ESP-IDF по
    // умолчанию ERROR. Поднимаем его до INFO, иначе IDF-логи не дойдут до хука.
    esp_log_level_set("*", ESP_LOG_INFO);

    s_active.store(true);
    ESP_LOGI("DebugLog", "лог включён: %u записей x %u Б (%s), всего %u Б",
             static_cast<unsigned>(_ring.capacity()),
             static_cast<unsigned>(sizeof(DebugLogRing::Entry)),
             _psram ? "PSRAM" : "internal",
             static_cast<unsigned>(_ring.capacity() * sizeof(DebugLogRing::Entry)));
#endif
}

void DebugLog::captureRaw(const char* data, std::size_t len)
{
    if (data == nullptr || len == 0 || !active()) {
        return;
    }
    DebugLog& self = instance();
    if (self._mutex == nullptr) {
        return;
    }
    // capture вызывается из произвольных задач, включая стек Wi-Fi/HTTP.
    // Ждать мьютекс нельзя: лучше потерять строку, чем задержать чужую задачу.
    if (xSemaphoreTake(self._mutex, 0) != pdTRUE) {
        self._dropped.fetch_add(1);
        return;
    }
    self.appendLocked(data, len);
    xSemaphoreGive(self._mutex);
}

void DebugLog::appendLocked(const char* data, std::size_t len)
{
    for (std::size_t i = 0; i < len; ++i) {
        const char symbol = data[i];
        if (symbol == '\r') {
            continue;
        }
        if (symbol == '\n') {
            flushPendingLocked();
            continue;
        }
        if (_pendingLen >= sizeof(_pending) - 1) {
            // Строка длиннее буфера: фиксируем начало, остаток станет отдельной
            // записью. Такой лог всё равно обрезается в Entry.
            flushPendingLocked();
        }
        _pending[_pendingLen++] = symbol;
    }
}

void DebugLog::flushPendingLocked()
{
    if (_pendingLen == 0) {
        return;
    }
    _pending[_pendingLen] = '\0';
    const uint8_t level = DebugLogRing::parseLevel(_pending, _pendingLen);
    // Храним только INFO/WARN/ERROR. D/V появятся лишь в отладочной сборке,
    // но фильтр не даёт им вытеснить полезные строки.
    if (level <= DebugLogRing::LEVEL_INFO) {
        _ring.appendLine(_pending, _pendingLen, millis());
    }
    _pendingLen = 0;
}

DebugLog::SnapshotStatus DebugLog::snapshotText(std::string& out, std::size_t maxBytes) const
{
    out.clear();
    if (!_ring.configured()) {
        return SnapshotStatus::Unavailable;
    }
    if (_mutex == nullptr) {
        out = _ring.snapshotText(maxBytes, true);
        return SnapshotStatus::Ok;
    }
    if (xSemaphoreTake(_mutex, pdMS_TO_TICKS(100)) != pdTRUE) {
        return SnapshotStatus::Busy;
    }

    // Незавершённую строку готовим заранее: её длину нужно передать в кольцо,
    // чтобы итоговый буфер был зарезервирован сразу и append не перевыделял
    // память на пике (иначе snapshotText мог бы потребовать до ~2x maxBytes).
    char redacted[DebugLogRing::kMaxLine];
    std::size_t redactedLen = 0;
    if (_pendingLen > 0) {
        char line[DebugLogRing::kMaxLine];
        const std::size_t length =
            _pendingLen < sizeof(line) - 1 ? _pendingLen : sizeof(line) - 1;
        if (length > 0) {
            std::memcpy(line, _pending, length);
        }
        line[length] = '\0';
        char clean[DebugLogRing::kMaxLine];
        const std::size_t cleanLen =
            DebugLogRing::stripAnsi(line, length, clean, sizeof(clean));
        DebugLogRing::redactLine(clean, cleanLen, redacted, sizeof(redacted));
        redactedLen = std::strlen(redacted);
    }

    const std::size_t extraReserve = redactedLen > 0 ? redactedLen + 1 : 0;
    out = _ring.snapshotText(maxBytes, true, extraReserve);
    if (redactedLen > 0 && (maxBytes == 0 || out.size() + redactedLen + 1 <= maxBytes)) {
        if (out.capacity() < out.size() + redactedLen + 1) {
            out.reserve(out.size() + redactedLen + 1);
        }
        out.append(redacted, redactedLen);
        out.push_back('\n');
    }

    xSemaphoreGive(_mutex);
    return SnapshotStatus::Ok;
}

void DebugLog::fillJson(JsonObject& out) const
{
    const Stats s = stats();
    out["installed"] = s.installed;
    out["psram"] = s.psram;
    out["entries"] = s.entries;
    out["capacity"] = s.capacity;
    out["dropped"] = s.dropped;
    out["overwritten"] = s.overwritten;
    out["pending_bytes"] = s.pendingBytes;
    out["level"] = s.level;
}

void DebugLog::clear()
{
    if (_mutex != nullptr) {
        if (xSemaphoreTake(_mutex, portMAX_DELAY) != pdTRUE) {
            return;
        }
    }
    _ring.clear();
    _pendingLen = 0;
    _dropped.store(0);
    if (_mutex != nullptr) {
        xSemaphoreGive(_mutex);
    }
}

DebugLog::Stats DebugLog::stats() const
{
    Stats s;
    s.installed = _ring.configured();
    s.psram = _psram;
    s.capacity = _ring.capacity();
    s.dropped = _dropped.load();
    s.level = "INFO";

    if (_mutex != nullptr && xSemaphoreTake(_mutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        s.entries = _ring.size();
        s.overwritten = _ring.overwritten();
        s.pendingBytes = _pendingLen;
        xSemaphoreGive(_mutex);
    }
    // Если мьютекс занят, не читаем поля кольца без блокировки: лучше показать
    // нули в одном снимке, чем поймать рваное значение во время записи.
    return s;
}

void DebugLog::releaseStorage()
{
    if (_storage != nullptr) {
        heap_caps_free(_storage);
        _storage = nullptr;
    }
    _ring.configure(nullptr, 0);
}

// Вызывается из переопределённых ESP_LOGx (см. DebugLogCapture.h).
// Формируем ту же строку, что Arduino log_i/log_w/log_e, кладём её в кольцо и
// печатаем через оригинальный log_printf — Serial-вывод и цвета не меняются.
extern "C" void debug_log_capture_line(char level, const char* tag, const char* file, int line,
                                       const char* func, const char* format, ...)
{
    if (format == nullptr) {
        return;
    }

    const char* color = "";
    switch (level) {
    case 'E':
        color = ARDUHAL_LOG_COLOR_E;
        break;
    case 'W':
        color = ARDUHAL_LOG_COLOR_W;
        break;
    case 'I':
        color = ARDUHAL_LOG_COLOR_I;
        break;
    case 'D':
        color = ARDUHAL_LOG_COLOR_D;
        break;
    case 'V':
        color = ARDUHAL_LOG_COLOR_V;
        break;
    default:
        break;
    }

    // Один буфер на весь вызов: ESP_LOGx зовут из задач с небольшим стеком.
    char output[448];
    const int written = std::snprintf(
        output, sizeof(output), "%s[%6u][%c][%s:%d] %s(): [%s] ", color,
        static_cast<unsigned>(esp_timer_get_time() / 1000ULL), level,
        pathToFileName(file != nullptr ? file : "?"), line, func != nullptr ? func : "?",
        tag != nullptr ? tag : "");
    if (written <= 0) {
        return;
    }

    std::size_t length = static_cast<std::size_t>(written) < sizeof(output)
                             ? static_cast<std::size_t>(written)
                             : sizeof(output) - 1;

    va_list args;
    va_start(args, format);
    const int messageLength =
        std::vsnprintf(output + length, sizeof(output) - length, format, args);
    va_end(args);
    if (messageLength > 0) {
        const std::size_t available = sizeof(output) - length - 1;
        length += static_cast<std::size_t>(messageLength) < available
                      ? static_cast<std::size_t>(messageLength)
                      : available;
    }

    const int tailLength = std::snprintf(output + length, sizeof(output) - length, "%s\r\n",
                                         ARDUHAL_LOG_RESET_COLOR);
    if (tailLength > 0) {
        const std::size_t available = sizeof(output) - length - 1;
        length += static_cast<std::size_t>(tailLength) < available
                      ? static_cast<std::size_t>(tailLength)
                      : available;
    }

    DebugLog::captureRaw(output, length);
    log_printf("%s", output);
}
