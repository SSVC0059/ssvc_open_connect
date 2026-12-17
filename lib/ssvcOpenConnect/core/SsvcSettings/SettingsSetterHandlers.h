#ifndef SSVCOPENCONNECT_SETTINGSHANDLERS_H
#define SSVCOPENCONNECT_SETTINGSHANDLERS_H

/**
*   SSVC Open Connect
 *
 *   A firmware for ESP32 to interface with SSVC 0059 distillation controller
 *   via UART protocol. Features a responsive SvelteKit web interface for
 *   monitoring and controlling the distillation process.
 *   https://github.com/SSVC0059/ssvc_open_connect
 *
 *   Copyright (C) 2024 SSVC Open Connect Contributors
 *
 *   This software is independent and not affiliated with SSVC0059 company.
 *   All Rights Reserved. This software may be modified and distributed under
 *   the terms of the LGPL v3 license. See the LICENSE file for details.
 *
 *   Disclaimer: Use at your own risk. High voltage safety precautions required.
 **/

#include <algorithm>
#include <climits>
#include <cmath>
#include <functional>
#include <map>
#include <memory>
#include <vector>
#include <WString.h>
#include "ArduinoJson.h"

#include "core/SsvcSettings/SsvcSettings.h"
#include "core/SsvcSettings/SsvcJsonUtils.h"
#include "core/SsvcUartApiSpec/SsvcUartApiSpec.h"

class ParamHandler
{
public:
  virtual ~ParamHandler() = default;

  virtual bool handle(SsvcSettings::Builder& builder,
                      const JsonVariant& value) const = 0;
};

// Обработчик для параметров с двумя значениями (массив из float и int)
// (например, heads=[99.0, 100])
class TwoValueHandler : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, float, int)>;

  explicit TwoValueHandler(Setter setter) : _setter(std::move(setter))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    if (!value.is<JsonArray>() || value.size() != 2)
      return false;
    int period = 0;
    if (!value[0].is<float>() || !jsonToInt(value[1], period))
      return false;
    ESP_LOGV("TwoValueHandler", "value: %s", value.as<String>().c_str());

    const auto timeTurnOn = value[0].as<float>();
    // Все парные параметры (heads, late_heads, hearts, tails, parallel*,
    // s_speed) подчиняются одному контракту скорости отбора.
    if (!SsvcUartApiSpec::isValidSpeed(timeTurnOn, period))
    {
      ESP_LOGE("TwoValueHandler", "Speed [%f,%d] is out of API limits",
               timeTurnOn, period);
      return false;
    }

    _setter(builder, timeTurnOn, period);
    return true;
  }

private:
  Setter _setter;
};

// Обработчик для параметров с одним float значением (например, hyst=0.25)
class SingleFloatHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, float)>;
  using Validator = std::function<bool(SsvcSettings::Builder&, float)>;

  explicit SingleFloatHandler(Setter setter, Validator validator = nullptr)
    : _setter(std::move(setter)), _validator(std::move(validator))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    if (!value.is<float>())
      return false;
    ESP_LOGV("SingleFloatHandler", "value: %s", value.as<String>().c_str());

    const auto val = value.as<float>();
    if (_validator && !_validator(builder, val))
    {
      ESP_LOGE("SingleFloatHandler", "Value %f rejected by API limits", val);
      return false;
    }

    _setter(builder, val);
    return true;
  }

private:
  Setter _setter;
  Validator _validator;
};

// Обработчик для параметра decrement (целое число 0-100)
class CharHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, char)>;

  explicit CharHandler(Setter setter) : _setter(std::move(setter))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    int raw = 0;
    if (!jsonToInt(value, raw))
      return false;

    // Проверяем диапазон char
    if (raw < CHAR_MIN || raw > CHAR_MAX)
    {
      ESP_LOGE("DecrementHandler", "Value %d is out of range char", raw);
      return false;
    }

    _setter(builder, static_cast<unsigned char>(raw));
    return true;
  }

private:
  Setter _setter;
};

// Обработчик для параметра decrement (целое число 0-100)
class UnsignedCharHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, unsigned char)>;

  explicit UnsignedCharHandler(Setter setter) : _setter(std::move(setter))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    // Получаем значение как int: char здесь обрезал бы 128…255 в
    // отрицательные, а 256 — в 0.
    int val = 0;
    if (!jsonToInt(value, val))
      return false;

    if (val < 0 || val > UCHAR_MAX)
    {
      ESP_LOGE("DecrementHandler", "Value %d is out of range (0-%u)", val,
               UCHAR_MAX);
      return false;
    }

    // 4. Приводим к unsigned char и передаём
    _setter(builder, static_cast<unsigned char>(val));
    return true;
  }

private:
  Setter _setter;
};

// Обработчик для параметра типа int
class IntHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, int)>;
  using Validator = std::function<bool(int)>;

  explicit IntHandler(Setter setter, Validator validator = nullptr)
    : _setter(std::move(setter)), _validator(std::move(validator))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    int val = 0;
    if (!jsonToInt(value, val))
    {
      ESP_LOGE("IntHandler", "Value is not an integer");
      return false;
    }
    if (_validator && !_validator(val))
    {
      ESP_LOGE("IntHandler", "Value %d rejected by API limits", val);
      return false;
    }
    _setter(builder, val);
    return true;
  }

private:
  Setter _setter;
  Validator _validator;
};

// Обработчик для unsigned int (с проверкой на отрицательные значения)
class UnsignedIntHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, unsigned int)>;
  using Validator = std::function<bool(unsigned int)>;

  explicit UnsignedIntHandler(Setter setter, Validator validator = nullptr)
    : _setter(std::move(setter)), _validator(std::move(validator))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    int val = 0;
    if (!jsonToInt(value, val))
      return false;

    if (val < 0 || static_cast<unsigned int>(val) > UINT_MAX)
    {
      ESP_LOGE("UnsignedIntHandler", "Value %d invalid (must be 0..%u)", val,
               UINT_MAX);
      return false;
    }

    if (_validator && !_validator(static_cast<unsigned int>(val)))
    {
      ESP_LOGE("UnsignedIntHandler", "Value %d rejected by API limits", val);
      return false;
    }

    _setter(builder, static_cast<unsigned int>(val));
    return true;
  }

private:
  Setter _setter;
  Validator _validator;
};

// Обработчик для int с валидацией диапазона
class SingleIntHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, int)>;

  explicit SingleIntHandler(Setter setter, int lo = INT_MIN, int hi = INT_MAX,
                            std::function<bool(int)> predicate = nullptr)
    : _setter(std::move(setter)), _lo(lo), _hi(hi), _predicate(std::move(predicate))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    int val = 0;
    if (!jsonToInt(value, val))
    {
      ESP_LOGE("SingleIntHandler", "Value is not an integer");
      return false;
    }
    if (val < _lo || val > _hi)
    {
      ESP_LOGE("SingleIntHandler", "Value %d out of range [%d, %d]", val, _lo, _hi);
      return false;
    }
    // Дискретные параметры (например predec: 0/7/13) отвергают значения внутри
    // диапазона, которые спецификация не допускает.
    if (_predicate && !_predicate(val))
    {
      ESP_LOGE("SingleIntHandler", "Value %d rejected by parameter constraint", val);
      return false;
    }
    _setter(builder, val);
    return true;
  }

private:
  Setter _setter;
  int _lo;
  int _hi;
  std::function<bool(int)> _predicate;
};

// Для параметров вида "param": [int1, int2, int3]
class ThreeIntHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, int, int, int)>;
  using Validator = std::function<bool(int, int, int)>;

  explicit ThreeIntHandler(Setter setter, Validator validator = nullptr)
    : _setter(std::move(setter)), _validator(std::move(validator))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    if (!value.is<JsonArray>() || value.size() != 3)
      return false;

    int v1 = 0, v2 = 0, v3 = 0;
    if (!jsonToInt(value[0], v1) || !jsonToInt(value[1], v2) ||
        !jsonToInt(value[2], v3))
    {
      ESP_LOGE("ThreeIntHandler", "Array must contain 3 integers");
      return false;
    }
    if (_validator && !_validator(v1, v2, v3))
    {
      ESP_LOGE("ThreeIntHandler", "Array [%d,%d,%d] rejected by API limits",
               v1, v2, v3);
      return false;
    }

    _setter(builder, v1, v2, v3);
    return true;
  }

private:
  Setter _setter;
  Validator _validator;
};

class BooleanHandler final : public ParamHandler
{
public:
  using Setter = std::function<void(SsvcSettings::Builder&, bool)>;

  explicit BooleanHandler(Setter setter) : _setter(std::move(setter))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    // Преобразуем значение к bool: boolean или целое 0/1
    bool boolValue;
    if (value.is<bool>())
    {
      boolValue = value.as<bool>();
    }
    else
    {
      int intValue = 0;
      if (!jsonToInt(value, intValue) || (intValue != 0 && intValue != 1))
      {
        ESP_LOGE("BooleanHandler", "Numeric value must be 0 or 1");
        return false;
      }
      boolValue = (intValue != 0);
    }

    _setter(builder, boolValue);
    return true;
  }

private:
  Setter _setter;
};

// Обработчик для параметров вида [[float, float, int], [float, float, int], ...]
class ArrayOfFloatFloatIntHandler final : public ParamHandler
{
public:
  struct Values
  {
    float f1;
    float f2;
    int i1;
  };

  using Setter =
      std::function<void(SsvcSettings::Builder&, const std::vector<Values>&)>;

  explicit ArrayOfFloatFloatIntHandler(Setter setter) : _setter(std::move(setter))
  {
  }

  bool handle(SsvcSettings::Builder& builder,
              const JsonVariant& value) const override
  {
    if (!value.is<JsonArray>())
      return false;

    const JsonArray& arr = value.as<JsonArray>();
    if (arr.size() != SsvcUartApiSpec::PARALLEL_V3_RANGES)
    {
      ESP_LOGE("ArrayOfFloatFloatIntHandler",
               "Array size %d must be %d ranges.", arr.size(),
               SsvcUartApiSpec::PARALLEL_V3_RANGES);
      return false;
    }

    std::vector<Values> values;
    for (const auto& item : value.as<JsonArray>())
    {
      int period = 0;
      if (!item.is<JsonArray>() || item.size() != 3 || !item[0].is<float>() ||
          !item[1].is<float>() || !jsonToInt(item[2], period))
      {
        ESP_LOGE("ArrayOfFloatFloatIntHandler",
                 "Invalid item in array: %s. Expected [float, float, int].",
                 item.as<String>().c_str());
        return false;
      }
      values.push_back({item[0].as<float>(), item[1].as<float>(), period});
    }

    // Контракт parallel_v3: ровно 4 диапазона по возрастанию температуры,
    // первый диапазон всегда начинается с 0 °C (значение температуры в нём
    // контроллер игнорирует — приводим к каноническому виду сами), лимиты
    // колонок и строгое открытие < период.
    if (!values.empty())
    {
      values[0].f1 = 0.0f;
    }
    // Первый диапазон позиционный (всегда 0 °C); остальные сортируем по
    // температуре, не переставляя первый.
    std::sort(values.begin() + 1, values.end(),
              [](const Values& a, const Values& b) { return a.f1 < b.f1; });
    for (size_t index = 0; index < values.size(); ++index)
    {
      const auto& point = values[index];
      // Температура первого диапазона игнорируется; для остальных проверяем
      // полный набор ограничений точки.
      const bool valid = index == 0
                             ? SsvcUartApiSpec::isValidParallelV3FirstPoint(
                                   point.f2, point.i1)
                             : SsvcUartApiSpec::isValidParallelV3Point(
                                   point.f1, point.f2, point.i1);
      if (!valid)
      {
        ESP_LOGE("ArrayOfFloatFloatIntHandler",
                 "parallel_v3 point [%f,%f,%d] is out of API limits",
                 point.f1, point.f2, point.i1);
        return false;
      }
    }

    _setter(builder, values);
    return true;
  }

private:
  Setter _setter;
};

using ParamHandlerMap = std::map<String, std::unique_ptr<ParamHandler>>;

extern const ParamHandlerMap PARAM_HANDLERS;

#endif // SSVCOPENCONNECT_SETTINGSHANDLERS_H
