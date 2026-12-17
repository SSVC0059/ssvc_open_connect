#ifndef VKSETTINGSSERVICE_H
#define VKSETTINGSSERVICE_H

#include <StatefulService.h>
#include <FSPersistence.h>
#include "core/GlobalConfig/GlobalConfig.h"
#include <ESP32SvelteKit.h>
#include "core/profiles/IProfileObserver.h"

class AsyncWebServer;

struct VkSettings {
    String accessToken;
    String apiVersion;
    /** Numeric group id (positive) for wall.post owner_id = -group_id */
    String groupId;

    /** Destination chat (user id or 2000000000+chat_id). */
    String peerId;

    bool liveEnabled = true;
    bool alertsEnabled = false;
    bool summaryEnabled = false;
    bool wallPostEnabled = false;
};

StateUpdateResult updateVkSettings(JsonObject& root, VkSettings& settings);
void readVkSettings(VkSettings& settings, JsonObject& root);
void applyDefaultVersion(VkSettings& settings);

/**
 * Применяет секцию vk из профиля к настройкам устройства.
 *
 * Ключ доступа, peer_id и переключатели каналов — общие настройки устройства,
 * а не рецепт ректификации, поэтому секция vk из профиля намеренно не меняет
 * settings. Возвращает true: профиль принят без изменений.
 */
bool applyVkProfileSection(const JsonObject& profile, VkSettings& settings);

class VkSettingsService : public StatefulService<VkSettings>, public IProfileObserver {
public:
    static VkSettingsService* getInstance();
    static void setInstance(VkSettingsService* instance);

    void begin();

    VkSettingsService(AsyncWebServer* server, ESP32SvelteKit* esp32sveltekit);

    const char* getProfileKey() const override;
    bool onProfileApply(const JsonObject& profile) override;
    void onProfileSave(JsonObject& profile) override;

private:
    FSPersistence<VkSettings> _fsPersistence;
    ESP32SvelteKit* _esp32sveltekit = nullptr;

    static VkSettingsService* _instance;
};

#endif
