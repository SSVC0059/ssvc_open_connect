#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <doctest.h>

#include <cstring>
#include <string>

#include "core/DebugLog/DebugLogRing.h"
#include "commons/SafeJsonText.h"

namespace {

std::string redacted(const std::string& input)
{
    char output[512];
    DebugLogRing::redactLine(input.c_str(), input.size(), output, sizeof(output));
    return std::string(output);
}

} // namespace

TEST_CASE("DebugLogRing strips ANSI colour sequences")
{
    const char* input = "\x1b[0;32m[ 445][I][SsvcConnector.cpp:12] hello\x1b[0m";
    char output[128];
    bool truncated = false;
    const std::size_t length =
        DebugLogRing::stripAnsi(input, std::strlen(input), output, sizeof(output), &truncated);
    CHECK_FALSE(truncated);
    CHECK(std::string(output, length) == "[ 445][I][SsvcConnector.cpp:12] hello");
}

TEST_CASE("DebugLogRing parses Arduino and ESP-IDF levels")
{
    const char* info = "[ 445][I][main.cpp:1] info";
    const char* warn = "[ 446][W][main.cpp:2] warn";
    const char* error = "[ 447][E][main.cpp:3] error";
    CHECK(DebugLogRing::parseLevel(info, std::strlen(info)) == DebugLogRing::LEVEL_INFO);
    CHECK(DebugLogRing::parseLevel(warn, std::strlen(warn)) == DebugLogRing::LEVEL_WARN);
    CHECK(DebugLogRing::parseLevel(error, std::strlen(error)) == DebugLogRing::LEVEL_ERROR);

    const char* idfError = "E (447) TAG: error";
    CHECK(DebugLogRing::parseLevel(idfError, std::strlen(idfError)) == DebugLogRing::LEVEL_ERROR);
}

TEST_CASE("DebugLogRing overwrites oldest entries and keeps chronology")
{
    DebugLogRing::Entry storage[3]{};
    DebugLogRing ring(storage, 3);

    for (int i = 1; i <= 5; ++i) {
        const std::string line = "[ " + std::to_string(i) + "][I][test] line " + std::to_string(i);
        CHECK(ring.appendLine(line.c_str(), line.size(), static_cast<uint32_t>(i * 100)));
    }

    CHECK(ring.size() == 3);
    CHECK(ring.overwritten() == 2);

    const std::string text = ring.snapshotText(0, false);
    CHECK(text.find("line 1") == std::string::npos);
    CHECK(text.find("line 2") == std::string::npos);
    CHECK(text.find("line 3") != std::string::npos);
    CHECK(text.find("line 5") != std::string::npos);
}

TEST_CASE("DebugLogRing truncates long lines")
{
    DebugLogRing::Entry storage[2]{};
    DebugLogRing ring(storage, 2);
    const std::string longLine(400, 'A');
    CHECK(ring.appendLine(longLine.c_str(), longLine.size(), 1));

    const DebugLogRing::Entry* entry = ring.at(0);
    REQUIRE(entry != nullptr);
    CHECK((entry->flags & DebugLogRing::FLAG_TRUNCATED) != 0);
    CHECK(entry->len == DebugLogRing::kTextSize - 1);
}

TEST_CASE("DebugLogRing redacts authorization headers and api keys")
{
    const std::string basic = redacted("Authorization: Basic dXNlcjpwYXNz");
    CHECK(basic.find("dXNlcjpwYXNz") == std::string::npos);

    const std::string digest =
        redacted(R"(Authorization: Digest username="u", response="secret")");
    CHECK(digest.find("response=") == std::string::npos);
    CHECK(digest.find("secret") == std::string::npos);

    const std::string apiKey = redacted("X-Api-Key: SECRET123");
    CHECK(apiKey.find("SECRET123") == std::string::npos);

    const std::string plainApiKey = redacted("api-key=SECRET456");
    CHECK(plainApiKey.find("SECRET456") == std::string::npos);

    // Значение без кавычек маскируется до конца поля, а не до первого пробела.
    const std::string spaced = redacted("password: abc def, next");
    CHECK(spaced.find("abc") == std::string::npos);
    CHECK(spaced.find("def") == std::string::npos);
    CHECK(spaced.find("next") != std::string::npos);

    // Экранированная кавычка внутри JSON-значения не считается закрывающей.
    const std::string escaped = redacted(R"({"password":"abc\"def","user":"bob"})");
    CHECK(escaped.find("def") == std::string::npos);
    CHECK(escaped.find("bob") != std::string::npos);
}

TEST_CASE("DebugLogRing snapshot respects max bytes at line boundary")
{
    DebugLogRing::Entry storage[4]{};
    DebugLogRing ring(storage, 4);
    for (int i = 1; i <= 4; ++i) {
        const std::string line = "[ " + std::to_string(i) + "][I][test] line " + std::to_string(i);
        ring.appendLine(line.c_str(), line.size(), static_cast<uint32_t>(i));
    }

    // 24 байта вмещают только последнюю строку (21 байт), но не две.
    const std::string tail = ring.snapshotText(24, false);
    CHECK(tail.size() <= 24);
    CHECK(tail.find("line 4") != std::string::npos);
    CHECK(tail.find("line 3") == std::string::npos);
}

TEST_CASE("DebugLogRing redacts common secrets")
{
    CHECK(redacted("password=secret123").find("secret123") == std::string::npos);
    CHECK(redacted("password=secret123").find("***") != std::string::npos);

    CHECK(redacted(R"({"password":"secret","user":"bob"})").find("secret") == std::string::npos);
    CHECK(redacted(R"({"password":"secret","user":"bob"})").find("bob") != std::string::npos);

    const std::string bearer = redacted("Authorization: Bearer abc.def");
    CHECK(bearer.find("abc.def") == std::string::npos);

    const std::string mqtt = redacted("mqtt://user:pass@broker.local");
    CHECK(mqtt.find("user:pass") == std::string::npos);
    CHECK(mqtt.find("broker.local") != std::string::npos);

    const std::string telegram = redacted("bot123456:AAHsecretToken");
    CHECK(telegram.find("AAHsecretToken") == std::string::npos);

    const std::string token = redacted("token: abc123, next");
    CHECK(token.find("abc123") == std::string::npos);
    CHECK(token.find("next") != std::string::npos);

    const std::string jwt = redacted(
        "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature");
    CHECK(jwt.find("eyJhbGciOiJIUzI1NiJ9") == std::string::npos);

    CHECK(redacted("SSVC connected") == "SSVC connected");
}

TEST_CASE("DebugLogRing escapes control bytes instead of emitting them raw")
{
    // Такой кадр UART раньше попадал в JSON как есть: ArduinoJson не экранирует
    // C0/DEL, и браузерный JSON.parse падал с "Bad control character".
    const std::string input = std::string("A") + '\x01' + '\x1B' + '\n' + '\x7F' + "B\tC";
    const std::string output = redacted(input);

    CHECK(output.find('\x01') == std::string::npos);
    CHECK(output.find('\x1B') == std::string::npos);
    CHECK(output.find('\n') == std::string::npos);
    CHECK(output.find('\x7F') == std::string::npos);
    CHECK(output.find("\\x01") != std::string::npos);
    CHECK(output.find("\\x1B") != std::string::npos);
    CHECK(output.find("\\x0A") != std::string::npos);
    CHECK(output.find("\\x7F") != std::string::npos);
    // Обычная табуляция не является проблемой для JSON и остаётся читаемой.
    CHECK(output.find('\t') != std::string::npos);
    CHECK(output.find("A") != std::string::npos);
    CHECK(output.find("B") != std::string::npos);
}

TEST_CASE("SafeJsonText escapes control bytes and clamps age")
{
    // SSID и параметры команд могут содержать C0/DEL: ArduinoJson отдаёт их
    // сырыми, и JSON.parse в браузере падает.
    CHECK(diagnostics_text::sanitizeControls(std::string("a\x01\x7F" "b")) ==
          std::string("a\\x01\\x7Fb"));
    CHECK(diagnostics_text::sanitizeControls("plain") == "plain");

    // Встроенный NUL не должен обрывать std::string-версию.
    CHECK(diagnostics_text::sanitizeControls(std::string("a\0b", 3)) ==
          std::string("a\\x00b"));

    // После ~24,8 суток uptime разница не должна становиться отрицательной.
    CHECK(diagnostics_text::ageMs(1000, 400) == 600);
    CHECK(diagnostics_text::ageMs(0, 0xFFFFFFFFu) > 0);
}

TEST_CASE("DebugLogRing snapshot reserves extra space without breaking the limit")
{
    DebugLogRing::Entry storage[2]{};
    DebugLogRing ring(storage, 2);
    for (int i = 1; i <= 2; ++i) {
        const std::string line = "[ " + std::to_string(i) + "][I][test] line " + std::to_string(i);
        ring.appendLine(line.c_str(), line.size(), static_cast<uint32_t>(i));
    }

    // Запас под дописываемую строку помещается в лимит: содержимое не меняется.
    const std::string withReserve = ring.snapshotText(200, false, 32);
    const std::string plain = ring.snapshotText(200, false);
    CHECK(withReserve == plain);
    CHECK(withReserve.size() <= 200);

    // Запас не помещается в лимит: снимок всё равно не превышает maxBytes.
    const std::string tight = ring.snapshotText(60, false, 32);
    CHECK(tight.size() <= 60);
}

TEST_CASE("DebugLogRing clear resets counters")
{
    DebugLogRing::Entry storage[2]{};
    DebugLogRing ring(storage, 2);
    const char* one = "[ 1][I][test] one";
    const char* two = "[ 2][I][test] two";
    const char* three = "[ 3][I][test] three";
    CHECK(ring.appendLine(one, std::strlen(one), 1));
    CHECK(ring.appendLine(two, std::strlen(two), 2));
    CHECK(ring.appendLine(three, std::strlen(three), 3));
    CHECK(ring.size() == 2);
    CHECK(ring.overwritten() == 1);

    ring.clear();
    CHECK(ring.size() == 0);
    CHECK(ring.overwritten() == 0);
    CHECK(ring.snapshotText(0, false).empty());
}
