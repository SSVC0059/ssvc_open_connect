#ifndef SSVC_OPEN_CONNECT_SSVC_JSON_UTILS_H
#define SSVC_OPEN_CONNECT_SSVC_JSON_UTILS_H

/**
 * SSVC Open Connect
 *
 * Общие помощники разбора JSON-значений для настроек SSVC.
 */

#include <climits>
#include <cmath>
#include "ArduinoJson.h"

/**
 * Извлекает целое число из JSON-значения.
 *
 * JSON не различает «10» и «10.0» как разные типы чисел; спецификация SSVC
 * требует целое значение, поэтому принимаем оба представления, если дробная
 * часть нулевая, и отвергаем дробные.
 */
template <typename Variant>
inline bool jsonToInt(const Variant& value, int& out)
{
  if (value.template is<int>())
  {
    out = value.template as<int>();
    return true;
  }
  if (value.template is<float>())
  {
    const float raw = value.template as<float>();
    if (!std::isfinite(raw) || std::floor(raw) != raw ||
        raw < static_cast<float>(INT_MIN) || raw > static_cast<float>(INT_MAX))
    {
      return false;
    }
    out = static_cast<int>(raw);
    return true;
  }
  return false;
}

#endif // SSVC_OPEN_CONNECT_SSVC_JSON_UTILS_H
