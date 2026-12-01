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

TEST_CASE("SsvcUartApiSpec - SpeedLimits") {
    CHECK(SsvcUartApiSpec::SPEED_TIME_MAX == doctest::Approx(99.9f));
    CHECK(SsvcUartApiSpec::SPEED_PERIOD_MAX == 999);
}

TEST_CASE("SsvcUartApiSpec - IsValidSpeed Valid") {
    CHECK(SsvcUartApiSpec::isValidSpeed(30.0f, 180));
    CHECK(SsvcUartApiSpec::isValidSpeed(99.0f, 100));
    CHECK(SsvcUartApiSpec::isValidSpeed(0.0f, 0));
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
