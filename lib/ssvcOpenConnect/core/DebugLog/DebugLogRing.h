#ifndef SSVC_OPEN_CONNECT_DEBUG_LOG_RING_H
#define SSVC_OPEN_CONNECT_DEBUG_LOG_RING_H

/**
 * Кольцо отладочных строк фиксированного размера.
 *
 * Заголовок намеренно не зависит от Arduino/FreeRTOS: на нём построены
 * native-тесты (pio test -e native), где платформенных заголовков нет.
 * Синхронизация и выделение памяти — забота DebugLog.cpp.
 */

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>

class DebugLogRing {
public:
    static constexpr std::size_t kTextSize = 224;
    /// Максимальная длина входной строки, которую имеет смысл разбирать:
    /// захват форматирует лог в буфер 288 байт, дальше текст всё равно режется.
    static constexpr std::size_t kMaxLine = 320;

    /// Уровни ESP-IDF: чем меньше число, тем важнее сообщение.
    enum Level : uint8_t {
        LEVEL_ERROR = 1,
        LEVEL_WARN = 2,
        LEVEL_INFO = 3,
        LEVEL_DEBUG = 4,
        LEVEL_VERBOSE = 5,
    };

    enum Flags : uint8_t {
        FLAG_NONE = 0,
        FLAG_TRUNCATED = 1,
    };

    struct Entry {
        uint32_t t_ms{0};
        uint16_t len{0};
        uint8_t level{LEVEL_INFO};
        uint8_t flags{FLAG_NONE};
        char text[kTextSize]{};
    };

    DebugLogRing() = default;
    DebugLogRing(Entry* storage, std::size_t capacity) { configure(storage, capacity); }

    void configure(Entry* storage, std::size_t capacity)
    {
        _storage = storage;
        _capacity = storage != nullptr ? capacity : 0;
        _next = 0;
        _count = 0;
        _overwritten = 0;
    }

    bool configured() const { return _storage != nullptr && _capacity > 0; }
    std::size_t size() const { return _count; }
    std::size_t capacity() const { return _capacity; }
    uint32_t overwritten() const { return _overwritten; }

    /**
     * Добавить одну строку. ANSI-последовательности вырезаются, длинная строка
     * обрезается до kTextSize с флагом FLAG_TRUNCATED.
     *
     * @return false, если кольцо не сконфигурировано.
     */
    bool appendLine(const char* line, std::size_t len, uint32_t t_ms)
    {
        if (!configured()) {
            return false;
        }
        if (line == nullptr) {
            line = "";
            len = 0;
        }

        char clean[kMaxLine];
        bool truncated = false;
        const std::size_t cleanLen = stripAnsi(line, len, clean, sizeof(clean), &truncated);

        Entry& slot = _storage[_next];
        std::size_t copyLen = cleanLen;
        if (copyLen >= kTextSize) {
            copyLen = kTextSize - 1;
            truncated = true;
        }
        if (copyLen > 0) {
            std::memcpy(slot.text, clean, copyLen);
        }
        slot.text[copyLen] = '\0';
        slot.len = static_cast<uint16_t>(copyLen);
        slot.t_ms = t_ms;
        slot.level = parseLevel(clean, cleanLen);
        slot.flags = truncated ? FLAG_TRUNCATED : FLAG_NONE;

        _next = (_next + 1) % _capacity;
        if (_count < _capacity) {
            ++_count;
        } else {
            ++_overwritten;
        }
        return true;
    }

    /// Entry по хронологическому индексу: 0 — самая старая из сохранённых.
    const Entry* at(std::size_t chronologicalIndex) const
    {
        if (!configured() || chronologicalIndex >= _count) {
            return nullptr;
        }
        const std::size_t start = (_next + _capacity - _count) % _capacity;
        return &_storage[(start + chronologicalIndex) % _capacity];
    }

    void clear()
    {
        _next = 0;
        _count = 0;
        _overwritten = 0;
        if (_storage != nullptr) {
            std::memset(_storage, 0, _capacity * sizeof(Entry));
        }
    }

    /**
     * Текст последних строк, не больше maxBytes. Обрезка идёт по границе строки:
     * в начало не попадает половина строки. redact=true вырезает секреты.
     *
     * Полный текст кольца не собирается: после маскирования он может занимать
     * ~80 КБ внутренней RAM, а при нехватке памяти устройство перезагрузится.
     * Поэтому сначала считается, сколько последних строк помещается в лимит,
     * и только они попадают в результат.
     *
     * extraReserve — запас под строки, которые вызывающий допишет после снимка
     * (незавершённая строка в DebugLog). Резервируется сразу, чтобы append не
     * перевыделял буфер и пик памяти оставался в пределах maxBytes.
     */
    std::string snapshotText(std::size_t maxBytes, bool redact, std::size_t extraReserve = 0) const
    {
        std::string out;
        if (!configured() || _count == 0) {
            return out;
        }

        std::size_t start = _count;
        std::size_t total = 0;
        for (std::size_t i = _count; i > 0; --i) {
            const std::size_t len = formattedLength(at(i - 1), redact);
            if (maxBytes > 0 && total + len > maxBytes) {
                break;
            }
            total += len;
            start = i - 1;
        }

        if (start == _count) {
            // Даже самая новая строка не влезает целиком: отдаём её начало,
            // чтобы ответ не превышал заявленный лимит.
            out.reserve(maxBytes);
            appendLine(out, at(_count - 1), redact);
            if (maxBytes > 0 && out.size() > maxBytes) {
                out.resize(maxBytes);
            }
            return out;
        }

        std::size_t reserveSize = total;
        if (extraReserve > 0 && (maxBytes == 0 || total + extraReserve <= maxBytes)) {
            reserveSize = total + extraReserve;
        }
        out.reserve(reserveSize);
        for (std::size_t i = start; i < _count; ++i) {
            appendLine(out, at(i), redact);
        }
        return out;
    }

    /// Уровень из строки Arduino ("[ 445][I][...") или ESP-IDF ("I (445) TAG:").
    static uint8_t parseLevel(const char* line, std::size_t len)
    {
        if (line == nullptr || len == 0) {
            return LEVEL_INFO;
        }

        // Arduino: "[ 445][I][file.cpp:12] ...". Первая пара "][" — время/уровень.
        for (std::size_t i = 0; i + 2 < len; ++i) {
            if (line[i] == ']' && line[i + 1] == '[') {
                const char level = line[i + 2];
                if (level == 'E' || level == 'W' || level == 'I' || level == 'D' || level == 'V') {
                    return levelToNumber(level);
                }
            }
        }

        // ESP-IDF: "I (445) TAG: ...".
        if ((line[0] == 'E' || line[0] == 'W' || line[0] == 'I' || line[0] == 'D' ||
             line[0] == 'V') &&
            (len == 1 || line[1] == ' ' || line[1] == '(')) {
            return levelToNumber(line[0]);
        }

        return LEVEL_INFO;
    }

    static const char* levelName(uint8_t level)
    {
        switch (level) {
        case LEVEL_ERROR:
            return "ERROR";
        case LEVEL_WARN:
            return "WARN";
        case LEVEL_INFO:
            return "INFO";
        case LEVEL_DEBUG:
            return "DEBUG";
        case LEVEL_VERBOSE:
            return "VERBOSE";
        default:
            return "INFO";
        }
    }

    /**
     * Вырезает CSI-последовательности ANSI (цвета Arduino/ESP-IDF).
     * Возвращает длину очищенной строки; truncated=true, если не влезла в cap.
     */
    static std::size_t stripAnsi(const char* in, std::size_t len, char* out, std::size_t cap,
                                 bool* truncated = nullptr)
    {
        if (truncated != nullptr) {
            *truncated = false;
        }
        if (out == nullptr || cap == 0) {
            return 0;
        }
        if (in == nullptr) {
            in = "";
            len = 0;
        }

        std::size_t outLen = 0;
        std::size_t i = 0;
        while (i < len) {
            if (static_cast<unsigned char>(in[i]) == 0x1B && i + 1 < len && in[i + 1] == '[') {
                i += 2;
                // CSI: параметры 0x30-0x3F, промежуточные 0x20-0x2F, финальный 0x40-0x7E.
                while (i < len) {
                    const unsigned char c = static_cast<unsigned char>(in[i++]);
                    if (c >= 0x40 && c <= 0x7E) {
                        break;
                    }
                }
                continue;
            }
            if (outLen + 1 < cap) {
                out[outLen++] = in[i];
            } else if (truncated != nullptr) {
                *truncated = true;
            }
            ++i;
        }
        out[outLen] = '\0';
        return outLen;
    }

    /**
     * Маскирует типовые секреты в строке лога. Результат пишется в out.
     * Возвращает длину результата (без завершающего нуля).
     */
    static std::size_t redactLine(const char* in, std::size_t len, char* out, std::size_t cap)
    {
        if (out == nullptr || cap == 0) {
            return 0;
        }
        if (in == nullptr) {
            in = "";
            len = 0;
        }

        std::size_t o = 0;
        const auto put = [&](char c) {
            const unsigned char value = static_cast<unsigned char>(c);
            // ArduinoJson не экранирует C0/DEL, кроме \b, \f, \n, \r, \t.
            // Остальные управляющие байты попадали в JSON как есть, и браузерный
            // JSON.parse падал с "Bad control character in string literal".
            // Табуляцию оставляем, остальные байты показываем как \xNN:
            // это и валидный JSON после экранирования обратной косой черты,
            // и байты кадра UART остаются различимыми в отчёте.
            if (value < 0x20 || value == 0x7F) {
                if (value == '\t') {
                    if (o + 1 < cap) {
                        out[o++] = c;
                    }
                    return;
                }
                static constexpr char kHex[] = "0123456789ABCDEF";
                if (o + 4 < cap) {
                    out[o++] = '\\';
                    out[o++] = 'x';
                    out[o++] = kHex[value >> 4];
                    out[o++] = kHex[value & 0x0F];
                }
                return;
            }
            if (o + 1 < cap) {
                out[o++] = c;
            }
        };
        const auto putText = [&](const char* text, std::size_t textLen) {
            for (std::size_t i = 0; i < textLen; ++i) {
                put(text[i]);
            }
        };
        const auto putMask = [&]() { putText("***", 3); };
        const auto isDelimiter = [](char c) {
            return c == ' ' || c == '\t' || c == ',' || c == ';' || c == '&' || c == '}' ||
                   c == ']' || c == ')' || c == '\r' || c == '\n' || c == '"' || c == '\'';
        };
        // Конец значения секрета: заголовки вроде Basic/Digest содержат пробелы,
        // поэтому пробел здесь не разделитель. Запятая, точка с запятой и
        // закрывающие скобки завершают поле в логе и JSON.
        const auto isValueEnd = [](char c) {
            return c == ',' || c == ';' || c == '}' || c == ']' || c == ')' || c == '\r' ||
                   c == '\n';
        };
        const auto startsWith = [&](std::size_t pos, const char* needle) {
            const std::size_t n = std::strlen(needle);
            if (pos + n > len) {
                return false;
            }
            for (std::size_t i = 0; i < n; ++i) {
                const char a = in[pos + i];
                const char b = needle[i];
                const char la = (a >= 'A' && a <= 'Z') ? static_cast<char>(a - 'A' + 'a') : a;
                const char lb = (b >= 'A' && b <= 'Z') ? static_cast<char>(b - 'A' + 'a') : b;
                if (la != lb) {
                    return false;
                }
            }
            return true;
        };

        std::size_t i = 0;
        while (i < len) {
            // Bearer <token>
            if (startsWith(i, "bearer ")) {
                putText(in + i, 7);
                i += 7;
                while (i < len && !isDelimiter(in[i])) {
                    ++i;
                }
                putMask();
                continue;
            }

            // mqtt://user:pass@host — маскируем userinfo до '@'.
            if (i + 3 < len && in[i] == ':' && in[i + 1] == '/' && in[i + 2] == '/') {
                const std::size_t at = findBeforeDelimiter(in, i + 3, len, '@');
                if (at != std::string::npos) {
                    putText(in + i, 3);
                    i += 3;
                    while (i < at) {
                        ++i;
                    }
                    putMask();
                    continue;
                }
            }

            // JWT: eyJ... (три base64url-сегмента).
            if (i + 3 < len && in[i] == 'e' && in[i + 1] == 'y' && in[i + 2] == 'J') {
                std::size_t end = i + 3;
                while (end < len &&
                       ((in[end] >= 'A' && in[end] <= 'Z') || (in[end] >= 'a' && in[end] <= 'z') ||
                        (in[end] >= '0' && in[end] <= '9') || in[end] == '.' || in[end] == '-' ||
                        in[end] == '_')) {
                    ++end;
                }
                if (end > i + 20) {
                    putMask();
                    i = end;
                    continue;
                }
            }

            // Telegram bot token: bot123456:AA...
            if (i + 4 < len && in[i] == 'b' && in[i + 1] == 'o' && in[i + 2] == 't' &&
                in[i + 3] >= '0' && in[i + 3] <= '9') {
                putText(in + i, 3);
                i += 3;
                while (i < len && in[i] >= '0' && in[i] <= '9') {
                    ++i;
                }
                if (i < len && in[i] == ':') {
                    put(':');
                    ++i;
                    putMask();
                    while (i < len && !isDelimiter(in[i])) {
                        ++i;
                    }
                    continue;
                }
                // Не токен (например, "bot123" без двоеточия) — вернуть как есть.
                continue;
            }

            // key: value / key=value для известных имён.
            const char* key = matchedSensitiveKey(in, i, len);
            if (key != nullptr) {
                const std::size_t keyLen = std::strlen(key);
                putText(in + i, keyLen);
                i += keyLen;
                // JSON: "password":"..." — закрывающая кавычка ключа идёт до ':'.
                if (i < len && (in[i] == '"' || in[i] == '\'')) {
                    put(in[i]);
                    ++i;
                }
                while (i < len && (in[i] == ' ' || in[i] == '\t')) {
                    put(in[i]);
                    ++i;
                }
                if (i < len && (in[i] == ':' || in[i] == '=')) {
                    put(in[i]);
                    ++i;
                    while (i < len && (in[i] == ' ' || in[i] == '\t')) {
                        put(in[i]);
                        ++i;
                    }
                    // Authorization/Proxy-Authorization — это заголовок: значение
                    // занимает всю строку. Digest/Basic содержат пробелы, запятые
                    // и кавычки, поэтому маскируем всё до перевода строки.
                    if (std::strcmp(key, "authorization") == 0 ||
                        std::strcmp(key, "proxy-authorization") == 0) {
                        putMask();
                        while (i < len && in[i] != '\n' && in[i] != '\r') {
                            ++i;
                        }
                    } else if (i < len && (in[i] == '"' || in[i] == '\'')) {
                        // Кавычки сохраняем, содержимое маскируем целиком.
                        // Экранированная кавычка (\" или \') не закрывает значение.
                        const char quote = in[i];
                        put(quote);
                        ++i;
                        while (i < len) {
                            if (in[i] == '\\' && i + 1 < len) {
                                i += 2;
                                continue;
                            }
                            if (in[i] == quote) {
                                break;
                            }
                            ++i;
                        }
                        putMask();
                        if (i < len && in[i] == quote) {
                            put(in[i]);
                            ++i;
                        }
                    } else {
                        // Без кавычек маскируем значение до конца поля: в
                        // "Authorization: Basic ..." и "password: a b" пробел
                        // не означает конец секрета.
                        putMask();
                        while (i < len && !isValueEnd(in[i])) {
                            ++i;
                        }
                    }
                }
                continue;
            }

            put(in[i]);
            ++i;
        }

        out[o < cap ? o : cap - 1] = '\0';
        return o;
    }

private:
    /// Длина строки в том виде, в каком она попадёт в snapshotText: с
    /// маскированием и завершающим '\n'.
    std::size_t formattedLength(const Entry* entry, bool redact) const
    {
        if (entry == nullptr) {
            return 0;
        }
        const std::size_t len = entry->len < kTextSize ? entry->len : kTextSize - 1;
        if (!redact) {
            return len + 1;
        }
        char line[kTextSize + 1];
        std::memcpy(line, entry->text, len);
        line[len] = '\0';
        char redacted[kMaxLine];
        const std::size_t outLen = redactLine(line, len, redacted, sizeof(redacted));
        return outLen + 1;
    }

    void appendLine(std::string& out, const Entry* entry, bool redact) const
    {
        if (entry == nullptr) {
            return;
        }
        const std::size_t len = entry->len < kTextSize ? entry->len : kTextSize - 1;
        char line[kTextSize + 1];
        std::memcpy(line, entry->text, len);
        line[len] = '\0';

        if (redact) {
            char redacted[kMaxLine];
            const std::size_t outLen = redactLine(line, len, redacted, sizeof(redacted));
            out.append(redacted, outLen);
        } else {
            out.append(line, len);
        }
        out.push_back('\n');
    }

    static uint8_t levelToNumber(char level)
    {
        switch (level) {
        case 'E':
            return LEVEL_ERROR;
        case 'W':
            return LEVEL_WARN;
        case 'I':
            return LEVEL_INFO;
        case 'D':
            return LEVEL_DEBUG;
        case 'V':
            return LEVEL_VERBOSE;
        default:
            return LEVEL_INFO;
        }
    }

    static std::size_t findBeforeDelimiter(const char* in, std::size_t start, std::size_t len,
                                           char needle)
    {
        for (std::size_t i = start; i < len; ++i) {
            if (in[i] == needle) {
                return i;
            }
            if (in[i] == ' ' || in[i] == '\t' || in[i] == '"' || in[i] == '\n') {
                return std::string::npos;
            }
        }
        return std::string::npos;
    }

    static const char* matchedSensitiveKey(const char* in, std::size_t pos, std::size_t len)
    {
        static const char* const keys[] = {
            "password", "passwd", "pass", "token", "access_token", "refresh_token",
            "secret", "api_key", "apikey", "api-key", "x-api-key",
            "authorization", "proxy-authorization",
        };
        for (const char* key : keys) {
            const std::size_t keyLen = std::strlen(key);
            if (pos + keyLen > len) {
                continue;
            }
            bool match = true;
            for (std::size_t j = 0; j < keyLen; ++j) {
                const char a = in[pos + j];
                const char b = key[j];
                const char la = (a >= 'A' && a <= 'Z') ? static_cast<char>(a - 'A' + 'a') : a;
                if (la != b) {
                    match = false;
                    break;
                }
            }
            if (match) {
                return key;
            }
        }
        return nullptr;
    }

    Entry* _storage{nullptr};
    std::size_t _capacity{0};
    std::size_t _next{0};
    std::size_t _count{0};
    uint32_t _overwritten{0};
};

#endif // SSVC_OPEN_CONNECT_DEBUG_LOG_RING_H
