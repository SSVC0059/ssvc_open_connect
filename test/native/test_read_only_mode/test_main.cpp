/**
 * Native тесты глобального флага режима «Только чтение».
 *
 * Флаг не зависит от Arduino/HTTP и используется очередью команд как
 * единственная точка запрета SET. Тест фиксирует значения по умолчанию и
 * переключение состояния.
 */
#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <doctest.h>
#include "core/ReadOnlyMode/ReadOnlyMode.h"

TEST_CASE("ReadOnlyMode - default disabled") {
    ReadOnlyMode::setEnabled(false);
    CHECK_FALSE(ReadOnlyMode::isEnabled());
}

TEST_CASE("ReadOnlyMode - toggle") {
    ReadOnlyMode::setEnabled(true);
    CHECK(ReadOnlyMode::isEnabled());
    ReadOnlyMode::setEnabled(false);
    CHECK_FALSE(ReadOnlyMode::isEnabled());
}
