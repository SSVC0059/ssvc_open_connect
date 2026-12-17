#include "OpenConnectGeneralSettingsService.h"

#include "core/ReadOnlyMode/ReadOnlyMode.h"

#include <esp_log.h>

namespace {

constexpr const char* TAG = "OcGeneralSettings";

} // namespace

OpenConnectGeneralSettingsService& OpenConnectGeneralSettingsService::instance() {
  static OpenConnectGeneralSettingsService inst;
  return inst;
}

void OpenConnectGeneralSettingsService::begin(FS* fs) {
  // Синхронизация флага с состоянием сервиса нужна и без FS: иначе PUT
  // /rest/oc/general-settings менял бы только in-memory состояние. Обработчик
  // регистрируется один раз, даже если begin() позже повторится с FS.
  if (!_handlerRegistered.exchange(true)) {
    addUpdateHandler(
        [this](const String& originId) {
          (void)originId;
          read([](OpenConnectGeneralConfig& s) {
            ReadOnlyMode::setEnabled(s.readOnly);
          });
        },
        false);
  }

  if (!fs) {
    ESP_LOGE(TAG, "begin: файловая система недоступна — настройки не будут сохраняться");
    read([](OpenConnectGeneralConfig& s) {
      ReadOnlyMode::setEnabled(s.readOnly);
    });
    return;
  }

  // Повторный вызов с FS после успешной инициализации безопасен. Если первый
  // вызов пришёл с nullptr, _begun ещё false — сейчас загрузим настройки.
  if (_begun.exchange(true)) {
    return;
  }

  _fsPersistence.reset(new FSPersistence<OpenConnectGeneralConfig>(
      [](OpenConnectGeneralConfig& s, JsonObject& root) {
        OpenConnectGeneralConfig::read(s, root);
      },
      [](JsonObject& root, OpenConnectGeneralConfig& s, const String& originId) {
        return OpenConnectGeneralConfig::update(root, s, originId);
      },
      this,
      fs,
      FILE_PATH));

  _fsPersistence->readFromFS();

  // FSPersistence читает файл через updateWithoutPropagation, поэтому
  // подписчик выше не сработает при загрузке — синхронизируем флаг явно.
  read([](OpenConnectGeneralConfig& s) {
    ReadOnlyMode::setEnabled(s.readOnly);
  });

  ESP_LOGI(TAG, "General settings loaded (readOnly=%s)",
           ReadOnlyMode::isEnabled() ? "true" : "false");
}
