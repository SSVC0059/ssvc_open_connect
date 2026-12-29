/**
 * Native тесты SsvcUartApiSpec (логика без Arduino/ESP32)
 * SSVC0059_V2 UART API v1.10
 *
 * Документация:
 * - docs/ssvc_uart_api_docs.md — описание API, команды, формат SET
 * - https://github.com/SmartModule-ru/ssvc0059_v2_uart_api_docs/blob/v1.10/README.md — спецификация v1.10
 */
#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <doctest.h>
#include <cstdio>
#include "core/SsvcUartApiSpec/SsvcUartApiSpec.h"
#include "core/SsvcApiCapabilities/SsvcApiCapabilities.h"
#include "core/SsvcSettings/SettingsFieldCapabilities.h"

TEST_CASE("SsvcUartApiSpec - SpeedLimits") {
    CHECK(SsvcUartApiSpec::SPEED_TIME_MAX == doctest::Approx(99.9f));
    CHECK(SsvcUartApiSpec::SPEED_PERIOD_MAX == 999);
}

TEST_CASE("SsvcUartApiSpec - IsValidSpeed Valid") {
    CHECK(SsvcUartApiSpec::isValidSpeed(30.0f, 180));
    CHECK(SsvcUartApiSpec::isValidSpeed(99.0f, 100));
    CHECK(SsvcUartApiSpec::isValidSpeed(0.0f, 1));
    CHECK_FALSE(SsvcUartApiSpec::isValidSpeed(0.0f, 0));
    // Округление к 0.1 с: 9.95 печатается как 10.0 и равно периоду.
    // Округление к 0.1 с: 9.96 печатается как 10.0 и равно периоду (для пар open <= period допустимо).
    CHECK(SsvcUartApiSpec::isValidSpeed(9.96f, 10));
}

TEST_CASE("SsvcUartApiSpec - IsValidSpeed TimeExceedsPeriod") {
    CHECK_FALSE(SsvcUartApiSpec::isValidSpeed(100.0f, 99));
}

TEST_CASE("SsvcUartApiSpec - ClampSpeed EnforcesLimits") {
    float t = 150.0f;
    int p = 1500;
    SsvcUartApiSpec::clampSpeed(t, p);
    CHECK(t == doctest::Approx(99.9f));
    CHECK(p == 999);
}

TEST_CASE("SsvcUartApiSpec - ClampSpeed TimeNotExceedPeriod") {
    float t = 80.0f;
    int p = 50;
    SsvcUartApiSpec::clampSpeed(t, p);
    CHECK(t == doctest::Approx(50.0f));
    CHECK(p == 50);
}

TEST_CASE("SsvcUartApiSpec - IsValidHyst") {
    CHECK(SsvcUartApiSpec::isValidHyst(0.25f));
    CHECK(SsvcUartApiSpec::isValidHyst(50.0f));
    CHECK_FALSE(SsvcUartApiSpec::isValidHyst(50.01f));
}

TEST_CASE("SsvcUartApiSpec - API v1.8/v1.9 settings") {
    CHECK(SsvcUartApiSpec::isValidFormula(2));
    CHECK(SsvcUartApiSpec::isValidPredec(0));
    CHECK(SsvcUartApiSpec::isValidPredec(7));
    CHECK(SsvcUartApiSpec::isValidPredec(13));
    CHECK_FALSE(SsvcUartApiSpec::isValidPredec(8));
    CHECK(SsvcUartApiSpec::isValidExtendedHeads(0));
    CHECK(SsvcUartApiSpec::isValidExtendedHeads(1));
    CHECK_FALSE(SsvcUartApiSpec::isValidExtendedHeads(2));
}

TEST_CASE("SsvcUartApiSpec - IsValidDecrement") {
    CHECK(SsvcUartApiSpec::isValidDecrement(20));
    CHECK(SsvcUartApiSpec::isValidDecrement(100));
    CHECK_FALSE(SsvcUartApiSpec::isValidDecrement(101));
}

TEST_CASE("SsvcUartApiSpec - IsValidHeadsTimer") {
    // Контракт: 0…86400, кратно 300. Обработчики SET используют эту проверку,
    // поэтому некратное значение (например, 1530 с) отвергается с 400.
    CHECK(SsvcUartApiSpec::isValidHeadsTimer(0));
    CHECK(SsvcUartApiSpec::isValidHeadsTimer(300));
    CHECK(SsvcUartApiSpec::isValidHeadsTimer(36000));
    CHECK(SsvcUartApiSpec::isValidHeadsTimer(86400));
    CHECK_FALSE(SsvcUartApiSpec::isValidHeadsTimer(301));
    CHECK_FALSE(SsvcUartApiSpec::isValidHeadsTimer(1530));
    CHECK_FALSE(SsvcUartApiSpec::isValidHeadsTimer(86401));
}

TEST_CASE("SsvcUartApiSpec - HeartsTimer seconds/minutes") {
    // SET принимает минуты 0…30, GET_SETTINGS отдаёт секунды 0…1800.
    CHECK(SsvcUartApiSpec::HEARTS_TIMER_MAX_MINUTES == 30);
    CHECK(SsvcUartApiSpec::HEARTS_TIMER_STEP_SECONDS == 60);
    CHECK(SsvcUartApiSpec::HEARTS_TIMER_MAX_SECONDS == 1800);

    CHECK(SsvcUartApiSpec::isValidHeartsTimerSeconds(0));
    CHECK(SsvcUartApiSpec::isValidHeartsTimerSeconds(600));
    CHECK(SsvcUartApiSpec::isValidHeartsTimerSeconds(1800));
    CHECK_FALSE(SsvcUartApiSpec::isValidHeartsTimerSeconds(90));
    CHECK_FALSE(SsvcUartApiSpec::isValidHeartsTimerSeconds(1830));

    CHECK(SsvcUartApiSpec::heartsTimerMinutes(600) == 10);
    CHECK(SsvcUartApiSpec::heartsTimerMinutes(1800) == 30);
}

TEST_CASE("SsvcUartApiSpec - HeadsTimer normalization") {
    // Профиль может принести некратное 300 значение: builder округляет его
    // к ближайшему допустимому, чтобы SET не был отвергнут контроллером.
    CHECK(SsvcUartApiSpec::normalizeHeadsTimer(0) == 0);
    CHECK(SsvcUartApiSpec::normalizeHeadsTimer(300) == 300);
    CHECK(SsvcUartApiSpec::normalizeHeadsTimer(301) == 300);
    CHECK(SsvcUartApiSpec::normalizeHeadsTimer(1530) == 1500);
    CHECK(SsvcUartApiSpec::normalizeHeadsTimer(86399) == 86400);
    CHECK(SsvcUartApiSpec::normalizeHeadsTimer(86401) == 86400);
}

TEST_CASE("SsvcUartApiSpec - StartDelay limits") {
    // UART API: start_delay — целое число секунд 0…18000 (в интерфейсе может
    // показываться как 00:00…300:00).
    CHECK(SsvcUartApiSpec::START_DELAY_MIN == 0);
    CHECK(SsvcUartApiSpec::START_DELAY_MAX == 18000);
    CHECK(SsvcUartApiSpec::START_DELAY_STEP == 1);
    CHECK(SsvcUartApiSpec::START_DELAY_MAX_MINUTES == 300);
    CHECK(SsvcUartApiSpec::isValidStartDelay(0));
    CHECK(SsvcUartApiSpec::isValidStartDelay(60));
    CHECK(SsvcUartApiSpec::isValidStartDelay(18000));
    CHECK_FALSE(SsvcUartApiSpec::isValidStartDelay(-1));
    CHECK_FALSE(SsvcUartApiSpec::isValidStartDelay(18001));
    CHECK(SsvcUartApiSpec::normalizeStartDelay(-5) == 0);
    CHECK(SsvcUartApiSpec::normalizeStartDelay(1230) == 1230);
    CHECK(SsvcUartApiSpec::normalizeStartDelay(18001) == 18000);
}

TEST_CASE("SsvcUartApiSpec - TankMmhg integer limits") {
    // SET tank_mmhg — целое число 0…50 (не float).
    CHECK(SsvcUartApiSpec::isValidTankMmhgInt(0));
    CHECK(SsvcUartApiSpec::isValidTankMmhgInt(50));
    CHECK_FALSE(SsvcUartApiSpec::isValidTankMmhgInt(-1));
    CHECK_FALSE(SsvcUartApiSpec::isValidTankMmhgInt(51));
    CHECK(SsvcUartApiSpec::isValidTankMmhg(50.0f));
    CHECK_FALSE(SsvcUartApiSpec::isValidTankMmhg(50.1f));
}

TEST_CASE("SsvcUartApiSpec - Release openings and heads period") {
    // release_speed и heads_final: 0…99.9 и строго меньше периода голов.
    CHECK(SsvcUartApiSpec::isValidReleaseOpening(0.0f, 10));
    CHECK(SsvcUartApiSpec::isValidReleaseOpening(9.9f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidReleaseOpening(10.0f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidReleaseOpening(10.1f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidReleaseOpening(-0.1f, 10));
    CHECK(SsvcUartApiSpec::isValidReleaseOpening(99.9f, 120));
    CHECK_FALSE(SsvcUartApiSpec::isValidReleaseOpening(99.9f, 50));
    // 9.95 печатается как 10.0 — равенство периоду недопустимо.
    CHECK_FALSE(SsvcUartApiSpec::isValidReleaseOpening(9.96f, 10));
    // Период ещё не известен (<= 0) — проверяется только диапазон 0…99.9.
    CHECK(SsvcUartApiSpec::isValidReleaseOpening(0.0f, 0));
    CHECK(SsvcUartApiSpec::isValidReleaseOpening(5.0f, 0));
    CHECK_FALSE(SsvcUartApiSpec::isValidReleaseOpening(100.0f, 0));

    CHECK(SsvcUartApiSpec::maxReleaseOpening(120) == doctest::Approx(99.9f));
    CHECK(SsvcUartApiSpec::maxReleaseOpening(50) == doctest::Approx(49.9f));
    CHECK(SsvcUartApiSpec::maxReleaseOpening(1) == doctest::Approx(0.9f));
    CHECK(SsvcUartApiSpec::maxReleaseOpening(0) == doctest::Approx(99.9f));
}

TEST_CASE("SsvcUartApiSpec - Temperatures, valve bandwidth, step params") {
    CHECK(SsvcUartApiSpec::isValidTemp(0.0f));
    CHECK(SsvcUartApiSpec::isValidTemp(110.0f));
    CHECK_FALSE(SsvcUartApiSpec::isValidTemp(110.1f));
    CHECK_FALSE(SsvcUartApiSpec::isValidTemp(-0.1f));

    CHECK(SsvcUartApiSpec::isValidFormulaStartTemp(84.0f));
    CHECK(SsvcUartApiSpec::isValidFormulaStartTemp(100.0f));
    CHECK_FALSE(SsvcUartApiSpec::isValidFormulaStartTemp(83.9f));
    CHECK_FALSE(SsvcUartApiSpec::isValidFormulaStartTemp(100.1f));

    CHECK(SsvcUartApiSpec::isValidValveBw(0));
    CHECK(SsvcUartApiSpec::isValidValveBw(20000));
    CHECK_FALSE(SsvcUartApiSpec::isValidValveBw(-1));
    CHECK_FALSE(SsvcUartApiSpec::isValidValveBw(20001));

    CHECK(SsvcUartApiSpec::isValidHyst(0.0f));
    CHECK(SsvcUartApiSpec::isValidHyst(50.0f));
    CHECK_FALSE(SsvcUartApiSpec::isValidHyst(50.01f));

    CHECK(SsvcUartApiSpec::isValidStepTemp(110.0f));
    CHECK_FALSE(SsvcUartApiSpec::isValidStepTemp(110.1f));
    CHECK(SsvcUartApiSpec::isValidStepHysteresis(0.06f));
    CHECK(SsvcUartApiSpec::isValidStepHysteresis(50.06f));
    CHECK_FALSE(SsvcUartApiSpec::isValidStepHysteresis(0.05f));
    CHECK_FALSE(SsvcUartApiSpec::isValidStepHysteresis(50.07f));
    CHECK(SsvcUartApiSpec::isValidStepTimer(86400));
    CHECK_FALSE(SsvcUartApiSpec::isValidStepTimer(86401));
}

TEST_CASE("SsvcUartApiSpec - ParallelV3 points") {
    CHECK(SsvcUartApiSpec::PARALLEL_V3_RANGES == 4);
    CHECK(SsvcUartApiSpec::isValidParallelV3Point(0.0f, 0.4f, 10));
    CHECK(SsvcUartApiSpec::isValidParallelV3Point(99.9f, 99.9f, 999));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3Point(84.0f, 10.0f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3Point(84.0f, 9.96f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3Point(100.0f, 0.5f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3Point(84.0f, 100.0f, 500));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3Point(84.0f, 0.5f, 1000));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3Point(84.0f, 0.5f, 0));

    // Первый диапазон: температура игнорируется, проверяются открытие и период.
    CHECK(SsvcUartApiSpec::isValidParallelV3FirstPoint(0.4f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3FirstPoint(10.0f, 10));
    CHECK_FALSE(SsvcUartApiSpec::isValidParallelV3FirstPoint(0.5f, 0));
}

TEST_CASE("SsvcUartApiSpec - Tails branch version") {
    CHECK(SsvcUartApiSpec::isTailsBranchVersion("2.2"));
    CHECK(SsvcUartApiSpec::isTailsBranchVersion("2.2.55"));
    CHECK(SsvcUartApiSpec::isTailsBranchVersion("2.2.0-beta"));
    CHECK_FALSE(SsvcUartApiSpec::isTailsBranchVersion("2.3.28"));
    CHECK_FALSE(SsvcUartApiSpec::isTailsBranchVersion("2.20.1"));
    CHECK_FALSE(SsvcUartApiSpec::isTailsBranchVersion(""));
    CHECK_FALSE(SsvcUartApiSpec::isTailsBranchVersion("2"));
}

TEST_CASE("SsvcUartApiSpec - Branch specific SET params") {
    // Версия API у 2.2.* и 2.3.* одна, набор полей разный. Поле чужой ветки
    // контроллер не принимает, поэтому очередь обязана его отбросить.
    CHECK(SsvcUartApiSpec::isTailsBranchSetParam("tails"));
    CHECK(SsvcUartApiSpec::isTailsBranchSetParam("tails_temp"));
    CHECK(SsvcUartApiSpec::isTailsBranchSetParam("parallel_v1"));
    CHECK(SsvcUartApiSpec::isTailsBranchSetParam("parallel_v3"));
    CHECK_FALSE(SsvcUartApiSpec::isTailsBranchSetParam("heads"));
    CHECK_FALSE(SsvcUartApiSpec::isTailsBranchSetParam("late_heads"));

    CHECK(SsvcUartApiSpec::isLateHeadsBranchSetParam("late_heads"));
    CHECK(SsvcUartApiSpec::isLateHeadsBranchSetParam("late_heads_timer"));
    CHECK(SsvcUartApiSpec::isLateHeadsBranchSetParam("release_speed"));
    CHECK(SsvcUartApiSpec::isLateHeadsBranchSetParam("release_timer"));
    CHECK(SsvcUartApiSpec::isLateHeadsBranchSetParam("heads_final"));
    CHECK(SsvcUartApiSpec::isLateHeadsBranchSetParam("extended_heads"));
    CHECK(SsvcUartApiSpec::isLateHeadsBranchSetParam("parallel"));
    CHECK_FALSE(SsvcUartApiSpec::isLateHeadsBranchSetParam("tails"));
    CHECK_FALSE(SsvcUartApiSpec::isLateHeadsBranchSetParam("hearts"));
}

TEST_CASE("SsvcUartApiSpec - IsSetParamAllowedOnBranch") {
    // 2.3.* (подголовники): хвостовые поля недопустимы, общие — допустимы.
    CHECK(SsvcUartApiSpec::isSetParamAllowedOnBranch("heads", false));
    CHECK(SsvcUartApiSpec::isSetParamAllowedOnBranch("hyst", false));
    CHECK(SsvcUartApiSpec::isSetParamAllowedOnBranch("late_heads", false));
    CHECK(SsvcUartApiSpec::isSetParamAllowedOnBranch("parallel", false));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("tails", false));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("tails_temp", false));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("parallel_v1", false));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("parallel_v3", false));

    // 2.2.* (хвосты): зеркально.
    CHECK(SsvcUartApiSpec::isSetParamAllowedOnBranch("heads", true));
    CHECK(SsvcUartApiSpec::isSetParamAllowedOnBranch("tails", true));
    CHECK(SsvcUartApiSpec::isSetParamAllowedOnBranch("parallel_v3", true));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("late_heads", true));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("release_timer", true));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("heads_final", true));
    CHECK_FALSE(SsvcUartApiSpec::isSetParamAllowedOnBranch("parallel", true));
}

TEST_CASE("SsvcUartApiSpec - ParseSpeedParam") {
    float t;
    int p;
    CHECK(SsvcUartApiSpec::parseSpeedParam("[30.0,180]", t, p));
    CHECK(t == doctest::Approx(30.0f));
    CHECK(p == 180);
}

TEST_CASE("SsvcUartApiSpec - SetCommandFormat") {
    char buf[64];
    std::snprintf(buf, sizeof(buf), "heads=[%.1f,%d]", 30.0f, 180);
    CHECK(std::string(buf) == "heads=[30.0,180]");
}

TEST_CASE("SsvcUartApiSpec - ParseApiVersion rejects comma separator") {
    SsvcUartApiSpec::ApiVersion version;
    CHECK_FALSE(SsvcUartApiSpec::parseApiVersion("1,7", version));
    CHECK(SsvcUartApiSpec::parseApiVersion("1.10", version));
    CHECK(version.code() == 110);
}

TEST_CASE("SettingsFieldCapabilities - GET_SETTINGS keys registry") {
    // Реестр покрывает все поля GET_SETTINGS, включая справочные
    // (tp2_shift, tp_filter) и историческое autoresume. При добавлении поля в
    // протокол или появлении обработчика SET список правится в одном месте.
    using namespace SettingsFieldCapabilities;
    CHECK(GET_SETTINGS_KEY_COUNT == 41);
    CHECK(isGetSettingsKey("heads"));
    CHECK(isGetSettingsKey("tp2_shift"));
    CHECK(isGetSettingsKey("tp_filter"));
    CHECK(isGetSettingsKey("autoresume"));
    CHECK(isGetSettingsKey("backlight"));
    CHECK_FALSE(isGetSettingsKey("unknown_field"));
    CHECK_FALSE(isGetSettingsKey("s_temp"));

    int unique = 0;
    for (int i = 0; i < GET_SETTINGS_KEY_COUNT; ++i) {
        bool seen = false;
        for (int j = 0; j < i; ++j) {
            if (std::string(GET_SETTINGS_KEYS[i]) == GET_SETTINGS_KEYS[j]) {
                seen = true;
                break;
            }
        }
        if (!seen) ++unique;
    }
    CHECK(unique == GET_SETTINGS_KEY_COUNT);
}

TEST_CASE("SsvcUartApiSpec - target API version is consistent with GET_LOG") {
    SsvcUartApiSpec::ApiVersion parsed;
    REQUIRE(SsvcUartApiSpec::parseApiVersion(SSVC_API_VERSION_TARGET, parsed));
    // Строка SSVC_API_VERSION_TARGET и fallback targetApiVersion() не должны
    // разъезжаться: версия участвует в гейтах возможностей.
    CHECK(parsed == SsvcApiCapabilities::targetApiVersion());
    // GET_LOG запрашивается только у устройства не старее своей минимальной
    // версии: при подъёме целевой версии константа обязана остаться ниже.
    CHECK(parsed.code() >= SsvcLogProtocol::GET_LOG_MIN_API_VERSION_CODE);
}
