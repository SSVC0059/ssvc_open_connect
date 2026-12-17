#include "VkSettingsService.h"
#include <HttpEndpoint.h>

VkSettingsService* VkSettingsService::_instance = nullptr;

void applyDefaultVersion(VkSettings& s) {
    if (s.apiVersion.isEmpty()) {
        s.apiVersion = "5.199";
    }
}

StateUpdateResult updateVkSettings(JsonObject& root, VkSettings& settings) {
    bool changed = false;
    auto assignStr = [&](const char* key, String& field) {
        if (!root[key].is<const char*>() && !root[key].is<String>()) {
            return;
        }
        const String v = root[key].as<String>();
        if (field != v) {
            field = v;
            changed = true;
        }
    };

    assignStr("access_token", settings.accessToken);
    assignStr("api_version", settings.apiVersion);
    assignStr("group_id", settings.groupId);
    assignStr("peer_id", settings.peerId);
    if (settings.peerId.isEmpty()) {
        const char* legacyKeys[] = {"live_peer_id", "alerts_peer_id", "summary_peer_id"};
        for (const char* key : legacyKeys) {
            if (!root[key].is<const char*>() && !root[key].is<String>()) {
                continue;
            }
            const String v = root[key].as<String>();
            if (!v.isEmpty()) {
                settings.peerId = v;
                changed = true;
                break;
            }
        }
    }

    if (root["live_enabled"].is<bool>()) {
        const bool v = root["live_enabled"].as<bool>();
        if (settings.liveEnabled != v) {
            settings.liveEnabled = v;
            changed = true;
        }
    }
    if (root["alerts_enabled"].is<bool>()) {
        const bool v = root["alerts_enabled"].as<bool>();
        if (settings.alertsEnabled != v) {
            settings.alertsEnabled = v;
            changed = true;
        }
    }
    if (root["summary_enabled"].is<bool>()) {
        const bool v = root["summary_enabled"].as<bool>();
        if (settings.summaryEnabled != v) {
            settings.summaryEnabled = v;
            changed = true;
        }
    }
    if (root["wall_post_enabled"].is<bool>()) {
        const bool v = root["wall_post_enabled"].as<bool>();
        if (settings.wallPostEnabled != v) {
            settings.wallPostEnabled = v;
            changed = true;
        }
    }

    applyDefaultVersion(settings);
    return changed ? StateUpdateResult::CHANGED : StateUpdateResult::UNCHANGED;
}

void readVkSettings(VkSettings& settings, JsonObject& root) {
    root["access_token"] = settings.accessToken;
    root["api_version"] = settings.apiVersion.isEmpty() ? "5.199" : settings.apiVersion;
    root["group_id"] = settings.groupId;
    root["peer_id"] = settings.peerId;
    root["live_enabled"] = settings.liveEnabled;
    root["alerts_enabled"] = settings.alertsEnabled;
    root["summary_enabled"] = settings.summaryEnabled;
    root["wall_post_enabled"] = settings.wallPostEnabled;
}

VkSettingsService* VkSettingsService::getInstance() {
    return _instance;
}

void VkSettingsService::setInstance(VkSettingsService* instance) {
    _instance = instance;
}

VkSettingsService::VkSettingsService(AsyncWebServer* server, ESP32SvelteKit* esp32sveltekit) :
    StatefulService<VkSettings>(),
    _fsPersistence(
        readVkSettings,
        [](JsonObject& root, VkSettings& s, const String&) { return updateVkSettings(root, s); },
        this,
        esp32sveltekit->getFS(),
        "/config/vk.json"),
    _esp32sveltekit(esp32sveltekit)
{
    auto* httpEndpoint = new HttpEndpoint<VkSettings>(
        readVkSettings,
        [](JsonObject& root, VkSettings& s, const String&) { return updateVkSettings(root, s); },
        this,
        server,
        "/api/vk/config",
        esp32sveltekit->getSecurityManager()
    );
    httpEndpoint->begin();
}

void VkSettingsService::begin() {
    _fsPersistence.readFromFS();
    update([&](VkSettings& s) {
        if (s.apiVersion.isEmpty()) {
            s.apiVersion = "5.199";
            return StateUpdateResult::CHANGED;
        }
        return StateUpdateResult::UNCHANGED;
    }, "begin");
}

const char* VkSettingsService::getProfileKey() const {
    return "vk";
}

bool applyVkProfileSection(const JsonObject& profile, VkSettings& settings) {
    // Профиль мог быть создан до настройки VK или содержать устаревшие значения:
    // его секция vk при применении не должна затирать /config/vk.json.
    (void)profile;
    (void)settings;
    ESP_LOGD("VkSettings", "Profile apply: VK settings are kept as-is");
    return true;
}

bool VkSettingsService::onProfileApply(const JsonObject& profile) {
    // Ключ доступа, peer_id и переключатели каналов VK — это настройки устройства,
    // а не рецепт ректификации. Профиль мог быть создан до настройки VK или
    // содержать устаревшие значения; если применить его секцию при загрузке,
    // она затрёт /config/vk.json, и после перезагрузки настройки VK
    // «сбросятся» к прежним. Поэтому при применении профиля секцию vk
    // намеренно не трогаем.
    //
    // В файл профиля значения по-прежнему попадают (onProfileSave) — это нужно
    // для резервной копии, но применять их обратно нельзя.
    bool applied = false;
    read([&](VkSettings& settings) { applied = applyVkProfileSection(profile, settings); });
    return applied;
}

void VkSettingsService::onProfileSave(JsonObject& profile) {
    read([&](VkSettings& settings) {
        applyDefaultVersion(settings);
        profile["access_token"] = settings.accessToken;
        profile["api_version"] = settings.apiVersion.isEmpty() ? "5.199" : settings.apiVersion;
        profile["group_id"] = settings.groupId;
        profile["peer_id"] = settings.peerId;
        profile["live_enabled"] = settings.liveEnabled;
        profile["alerts_enabled"] = settings.alertsEnabled;
        profile["summary_enabled"] = settings.summaryEnabled;
        profile["wall_post_enabled"] = settings.wallPostEnabled;
    });
}
