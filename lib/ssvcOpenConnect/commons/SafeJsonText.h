#ifndef SSVC_OPEN_CONNECT_SAFE_JSON_TEXT_H
#define SSVC_OPEN_CONNECT_SAFE_JSON_TEXT_H

/**
 * Подготовка внешних строк (SSID, параметры команд) к записи в JSON.
 *
 * ArduinoJson экранирует только ", \, \b, \f, \n, \r, \t. Остальные
 * управляющие байты C0 (0x00–0x1F) и DEL (0x7F) он выводит как есть, а JSON
 * их запрещает — браузерный JSON.parse падает с "Bad control character".
 * Поэтому такие байты заранее заменяются текстом \xNN: ArduinoJson
 * экранирует обратную косую черту, и в JSON приходит обычная строка.
 */

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <limits>
#include <string>

namespace diagnostics_text {

inline bool needsEscape(unsigned char value)
{
    return (value < 0x20 && value != '\t') || value == 0x7F;
}

/// Общий проход по байтам: используется и для C-строки, и для std::string,
/// чтобы std::string-версия не теряла встроенные NUL.
inline void appendSanitized(std::string& out, const unsigned char* begin,
                            const unsigned char* end)
{
    static constexpr char kHex[] = "0123456789ABCDEF";
    for (const unsigned char* p = begin; p != end; ++p) {
        const unsigned char value = *p;
        if (!needsEscape(value)) {
            out.push_back(static_cast<char>(value));
            continue;
        }
        out += "\\x";
        out.push_back(kHex[value >> 4]);
        out.push_back(kHex[value & 0x0F]);
    }
}

inline std::string sanitizeControls(const char* text)
{
    std::string out;
    if (text == nullptr) {
        return out;
    }
    const unsigned char* begin = reinterpret_cast<const unsigned char*>(text);
    appendSanitized(out, begin, begin + std::strlen(text));
    return out;
}

inline std::string sanitizeControls(const std::string& text)
{
    std::string out;
    out.reserve(text.size());
    const unsigned char* begin = reinterpret_cast<const unsigned char*>(text.data());
    appendSanitized(out, begin, begin + text.size());
    return out;
}

/**
 * Возраст события в миллисекундах. После ~24,8 суток uptime разница
 * uint32_t перестаёт помещаться в int32_t и становится отрицательной,
 * поэтому значение ограничивается сверху, а не переполняется.
 */
inline int32_t ageMs(uint32_t now, uint32_t timestamp)
{
    const uint32_t age = now - timestamp;
    const uint32_t limit = static_cast<uint32_t>(std::numeric_limits<int32_t>::max());
    return static_cast<int32_t>(age > limit ? limit : age);
}

} // namespace diagnostics_text

#endif // SSVC_OPEN_CONNECT_SAFE_JSON_TEXT_H
