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

#include "SsvcSettings.h"
#include "SettingsFieldCapabilities.h"
#include "SettingsSetterHandlers.h"
#include "SsvcJsonUtils.h"
#include "commons/JsonSpiRamAllocator.h"
#include "core/ReadOnlyMode/ReadOnlyMode.h"
#include <algorithm>


SsvcSettings *SsvcSettings::_ssvcSettings = nullptr;

SsvcSettings &SsvcSettings::init() {
  if (_ssvcSettings == nullptr) {
    _ssvcSettings = new SsvcSettings();
  }
  return *_ssvcSettings;
}

SsvcSettings::SsvcSettings() = default;

bool SsvcSettings::isWritableSettingKey(const std::string& key) {
  return PARAM_HANDLERS.find(String(key.c_str())) != PARAM_HANDLERS.end();
}

bool SsvcSettings::isReadOnlySettingKey(const std::string& key) {
  return SettingsFieldCapabilities::isGetSettingsKey(key) &&
         !isWritableSettingKey(key);
}

bool SsvcSettings::load(const std::string &json) {
  ESP_LOGD("SsvcConnector", "Загрузка настроек контроллера");
  JsonDocument doc;

  const DeserializationError error = deserializeJson(doc, json);

  SsvcMqttSettingsService* settingsService = SsvcMqttSettingsService::getInstance();
  auto jsonObject = doc.as<JsonObject>();
  settingsService->update(jsonObject,
      [](JsonObject& root, ssvcMqttSettings& s, const String&) { return ssvcMqttSettings::update(root, s); },
      "settings");

  if (error) {
    ESP_LOGE("SssvcController", "ошибка десериализации настроек: %s",
             error.c_str());
    return false;
  }

  if (doc["settings"].is<JsonObject>()) {
    updateStateFromJson(doc["settings"].as<JsonObject>());
    const std::lock_guard<std::mutex> lock(*_snapshotMutex);
    _settingsLoaded = true;
  }

  return true;
}

void SsvcSettings::fillSettings(JsonVariant settings) const
{
  const std::lock_guard<std::mutex> lock(*_snapshotMutex);
  ESP_LOGV("SsvcSettings", "Получение настроек контроллера");

  // heads
  const JsonArray headsArray = settings["heads"].to<JsonArray>();
  headsArray.add(static_cast<float>(std::get<0>(heads)));
  headsArray.add(std::get<1>(heads));

  // hearts
  const JsonArray heartsArray = settings["hearts"].to<JsonArray>();
  heartsArray.add(static_cast<float>(std::get<0>(hearts)));
  heartsArray.add(std::get<1>(hearts));

  // late_heads
  const float late_heads_period = std::get<0>(late_heads);
  const int late_heads_open = std::get<1>(late_heads);
  if (late_heads_period > -1 || late_heads_open > -1) {
    const JsonArray lateHeadsArray = settings["late_heads"].to<JsonArray>();
    (void)lateHeadsArray.add(late_heads_period);
    (void)lateHeadsArray.add(late_heads_open);
  }

  // tails
  const float tails_period = std::get<0>(tails);
  const int tails_open = std::get<1>(tails);
  if (tails_period > -1 || tails_open > -1) {
    const JsonArray tailsArray = settings["tails"].to<JsonArray>();
    (void)tailsArray.add(tails_period);
    (void)tailsArray.add(tails_open);
  }

  if (tails_temp > 0)
  {
    settings["tails_temp"] = tails_temp;
  }

  // valve_bw
  const auto valveBwArray = settings["valve_bw"].to<JsonArray>();
  (void)valveBwArray.add(valve_bw[0]);
  (void)valveBwArray.add(valve_bw[1]);
  (void)valveBwArray.add(valve_bw[2]);

  // Прочие параметры
  settings["hyst"] = hyst;
  settings["decrement"] = decrement;
  settings["formula"] = formula;
  settings["tank_mmhg"] = tank_mmhg;
  settings["heads_timer"] = heads_timer;
  settings["late_heads_timer"] = late_heads_timer;
  settings["hearts_timer"] = hearts_timer;
  settings["start_delay"] = start_delay;
  settings["hearts_finish_temp"] = hearts_finish_temp;
  settings["formula_start_temp"] = formula_start_temp;


  settings["sound"] = sound;
  settings["pressure"] = pressure;
  settings["relay_inverted"] = relay_inverted;
  settings["relay_autostart"] = relay_autostart;
  settings["autoresume"] = autoresume;
  settings["auto_mode"] = auto_mode;

  settings["hearts_temp_shift"] = hearts_temp_shift;
  settings["hearts_pause"] = hearts_pause;
  settings["predec"] = predec;
  settings["extended_heads"] = extended_heads;
  settings["tp2_shift"] = tp2_shift;
  settings["tp_filter"] = tp_filter;
  settings["signal_tp1_control"] = signal_tp1_control;
  settings["signal_inverted"] = signal_inverted;
  settings["tp1_control_temp"] = tp1_control_temp;
  settings["tp1_control_start"] = tp1_control_start;
  settings["stab_limit_time"] = stab_limit_time;
  settings["stab_limit_finish"] = stab_limit_finish;

  settings["backlight"] = backlight;

  // Release
  settings["release_timer"] = release_timer;
  settings["release_speed"] = release_speed;
  settings["heads_final"] = heads_final;

  if (!is_tuple_empty(parallel)) {
    const auto _parallel = settings["parallel"].to<JsonArray>();
    _parallel.add(std::get<0>(parallel));
    _parallel.add(std::get<1>(parallel));
  }

  if (!is_tuple_empty(parallel_v1)) {
    const auto _parallel_v1 = settings["parallel_v1"].to<JsonArray>();
    _parallel_v1.add(std::get<0>(parallel_v1));
    _parallel_v1.add(std::get<1>(parallel_v1));
  }

  if (!parallel_v3.empty()) {
    const JsonArray parallel_v3_array = settings["parallel_v3"].to<JsonArray>();
    for (const auto& item : parallel_v3) {
      auto inner_array = parallel_v3_array.add<JsonArray>();
      inner_array.add(std::get<0>(item));
      inner_array.add(std::get<1>(item));
      inner_array.add(std::get<2>(item));
    }
  }

  std::string json;
  serializeJson(settings, json);

  ESP_LOGV("SsvcSettings", "Получение получены: %s", json.c_str());
}

// Getters
std::tuple<float, int> SsvcSettings::getHeads() const { return heads; }
std::tuple<float, int> SsvcSettings::getHearts() const { return hearts; }
std::tuple<float, int> SsvcSettings::getLateHeads() const { return late_heads; }
std::array<int, 3> SsvcSettings::getValveBw() const { return valve_bw; }
float SsvcSettings::getHysteresis() const { return hyst; }
unsigned char SsvcSettings::getDecrement() const { return decrement; }
int SsvcSettings::getFormula() const { return formula; }
int SsvcSettings::getPredec() const { return predec; }
int SsvcSettings::getExtendedHeads() const { return extended_heads; }
int SsvcSettings::getTank_mmhg() const { return tank_mmhg; }
unsigned int SsvcSettings::getHeadsTimer() const { return heads_timer; }
unsigned int SsvcSettings::getLateHeadsTimer() const { return late_heads_timer; }
unsigned int SsvcSettings::getHeartsTimer() const { return hearts_timer; }
unsigned int SsvcSettings::getStartDelay() const { return start_delay; }
float SsvcSettings::getHeartsFinishTemp() const { return hearts_finish_temp; }
float SsvcSettings::getFormulaStartTemp() const { return formula_start_temp; }
std::tuple<float, int> SsvcSettings::getTails() const { return tails; }
bool SsvcSettings::getSound() const { return sound; }
bool SsvcSettings::getPressure() const { return pressure; }
bool SsvcSettings::getRelayInverted() const { return relay_inverted; }
bool SsvcSettings::getRelayAutostart() const { return relay_autostart; }
bool SsvcSettings::getAutoResume() const { return autoresume; }
bool SsvcSettings::getAutoMode() const { return auto_mode; }
std::tuple<float, int> SsvcSettings::getParallel() const { return parallel; }
std::tuple<float, int> SsvcSettings::getParallelV1() const { return parallel_v1; }
std::vector<std::tuple<float, float, int>> SsvcSettings::getParallelV3() const { return parallel_v3; }
float SsvcSettings::getHeartsTempShift() const { return hearts_temp_shift; }
bool SsvcSettings::getHeartsPause() const { return hearts_pause; }
float SsvcSettings::getTp2Shift() const { return tp2_shift; }
bool SsvcSettings::getSignalTp1Control() const { return signal_tp1_control; }
bool SsvcSettings::getSignalInverted() const { return signal_inverted; }
float SsvcSettings::getTp1ControlTemp() const { return tp1_control_temp; }
bool SsvcSettings::getTp1ControlStart() const { return tp1_control_start; }
int SsvcSettings::getStabLimitTime() const { return stab_limit_time; }
bool SsvcSettings::getStabLimitFinish() const { return stab_limit_finish; }
std::string SsvcSettings::getBacklight() const { return backlight; }
float SsvcSettings::getTailsTemp() const { return tails_temp; }
float SsvcSettings::getReleaseSpeed() const { return release_speed; }
int SsvcSettings::getReleaseTimeer() const { return release_timer; }
std::string SsvcSettings::getSsvcVersion() const { const std::lock_guard<std::mutex> lock(*_snapshotMutex); if (ssvcVersion.empty()) { return ""; } return ssvcVersion; }
std::string SsvcSettings::getSsvcApiVersion() const { const std::lock_guard<std::mutex> lock(*_snapshotMutex); return ssvcApiVersionText; }
int SsvcSettings::getSsvcApiVersionCode() const { const std::lock_guard<std::mutex> lock(*_snapshotMutex); return ssvcApiVersionCode; }
bool SsvcSettings::hasFeature(const int feature) const {
  const std::lock_guard<std::mutex> lock(*_snapshotMutex);
  return SsvcApiCapabilities::featureAvailable(ssvcApiVersionCode, feature);
}
bool SsvcSettings::apiSsvcIsSupport() const { const std::lock_guard<std::mutex> lock(*_snapshotMutex); return isSupportApi; }
bool SsvcSettings::isSupportTails() const { const std::lock_guard<std::mutex> lock(*_snapshotMutex); return supportTails; }

bool SsvcSettings::isSupportRelease() const { const std::lock_guard<std::mutex> lock(*_snapshotMutex); return !supportTails; }

bool SsvcSettings::hasLoadedSettings() const {
  const std::lock_guard<std::mutex> lock(*_snapshotMutex);
  return _settingsLoaded;
}

bool SsvcSettings::isTailsBranchSetParam(const std::string& key) {
  // Хвосты и параллельный отбор клапанами №1/№3 таблицей точек — только 2.2.*.
  return SsvcUartApiSpec::isTailsBranchSetParam(key);
}

bool SsvcSettings::isLateHeadsBranchSetParam(const std::string& key) {
  // Подголовники и «Сброс и снижение» — только 2.3.*.
  return SsvcUartApiSpec::isLateHeadsBranchSetParam(key);
}

bool SsvcSettings::setSsvcVersion(std::string _ssvcVersion) {
  const std::lock_guard<std::mutex> lock(*_snapshotMutex);
  this->ssvcVersion = std::move(_ssvcVersion);
  // Ветка с хвостами — только 2.2.*; 2.3.* и прочие идут без хвостов.
  supportTails = SsvcUartApiSpec::isTailsBranchVersion(this->ssvcVersion);
  return true;
}

bool SsvcSettings::setSsvcApiVersion(const std::string& _ssvcApiVersion) {
  const std::lock_guard<std::mutex> lock(*_snapshotMutex);
  SsvcUartApiSpec::ApiVersion parsed;
  if (!SsvcUartApiSpec::parseApiVersion(_ssvcApiVersion.c_str(), parsed)) {
    ESP_LOGW("SsvcSettings", "setSsvcApiVersion: не удалось разобрать версию API '%s'",
             _ssvcApiVersion.c_str());
    this->ssvcApiVersionText = _ssvcApiVersion;
    this->ssvcApiVersionCode = 0;
    isSupportApi = false;
    return false;
  }

  // Храним нормализованный вид: разбор допускает запятую как разделитель
  // ("1,9"), а REST-клиент и UI умеют читать только форму с точкой.
  this->ssvcApiVersionText = SsvcUartApiSpec::formatApiVersion(parsed);
  this->ssvcApiVersionCode = parsed.code();
  // Совместимость определяется по минимальной поддерживаемой версии; функции,
  // появившиеся позже версии устройства, отключаются поодиночке (hasFeature).
  isSupportApi = SsvcApiCapabilities::isCompatible(this->ssvcApiVersionCode);
  ESP_LOGD("SsvcSettings", "setSsvcApiVersion: %s (code %d), compatible=%d",
           this->ssvcApiVersionText.c_str(), this->ssvcApiVersionCode, isSupportApi ? 1 : 0);
  return true;
}

// SETTERS
SsvcSettings::Builder &SsvcSettings::Builder::setHeads(float timeTurnOn, int period) {
  const float prevTime = std::get<0>(settings.heads);
  const int prevPeriod = std::get<1>(settings.heads);
  ESP_LOGV("SsvcSettings", "setHeads: timeTurnOn=%f, period=%d", timeTurnOn, period);
  SsvcSettings::Builder::validateAndSetValues(timeTurnOn, period, &std::get<0>(settings.heads), &std::get<1>(settings.heads));
  if (std::get<0>(settings.heads) != prevTime || std::get<1>(settings.heads) != prevPeriod) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "heads=[%.1f,%d]", std::get<0>(settings.heads), std::get<1>(settings.heads));
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setHearts(float timeTurnOn, int period) {
  const float prevTime = std::get<0>(settings.hearts);
  const int prevPeriod = std::get<1>(settings.hearts);
  validateAndSetValues(timeTurnOn, period, &std::get<0>(settings.hearts), &std::get<1>(settings.hearts));
  if (std::get<0>(settings.hearts) != prevTime || std::get<1>(settings.hearts) != prevPeriod) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "hearts=[%.1f,%d]", std::get<0>(settings.hearts), std::get<1>(settings.hearts));
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setLateHeads(float timeTurnOn, int period) {
  const float prevTime = std::get<0>(settings.late_heads);
  const int prevPeriod = std::get<1>(settings.late_heads);
  validateAndSetValues(timeTurnOn, period, &std::get<0>(settings.late_heads), &std::get<1>(settings.late_heads));
  if (std::get<0>(settings.late_heads) != prevTime || std::get<1>(settings.late_heads) != prevPeriod) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "late_heads=[%.1f,%d]", std::get<0>(settings.late_heads), std::get<1>(settings.late_heads));
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setTails(float timeTurnOn, int period) {
  const float prevTime = std::get<0>(settings.tails);
  const int prevPeriod = std::get<1>(settings.tails);
  validateAndSetValues(timeTurnOn, period, &std::get<0>(settings.tails), &std::get<1>(settings.tails));
  if (std::get<0>(settings.tails) != prevTime || std::get<1>(settings.tails) != prevPeriod) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "tails=[%.1f,%d]", std::get<0>(settings.tails), std::get<1>(settings.tails));
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// hyst
//- Описание: Устанавливает значение гистерезиса
//- Синтаксис:
//"hyst=<значение>"
//- "<значение>" — число с плавающей точкой (например, 0.25).
//- Ограничения:
//- Значение должно быть положительным числом, но не более 50.0.
//- Пример:
//"hyst=0.25"
SsvcSettings::Builder &SsvcSettings::Builder::setHysteresis(float _hyst) {
  const float prevHyst = settings.hyst;
  settings.hyst = std::min(std::max(_hyst, 0.0f), 50.0f);
  if (settings.hyst != prevHyst) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "hyst=%.2f", settings.hyst);
    ESP_LOGD("SsvcSettings", "setHysteresis: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// Decrement
//- Описание: Устанавливает величину в процентах, на которую будет уменьшаться
// скорость отбора тела при "зелете" температуры.
//- Синтаксис:
//"decrement=<значение>"
//- "<значение>" — целое число (например, 20).
//- Ограничения:
//- Значение должно быть целым положительным числом от 0 до 100 включительно.
//- Пример:
//"decrement=20"
SsvcSettings::Builder &SsvcSettings::Builder::setDecrement(unsigned char _decrement) {
  const unsigned char prevDecrement = settings.decrement;
  settings.decrement = std::min(std::max(_decrement, static_cast<unsigned char>(0)), static_cast<unsigned char>(100));
  if (settings.decrement != prevDecrement) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "decrement=%d", settings.decrement);
    ESP_LOGD("SsvcSettings", "setDecrement: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// Formula
//- Описание: Использовать или нет формулу для снижения скорости отбора тела в
// зависимости от температуры на ТД2.
//- Синтаксис:
//"formula=<значение>"
//- "<значение>" — целое число: 0 - не использовать формулу, 1 - использовать, 2 - авто 92+.
//- Пример:
//"formula=2"
SsvcSettings::Builder &SsvcSettings::Builder::formulaEnable(const int val) {
  const int prevFormula = settings.formula;
  settings.formula = (val >= 0 && val <= 2) ? val : prevFormula;
  if (settings.formula != prevFormula) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "formula=%d", settings.formula);
    ESP_LOGD("SsvcSettings", "formulaEnable: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// tank_mmhg
//- Описание: Устанавливает давление в кубе в миллиметрах ртутного столба (мм
// рт. ст.) относительно атмосферного.
//- Синтаксис:
//"tank_mmhg=<значение>"
//- "<значение>" — целое число (например, 30).
//- Ограничения:
//- Значение должно быть положительным не более 50.
//- Пример:
//"tank_mmhg=50"
SsvcSettings::Builder &
SsvcSettings::Builder::setTank_mmhg(int _tank_mmhg) {
  const int prevTank_mmhg = settings.tank_mmhg;
  settings.tank_mmhg = std::min(std::max(_tank_mmhg, 0), 50);
  if (settings.tank_mmhg != prevTank_mmhg) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "tank_mmhg=%d", settings.tank_mmhg);
    ESP_LOGD("SsvcSettings", "tank_mmhg: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// Heads_timer
//- Описание: Таймер отбора голов (время в секундах).
//- Синтаксис:
//"heads_timer=<время>"
//- "<время>" — целое число (например, 36000).
//- Ограничения:
//- Значение должно быть положительным не более 86400, кратное 300
//(соответствует 5 минутам).
//- Пример:
//"heads_timer=36000"
SsvcSettings::Builder &SsvcSettings::Builder::setHeadsTimer(const unsigned int _headsTimer) {
  const unsigned int prevHeadsTimer = settings.heads_timer;
  ESP_LOGD("SsvcSettings", "_headsTimer: %d", _headsTimer);
  // Некратное 300 значение (например, из старого профиля) округляем к
  // ближайшему допустимому: иначе SSVC отверг бы SET целиком.
  const unsigned int headsTimer = SsvcUartApiSpec::normalizeHeadsTimer(_headsTimer);
  ESP_LOGD("SsvcSettings", "headsTimer min|max: %d", _headsTimer);
  settings.heads_timer = headsTimer;
  if (settings.heads_timer != prevHeadsTimer) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "heads_timer=%d", settings.heads_timer);
    ESP_LOGD("SsvcSettings", "heads_timer: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// late_heads_timer
//- Описание: Таймер отбора подголовников (время в секундах).
//- Синтаксис:
//"late_heads_timer=<время>"
//- "<время>" — целое число (например, 36000).
//- Ограничения:
//- Значение должно быть положительным не более 86400, кратное 300
//(соответствует 5 минутам).
//- Пример:
//"late_heads_timer=36000"
SsvcSettings::Builder &SsvcSettings::Builder::setLateHeadsTimer(const unsigned int _liteHeadsTimer) {
  const unsigned int prevLateHeadsTimer = settings.late_heads_timer;
  const unsigned int liteHeadsTimer =
      SsvcUartApiSpec::normalizeHeadsTimer(_liteHeadsTimer);
  settings.late_heads_timer = liteHeadsTimer;
  if (settings.late_heads_timer != prevLateHeadsTimer) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "late_heads_timer=%d", settings.late_heads_timer);
    ESP_LOGD("SsvcSettings", "late_heads_timer: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// Hearts_timer
//- Описание: Таймер фиксации температуры отбора тела.
//- В GET_SETTINGS и REST — секунды (0…1800); в SET — целые минуты (0…30).
//- Синтаксис:
//"hearts_timer=<время>"
//- "<время>" — целое число минут (например, 10).
//- Ограничения:
//- Значение должно быть положительным не более 30.
//- Пример:
//"hearts_timer=30"
SsvcSettings::Builder &SsvcSettings::Builder::setHeartsTimer(
    const unsigned int _heartsTimerSeconds) {
  const unsigned int prevHeartsTimer = settings.hearts_timer;
  // Каноническое значение — секунды. В SET уходит целыми минутами, поэтому
  // некратное 60 значение округляем к ближайшей минуте и храним результат:
  // интерфейс после сохранения увидит ровно то, что ушло на контроллер.
  const unsigned int safeSeconds =
      std::min(_heartsTimerSeconds, SsvcUartApiSpec::HEARTS_TIMER_MAX_SECONDS);
  const unsigned int minutes = std::min(
      (safeSeconds + SsvcUartApiSpec::HEARTS_TIMER_STEP_SECONDS / 2) /
          SsvcUartApiSpec::HEARTS_TIMER_STEP_SECONDS,
      SsvcUartApiSpec::HEARTS_TIMER_MAX_MINUTES);
  settings.hearts_timer = minutes * SsvcUartApiSpec::HEARTS_TIMER_STEP_SECONDS;
  if (settings.hearts_timer != prevHeartsTimer) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "hearts_timer=%u", minutes);
    ESP_LOGD("SsvcSettings", "hearts_timer: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// Tails_temp
//- Описание: Устанавливает завершения отбора хвостов, в градусах Цельсия.
//- Синтаксис:
//"tails_temp=<температура>"
//- "<температура>" — число с плавающей точкой (например, 109.9).
//- Ограничения:
//- Температура должна быть положительным числом не более 110.0.
//- Пример:
//"tails_temp=109.9"
SsvcSettings::Builder &SsvcSettings::Builder::setTailsTemp(const float _tailsTemp) {
  const float prevTailsTemp = settings.tails_temp;
  settings.tails_temp = std::min(std::max(_tailsTemp, 0.0f), 110.0f);
  if (settings.tails_temp != prevTailsTemp) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "tails_temp=%0.1f", settings.tails_temp);
    ESP_LOGD("SsvcSettings", "tails_temp: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// Start_delay
//- Описание: Отложенный пуск (время в секундах). В интерфейсе контроллера
//  может отображаться как минуты:секунды, но по UART API — целые секунды.
//- Синтаксис:
//"start_delay=<время>"
//- "<время>" — целое число секунд (например, 6000).
//- Ограничения:
//- Значение в диапазоне 0…18000 с.
//- Пример:
//"start_delay=18000"
SsvcSettings::Builder &SsvcSettings::Builder::setStartDelay(const unsigned int _start_delay) {
  const unsigned int prevStartDelay = settings.start_delay;
  settings.start_delay = SsvcUartApiSpec::normalizeStartDelay(
      static_cast<int>(std::min(_start_delay, SsvcUartApiSpec::START_DELAY_MAX)));
  if (settings.start_delay != prevStartDelay) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "start_delay=%d", settings.start_delay);
    ESP_LOGD("SsvcSettings", "Start_delay: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// Hearts_finish_temp
//- Описание: Температура на ТД2, при которой завершается отбор тела, в градусах
// Цельсия.
//- Синтаксис:
//"hearts_finish_temp=<температура>"
//- "<температура>" — число с плавающей точкой (например, 93.0).
//- Ограничения:
//- Температура должна быть положительным числом не более 110.0.
//- Пример:
//"hearts_finish_temp=93.0"
SsvcSettings::Builder &SsvcSettings::Builder::setHeartsFinishTemp(const float _heartsFinishTemp) {
  const float prevHeartsFinishTemp = settings.hearts_finish_temp;
  settings.hearts_finish_temp = std::min(std::max(_heartsFinishTemp, 0.0f), 110.0f);
  if (settings.hearts_finish_temp != prevHeartsFinishTemp) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "hearts_finish_temp=%0.1f", settings.hearts_finish_temp);
    ESP_LOGD("SsvcSettings", "hearts_finish_temp: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setFormulaStartTemp(const float _formulaStartTemp) {
  const float prevFormulaStartTemp = settings.formula_start_temp;
  settings.formula_start_temp = std::min(std::max(_formulaStartTemp, 84.0f), 100.0f);
  if (settings.formula_start_temp != prevFormulaStartTemp) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "formula_start_temp=%0.1f", settings.formula_start_temp);
    ESP_LOGD("SsvcSettings", "formula_start_temp: %s", buffer);
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setValveBw(const int v1, const int v2, const int v3) {
  const int prevV1 = settings.valve_bw[0];
  const int prevV2 = settings.valve_bw[1];
  const int prevV3 = settings.valve_bw[2];
  const int valve_bw_0 = std::min(std::max(v1, 0), 20000);
  const int valve_bw_1 = std::min(std::max(v2, 0), 20000);
  const int valve_bw_2 = std::min(std::max(v3, 0), 20000);
  settings.valve_bw[0] = valve_bw_0;
  settings.valve_bw[1] = valve_bw_1;
  settings.valve_bw[2] = valve_bw_2;
  if (settings.valve_bw[0] != prevV1 || settings.valve_bw[1] != prevV2 || settings.valve_bw[2] != prevV3) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "valve_bw=[%d,%d,%d]", valve_bw_0, valve_bw_1, valve_bw_2);
    if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setReleaseSpeed(const float _release_speed) {
  const float prevReleaseSpeed = settings.release_speed;
  // API: release_speed ≤ 99.9 и строго меньше периода этапа голов.
  const float maxSpeed = SsvcUartApiSpec::maxReleaseOpening(headsPeriod());
  settings.release_speed = std::min(std::max(_release_speed, 0.0f), maxSpeed);
  if (settings.release_speed != prevReleaseSpeed) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "release_speed=%0.1f", settings.release_speed);
    ESP_LOGD("SsvcSettings", "release_speed: %s", buffer);
    if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setReleaseTimer(const int _release_timer) {
  const unsigned int prevReleaseTimer = settings.release_timer;
  settings.release_timer = std::min(std::max(_release_timer, (0)), (1200));
  if (settings.release_timer != prevReleaseTimer) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "release_timer=%d", settings.release_timer);
    ESP_LOGD("SsvcSettings", "release_timer: %s", buffer);
    if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setHeadsFinal(const float _heartsFinishTemp) {
  const float prevHeadsFinal = settings.heads_final;
  // API: heads_final ≤ 99.9 и строго меньше периода этапа голов.
  const float maxFinal = SsvcUartApiSpec::maxReleaseOpening(headsPeriod());
  settings.heads_final = std::min(std::max(_heartsFinishTemp, 0.0f), maxFinal);
  if (settings.heads_final != prevHeadsFinal) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "heads_final=%0.1f", settings.heads_final);
    ESP_LOGD("SsvcSettings", "heads_final: %s", buffer);
    if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// predec: предекремент (0=выкл, 7=0.07, 13=0.13)
SsvcSettings::Builder &SsvcSettings::Builder::setPredec(const int val) {
  const int prevPredec = settings.predec;
  settings.predec = SsvcUartApiSpec::isValidPredec(val) ? val : prevPredec;
  if (settings.predec != prevPredec) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "predec=%d", settings.predec);
    ESP_LOGD("SsvcSettings", "setPredec: %s", buffer);
    if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

// extended_heads: сброс и снижение (0=выкл, 1=вкл)
SsvcSettings::Builder &SsvcSettings::Builder::setExtendedHeads(const int val) {
  const int prevExtendedHeads = settings.extended_heads;
  settings.extended_heads = (val >= 0 && val <= 1) ? val : prevExtendedHeads;
  if (settings.extended_heads != prevExtendedHeads) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "extended_heads=%d", settings.extended_heads);
    ESP_LOGD("SsvcSettings", "setExtendedHeads: %s", buffer);
    if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder & SsvcSettings::Builder::setParallel(float timeTurnOn, int period) {
  const float prevTime = std::get<0>(settings.parallel);
  const int prevPeriod = std::get<1>(settings.parallel);
  ESP_LOGV("SsvcSettings", "parallel: timeTurnOn=%f, period=%d", timeTurnOn, period);
  SsvcSettings::Builder::validateAndSetValues(timeTurnOn, period, &std::get<0>(settings.parallel), &std::get<1>(settings.parallel));
  if (std::get<0>(settings.parallel) != prevTime || std::get<1>(settings.parallel) != prevPeriod) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "parallel=[%.1f,%d]", std::get<0>(settings.parallel), std::get<1>(settings.parallel));
    if (_isBatchMode) {
      
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder & SsvcSettings::Builder::setParallelV1(float timeTurnOn, int period) {
  const float prevTime = std::get<0>(settings.parallel_v1);
  const int prevPeriod = std::get<1>(settings.parallel_v1);
  ESP_LOGV("SsvcSettings", "parallel_v1: timeTurnOn=%f, period=%d", timeTurnOn, period);
  SsvcSettings::Builder::validateAndSetValues(timeTurnOn, period, &std::get<0>(settings.parallel_v1), &std::get<1>(settings.parallel_v1));
  if (std::get<0>(settings.parallel_v1) != prevTime || std::get<1>(settings.parallel_v1) != prevPeriod) {
    char buffer[50];
    std::snprintf(buffer, sizeof(buffer), "parallel_v1=[%.1f,%d]", std::get<0>(settings.parallel_v1), std::get<1>(settings.parallel_v1));
    if (_isBatchMode) {

      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {

      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }
  return *this;
}

SsvcSettings::Builder& SsvcSettings::Builder::setParallelV3(const std::vector<std::tuple<float, float, int>>& values) {
  // Контракт SSVC 2.2.*: SET parallel_v3 задаёт ровно 4 диапазона.
  if (values.size() != SsvcUartApiSpec::PARALLEL_V3_RANGES) {
    ESP_LOGE("SsvcSettings",
             "parallel_v3: ожидается %d диапазона(ов), получено %u",
             SsvcUartApiSpec::PARALLEL_V3_RANGES,
             static_cast<unsigned>(values.size()));
    return *this;
  }

  std::vector<std::tuple<float, float, int>> new_parallel_v3;
  new_parallel_v3.reserve(SsvcUartApiSpec::PARALLEL_V3_RANGES);
  for (const auto& val : values) {
    new_parallel_v3.emplace_back(std::get<0>(val), std::get<1>(val), std::get<2>(val));
  }

  // Контракт parallel_v3: первый диапазон всегда начинается с 0 °C (его
  // температура игнорируется), остальные — по возрастанию температуры,
  // лимиты колонок и строгое открытие < период.
  std::get<0>(new_parallel_v3[0]) = 0.0f;
  std::sort(new_parallel_v3.begin() + 1, new_parallel_v3.end(),
            [](const std::tuple<float, float, int>& a,
               const std::tuple<float, float, int>& b) {
              return std::get<0>(a) < std::get<0>(b);
            });
  for (auto& item : new_parallel_v3) {
    // Приводим к округлённому к 0.1 виду, который реально уходит в SET.
    std::get<0>(item) = SsvcUartApiSpec::roundToTenth(
        std::min(std::max(std::get<0>(item), 0.0f), SsvcUartApiSpec::SPEED_TIME_MAX));
    std::get<1>(item) = SsvcUartApiSpec::roundToTenth(
        std::min(std::max(std::get<1>(item), 0.0f), SsvcUartApiSpec::SPEED_TIME_MAX));
    std::get<2>(item) = std::min(std::max(std::get<2>(item), 1),
                                 SsvcUartApiSpec::SPEED_PERIOD_MAX);
    if (std::get<1>(item) >= static_cast<float>(std::get<2>(item))) {
      std::get<1>(item) = std::max(0.0f,
          static_cast<float>(std::get<2>(item)) - 0.1f);
    }
  }

  if (settings.parallel_v3 != new_parallel_v3) {
    settings.parallel_v3 = new_parallel_v3;

    String command = "parallel_v3=[";
    bool first_item = true;
    for (const auto& item : settings.parallel_v3) {
      if (!first_item) {
        command += ",";
      }
      char buffer[40];
      snprintf(buffer, sizeof(buffer), "[%.1f,%.1f,%d]", std::get<0>(item),
               std::get<1>(item), std::get<2>(item));
      command += buffer;
      first_item = false;
    }
    command += "]";

    if (_isBatchMode) {
      _pendingCommands.emplace_back(command.c_str());
      ESP_LOGD("SsvcSettings", "Batch queued: %s", command.c_str());
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", command.c_str());
      SsvcCommandsQueue::getQueue().set(command.c_str(), ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  }

  return *this;
}

SsvcSettings::Builder& SsvcSettings::Builder::setStepTemp(const float stepTemp){
  const float safeTemp = std::min(std::max(stepTemp, 0.0f), SsvcUartApiSpec::STEP_TEMP_MAX);
  char buffer[50];
  std::snprintf(buffer, sizeof(buffer), "s_temp=%0.1f", safeTemp);
  ESP_LOGD("SsvcSettings", "s_temp: %s", buffer);
  if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  return *this;
}

SsvcSettings::Builder& SsvcSettings::Builder::setStepHysteresis(const float stepHysteresis) {
  const float safeHyst = std::min(std::max(stepHysteresis, SsvcUartApiSpec::STEP_HYST_MIN),
                                  SsvcUartApiSpec::STEP_HYST_MAX);
  char buffer[50];
  std::snprintf(buffer, sizeof(buffer), "s_hyst=%.2f", safeHyst);
  ESP_LOGD("SsvcSettings", "s_hyst: %s", buffer);
  if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setStepSpeed(const float timeTurnOn, const int period) {
  float safeTime = timeTurnOn;
  int safePeriod = period;
  SsvcUartApiSpec::clampSpeed(safeTime, safePeriod);
  char buffer[50];
  std::snprintf(buffer, sizeof(buffer), "s_speed=[%.1f,%d]", safeTime, safePeriod);
  if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setStepDecrement(const unsigned char _decrement) {
  const int safeDecrement = std::min(std::max(static_cast<int>(_decrement), 0),
                                     SsvcUartApiSpec::DECREMENT_MAX);
  char buffer[50];
  std::snprintf(buffer, sizeof(buffer), "s_decrement=%d", safeDecrement);
  ESP_LOGD("SsvcSettings", "s_decrement: %s", buffer);
  if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  return *this;
}

SsvcSettings::Builder &SsvcSettings::Builder::setStepTimer(const unsigned int _timer) {
  const unsigned int safeTimer = std::min(_timer, SsvcUartApiSpec::STEP_TIMER_MAX);
  char buffer[50];
  std::snprintf(buffer, sizeof(buffer), "s_timer=%u", safeTimer);
  ESP_LOGI("SsvcSettings", "s_timer: %s", buffer);
  if (_isBatchMode) {
      _pendingCommands.emplace_back(buffer);
      ESP_LOGD("SsvcSettings", "Batch queued: %s", buffer);
    } else {
      ESP_LOGD("SsvcSettings", "Single send: %s", buffer);
      SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
  return *this;
}

SsvcSettings::Builder& SsvcSettings::Builder::setTankPressureActual(const float pressure) {
    char buffer[50];
    snprintf(buffer, sizeof(buffer), "tank_mmhg_act=%.1f", std::min(std::max(pressure, 0.0f), 50.0f));
    if (_isBatchMode) {
        _pendingCommands.emplace_back(buffer);
        ESP_LOGI("SsvcSettings", "Batch queued: %s", buffer);
    } else {
        ESP_LOGI("SsvcSettings", "Single send: %s", buffer);
        SsvcCommandsQueue::getQueue().set(buffer, ATTEMPT_COUNT, TIMEOUT, &_skippedCommands);
    }
    return *this;
}

SsvcSettings SsvcSettings::Builder::build() const { return settings; }

void SsvcSettings::Builder::validateAndSetValues(float &timeTurnOn, int &period, float *targetTimeTurnOn, int *targetPeriod) {
  if (!targetTimeTurnOn || !targetPeriod) {
    ESP_LOGE("Settings", "Invalid pointers!");
    return;
  }
  timeTurnOn = SsvcUartApiSpec::roundToTenth(
      std::min(std::max(timeTurnOn, 0.0f), 99.9f));
  period = std::min(std::max(period, SsvcUartApiSpec::SPEED_PERIOD_MIN),
                    SsvcUartApiSpec::SPEED_PERIOD_MAX);
  if (timeTurnOn > static_cast<float>(period)) {
    timeTurnOn = static_cast<float>(period);
  }
  *targetTimeTurnOn = timeTurnOn;
  *targetPeriod = period;
}

bool SsvcSettings::Builder::applySettings() {
  _failedCommands.clear();

  if (_pendingCommands.empty()) {
    _isBatchMode = false;
    _batchBackup.reset();
    return true;
  }

  // Фильтрацию по версии API выполняет очередь (единая точка gate), поэтому она
  // пополняет наш собственный приёмник пропущенных полей за время этой отправки.
  _skippedCommands.clear();

  // set() сообщает только о постановке в очередь, а не о приёме контроллером.
  // Пакет, который не встал (переполнение очереди, нет связи), нельзя выдавать
  // за применённую настройку — его нужно вернуть вызывающему.
  auto flush = [this](const String& chunk) {
    if (chunk.length() == 0) {
      return;
    }
    if (!SsvcCommandsQueue::getQueue().set(chunk.c_str(), ATTEMPT_COUNT, TIMEOUT, &_skippedCommands)) {
      _failedCommands.emplace_back(chunk.c_str());
    }
  };

  String payload = "";
  for (const auto& cmd : _pendingCommands) {
    // Проверка лимита в 250-280 символов (с запасом до 300)
    if (payload.length() > 0 && (payload.length() + cmd.length() + 1 > 250)) {
      flush(payload);
      payload = "";
    }

    if (payload.length() > 0) payload += ",";
    payload += cmd;
  }

  flush(payload);

  if (!_skippedCommands.empty()) {
    std::string skippedList;
    for (const std::string& item : _skippedCommands) {
      if (!skippedList.empty()) {
        skippedList += ", ";
      }
      skippedList += item;
    }
    // Пустая версия означает не «старое устройство», а отсутствие ответа на
    // VERSION: «(API )» в журнале читалось как признак несовместимости и
    // уводило диагностику к обновлению прошивки SSVC.
    const std::string deviceApi = settings.getSsvcApiVersion();
    ESP_LOGW("SsvcSettings", "applySettings: поля не ушли на устройство (API %s): %s",
             deviceApi.empty() ? "неизвестна" : deviceApi.c_str(), skippedList.c_str());
  }

  if (!_failedCommands.empty()) {
    ESP_LOGE("SsvcSettings", "applySettings: %u SET-пакет(ов) не попало в очередь команд",
             static_cast<unsigned>(_failedCommands.size()));
  }

  _pendingCommands.clear();
  _isBatchMode = false; // Возвращаемся в обычный режим
  _batchBackup.reset();
  return _failedCommands.empty();
}

// --- Реализация контракта IProfileObserver ---

void SsvcSettings::onProfileSave(JsonObject& dest) {
    fillSettings(dest);
}

bool SsvcSettings::onProfileApply(const JsonObject& src) {
  // В режиме «Только чтение» профиль не должен ни отправлять SET, ни
  // переписывать локальный снимок настроек: контроллер остаётся как есть,
  // а интерфейс продолжает показывать его фактические значения.
  if (!applySettingsToController(src)) {
    ESP_LOGW("SsvcSettings",
             "onProfileApply: настройки SSVC не изменены (режим только чтения или очередь недоступна)");
    // Часть пакетов могла всё же уйти (очередь отвергла не все) — перечитываем
    // фактическое состояние контроллера, чтобы локальный снимок не разошёлся.
    SsvcCommandsQueue::getQueue().getSettings();
    return false;
  }
  // В локальный снимок переносим только поля, которые реально принимает SET.
  // Справочные поля (tp2_shift, tp_filter, sound и т.п.) не отправляются
  // контроллеру и должны оставаться его фактическими значениями, а не
  // подменяться значениями из профиля. Когда в API появится SET для поля,
  // его обработчик попадёт в PARAM_HANDLERS — фильтр пропустит поле сам.
  JsonSpiRamAllocator writableAllocator;
  JsonDocument writableDoc(&writableAllocator);
  JsonObject writable = writableDoc.to<JsonObject>();
  for (JsonPair kv : src) {
    const std::string key = kv.key().c_str();
    if (isWritableSettingKey(key)) {
      writable[kv.key()] = kv.value();
    }
  }
  updateStateFromJson(writable);
  // Перечитываем фактическое состояние контроллера: часть полей профиля
  // могла быть отброшена очередью по версии API или ветке прошивки.
  SsvcCommandsQueue::getQueue().getSettings();
  return true;
}

void SsvcSettings::updateStateFromJson(const JsonObject& src) {
    const std::lock_guard<std::mutex> lock(*_snapshotMutex);
    const JsonObject settings = src;

    if (settings["heads"].is<JsonArray>()) {
      std::get<0>(heads) = settings["heads"][0].as<float>();
      int period = 0;
      if (jsonToInt(settings["heads"][1], period)) std::get<1>(heads) = period;
      ESP_LOGV("SsvcSettings", "Обновлены heads: %f, %d", std::get<0>(heads), std::get<1>(heads));
    }

    if (settings["hearts"].is<JsonArray>()) {
      std::get<0>(hearts) = settings["hearts"][0].as<float>();
      int period = 0;
      if (jsonToInt(settings["hearts"][1], period)) std::get<1>(hearts) = period;
      ESP_LOGV("SsvcSettings", "Обновлены hearts: %f, %d", std::get<0>(hearts), std::get<1>(hearts));
    }

    if (settings["late_heads"].is<JsonArray>()) {
      std::get<0>(late_heads) = settings["late_heads"][0].as<float>();
      int period = 0;
      if (jsonToInt(settings["late_heads"][1], period)) std::get<1>(late_heads) = period;
      ESP_LOGV("SsvcSettings", "Обновлены late_heads: %f, %d", std::get<0>(late_heads), std::get<1>(late_heads));
    }

    if (settings["tails"].is<JsonArray>()) {
      std::get<0>(tails) = settings["tails"][0].as<float>();
      int period = 0;
      if (jsonToInt(settings["tails"][1], period)) std::get<1>(tails) = period;
      ESP_LOGD("SsvcSettings", "Обновлены tails: %f, %d", std::get<0>(tails), std::get<1>(tails));
    }

    if (settings["tails_temp"].is<float>()) {
      tails_temp = settings["tails_temp"].as<float>();
      ESP_LOGV("SsvcSettings", "Обновлены tails: %d", tails_temp);
    }

    if (settings["valve_bw"].is<JsonArray>() && settings["valve_bw"].size() >= 3) {
      int v1 = 0, v2 = 0, v3 = 0;
      if (jsonToInt(settings["valve_bw"][0], v1) &&
          jsonToInt(settings["valve_bw"][1], v2) &&
          jsonToInt(settings["valve_bw"][2], v3)) {
        valve_bw[0] = v1;
        valve_bw[1] = v2;
        valve_bw[2] = v3;
      }
      ESP_LOGV("SsvcSettings", "Обновлены valve_bw: %d, %d, %d", valve_bw[0], valve_bw[1], valve_bw[2]);
    }

    if (!settings["hyst"].isNull()) {
      hyst = settings["hyst"].as<float>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен hyst: %f", hyst);

    if (!settings["decrement"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["decrement"], val)) {
        decrement = static_cast<unsigned char>(val);
      }
    }
    ESP_LOGV("SsvcSettings", "Обновлен decrement: %d", decrement);

    if (!settings["formula"].isNull()) {
      if (settings["formula"].is<bool>()) {
        formula = settings["formula"].as<bool>() ? 1 : 0;
      } else {
        int val = 0;
        if (jsonToInt(settings["formula"], val)) formula = val;
      }
    }
    ESP_LOGV("SsvcSettings", "Обновлен formula: %d", formula);

    if (!settings["tank_mmhg"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["tank_mmhg"], val)) tank_mmhg = val;
    }
    ESP_LOGV("SsvcSettings", "Обновлен tank_mmhg: %d", tank_mmhg);
    if (!settings["heads_timer"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["heads_timer"], val) && val >= 0) {
        heads_timer = static_cast<unsigned int>(val);
      }
    }
    ESP_LOGV("SsvcSettings", "Обновлен heads_timer: %d", heads_timer);

    if (!settings["late_heads_timer"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["late_heads_timer"], val) && val >= 0) {
        late_heads_timer = static_cast<unsigned int>(val);
      }
    }
    ESP_LOGV("SsvcSettings", "Обновлен late_heads_timer: %d", late_heads_timer);

    if (!settings["hearts_timer"].isNull()) {
      // GET_SETTINGS отдаёт секунды (кратные 60). Значения 1…30 — старый
      // формат профиля в минутах: переводим в канонические секунды.
      int raw = 0;
      if (jsonToInt(settings["hearts_timer"], raw) && raw >= 0) {
        if (raw > 0 && raw <= static_cast<int>(SsvcUartApiSpec::HEARTS_TIMER_MAX_MINUTES)) {
          hearts_timer = static_cast<unsigned int>(raw) *
                         SsvcUartApiSpec::HEARTS_TIMER_STEP_SECONDS;
        } else {
          hearts_timer = static_cast<unsigned int>(raw);
        }
      }
    }
    ESP_LOGV("SsvcSettings", "Обновлен hearts_timer: %u", hearts_timer);

    if (!settings["start_delay"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["start_delay"], val) &&
          SsvcUartApiSpec::isValidStartDelay(val)) {
        start_delay = static_cast<unsigned int>(val);
      }
    }
    ESP_LOGV("SsvcSettings", "Обновлен start_delay: %u", start_delay);

    if (!settings["hearts_finish_temp"].isNull()) {
      hearts_finish_temp = settings["hearts_finish_temp"].as<float>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен hearts_finish_temp: %f", hearts_finish_temp);

    if (!settings["formula_start_temp"].isNull()) {
      formula_start_temp = settings["formula_start_temp"].as<float>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен formula_start_temp: %f", formula_start_temp);

    if (!settings["sound"].isNull()) {
      sound = settings["sound"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен sound: %d", sound);

    if (!settings["pressure"].isNull()) {
      pressure = settings["pressure"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен pressure: %d", pressure);

    if (!settings["relay_inverted"].isNull()) {
      relay_inverted = settings["relay_inverted"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен relay_inverted: %d", relay_inverted);

    if (!settings["relay_autostart"].isNull()) {
      relay_autostart = settings["relay_autostart"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен relay_autostart: %d", relay_autostart);

    if (!settings["autoresume"].isNull()) {
      autoresume = settings["autoresume"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен autoresume: %d", autoresume);

    if (!settings["auto_mode"].isNull()) {
      auto_mode = settings["auto_mode"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен auto_mode: %d", auto_mode);

    if (settings["parallel"].is<JsonArray>()) {
      std::get<0>(parallel) = settings["parallel"][0].as<float>();
      int period = 0;
      if (jsonToInt(settings["parallel"][1], period)) std::get<1>(parallel) = period;
      ESP_LOGV("SsvcSettings", "Обновлены parallel: %f, %d", std::get<0>(parallel), std::get<1>(parallel));
    }

    if (settings["parallel_v1"].is<JsonArray>()) {
      std::get<0>(parallel_v1) = settings["parallel_v1"][0].as<float>();
      int period = 0;
      if (jsonToInt(settings["parallel_v1"][1], period)) std::get<1>(parallel_v1) = period;
      ESP_LOGV("SsvcSettings", "Обновлены parallel_v1: %f, %d", std::get<0>(parallel_v1), std::get<1>(parallel_v1));
    }

    if (settings["parallel_v3"].is<JsonArray>()) {
      const JsonArray parallel_v3_array = settings["parallel_v3"];
      parallel_v3.clear();
      parallel_v3.reserve(SsvcUartApiSpec::PARALLEL_V3_RANGES);
      for (int i = 0; i < SsvcUartApiSpec::PARALLEL_V3_RANGES && i < parallel_v3_array.size(); i++) {
        if (parallel_v3_array[i].is<JsonArray>()) {
          JsonArray inner_array = parallel_v3_array[i];
          std::tuple<float, float, int> inner_tuple;
          if (inner_array.size() > 0) std::get<0>(inner_tuple) = inner_array[0].as<float>();
          if (inner_array.size() > 1) std::get<1>(inner_tuple) = inner_array[1].as<float>();
          int period = 0;
          if (inner_array.size() > 2 && jsonToInt(inner_array[2], period)) {
            std::get<2>(inner_tuple) = period;
          }
          parallel_v3.push_back(inner_tuple);
          ESP_LOGV("SsvcSettings", "parallel_v3[%d]: %f, %f, %d", i, std::get<0>(inner_tuple), std::get<1>(inner_tuple), std::get<2>(inner_tuple));
        }
      }
      ESP_LOGV("SsvcSettings", "Обновлен parallel_v3, всего %d элементов", parallel_v3.size());
    }

    if (!settings["hearts_temp_shift"].isNull()) {
      hearts_temp_shift = settings["hearts_temp_shift"].as<float>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен hearts_temp_shift: %f", hearts_temp_shift);

    if (!settings["hearts_pause"].isNull()) {
      hearts_pause = settings["hearts_pause"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен hearts_pause: %d", hearts_pause);

    if (!settings["tp2_shift"].isNull()) {
      tp2_shift = settings["tp2_shift"].as<float>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен tp2_shift: %f", tp2_shift);

    if (!settings["tp_filter"].isNull()) {
      tp_filter = settings["tp_filter"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен tp_filter: %d", tp_filter);

    if (!settings["signal_tp1_control"].isNull()) {
      signal_tp1_control = settings["signal_tp1_control"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен signal_tp1_control: %d", signal_tp1_control);

    if (!settings["signal_inverted"].isNull()) {
      signal_inverted = settings["signal_inverted"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен signal_inverted: %d", signal_inverted);

    if (!settings["tp1_control_temp"].isNull()) {
      tp1_control_temp = settings["tp1_control_temp"].as<float>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен tp1_control_temp: %f", tp1_control_temp);

    if (!settings["tp1_control_start"].isNull()) {
      tp1_control_start = settings["tp1_control_start"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен tp1_control_start: %d", tp1_control_start);

    if (!settings["stab_limit_time"].isNull()) {
      stab_limit_time = settings["stab_limit_time"].as<int>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен stab_limit_time: %d", stab_limit_time);

    if (!settings["stab_limit_finish"].isNull()) {
      stab_limit_finish = settings["stab_limit_finish"].as<int>() != 0;
    }
    ESP_LOGV("SsvcSettings", "Обновлен stab_limit_finish: %d", stab_limit_finish);

    if (settings["backlight"].is<const char*>()) {
      backlight = settings["backlight"].as<std::string>();
    }
    ESP_LOGV("SsvcSettings", "Обновлен backlight: %s", backlight.c_str());

    if (settings["release_timer"].is<int>()) {
      release_timer = settings["release_timer"].as<int>();
      ESP_LOGV("SsvcSettings", "Обновлен release_timer: %d", release_timer);
    } else if (!settings["release_timer"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["release_timer"], val)) {
        release_timer = val;
        ESP_LOGV("SsvcSettings", "Обновлен release_timer: %d", release_timer);
      }
    }

    if (settings["release_speed"].is<float>()) {
      release_speed = settings["release_speed"].as<float>();
      ESP_LOGV("SsvcSettings", "Обновлен release_speed: %f", release_speed);
    }
    if (settings["heads_final"].is<float>()) {
      heads_final = settings["heads_final"].as<float>();
      ESP_LOGV("SsvcSettings", "Обновлен heads_final: %f", heads_final);
    }

    if (settings["predec"].is<int>()) {
      predec = settings["predec"].as<int>();
      ESP_LOGV("SsvcSettings", "Обновлен predec: %d", predec);
    } else if (!settings["predec"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["predec"], val)) {
        predec = val;
        ESP_LOGV("SsvcSettings", "Обновлен predec: %d", predec);
      }
    }

    if (settings["extended_heads"].is<int>()) {
      extended_heads = settings["extended_heads"].as<int>();
      ESP_LOGV("SsvcSettings", "Обновлен extended_heads: %d", extended_heads);
    } else if (!settings["extended_heads"].isNull()) {
      int val = 0;
      if (jsonToInt(settings["extended_heads"], val)) {
        extended_heads = val;
        ESP_LOGV("SsvcSettings", "Обновлен extended_heads: %d", extended_heads);
      }
    }
}

bool SsvcSettings::applySettingsToController(const JsonVariant json) {
    if (json.isNull()) return true;
    if (ReadOnlyMode::isEnabled()) {
        ESP_LOGW("SsvcSettings",
                 "applySettingsToController: включён режим только чтения — SET не отправлены");
        return false;
    }

    // Извлекаем объект настроек
    const JsonObject settings = json["ssvcSettings"].is<JsonObject>()
                          ? json["ssvcSettings"].as<JsonObject>()
                          : json.as<JsonObject>();

    if (settings.isNull()) return true;

    // Снимок полей под мьютексом: updateStateFromJson() может переписать их
    // из задачи телеметрии, пока здесь сравниваются значения. Без снимка
    // сравнение и отправка SET видят разные состояния (data race).
    std::tuple<float, int> headsSnapshot;
    std::tuple<float, int> heartsSnapshot;
    std::tuple<float, int> tailsSnapshot;
    std::tuple<float, int> lateHeadsSnapshot;
    std::tuple<float, int> parallelSnapshot;
    std::tuple<float, int> parallelV1Snapshot;
    std::vector<std::tuple<float, float, int>> parallelV3Snapshot;
    std::array<int, 3> valveBwSnapshot{};
    float headsFinalSnapshot = 0.0f;
    float hystSnapshot = 0.0f;
    unsigned char decrementSnapshot = 0;
    int formulaSnapshot = 0;
    int tankMmhgSnapshot = 0;
    unsigned int headsTimerSnapshot = 0;
    unsigned int heartsTimerSnapshot = 0;
    unsigned int startDelaySnapshot = 0;
    float heartsFinishTempSnapshot = 0.0f;
    float formulaStartTempSnapshot = 0.0f;
    float releaseSpeedSnapshot = 0.0f;
    float tailsTempSnapshot = 0.0f;
    int releaseTimerSnapshot = 0;
    unsigned int lateHeadsTimerSnapshot = 0;
    int predecSnapshot = 0;
    int extendedHeadsSnapshot = 0;
    bool supportTailsSnapshot = false;
    {
        const std::lock_guard<std::mutex> lock(*_snapshotMutex);
        headsSnapshot = heads;
        heartsSnapshot = hearts;
        tailsSnapshot = tails;
        lateHeadsSnapshot = late_heads;
        parallelSnapshot = parallel;
        parallelV1Snapshot = parallel_v1;
        parallelV3Snapshot = parallel_v3;
        valveBwSnapshot = valve_bw;
        headsFinalSnapshot = heads_final;
        hystSnapshot = hyst;
        decrementSnapshot = decrement;
        formulaSnapshot = formula;
        tankMmhgSnapshot = tank_mmhg;
        headsTimerSnapshot = heads_timer;
        heartsTimerSnapshot = hearts_timer;
        startDelaySnapshot = start_delay;
        heartsFinishTempSnapshot = hearts_finish_temp;
        formulaStartTempSnapshot = formula_start_temp;
        releaseSpeedSnapshot = release_speed;
        tailsTempSnapshot = tails_temp;
        releaseTimerSnapshot = release_timer;
        lateHeadsTimerSnapshot = late_heads_timer;
        predecSnapshot = predec;
        extendedHeadsSnapshot = extended_heads;
        supportTailsSnapshot = supportTails;
    }

    // Сеттеры Builder мутируют переданный снимок. Работаем на отдельных
    // копиях: при отказе отправки глобальный снимок не меняется вовсе, и
    // откат не может затереть более свежие значения из GET_SETTINGS.
    SsvcSettings staged;
    {
        std::lock_guard<std::mutex> lock(*_snapshotMutex);
        staged.heads = heads;
        staged.hearts = hearts;
        staged.tails = tails;
        staged.tails_temp = tails_temp;
        staged.late_heads = late_heads;
        staged.parallel = parallel;
        staged.parallel_v1 = parallel_v1;
        staged.parallel_v3 = parallel_v3;
        staged.valve_bw = valve_bw;
        staged.heads_final = heads_final;
        staged.hyst = hyst;
        staged.decrement = decrement;
        staged.formula = formula;
        staged.tank_mmhg = tank_mmhg;
        staged.heads_timer = heads_timer;
        staged.hearts_timer = hearts_timer;
        staged.start_delay = start_delay;
        staged.hearts_finish_temp = hearts_finish_temp;
        staged.formula_start_temp = formula_start_temp;
        staged.release_speed = release_speed;
        staged.release_timer = release_timer;
        staged.late_heads_timer = late_heads_timer;
        staged.predec = predec;
        staged.extended_heads = extended_heads;
        staged.supportTails = supportTails;
        staged.ssvcVersion = ssvcVersion;
        staged.ssvcApiVersionText = ssvcApiVersionText;
        staged.ssvcApiVersionCode = ssvcApiVersionCode;
        staged.isSupportApi = isSupportApi;
    }
    Builder builder(staged);
    builder.beginBatch();

    // Пара [открытие, период]: период в JSON должен быть целым (в том числе
    // записанным как 10.0), дробный отвергается.
    auto readPair = [](const JsonArray& arr, float& speed, int& period) -> bool {
      if (arr.size() != 2 || !arr[0].is<float>()) {
        return false;
      }
      speed = arr[0].as<float>();
      return jsonToInt(arr[1], period);
    };

    if (settings["heads"].is<JsonArray>()) {
        float speed = 0.0f;
        int period = 0;
        if (readPair(settings["heads"].as<JsonArray>(), speed, period) &&
            SsvcUartApiSpec::isValidSpeed(speed, period) &&
            (speed != std::get<0>(headsSnapshot) || period != std::get<1>(headsSnapshot))) {
            builder.setHeads(speed, period);
        }
    }

    if (settings["hearts"].is<JsonArray>()) {
        float speed = 0.0f;
        int period = 0;
        if (readPair(settings["hearts"].as<JsonArray>(), speed, period) &&
            SsvcUartApiSpec::isValidSpeed(speed, period) &&
            (speed != std::get<0>(heartsSnapshot) || period != std::get<1>(heartsSnapshot))) {
            builder.setHearts(speed, period);
        }
    }

    if (supportTailsSnapshot) {
      // 2.2.*: хвосты и их температура.
      if (settings["tails"].is<JsonArray>()) {
        float speed = 0.0f;
        int period = 0;
        if (readPair(settings["tails"].as<JsonArray>(), speed, period) &&
            SsvcUartApiSpec::isValidSpeed(speed, period) &&
            (speed != std::get<0>(tailsSnapshot) || period != std::get<1>(tailsSnapshot))) {
          builder.setTails(speed, period);
        }
      }
      if (settings["tails_temp"].is<float>()) {
        const auto val = settings["tails_temp"].as<float>();
        if (val != tailsTempSnapshot && SsvcUartApiSpec::isValidTemp(val)) {
          builder.setTailsTemp(val);
        }
      }
      if (settings["parallel_v1"].is<JsonArray>()) {
        float speed = 0.0f;
        int period = 0;
        if (readPair(settings["parallel_v1"].as<JsonArray>(), speed, period) &&
            SsvcUartApiSpec::isValidSpeed(speed, period) &&
            (speed != std::get<0>(parallelV1Snapshot) || period != std::get<1>(parallelV1Snapshot))) {
          builder.setParallelV1(speed, period);
        }
      }
    } else {
      // 2.3.*: подголовники и «Сброс и снижение» (release_timer,
      // release_speed, heads_final). Раньше release-поля отправлялись в ветке
      // 2.2.*, и на 2.3.* профиль их не применял, а очередь 2.2.* их отбрасывала.
      if (settings["late_heads"].is<JsonArray>()) {
        float speed = 0.0f;
        int period = 0;
        if (readPair(settings["late_heads"].as<JsonArray>(), speed, period) &&
            SsvcUartApiSpec::isValidSpeed(speed, period) &&
            (speed != std::get<0>(lateHeadsSnapshot) || period != std::get<1>(lateHeadsSnapshot))) {
          builder.setLateHeads(speed, period);
        }
      }

      // release_speed/heads_final должны быть строго меньше периода голов:
      // невалидное значение не отправляем (иначе SSVC отверг бы SET).
      if (settings["release_speed"].is<float>()) {
        const auto val = settings["release_speed"].as<float>();
        if (val != releaseSpeedSnapshot &&
            SsvcUartApiSpec::isValidReleaseOpening(val, builder.headsPeriod())) {
          builder.setReleaseSpeed(val);
        }
      }

      if (settings["release_timer"].is<int>() || settings["release_timer"].is<float>()) {
        int val = 0;
        if (jsonToInt(settings["release_timer"], val) &&
            val != releaseTimerSnapshot &&
            SsvcUartApiSpec::isValidTimerValue(val, SsvcUartApiSpec::RELEASE_TIMER_MAX)) {
          builder.setReleaseTimer(val);
        }
      }

      if (settings["heads_final"].is<float>()) {
        const auto val = settings["heads_final"].as<float>();
        if (val != headsFinalSnapshot &&
            SsvcUartApiSpec::isValidReleaseOpening(val, builder.headsPeriod())) {
          builder.setHeadsFinal(val);
        }
      }
      if (settings["late_heads_timer"].is<int>() || settings["late_heads_timer"].is<float>()) {
        int val = 0;
        if (jsonToInt(settings["late_heads_timer"], val) && val >= 0 &&
            static_cast<unsigned int>(val) != lateHeadsTimerSnapshot) {
          builder.setLateHeadsTimer(static_cast<unsigned int>(val));
        }
      }
      if (settings["extended_heads"].is<int>() || settings["extended_heads"].is<float>()) {
        int val = 0;
        if (jsonToInt(settings["extended_heads"], val) &&
            val != extendedHeadsSnapshot && SsvcUartApiSpec::isValidExtendedHeads(val)) {
          builder.setExtendedHeads(val);
        }
      }
      if (settings["parallel"].is<JsonArray>()) {
        float speed = 0.0f;
        int period = 0;
        if (readPair(settings["parallel"].as<JsonArray>(), speed, period) &&
            SsvcUartApiSpec::isValidSpeed(speed, period) &&
            (speed != std::get<0>(parallelSnapshot) || period != std::get<1>(parallelSnapshot))) {
          builder.setParallel(speed, period);
        }
      }
    }

    if (settings["heads_timer"].is<int>() || settings["heads_timer"].is<float>()) {
      int val = 0;
      if (jsonToInt(settings["heads_timer"], val) && val >= 0 &&
          static_cast<unsigned int>(val) != headsTimerSnapshot) {
        builder.setHeadsTimer(static_cast<unsigned int>(val));
      }
    }

    if (settings["hearts_timer"].is<int>() || settings["hearts_timer"].is<float>()) {
      int val = 0;
      if (jsonToInt(settings["hearts_timer"], val) && val >= 0) {
        // Старые профили хранили hearts_timer в минутах (0…30): переводим в
        // канонические секунды. Значения 60…1800 уже секунды.
        const unsigned int seconds =
            (val > 0 && val <= static_cast<int>(SsvcUartApiSpec::HEARTS_TIMER_MAX_MINUTES))
                ? static_cast<unsigned int>(val) *
                      SsvcUartApiSpec::HEARTS_TIMER_STEP_SECONDS
                : static_cast<unsigned int>(val);
        if (SsvcUartApiSpec::isValidHeartsTimerSeconds(seconds) &&
            seconds != heartsTimerSnapshot) {
          builder.setHeartsTimer(seconds);
        }
      }
    }

    if (settings["start_delay"].is<int>() || settings["start_delay"].is<float>()) {
      int val = 0;
      if (jsonToInt(settings["start_delay"], val) &&
          SsvcUartApiSpec::isValidStartDelay(val) &&
          val != static_cast<int>(startDelaySnapshot)) {
        builder.setStartDelay(static_cast<unsigned int>(val));
      }
    }

    if (settings["valve_bw"].is<JsonArray>() && settings["valve_bw"].size() == 3) {
        int v1 = 0, v2 = 0, v3 = 0;
        if (jsonToInt(settings["valve_bw"][0], v1) &&
            jsonToInt(settings["valve_bw"][1], v2) &&
            jsonToInt(settings["valve_bw"][2], v3) &&
            SsvcUartApiSpec::isValidValveBw(v1) &&
            SsvcUartApiSpec::isValidValveBw(v2) &&
            SsvcUartApiSpec::isValidValveBw(v3) &&
            (v1 != valveBwSnapshot[0] || v2 != valveBwSnapshot[1] || v3 != valveBwSnapshot[2])) {
            builder.setValveBw(v1, v2, v3);
        }
    }

    if (settings["hyst"].is<float>()) {
        const auto val = settings["hyst"].as<float>();
        if (val != hystSnapshot && SsvcUartApiSpec::isValidHyst(val)) {
          builder.setHysteresis(val);
        }
    }

    if (settings["decrement"].is<int>() || settings["decrement"].is<float>()) {
        int val = 0;
        if (jsonToInt(settings["decrement"], val) &&
            val != decrementSnapshot && SsvcUartApiSpec::isValidDecrement(val)) {
          builder.setDecrement(static_cast<unsigned char>(val));
        }
    }

    if (settings["formula"].is<bool>() || settings["formula"].is<int>() ||
        settings["formula"].is<float>()) {
        int val = 0;
        bool parsed = true;
        if (settings["formula"].is<bool>()) {
          val = settings["formula"].as<bool>() ? 1 : 0;
        } else {
          parsed = jsonToInt(settings["formula"], val);
        }
        if (parsed && val != formulaSnapshot &&
            SsvcUartApiSpec::isValidFormula(val)) {
          builder.formulaEnable(val);
        }
    }

    if (settings["tank_mmhg"].is<int>() || settings["tank_mmhg"].is<float>()) {
        int val = 0;
        if (jsonToInt(settings["tank_mmhg"], val) &&
            val != tankMmhgSnapshot &&
            SsvcUartApiSpec::isValidTankMmhgInt(val)) {
          builder.setTank_mmhg(val);
        }
    }

    if (settings["hearts_finish_temp"].is<float>()) {
        const auto val = settings["hearts_finish_temp"].as<float>();
        if (val != heartsFinishTempSnapshot && SsvcUartApiSpec::isValidTemp(val)) {
          builder.setHeartsFinishTemp(val);
        }
    }

    if (settings["formula_start_temp"].is<float>()) {
        const auto val = settings["formula_start_temp"].as<float>();
        if (val != formulaStartTempSnapshot &&
            SsvcUartApiSpec::isValidFormulaStartTemp(val)) {
          builder.setFormulaStartTemp(val);
        }
    }

    if (settings["predec"].is<int>() || settings["predec"].is<float>()) {
        int val = 0;
        if (jsonToInt(settings["predec"], val) &&
            val != predecSnapshot && SsvcUartApiSpec::isValidPredec(val)) {
          builder.setPredec(val);
        }
    }

    if (supportTailsSnapshot && settings["parallel_v3"].is<JsonArray>()) {
        const JsonArray& v3_array = settings["parallel_v3"];
        // Пустой массив — «параллельный отбор не настроен»: профиль по
        // умолчанию так и выглядит, отправлять SET не нужно. Непустой массив
        // по контракту SSVC 2.2.* обязан содержать ровно 4 диапазона.
        if (v3_array.size() > 0) {
            bool structureValid =
                v3_array.size() == SsvcUartApiSpec::PARALLEL_V3_RANGES;

            std::vector<std::tuple<float, float, int>> new_values;
            new_values.reserve(SsvcUartApiSpec::PARALLEL_V3_RANGES);
            for (const auto& item : v3_array) {
                if (!item.is<JsonArray>() || item.size() != 3) {
                    structureValid = false;
                    break;
                }
                int period = 0;
                if (!jsonToInt(item[2], period)) {
                    structureValid = false;
                    break;
                }
                new_values.emplace_back(item[0].as<float>(), item[1].as<float>(), period);
            }

            // Контракт parallel_v3: первый диапазон всегда начинается с 0 °C
            // (его температура игнорируется), остальные — по возрастанию
            // температуры.
            if (structureValid) {
                std::get<0>(new_values[0]) = 0.0f;
                // Первый диапазон позиционный; остальные — по температуре.
                std::sort(new_values.begin() + 1, new_values.end(),
                          [](const std::tuple<float, float, int>& a,
                             const std::tuple<float, float, int>& b) {
                            return std::get<0>(a) < std::get<0>(b);
                          });
                for (size_t i = 0; i < new_values.size(); ++i) {
                    const auto& point = new_values[i];
                    const bool valid =
                        i == 0
                            ? SsvcUartApiSpec::isValidParallelV3FirstPoint(
                                  std::get<1>(point), std::get<2>(point))
                            : SsvcUartApiSpec::isValidParallelV3Point(
                                  std::get<0>(point), std::get<1>(point),
                                  std::get<2>(point));
                    if (!valid) {
                        structureValid = false;
                        break;
                    }
                }
            }

            if (structureValid) {
                bool changed = new_values.size() != parallelV3Snapshot.size();
                if (!changed) {
                    for (size_t i = 0; i < new_values.size(); ++i) {
                        if (std::get<0>(new_values[i]) != std::get<0>(parallelV3Snapshot[i]) ||
                            std::get<1>(new_values[i]) != std::get<1>(parallelV3Snapshot[i]) ||
                            std::get<2>(new_values[i]) != std::get<2>(parallelV3Snapshot[i])) {
                            changed = true;
                            break;
                        }
                    }
                }
                if (changed) {
                    builder.setParallelV3(new_values);
                }
            }
        }
    }

    // Builder работал на копии: глобальный снимок не затронут, откат не нужен.
    const bool queued = builder.applySettings();
    if (!queued) {
        ESP_LOGE("SsvcSettings",
                 "applySettingsToController: не все SET попали в очередь");
        return false;
    }
    if (ReadOnlyMode::isEnabled()) {
        ESP_LOGW("SsvcSettings",
                 "applySettingsToController: включён режим только чтения во время отправки");
        return false;
    }
    return true;
}
