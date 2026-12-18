/**
 * SSVC0059_V2 UART API Specification (v1.10)
 * https://github.com/SmartModule-ru/ssvc0059_v2_uart_api_docs/blob/v1.10/README.md
 *
 * Константы и валидация по спецификации API.
 * Используется для тестов и проверки соответствия форматов.
 */
#ifndef SSVC_UART_API_SPEC_H
#define SSVC_UART_API_SPEC_H

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>

namespace SsvcUartApiSpec {

// === Ограничения API (из документации) ===

// heads, hearts, late_heads, tails, parallel, parallel_v1, s_speed
constexpr float SPEED_TIME_MAX = 99.9f;
constexpr int SPEED_PERIOD_MIN = 1;
constexpr int SPEED_PERIOD_MAX = 999;

// hyst
constexpr float HYST_MIN = 0.0f;
constexpr float HYST_MAX = 50.0f;

// decrement
constexpr int DECREMENT_MIN = 0;
constexpr int DECREMENT_MAX = 100;

// tank_mmhg
constexpr float TANK_MMHG_MIN = 0.0f;
constexpr float TANK_MMHG_MAX = 50.0f;
constexpr int TANK_MMHG_INT_MIN = 0;
constexpr int TANK_MMHG_INT_MAX = 50;

// heads_timer, late_heads_timer (кратно 300)
constexpr unsigned int HEADS_TIMER_MAX = 86400;
constexpr unsigned int HEADS_TIMER_STEP = 300;

// hearts_timer
// SET принимает минуты (0…30), GET_SETTINGS отдаёт секунды (0…1800).
// Каноническое значение OpenConnect — секунды, шаг 60 с (целые минуты).
constexpr unsigned int HEARTS_TIMER_MAX_MINUTES = 30;
constexpr unsigned int HEARTS_TIMER_STEP_SECONDS = 60;
constexpr unsigned int HEARTS_TIMER_MAX_SECONDS =
    HEARTS_TIMER_MAX_MINUTES * HEARTS_TIMER_STEP_SECONDS;

// start_delay (UART API: целое число секунд; в UI контроллера — мин:сек)
constexpr unsigned int START_DELAY_MIN = 0;
constexpr unsigned int START_DELAY_MAX = 18000;
constexpr unsigned int START_DELAY_STEP = 1;
constexpr unsigned int START_DELAY_MAX_MINUTES = START_DELAY_MAX / 60;

// hearts_finish_temp, tails_temp, formula_start_temp
constexpr float TEMP_MAX = 110.0f;
constexpr float FORMULA_START_TEMP_MIN = 84.0f;
constexpr float FORMULA_START_TEMP_MAX = 100.0f;

// valve_bw
constexpr int VALVE_BW_MAX = 20000;

// release_timer
constexpr int RELEASE_TIMER_MAX = 1200;

// release_speed / heads_final
constexpr float RELEASE_OPENING_MAX = 99.9f;

// parallel_v3: 4 диапазона (по спецификации и инструкциям SSVC 2.2.*)
constexpr int PARALLEL_V3_RANGES = 4;

// оперативные параметры текущего этапа
constexpr float STEP_TEMP_MAX = 110.0f;
constexpr float STEP_HYST_MIN = 0.06f;
constexpr float STEP_HYST_MAX = 50.06f;
constexpr unsigned int STEP_TIMER_MAX = 86400;

// Максимальная длина строки SET (включая \n и \0)
constexpr size_t SET_CMD_MAX_LEN = 300;

// Команды UART API
#define SSVC_CMD_AT "AT"
#define SSVC_CMD_NEXT "NEXT"
#define SSVC_CMD_PAUSE "PAUSE"
#define SSVC_CMD_RESUME "RESUME"
#define SSVC_CMD_STOP "STOP"
#define SSVC_CMD_START "START"
#define SSVC_CMD_STATUS "STATUS"
#define SSVC_CMD_VERSION "VERSION"
#define SSVC_CMD_GET_SETTINGS "GET_SETTINGS"
#define SSVC_CMD_SET "SET"
#define SSVC_CMD_GET_LOG "GET_LOG"

// === Валидация (соответствие API) ===

/** Округление времени открытия к шагу 0.1 с — так его печатает SET. */
inline float roundToTenth(float v) {
    return std::round(v * 10.0f) / 10.0f;
}

/** Проверка: время_включения ≤ 99.9, период 1…999, время_включения ≤ период */
inline bool isValidSpeed(float timeTurnOn, int period) {
    return std::isfinite(timeTurnOn) && timeTurnOn >= 0.0f &&
           timeTurnOn <= SPEED_TIME_MAX && period >= SPEED_PERIOD_MIN &&
           period <= SPEED_PERIOD_MAX &&
           roundToTenth(timeTurnOn) <= static_cast<float>(period);
}

/** Ограничение значения speed по API */
inline void clampSpeed(float& timeTurnOn, int& period) {
    timeTurnOn = roundToTenth(
        std::min(std::max(timeTurnOn, 0.0f), SPEED_TIME_MAX));
    period = std::min(std::max(period, SPEED_PERIOD_MIN), SPEED_PERIOD_MAX);
    if (timeTurnOn > static_cast<float>(period)) {
        timeTurnOn = static_cast<float>(period);
    }
}

/** Проверка hyst: 0..50.0 */
inline bool isValidHyst(float v) {
    return std::isfinite(v) && v >= HYST_MIN && v <= HYST_MAX;
}

/** Проверка decrement: 0..100 */
inline bool isValidDecrement(int v) {
    return v >= DECREMENT_MIN && v <= DECREMENT_MAX;
}

/** Проверка tank_mmhg (SET): целое 0..50 */
inline bool isValidTankMmhgInt(int v) {
    return v >= TANK_MMHG_INT_MIN && v <= TANK_MMHG_INT_MAX;
}

/** Проверка tank_mmhg: 0..50 */
inline bool isValidTankMmhg(float v) {
    return std::isfinite(v) && v >= TANK_MMHG_MIN && v <= TANK_MMHG_MAX;
}

/** Проверка heads_timer: 0..86400, кратно 300 */
inline bool isValidHeadsTimer(unsigned int v) {
    return v <= HEADS_TIMER_MAX && (v % HEADS_TIMER_STEP) == 0;
}

/** Приведение heads_timer/late_heads_timer к контракту: 0…86400, кратно 300. */
inline unsigned int normalizeHeadsTimer(unsigned int v) {
    if (v > HEADS_TIMER_MAX) {
        v = HEADS_TIMER_MAX;
    }
    if (v == 0) {
        return 0;
    }
    const unsigned int rounded =
        ((v + HEADS_TIMER_STEP / 2) / HEADS_TIMER_STEP) * HEADS_TIMER_STEP;
    return rounded > HEADS_TIMER_MAX ? HEADS_TIMER_MAX : rounded;
}

/**
 * Проверка hearts_timer в канонических секундах: 0..1800, кратно 60.
 *
 * В SET значение уходит целыми минутами, поэтому нецелая минута — ошибка.
 */
inline bool isValidHeartsTimerSeconds(unsigned int seconds) {
    return seconds <= HEARTS_TIMER_MAX_SECONDS &&
           (seconds % HEARTS_TIMER_STEP_SECONDS) == 0;
}

/** Перевод канонических секунд hearts_timer в минуты для SET. */
inline unsigned int heartsTimerMinutes(unsigned int seconds) {
    return seconds / HEARTS_TIMER_STEP_SECONDS;
}

/** Проверка formula: 0, 1 или 2 */
inline bool isValidFormula(int v) {
    return v == 0 || v == 1 || v == 2;
}

/** Проверка tails_temp / hearts_finish_temp: 0..110 */
inline bool isValidTemp(float v) {
    return std::isfinite(v) && v >= 0.0f && v <= TEMP_MAX;
}

/** Проверка formula_start_temp: 84..100 */
inline bool isValidFormulaStartTemp(float v) {
    return std::isfinite(v) && v >= FORMULA_START_TEMP_MIN &&
           v <= FORMULA_START_TEMP_MAX;
}

/** Проверка пропускной способности клапана: 0..20000 */
inline bool isValidValveBw(int v) {
    return v >= 0 && v <= VALVE_BW_MAX;
}

/** Проверка release_timer/start_delay: целое в документированном диапазоне. */
inline bool isValidTimerValue(int v, const unsigned int maxValue) {
    return v >= 0 && static_cast<unsigned int>(v) <= maxValue;
}

/** Проверка start_delay: целое 0…18000 с. */
inline bool isValidStartDelay(int v) {
    return v >= static_cast<int>(START_DELAY_MIN) &&
           static_cast<unsigned int>(v) <= START_DELAY_MAX;
}

/** Кламп start_delay к контракту API: целое 0…18000 с. */
inline unsigned int normalizeStartDelay(int v) {
    if (v <= static_cast<int>(START_DELAY_MIN)) {
        return START_DELAY_MIN;
    }
    if (static_cast<unsigned int>(v) > START_DELAY_MAX) {
        return START_DELAY_MAX;
    }
    return static_cast<unsigned int>(v);
}

/** Проверка s_temp: 0..110 */
inline bool isValidStepTemp(float v) {
    return std::isfinite(v) && v >= 0.0f && v <= STEP_TEMP_MAX;
}

/** Проверка s_hyst: 0.06..50.06 */
inline bool isValidStepHysteresis(float v) {
    return std::isfinite(v) && v >= STEP_HYST_MIN && v <= STEP_HYST_MAX;
}

/** Проверка s_timer: 0..86400 */
inline bool isValidStepTimer(unsigned int v) {
    return v <= STEP_TIMER_MAX;
}

/** Проверка release_speed/heads_final по диапазону 0…99.9. */
inline bool isValidReleaseOpeningValue(float v) {
    return std::isfinite(v) && v >= 0.0f && v <= RELEASE_OPENING_MAX;
}

/**
 * Проверка release_speed/heads_final: 0…99.9 и строго меньше периода голов.
 *
 * Документация возлагает контроль этого отношения на передающую сторону:
 * «значение должно быть меньше периода этапа отбора голов». Сравниваем
 * округлённое к 0.1 значение: именно в таком виде оно уходит в SET.
 * `headsPeriod <= 0` означает, что период ещё неизвестен — тогда проверяется
 * только диапазон 0…99.9.
 */
inline bool isValidReleaseOpening(float v, int headsPeriod) {
    if (!isValidReleaseOpeningValue(v)) {
        return false;
    }
    if (headsPeriod <= 0) {
        return true;
    }
    return roundToTenth(v) < static_cast<float>(headsPeriod);
}

/** Максимальное значение release_speed/heads_final для периода голов. */
inline float maxReleaseOpening(int headsPeriod) {
    if (headsPeriod <= 0) {
        return RELEASE_OPENING_MAX;
    }
    const float limit = static_cast<float>(headsPeriod) - 0.1f;
    if (limit <= 0.0f) {
        return 0.0f;
    }
    return std::min(limit, RELEASE_OPENING_MAX);
}

/**
 * Проверка первого диапазона parallel_v3.
 *
 * Его температура всегда 0 °C и контроллером игнорируется, поэтому проверяются
 * только открытие и период.
 */
inline bool isValidParallelV3FirstPoint(float openTime, int period) {
    return isValidSpeed(openTime, period) &&
           roundToTenth(openTime) < static_cast<float>(period);
}

/** Проверка точки parallel_v3: температура/открытие/период и открытие < период. */
inline bool isValidParallelV3Point(float temperature, float openTime, int period) {
    return std::isfinite(temperature) && temperature >= 0.0f &&
           temperature <= SPEED_TIME_MAX && isValidParallelV3FirstPoint(openTime, period);
}

/** Проверка предекремента: 0, 7 или 13 */
inline bool isValidPredec(int v) {
    return v == 0 || v == 7 || v == 13;
}

/** Проверка режима extended_heads: 0 или 1 */
inline bool isValidExtendedHeads(int v) {
    return v == 0 || v == 1;
}

// === Ветки прошивки ===
//
// У 2.2.* этап отбора заканчивается хвостами, у 2.3.* — подголовниками.
// Версия API у обеих веток одна (1.10), поэтому одной проверки версии мало:
// поле чужой ветки контроллер не принимает, и SET молча теряется.

/**
 * Версия прошивки SSVC принадлежит ветке с хвостами (2.2.*).
 *
 * Сравниваем major.minor как компоненты, а не префикс строки: иначе версия
 * 2.20.* ошибочно попала бы в ветку 2.2.*. Ветка 2.3.* (и любая другая) —
 * «без хвостов» (подголовники).
 */
inline bool isTailsBranchVersion(const std::string& version) {
    const std::size_t firstDot = version.find('.');
    if (firstDot == std::string::npos) {
        return false;
    }
    const std::size_t secondDot = version.find('.', firstDot + 1);
    const std::string major = version.substr(0, firstDot);
    const std::string minor = secondDot == std::string::npos
                                  ? version.substr(firstDot + 1)
                                  : version.substr(firstDot + 1, secondDot - firstDot - 1);
    return major == "2" && minor == "2";
}

/** Параметр SET, существующий только у ветки с хвостами (2.2.*). */
inline bool isTailsBranchSetParam(const std::string& key) {
    return key == "tails" || key == "tails_temp" || key == "parallel_v1" ||
           key == "parallel_v3";
}

/** Параметр SET, существующий только у ветки с подголовниками (2.3.*). */
inline bool isLateHeadsBranchSetParam(const std::string& key) {
    return key == "late_heads" || key == "late_heads_timer" || key == "release_speed" ||
           key == "release_timer" || key == "heads_final" || key == "extended_heads" ||
           key == "parallel";
}

/**
 * Допустим ли параметр SET на ветке прошивки.
 *
 * @param key имя параметра без значения ("tails", "heads")
 * @param tailsBranch true — ветка 2.2.* (хвосты), false — 2.3.* (подголовники)
 */
inline bool isSetParamAllowedOnBranch(const std::string& key, const bool tailsBranch) {
    return tailsBranch ? !isLateHeadsBranchSetParam(key) : !isTailsBranchSetParam(key);
}

/** Парсинг формата [time,period] — возвращает true если строка соответствует */
inline bool parseSpeedParam(const char* param, float& outTime, int& outPeriod) {
    if (!param) return false;
    return std::sscanf(param, "[%f,%d]", &outTime, &outPeriod) == 2;
}

// === Версионирование API ===

// Версия API кодируется целым числом major * 100 + minor.
// Дробное представление недопустимо: "1.10" как float равно 1.1, то есть меньше
// "1.7", из-за чего любое сравнение версий ломается на двузначном minor.
constexpr int API_VERSION_MINOR_LIMIT = 99;

struct ApiVersion {
    uint8_t major;
    uint8_t minor;

    // C++11: структура со значениями по умолчанию агрегатом не является,
    // поэтому конструкторы заданы явно — иначе ApiVersion{1, 7} не компилируется.
    constexpr ApiVersion() : major(0), minor(0) {}

    constexpr ApiVersion(const uint8_t majorValue, const uint8_t minorValue)
        : major(majorValue), minor(minorValue) {}

    constexpr int code() const {
        return static_cast<int>(major) * 100 + static_cast<int>(minor);
    }

    constexpr bool isSet() const { return major != 0 || minor != 0; }
};

constexpr ApiVersion API_VERSION_UNKNOWN{0, 0};

constexpr bool operator==(const ApiVersion& lhs, const ApiVersion& rhs) {
    return lhs.code() == rhs.code();
}

constexpr bool operator!=(const ApiVersion& lhs, const ApiVersion& rhs) {
    return lhs.code() != rhs.code();
}

constexpr bool operator<(const ApiVersion& lhs, const ApiVersion& rhs) {
    return lhs.code() < rhs.code();
}

constexpr bool operator>(const ApiVersion& lhs, const ApiVersion& rhs) {
    return lhs.code() > rhs.code();
}

constexpr bool operator<=(const ApiVersion& lhs, const ApiVersion& rhs) {
    return lhs.code() <= rhs.code();
}

constexpr bool operator>=(const ApiVersion& lhs, const ApiVersion& rhs) {
    return lhs.code() >= rhs.code();
}

/**
 * Строгий разбор версии вида "1.10" или " 1.7 ".
 * Отвергает пустую строку, версию без minor ("1"), лишние символы ("1.7.2"),
 * нечисловой minor ("1.x") и minor больше 99.
 */
inline bool parseApiVersion(const char* text, ApiVersion& out) {
    if (text == nullptr) {
        return false;
    }

    const char* cursor = text;
    while (*cursor == ' ' || *cursor == '\t') {
        ++cursor;
    }

    int major = 0;
    int majorDigits = 0;
    while (*cursor >= '0' && *cursor <= '9') {
        major = major * 10 + (*cursor - '0');
        ++cursor;
        if (++majorDigits > 3) {
            return false;
        }
    }
    if (majorDigits == 0) {
        return false;
    }

    // Разделитель только точка: запятая — это разделитель списка параметров
    // SET ("1,7" должно читаться как ошибка, а не как версия 1.7).
    if (*cursor != '.') {
        return false;
    }
    ++cursor;

    int minor = 0;
    int minorDigits = 0;
    while (*cursor >= '0' && *cursor <= '9') {
        minor = minor * 10 + (*cursor - '0');
        ++cursor;
        if (++minorDigits > 2) {
            return false;
        }
    }
    if (minorDigits == 0) {
        return false;
    }

    while (*cursor == ' ' || *cursor == '\t' || *cursor == '\r' || *cursor == '\n') {
        ++cursor;
    }
    if (*cursor != '\0') {
        return false;
    }

    if (major > 255 || minor > API_VERSION_MINOR_LIMIT) {
        return false;
    }

    out.major = static_cast<uint8_t>(major);
    out.minor = static_cast<uint8_t>(minor);
    return true;
}

inline bool parseApiVersion(const std::string& text, ApiVersion& out) {
    return parseApiVersion(text.c_str(), out);
}

/** Код версии из строки; 0 означает «версия неизвестна или не распознана». */
inline int apiVersionCode(const char* text) {
    ApiVersion version;
    return parseApiVersion(text, version) ? version.code() : 0;
}

inline int apiVersionCode(const std::string& text) {
    return apiVersionCode(text.c_str());
}

/** Форматирование версии для вывода: "1.10". */
inline std::string formatApiVersion(const ApiVersion& version) {
    return std::to_string(static_cast<unsigned>(version.major)) + "." +
           std::to_string(static_cast<unsigned>(version.minor));
}

/** Форматирование кода версии; для 0 возвращает пустую строку. */
inline std::string formatApiVersionCode(const int code) {
    if (code <= 0) {
        return "";
    }
    return formatApiVersion(ApiVersion{static_cast<uint8_t>(code / 100),
                                      static_cast<uint8_t>(code % 100)});
}

} // namespace SsvcUartApiSpec

#endif // SSVC_UART_API_SPEC_H
