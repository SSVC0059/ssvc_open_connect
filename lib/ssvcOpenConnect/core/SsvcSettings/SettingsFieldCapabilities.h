/**
 * SSVC Open Connect
 *
 * Внутренний реестр полей снимка настроек SSVC (GET_SETTINGS).
 *
 * Список нужен, чтобы отличать поля, которые контроллер возвращает в
 * GET_SETTINGS, от параметров, которые OpenConnect умеет записывать через SET.
 * Редактируемость определяется обработчиками PARAM_HANDLERS
 * (SettingsSetterHandlers.cpp): когда в UART API появится SET для поля,
 * достаточно добавить обработчик — проверки начнут пропускать его сами.
 * Пользователю эта деталь реализации не показывается.
 */
#ifndef SSVC_OPEN_CONNECT_SETTINGS_FIELD_CAPABILITIES_H
#define SSVC_OPEN_CONNECT_SETTINGS_FIELD_CAPABILITIES_H

#include <string>

namespace SettingsFieldCapabilities {

/**
 * Поля, которые может вернуть GET_SETTINGS (docs/ssvc_uart_api_docs.md,
 * UART API 1.10). `autoresume` — историческое поле прошивки, присутствует в
 * снимке OpenConnect, хотя в документации не описано.
 */
constexpr const char* GET_SETTINGS_KEYS[] = {
    "heads",
    "heads_timer",
    "heads_final",
    "release_timer",
    "release_speed",
    "late_heads",
    "late_heads_timer",
    "hearts",
    "hearts_timer",
    "hyst",
    "decrement",
    "formula",
    "formula_start_temp",
    "tank_mmhg",
    "tails",
    "tails_temp",
    "sound",
    "pressure",
    "relay_inverted",
    "relay_autostart",
    "autoresume",
    "auto_mode",
    "hearts_temp_shift",
    "hearts_pause",
    "tp2_shift",
    "tp_filter",
    "signal_tp1_control",
    "signal_inverted",
    "tp1_control_temp",
    "tp1_control_start",
    "stab_limit_time",
    "stab_limit_finish",
    "backlight",
    "valve_bw",
    "extended_heads",
    "predec",
    "start_delay",
    "hearts_finish_temp",
    "parallel",
    "parallel_v1",
    "parallel_v3",
};

constexpr int GET_SETTINGS_KEY_COUNT =
    sizeof(GET_SETTINGS_KEYS) / sizeof(GET_SETTINGS_KEYS[0]);

inline bool isGetSettingsKey(const std::string& key) {
  for (int index = 0; index < GET_SETTINGS_KEY_COUNT; ++index) {
    if (key == GET_SETTINGS_KEYS[index]) {
      return true;
    }
  }
  return false;
}

}  // namespace SettingsFieldCapabilities

#endif  // SSVC_OPEN_CONNECT_SETTINGS_FIELD_CAPABILITIES_H
