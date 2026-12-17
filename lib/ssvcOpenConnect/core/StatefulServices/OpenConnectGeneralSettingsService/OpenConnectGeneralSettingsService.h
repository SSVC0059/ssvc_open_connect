#ifndef OPEN_CONNECT_GENERAL_SETTINGS_SERVICE_H
#define OPEN_CONNECT_GENERAL_SETTINGS_SERVICE_H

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

#include <ArduinoJson.h>
#include <FS.h>
#include <FSPersistence.h>
#include <StatefulService.h>

#include <atomic>
#include <memory>

/** Общие настройки Open Connect, не относящиеся к профилю ректификации. */
struct OpenConnectGeneralConfig {
  /**
   * Режим «Только чтение»: запрещает отправку SET в SSVC из любого канала.
   * По умолчанию выключен.
   */
  bool readOnly = false;

  static void read(const OpenConnectGeneralConfig& s, JsonObject& root) {
    root["readOnly"] = s.readOnly;
  }

  static StateUpdateResult update(JsonObject& root, OpenConnectGeneralConfig& s,
                                  const String& originId) {
    (void)originId;
    if (!root["readOnly"].is<bool>()) {
      return StateUpdateResult::UNCHANGED;
    }
    const bool next = root["readOnly"].as<bool>();
    if (next == s.readOnly) {
      return StateUpdateResult::UNCHANGED;
    }
    s.readOnly = next;
    return StateUpdateResult::CHANGED;
  }
};

/**
 * Сервис общих настроек Open Connect.
 *
 * Хранит состояние в `/config/oc_general.json` и синхронизирует
 * `ReadOnlyMode::isEnabled()` при загрузке и каждом изменении. HTTP-маршруты
 * `/rest/oc/general-settings` регистрируются в `HandlerRegistrator` и читают
 * состояние через этот сервис.
 */
class OpenConnectGeneralSettingsService final
    : public StatefulService<OpenConnectGeneralConfig> {
 public:
  static OpenConnectGeneralSettingsService& instance();

  /** Загружает настройки из FS. Повторный вызов безопасен. */
  void begin(FS* fs);

  /**
   * Синхронно записать текущие настройки в `/config/oc_general.json`.
   * @return false, если файловая система недоступна или файл не открылся —
   *         тогда PUT /rest/oc/general-settings должен вернуть ошибку, а не 200.
   */
  bool persist();

 private:
  OpenConnectGeneralSettingsService() = default;

  std::unique_ptr<FSPersistence<OpenConnectGeneralConfig>> _fsPersistence;
  std::atomic<bool> _begun{false};
  std::atomic<bool> _handlerRegistered{false};

  static constexpr const char* FILE_PATH = "/config/oc_general.json";
};

#endif // OPEN_CONNECT_GENERAL_SETTINGS_SERVICE_H
