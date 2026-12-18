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

#include "SettingsSetterHandlers.h"

std::map<String, std::unique_ptr<ParamHandler>> createHandlers() {
  std::map<String, std::unique_ptr<ParamHandler>> handlers;

  // Hyst
  handlers.emplace(
      "hyst",
      std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) { b.setHysteresis(v); },
          [](SsvcSettings::Builder &, const float v) {
            return SsvcUartApiSpec::isValidHyst(v);
          })));

  // Heads
  handlers.emplace(
      "heads",
      std::unique_ptr<TwoValueHandler>(new TwoValueHandler(
          [](SsvcSettings::Builder &b, const float t, const int p) { b.setHeads(t, p); })));

  handlers.emplace("late_heads",
                   std::unique_ptr<TwoValueHandler>(new TwoValueHandler(
                       [](SsvcSettings::Builder &b, const float t, const int p) {
                         b.setLateHeads(t, p);
                       })));

  // Hearts
  handlers.emplace("hearts",
                   std::unique_ptr<TwoValueHandler>(
                       new TwoValueHandler([](SsvcSettings::Builder &b, const float t,
                                              const int p) { b.setHearts(t, p); })));

  handlers.emplace(
      "tails",
      std::unique_ptr<TwoValueHandler>(new TwoValueHandler(
          [](SsvcSettings::Builder &b, const float t, int p) { b.setTails(t, p); })));

  // Decrement
  handlers.emplace(
      "decrement",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) {
            b.setDecrement(static_cast<unsigned char>(v));
          },
          SsvcUartApiSpec::DECREMENT_MIN, SsvcUartApiSpec::DECREMENT_MAX)));

  // formula: 0=выкл, 1=вкл, 2=авто 92+
  handlers.emplace(
      "formula",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) { b.formulaEnable(v); }, 0, 2,
          [](const int v) { return SsvcUartApiSpec::isValidFormula(v); })));

  // tank_mmhg: целое 0…50
  handlers.emplace(
      "tank_mmhg",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) { b.setTank_mmhg(v); }, 0, 50,
          [](const int v) { return SsvcUartApiSpec::isValidTankMmhgInt(v); })));

  // heads_timer
  // Контракт UART API: 0…86400, кратно 300. Раньше проверялось только
  // «целое ≥ 0», и значение вроде 1530 с уходило в SSVC — вне спецификации.
  handlers.emplace(
      "heads_timer",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) {
            b.setHeadsTimer(static_cast<unsigned int>(v));
          },
          0, static_cast<int>(SsvcUartApiSpec::HEADS_TIMER_MAX),
          [](const int v) {
            return SsvcUartApiSpec::isValidHeadsTimer(static_cast<unsigned int>(v));
          })));

  // late_heads_timer
  handlers.emplace(
      "late_heads_timer",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) {
            b.setLateHeadsTimer(static_cast<unsigned int>(v));
          },
          0, static_cast<int>(SsvcUartApiSpec::HEADS_TIMER_MAX),
          [](const int v) {
            return SsvcUartApiSpec::isValidHeadsTimer(static_cast<unsigned int>(v));
          })));

  // hearts_timer: REST/GET — секунды (0…1800), в SET уходят целые минуты.
  handlers.emplace(
      "hearts_timer",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) {
            b.setHeartsTimer(static_cast<unsigned int>(v));
          },
          0, static_cast<int>(SsvcUartApiSpec::HEARTS_TIMER_MAX_SECONDS),
          [](const int v) {
            return SsvcUartApiSpec::isValidHeartsTimerSeconds(
                static_cast<unsigned int>(v));
          })));

  // tails_temp
  handlers.emplace(
      "tails_temp",
      std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) { b.setTailsTemp(v); },
          [](SsvcSettings::Builder &, const float v) {
            return SsvcUartApiSpec::isValidTemp(v);
          })));

  // start_delay: UART API — целое число секунд 0…18000.
  handlers.emplace(
      "start_delay",
      std::unique_ptr<UnsignedIntHandler>(new UnsignedIntHandler(
          [](SsvcSettings::Builder &b, const unsigned int v) {
            b.setStartDelay(v);
          },
          [](const unsigned int v) {
            return SsvcUartApiSpec::isValidStartDelay(static_cast<int>(v));
          })));

  // hearts_finish_temp
  handlers.emplace(
      "hearts_finish_temp",
      std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) {
            b.setHeartsFinishTemp(v);
          },
          [](SsvcSettings::Builder &, const float v) {
            return SsvcUartApiSpec::isValidTemp(v);
          })));

  // formula_start_temp
  handlers.emplace(
      "formula_start_temp",
      std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) {
            b.setFormulaStartTemp(v);
          },
          [](SsvcSettings::Builder &, const float v) {
            return SsvcUartApiSpec::isValidFormulaStartTemp(v);
          })));

  // setValveBw
  handlers.emplace(
      "valve_bw",
      std::unique_ptr<ThreeIntHandler>(new ThreeIntHandler(
          [](SsvcSettings::Builder &b, const int v1, const int v2, const int v3) {
            b.setValveBw(v1, v2, v3);
          },
          [](const int v1, const int v2, const int v3) {
            return SsvcUartApiSpec::isValidValveBw(v1) &&
                   SsvcUartApiSpec::isValidValveBw(v2) &&
                   SsvcUartApiSpec::isValidValveBw(v3);
          })));

  // release_speed / heads_final: 0…99.9 и строго меньше периода голов.
  handlers.emplace(
      "release_speed",
      std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) { b.setReleaseSpeed(v); },
          [](SsvcSettings::Builder &b, const float v) {
            return SsvcUartApiSpec::isValidReleaseOpening(v, b.headsPeriod());
          })));

  // release_timer
  handlers.emplace(
      "release_timer",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) {
            b.setReleaseTimer(v);
          },
          0, SsvcUartApiSpec::RELEASE_TIMER_MAX)));

  // heads_final
  handlers.emplace(
      "heads_final",
      std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) { b.setHeadsFinal(v); },
          [](SsvcSettings::Builder &b, const float v) {
            return SsvcUartApiSpec::isValidReleaseOpening(v, b.headsPeriod());
          })));

    // Heads
  handlers.emplace(
        "parallel",
        std::unique_ptr<TwoValueHandler>(new TwoValueHandler(
            [](SsvcSettings::Builder &b, const float t, const int p) { b.setParallel(t, p); })));

  // parallel_v1
  handlers.emplace(
      "parallel_v1",
      std::unique_ptr<TwoValueHandler>(new TwoValueHandler(
          [](SsvcSettings::Builder &b, const float t, const int p) { b.setParallelV1(t, p); })));


  // parallel_v3
  handlers.emplace(
      "parallel_v3",
      std::unique_ptr<ArrayOfFloatFloatIntHandler>(
          new ArrayOfFloatFloatIntHandler([](SsvcSettings::Builder &b,
                                             const std::vector<ArrayOfFloatFloatIntHandler::Values> &v) {
            std::vector<std::tuple<float, float, int>> values;
            values.reserve(v.size());
            for (const auto& item : v) {
                values.emplace_back(item.f1, item.f2, item.i1);
            }
            b.setParallelV3(values);
          })));

// хеддеры для оперативных настроек
    handlers.emplace(
        "s_temp",
        std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) { b.setStepTemp(v); },
          [](SsvcSettings::Builder &, const float v) {
            return SsvcUartApiSpec::isValidStepTemp(v);
          }))
        );

    handlers.emplace(
        "s_hyst",
        std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
            [](SsvcSettings::Builder &b, const float v)
            {
                b.setStepHysteresis(v);
            },
            [](SsvcSettings::Builder &, const float v) {
              return SsvcUartApiSpec::isValidStepHysteresis(v);
            })));

    handlers.emplace(
    "s_speed",
    std::unique_ptr<TwoValueHandler>(new TwoValueHandler(
        [](SsvcSettings::Builder &b, const float t, const int p)
        {
            b.setStepSpeed(t, p);
        })));

    handlers.emplace(
        "s_decrement",
        std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
            [](SsvcSettings::Builder &b, const int v) {
              b.setStepDecrement(static_cast<unsigned char>(v));
            },
            SsvcUartApiSpec::DECREMENT_MIN, SsvcUartApiSpec::DECREMENT_MAX)));

    handlers.emplace(
        "s_timer",
        std::unique_ptr<UnsignedIntHandler>(new UnsignedIntHandler(
            [](SsvcSettings::Builder &b, const unsigned int v) {
              b.setStepTimer(v);
            },
            [](const unsigned int v) {
              return SsvcUartApiSpec::isValidStepTimer(v);
            })));

  // predec: предекремент (0=выкл, 7=0.07, 13=0.13)
  handlers.emplace(
      "predec",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) { b.setPredec(v); }, 0, 13,
          [](const int v) { return SsvcUartApiSpec::isValidPredec(v); })));

  // extended_heads: сброс и снижение (0=выкл, 1=вкл)
  handlers.emplace(
      "extended_heads",
      std::unique_ptr<SingleIntHandler>(new SingleIntHandler(
          [](SsvcSettings::Builder &b, const int v) { b.setExtendedHeads(v); }, 0, 1)));

  // tank_mmhg_act: актуальное давление с датчика (0.0–50.0)
  handlers.emplace(
      "tank_mmhg_act",
      std::unique_ptr<SingleFloatHandler>(new SingleFloatHandler(
          [](SsvcSettings::Builder &b, const float v) { b.setTankPressureActual(v); },
          [](SsvcSettings::Builder &, const float v) {
            return SsvcUartApiSpec::isValidTankMmhg(v);
          })));

  return handlers;
}

const std::map<String, std::unique_ptr<ParamHandler>> PARAM_HANDLERS =
    createHandlers();
