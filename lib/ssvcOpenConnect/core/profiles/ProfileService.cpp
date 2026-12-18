#include "ProfileService.h"
#include "commons/JsonSpiRamAllocator.h"
#include "core/ReadOnlyMode/ReadOnlyMode.h"
#include "core/SsvcSettings/SsvcSettings.h"
#include "core/SsvcUartApiSpec/SsvcUartApiSpec.h"
#include <ctime>
#include <ArduinoJson.h>
#include <set>
#include <list>
#include <cstring>
#include "esp_log.h"

static const char* TAG = "ProfileService";

// Initialize the static instance pointer
ProfileService* ProfileService::_instance = nullptr;

// Static method to get the singleton instance
ProfileService* ProfileService::getInstance() {
    if (_instance == nullptr) {
        _instance = new ProfileService();
    }
    return _instance;
}

void ProfileService::begin(FS* fs) {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    _fs = fs;
    if (!_fs->exists(_profilesDir)) {
        _fs->mkdir(_profilesDir);
    }

    bool metadataModified = false;
    JsonSpiRamAllocator jsonAlloc0;
    JsonDocument metadataDoc(&jsonAlloc0);
    bool metadataExists = _readMetadata(metadataDoc);

    if (!metadataExists || !metadataDoc.is<JsonArray>()) {
        metadataDoc.to<JsonArray>();
        metadataModified = true;
    }

    auto profiles = metadataDoc.as<JsonArray>();
    std::set<String> profileIdsInMetadata;
    std::list<int> indicesToRemove;

    for (int i = 0; i < profiles.size(); ++i) {
        auto id = profiles[i]["id"].as<String>();
        if (!_profileFileExists(id)) {
            indicesToRemove.push_front(i);
            metadataModified = true;
        } else {
            profileIdsInMetadata.insert(id);
        }
    }

    for (int index : indicesToRemove) {
        profiles.remove(index);
    }

    File profilesDir = _fs->open(_profilesDir);
    if (profilesDir) {
        File file = profilesDir.openNextFile();
        while (file) {
            String fileName = file.name();
            if (fileName.endsWith(".json") && fileName != "profiles_metadata.json") {
                String profileId = fileName.substring(0, fileName.lastIndexOf('.'));
                if (profileIdsInMetadata.find(profileId) == profileIdsInMetadata.end()) {
                    auto newProfile = profiles.add<JsonObject>();
                    newProfile["id"] = profileId;
                    newProfile["name"] = "Profile " + profileId;
                    newProfile["createdAt"] = getCurrentTimestamp();
                    newProfile["isApplied"] = false;
                    newProfile["pendingApply"] = false;
                    metadataModified = true;
                }
            }
            file = profilesDir.openNextFile();
        }
        profilesDir.close();
    }

    if (profiles.size() == 0) {
        const String defaultProfileId = "0";
        const String defaultProfileName = "Default Profile";
        if (_createOrUpdateProfile(defaultProfileId, defaultProfileName, JsonObject())) {
            // After creating the default profile, we need to re-read the metadata
            // and set the new profile as active.
            _readMetadata(metadataDoc); // Re-read into the main doc
            auto tempProfiles = metadataDoc.as<JsonArray>();
            for(JsonObject p : tempProfiles) {
                if (p["id"] == defaultProfileId) {
                    p["isApplied"] = true;
                    metadataModified = true; // Mark for writing at the end
                    break;
                }
            }
        }
    } else if (getActiveProfileId().isEmpty()) {
        profiles[0].as<JsonObject>()["isApplied"] = true;
        metadataModified = true;
    }

    if (metadataModified) {
        if (!_writeMetadata(metadataDoc)) {
            ESP_LOGE(TAG, "ERROR: Failed to update profiles metadata file!");
        }
    }
}

ProfileService::ProfileService() = default;

void ProfileService::subscribe(IProfileObserver* observer) {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    if (observer) {
        _observers.push_back(observer);
    }
}

String ProfileService::getCurrentTimestamp() {
    time_t now;
    time(&now);
    char buf[sizeof "2011-10-08T07:07:09Z"];
    strftime(buf, sizeof buf, "%Y-%m-%dT%H:%M:%SZ", gmtime(&now));
    return {buf};
}

// Helper methods for metadata management
bool ProfileService::_readMetadata(JsonDocument& doc) const {
    ESP_LOGD(TAG, "_readMetadata: Entry. Path=%s", _metadataFilePath); // Логирование входа
    File metadataFile = _fs->open(_metadataFilePath, "r");
    if (!metadataFile) {
        ESP_LOGE(TAG, "_readMetadata: Failed to open metadata file for reading: %s", _metadataFilePath); // Логирование ошибки
        return false;
    }
    ESP_LOGD(TAG, "_readMetadata: Metadata file opened: %s", _metadataFilePath); // Логирование открытия файла

    const DeserializationError error = deserializeJson(doc, metadataFile);
    metadataFile.close();
    if (error) {
        ESP_LOGE(TAG, "_readMetadata: Failed to deserialize metadata file %s: %s", _metadataFilePath, error.c_str()); // Логирование ошибки
        return false;
    }
    ESP_LOGD(TAG, "_readMetadata: Metadata deserialized successfully."); // Логирование десериализации
    return true;
}

bool ProfileService::_writeMetadata(const JsonDocument& doc) const {
    ESP_LOGD(TAG, "_writeMetadata: Entry. Path=%s", _metadataFilePath); // Логирование входа
    File metadataFile = _fs->open(_metadataFilePath, "w");
    if (!metadataFile) {
        ESP_LOGE(TAG, "_writeMetadata: Failed to open metadata file for writing: %s", _metadataFilePath); // Логирование ошибки
        return false;
    }
    ESP_LOGD(TAG, "_writeMetadata: Metadata file opened for writing: %s", _metadataFilePath); // Логирование открытия файла

    if (serializeJson(doc, metadataFile) == 0) {
        ESP_LOGE(TAG, "_writeMetadata: Failed to write metadata to file: %s", _metadataFilePath); // Логирование ошибки
        metadataFile.close();
        return false;
    }
    metadataFile.close();
    ESP_LOGD(TAG, "_writeMetadata: Metadata written successfully."); // Логирование записи
    return true;
}

bool ProfileService::_getProfileMetadata(const String& profileId, JsonObject& profileObj) const {
    JsonSpiRamAllocator jsonAlloc1;
    JsonDocument doc(&jsonAlloc1);
    if (!_readMetadata(doc)) {
        return false;
    }
    const JsonArray profiles = doc.as<JsonArray>();
    for (JsonObject profile : profiles) {
        if (profile["id"].as<String>() == profileId) {
            profileObj = profile;
            return true;
        }
    }
    return false;
}

bool ProfileService::_profileFileExists(const String& profileId) const {
    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    ESP_LOGD(TAG, "_profileFileExists: Checking path=%s", filePath.c_str()); // Логирование проверки пути
    const bool exists = _fs->exists(filePath);
    ESP_LOGD(TAG, "_profileFileExists: File %s exists: %s", filePath.c_str(), exists ? "true" : "false"); // Логирование результата
    return exists;
}

String ProfileService::_generateNewProfileId() const {
    ESP_LOGD(TAG, "_generateNewProfileId: Entry"); // Логирование входа
    JsonSpiRamAllocator jsonAlloc2;
    JsonDocument metadataDoc(&jsonAlloc2);
    if (!_readMetadata(metadataDoc)) {
        ESP_LOGW(TAG, "_generateNewProfileId: Failed to read metadata, initializing new array."); // Логирование предупреждения
        metadataDoc.to<JsonArray>();
    }
    const auto profiles = metadataDoc.as<JsonArray>();

    int maxNumericId = -1;
    for (JsonObject profile : profiles) {
        auto idStr = profile["id"].as<String>();
        ESP_LOGD(TAG, "_generateNewProfileId: Processing profile ID: %s", idStr.c_str()); // Логирование каждого ID

        bool isNumeric = true;
        for (char c : idStr) {
            if (!isdigit(c)) {
                isNumeric = false;
                break;
            }
        }

        if (isNumeric) {
            int currentId = idStr.toInt();
            if (currentId > maxNumericId) {
                maxNumericId = currentId;
            }
        } else if (idStr.startsWith("profile")) {
            String numericPart = idStr.substring(7);
            bool isProfileNumeric = true;
            for (char c : numericPart) {
                if (!isdigit(c)) {
                    isProfileNumeric = false;
                    break;
                }
            }
            if (isProfileNumeric) {
                int currentId = numericPart.toInt();
                if (currentId > maxNumericId) {
                    maxNumericId = currentId;
                }
            }
        }
    }

    String newId = String(maxNumericId + 1);
    ESP_LOGD(TAG, "_generateNewProfileId: Generated new ID: %s", newId.c_str()); // Логирование сгенерированного ID
    return newId;
}

// Profile management methods
std::vector<ProfileMetadata> ProfileService::getProfileList() const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    std::vector<ProfileMetadata> profiles;
    JsonSpiRamAllocator jsonAlloc3;
    JsonDocument doc(&jsonAlloc3);
    if (!_readMetadata(doc)) {
        return profiles;
    }

    const JsonArray metadataProfiles = doc.as<JsonArray>();
    for (JsonObject profile : metadataProfiles) {
        ProfileMetadata meta;
        meta.id = profile["id"].as<String>();
        meta.name = profile["name"].as<String>();
        meta.createdAt = profile["createdAt"].as<String>();
        meta.isApplied = profile["isApplied"].as<bool>();
        meta.pendingApply = profile["pendingApply"].as<bool>();
        profiles.push_back(meta);
    }
    return profiles;
}

String ProfileService::getActiveProfileId() const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    JsonSpiRamAllocator jsonAlloc4;
    JsonDocument doc(&jsonAlloc4);
    if (!_readMetadata(doc)) {
        return "";
    }
    const JsonArray profiles = doc.as<JsonArray>();
    for (JsonObject profile : profiles) {
        if (profile["isApplied"].as<bool>()) {
            return profile["id"].as<String>();
        }
    }
    return "";
}

bool ProfileService::_applyProfileInternal(const String& profileId, const char* skipKey,
                                           const char* onlyKey) const {
    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    File profileFile = _fs->open(filePath, "r");
    if (!profileFile) {
        ESP_LOGE(TAG, "Profile file not found: %s", filePath.c_str());
        return false;
    }

    JsonSpiRamAllocator jsonAlloc5;
    JsonDocument doc(&jsonAlloc5);
    const DeserializationError error = deserializeJson(doc, profileFile);
    profileFile.close();
    if (error) {
        ESP_LOGE(TAG, "Failed to deserialize profile %s: %s", profileId.c_str(), error.c_str());
        return false;
    }

    const auto root = doc.as<JsonObject>();

    bool allApplied = true;
    for (auto* observer : _observers) {
        const char* key = observer->getProfileKey();
        if (skipKey != nullptr && strcmp(key, skipKey) == 0) {
            continue;
        }
        if (onlyKey != nullptr && strcmp(key, onlyKey) != 0) {
            continue;
        }
        if (root[key].is<JsonObject>()) {
            if (!observer->onProfileApply(root[key].as<JsonObject>())) {
                ESP_LOGW(TAG, "Observer '%s' не применил секцию профиля %s",
                         key, profileId.c_str());
                allApplied = false;
            }
        }
    }
    return allApplied;
}

String ProfileService::createProfile(const String& displayName, const JsonObject& content) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    String newProfileId = _generateNewProfileId();
    if (_createOrUpdateProfile(newProfileId, displayName, content)) {
        return newProfileId;
    }
    return "";
}

bool ProfileService::_createOrUpdateProfile(const String& profileId, const String& displayName, const JsonObject& content) const {
    JsonSpiRamAllocator jsonAlloc6;
    JsonDocument profileDoc(&jsonAlloc6);
    JsonObject profileRoot;

    if (!content.isNull()) {
        profileRoot = profileDoc.to<JsonObject>();
        for (JsonPair kv : content) {
            profileRoot[kv.key()] = kv.value();
        }
    } else {
        profileRoot = profileDoc.to<JsonObject>();
    }

    profileRoot["id"] = profileId;
    profileRoot["name"] = displayName;
    profileRoot["createdAt"] = getCurrentTimestamp();

    for (auto* observer : _observers) {
        const char* key = observer->getProfileKey();
        if (!profileRoot[key].is<JsonObject>()) {
            auto nestedObj = profileRoot[key].to<JsonObject>();
            observer->onProfileSave(nestedObj);
        }
    }

    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    File profileFile = _fs->open(filePath, "w");
    if (!profileFile) {
        ESP_LOGE(TAG, "Failed to open profile file for writing: %s", filePath.c_str());
        return false;
    }
    if (serializeJson(profileDoc, profileFile) == 0) {
        ESP_LOGE(TAG, "Failed to write profile data to file: %s", filePath.c_str());
        profileFile.close();
        return false;
    }
    profileFile.close();

    // 2. Update metadata
    JsonSpiRamAllocator jsonAlloc7;
    JsonDocument metadataDoc(&jsonAlloc7);
    if (!_readMetadata(metadataDoc)) {
        metadataDoc.to<JsonArray>();
    }

    auto profiles = metadataDoc.as<JsonArray>();
    bool profileExistsInMetadata = false;
    for (JsonObject profile : profiles) {
        if (profile["id"].as<String>() == profileId) {
            profile["name"] = displayName;
            // Актуализация из текущих настроек контроллера (saveCurrentSettingsToProfile)
            // и пересоздание профиля дают файл, совпадающий с контроллером, поэтому
            // признак «не применён к SSVC» для активного профиля снимаем.
            if (profile["isApplied"].as<bool>()) {
                profile["pendingApply"] = false;
            }
            profileExistsInMetadata = true;
            break;
        }
    }

    if (!profileExistsInMetadata) {
        auto newProfile = profiles.add<JsonObject>();
        newProfile["id"] = profileId;
        newProfile["name"] = displayName;
        newProfile["createdAt"] = getCurrentTimestamp();
        newProfile["isApplied"] = false; // New profiles are not active by default
        newProfile["pendingApply"] = false;
    }

    return _writeMetadata(metadataDoc);
}

bool ProfileService::deleteProfile(const String& profileId) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    // 1. Delete the actual profile data file
    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    if (_fs->exists(filePath)) {
        if (!_fs->remove(filePath)) {
            ESP_LOGE(TAG, "Failed to delete profile file: %s", filePath.c_str());
            return false;
        }
    } else {
        ESP_LOGW(TAG, "Profile file not found for deletion: %s", filePath.c_str());
    }

    // 2. Remove from metadata
    JsonSpiRamAllocator jsonAlloc8;
    JsonDocument metadataDoc(&jsonAlloc8);
    if (!_readMetadata(metadataDoc)) {
        return false;
    }

    const JsonArray profiles = metadataDoc.as<JsonArray>();
    for (int i = 0; i < profiles.size(); ++i) {
        if (profiles[i]["id"].as<String>() == profileId) {
            profiles.remove(i);
            return _writeMetadata(metadataDoc);
        }
    }
    ESP_LOGW(TAG, "Profile ID '%s' not found in metadata for deletion.", profileId.c_str());
    return false;
}

// Новая вспомогательная функция для обновления метаданных после создания нового профиля
bool ProfileService::_addProfileToMetadata(const String& profileId, const String& displayName) const {
    JsonSpiRamAllocator jsonAlloc9;
    JsonDocument metadataDoc(&jsonAlloc9);
    if (!_readMetadata(metadataDoc)) {
        ESP_LOGW(TAG, "_addProfileToMetadata: Failed to read metadata, initializing new array.");
        metadataDoc.to<JsonArray>();
    }

    auto profiles = metadataDoc.as<JsonArray>();
    auto newProfile = profiles.add<JsonObject>();
    newProfile["id"] = profileId;
    newProfile["name"] = displayName;
    newProfile["createdAt"] = getCurrentTimestamp();
    newProfile["isApplied"] = false;
    newProfile["pendingApply"] = false;
    ESP_LOGI(TAG, "_addProfileToMetadata: New profile metadata added to array.");

    return _writeMetadata(metadataDoc);
}

String ProfileService::copyProfile(const String& sourceProfileId, const String& newDisplayName) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    ESP_LOGI(TAG, "copyProfile: Entry. sourceProfileId=%s, newDisplayName=%s", sourceProfileId.c_str(), newDisplayName.c_str());

    if (!_profileFileExists(sourceProfileId)) {
        ESP_LOGW(TAG, "copyProfile: Source profile '%s' does not exist.", sourceProfileId.c_str());
        return "";
    }

    String newProfileId = _generateNewProfileId();
    ESP_LOGI(TAG, "copyProfile: Generated newProfileId=%s", newProfileId.c_str());

    String sourceProfileContent;
    if (!getProfileContent(sourceProfileId, sourceProfileContent)) {
        ESP_LOGE(TAG, "copyProfile: Failed to get content of source profile %s.", sourceProfileId.c_str());
        return "";
    }
    ESP_LOGI(TAG, "copyProfile: Source profile content retrieved successfully.");

    JsonSpiRamAllocator jsonAlloc10;
    JsonDocument profileDoc(&jsonAlloc10);
    const DeserializationError error = deserializeJson(profileDoc, sourceProfileContent);
    if (error) {
        ESP_LOGE(TAG, "copyProfile: Failed to deserialize source profile content for copying: %s", error.c_str());
        return "";
    }
    ESP_LOGI(TAG, "copyProfile: Source profile content deserialized successfully.");

    profileDoc["id"] = newProfileId;
    profileDoc["name"] = newDisplayName;
    profileDoc["createdAt"] = getCurrentTimestamp();
    ESP_LOGI(TAG, "copyProfile: Updated id, name and createdAt in profileDoc.");

    const String destPath = String(_profilesDir) + "/" + newProfileId + ".json";
    File destFile = _fs->open(destPath, "w");
    if (!destFile) {
        ESP_LOGE(TAG, "copyProfile: Failed to create destination profile for copying: %s", destPath.c_str());
        return "";
    }
    ESP_LOGI(TAG, "copyProfile: Destination file opened for writing: %s", destPath.c_str());

    if (serializeJson(profileDoc, destFile) == 0) {
        ESP_LOGE(TAG, "copyProfile: Failed to write copied profile data to file: %s", destPath.c_str());
        destFile.close();
        _fs->remove(destPath);
        return "";
    }
    destFile.close();
    ESP_LOGI(TAG, "copyProfile: Profile data written to destination file successfully.");

    if (_addProfileToMetadata(newProfileId, newDisplayName)) {
        ESP_LOGI(TAG, "copyProfile: Metadata updated successfully. Returning newProfileId=%s", newProfileId.c_str());
        return newProfileId;
    }

    ESP_LOGE(TAG, "copyProfile: Failed to update metadata. Returning empty string.");
    return "";
}

bool ProfileService::updateProfile(const String& profileId, const String& newDisplayName) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    JsonSpiRamAllocator jsonAlloc11;
    JsonDocument metadataDoc(&jsonAlloc11);
    if (!_readMetadata(metadataDoc)) {
        return false;
    }

    auto profiles = metadataDoc.as<JsonArray>();
    bool found = false;
    for (JsonObject profile : profiles) {
        if (profile["id"].as<String>() == profileId) {
            profile["name"] = newDisplayName;
            found = true;
            break;
        }
    }

    if (!found) {
        ESP_LOGW(TAG, "Profile ID '%s' not found in metadata for update.", profileId.c_str());
        return false;
    }

    if (!_writeMetadata(metadataDoc)) {
        return false;
    }

    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    if (_fs->exists(filePath)) {
        File profileFileRead = _fs->open(filePath, "r");
        if (!profileFileRead) {
            ESP_LOGE(TAG, "Failed to open profile data file for reading during name update: %s", filePath.c_str());
            return false;
        }

        JsonSpiRamAllocator jsonAlloc12;
        JsonDocument profileDoc(&jsonAlloc12);
        DeserializationError error = deserializeJson(profileDoc, profileFileRead);
        profileFileRead.close();

        if (error == DeserializationError::Ok) {
            profileDoc["name"] = newDisplayName;

            File profileFileWrite = _fs->open(filePath, "w");
            if (!profileFileWrite) {
                ESP_LOGE(TAG, "Failed to open profile data file for writing during name update: %s", filePath.c_str());
                return false;
            }
            if (serializeJson(profileDoc, profileFileWrite) == 0) {
                ESP_LOGE(TAG, "Failed to update name in profile data file: %s", filePath.c_str());
            }
            profileFileWrite.close();
        } else {
            ESP_LOGE(TAG, "Failed to deserialize profile %s for name update: %s", profileId.c_str(), error.c_str());
        }
    }
    return true;
}

bool ProfileService::_clearActiveProfileInternal() const {
    JsonSpiRamAllocator jsonAllocClear;
    JsonDocument metadataDoc(&jsonAllocClear);
    if (!_readMetadata(metadataDoc)) {
        return false;
    }
    auto profiles = metadataDoc.as<JsonArray>();
    for (JsonObject profile : profiles) {
        profile["isApplied"] = false;
        profile["pendingApply"] = false;
    }
    return _writeMetadata(metadataDoc);
}

bool ProfileService::_setActiveProfileInternal(const String& profileId) const {
    JsonSpiRamAllocator jsonAlloc13;
    JsonDocument metadataDoc(&jsonAlloc13);
    if (!_readMetadata(metadataDoc)) {
        return false;
    }

    auto profiles = metadataDoc.as<JsonArray>();
    bool profileFound = false;
    for (JsonObject profile : profiles) {
        if (profile["id"].as<String>() == profileId) {
            profile["isApplied"] = true;
            profile["pendingApply"] = false;
            profileFound = true;
        } else {
            profile["isApplied"] = false;
            profile["pendingApply"] = false;
        }
    }

    if (!profileFound) {
        ESP_LOGW(TAG, "Profile ID '%s' not found in metadata to set as active.", profileId.c_str());
        return false;
    }

    return _writeMetadata(metadataDoc);
}

bool ProfileService::_setPendingApplyInternal(const String& profileId, const bool pending) const {
    JsonSpiRamAllocator jsonAllocPending;
    JsonDocument metadataDoc(&jsonAllocPending);
    if (!_readMetadata(metadataDoc)) {
        return false;
    }

    auto profiles = metadataDoc.as<JsonArray>();
    bool profileFound = false;
    for (JsonObject profile : profiles) {
        if (profile["id"].as<String>() == profileId) {
            profile["pendingApply"] = pending;
            profileFound = true;
            break;
        }
    }

    if (!profileFound) {
        return false;
    }
    return _writeMetadata(metadataDoc);
}

bool ProfileService::getProfilePendingApply(const String& profileId) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    JsonSpiRamAllocator jsonAllocPendingRead;
    JsonDocument metadataDoc(&jsonAllocPendingRead);
    if (!_readMetadata(metadataDoc)) {
        return false;
    }
    const JsonArray profiles = metadataDoc.as<JsonArray>();
    for (JsonObject profile : profiles) {
        if (profile["id"].as<String>() == profileId) {
            return profile["pendingApply"].as<bool>();
        }
    }
    return false;
}

bool ProfileService::markActiveProfileApplied() const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    const String activeId = getActiveProfileId();
    if (activeId.isEmpty()) {
        return false;
    }
    return _setPendingApplyInternal(activeId, false);
}

bool ProfileService::setActiveAndApplyProfile(const String& profileId) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    if (ReadOnlyMode::isEnabled()) {
        ESP_LOGW(TAG, "setActiveAndApplyProfile: включён режим только чтения — профиль не применён");
        return false;
    }
    ESP_LOGI(TAG, "setActiveAndApplyProfile: Attempting to set profile %s as active and apply it.", profileId.c_str());

    const String previousActiveId = getActiveProfileId();
    const bool previousPending = !previousActiveId.isEmpty() && getProfilePendingApply(previousActiveId);

    // 1. Set the profile as active in metadata
    if (!_setActiveProfileInternal(profileId)) {
        ESP_LOGE(TAG, "setActiveAndApplyProfile: Failed to set profile %s as active.", profileId.c_str());
        return false;
    }
    ESP_LOGI(TAG, "setActiveAndApplyProfile: Profile %s successfully marked as active.", profileId.c_str());

    // 2. Apply the profile settings. Наблюдатель может отказать (например,
    // read-only включился между проверкой и отправкой): тогда активным
    // остаётся прежний профиль, а не «наполовину применённый» новый.
    if (!_applyProfileInternal(profileId)) {
        ESP_LOGE(TAG, "setActiveAndApplyProfile: Failed to apply profile %s — возвращаю прежний активный профиль.", profileId.c_str());
        if (!previousActiveId.isEmpty()) {
            _setActiveProfileInternal(previousActiveId);
            _setPendingApplyInternal(previousActiveId, previousPending);
        } else {
            _clearActiveProfileInternal();
        }
        return false;
    }
    _setPendingApplyInternal(profileId, false);
    ESP_LOGI(TAG, "setActiveAndApplyProfile: Profile %s successfully applied.", profileId.c_str());

    return true;
}

bool ProfileService::applyActiveProfileObservers(const char* skipKey) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    const String id = getActiveProfileId();
    if (id.isEmpty()) {
        ESP_LOGW(TAG, "applyActiveProfileObservers: no active profile");
        return false;
    }
    return _applyProfileInternal(id, skipKey);
}

bool ProfileService::applyActiveProfileObserver(const char* onlyKey) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    if (onlyKey == nullptr) {
        return false;
    }
    const String id = getActiveProfileId();
    if (id.isEmpty()) {
        ESP_LOGW(TAG, "applyActiveProfileObserver: no active profile");
        return false;
    }
    return _applyProfileInternal(id, nullptr, onlyKey);
}

bool ProfileService::getProfileContent(const String& profileId, String& dest) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    File profileFile = _fs->open(filePath, "r");
    if (!profileFile) {
        ESP_LOGW(TAG, "Profile file not found for content retrieval: %s", filePath.c_str());
        return false;
    }

    JsonSpiRamAllocator jsonAlloc14;
    JsonDocument doc(&jsonAlloc14);
    const DeserializationError error = deserializeJson(doc, profileFile);
    profileFile.close();
    if (error) {
        ESP_LOGE(TAG, "Failed to deserialize profile %s for content retrieval: %s", profileId.c_str(), error.c_str());
        return false;
    }

    serializeJson(doc, dest);
    return true;
}

void ProfileService::getProfileListAsJson(String& dest) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    const auto profileList = getProfileList();

    JsonSpiRamAllocator jsonAlloc15;
    JsonDocument doc(&jsonAlloc15);
    const auto array = doc.to<JsonArray>();

    for (const auto& meta : profileList) {
        auto profileObj = array.add<JsonObject>();
        profileObj["id"] = meta.id;
        profileObj["name"] = meta.name;
        profileObj["createdAt"] = meta.createdAt;
        profileObj["isApplied"] = meta.isApplied;
        profileObj["pendingApply"] = meta.pendingApply;
    }

    serializeJson(doc, dest);
}

bool ProfileService::saveCurrentSettingsToProfile(
    const String& profileId, const JsonObject& rootOverrides) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    // 1. Убедимся, что профиль существует
    if (!_profileFileExists(profileId)) {
        ESP_LOGE(TAG, "Cannot save settings. Profile ID '%s' not found.", profileId.c_str());
        return false;
    }

    // 2. Получим текущее имя профиля из метаданных
    JsonSpiRamAllocator jsonAlloc16;
    JsonDocument metadataDoc(&jsonAlloc16);
    if (!_readMetadata(metadataDoc)) {
        ESP_LOGE(TAG, "Failed to read metadata to get profile name for update.");
        return false;
    }

    String currentName;
    bool found = false;
    const JsonArray profiles = metadataDoc.as<JsonArray>();
    for (JsonObject profile : profiles) {
        if (profile["id"].as<String>() == profileId) {
            currentName = profile["name"].as<String>();
            found = true;
            break;
        }
    }

    if (!found) {
        // Неконсистентное состояние: файл есть, а в метаданных его нет.
        // Этого не должно происходить, но лучше обработать.
        ESP_LOGW(TAG, "Profile file '%s.json' exists but is not in metadata. Cannot update.", profileId.c_str());
        return false;
    }

    // 3. Читаем текущий файл профиля: рецепт (содержимое не-SSVC секций)
    // должен сохраниться, а секции наблюдателей будут обновлены ниже.
    JsonSpiRamAllocator jsonAllocRoot;
    JsonDocument profileDoc(&jsonAllocRoot);
    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    File profileFile = _fs->open(filePath, "r");
    if (!profileFile) {
        ESP_LOGE(TAG, "Cannot read profile file '%s.json' for save", profileId.c_str());
        return false;
    }
    const DeserializationError deserError = deserializeJson(profileDoc, profileFile);
    profileFile.close();
    if (deserError) {
        ESP_LOGE(TAG, "Failed to deserialize profile '%s.json': %s", profileId.c_str(), deserError.c_str());
        return false;
    }

    JsonObject root = profileDoc.as<JsonObject>();
    for (const auto& observer : _observers) {
        root.remove(observer->getProfileKey());
    }
    const bool hasStabilizationOverride =
        !rootOverrides.isNull() &&
        (rootOverrides["stabilizationSec"].is<int>() ||
         rootOverrides["stabilizationSec"].is<float>());
    if (!rootOverrides.isNull()) {
        for (JsonPair kv : rootOverrides) {
            root[kv.key()] = kv.value();
        }
    }
    // Без явного override синхронизируем корневые секунды стабилизации с
    // текущим start_delay контроллера: иначе после «Актуализировать» или
    // сохранения настроек SSVC в профиле осталось бы старое значение из
    // прошлого сохранения, и модель снова взяла бы его вместо нового.
    if (!hasStabilizationOverride) {
        const unsigned int currentStartDelay = SsvcSettings::init().getStartDelay();
        if (SsvcUartApiSpec::isValidStartDelay(static_cast<int>(currentStartDelay))) {
            root["stabilizationSec"] = currentStartDelay;
            root["stabilizationMin"] =
                static_cast<float>(currentStartDelay) / 60.0f;
        }
    }

    ESP_LOGI(TAG, "Saving current settings to profile ID '%s' (Name: %s)", profileId.c_str(), currentName.c_str());
    return _createOrUpdateProfile(profileId, currentName, root);
}

bool ProfileService::updateProfileContent(const String& profileId, const JsonObject& content) const {
    const std::lock_guard<std::recursive_mutex> lock(_mutex);
    const String filePath = String(_profilesDir) + "/" + profileId + ".json";
    if (!_fs->exists(filePath)) {
        ESP_LOGE(TAG, "Profile file not found for content update: %s", filePath.c_str());
        return false;
    }

    JsonSpiRamAllocator jsonAlloc17;
    JsonDocument doc(&jsonAlloc17);
    File profileFileRead = _fs->open(filePath, "r");
    if (!profileFileRead) {
        ESP_LOGE(TAG, "Failed to open profile data file for reading during content update: %s", filePath.c_str());
        return false;
    }

    const DeserializationError error = deserializeJson(doc, profileFileRead);
    profileFileRead.close();
    if (error) {
        ESP_LOGE(TAG, "Failed to deserialize profile %s for content update: %s", profileId.c_str(), error.c_str());
        return false;
    }

    // Создаем временный документ с исходным содержимым для проверки изменений.
    JsonSpiRamAllocator jsonAlloc18;
    JsonDocument originalDoc(&jsonAlloc18);
    originalDoc.set(doc);

    // Применяем изменения из объекта 'content'.
    auto root = doc.as<JsonObject>();
    for (JsonPair kv : content) {
        if (kv.value().isNull()) {
            root.remove(kv.key());
        } else {
            root[kv.key()] = kv.value();
        }
    }

    // Если изменений нет, не записываем в файл.
    if (originalDoc.as<JsonObject>() == root) {
        ESP_LOGI(TAG, "Profile content has not changed for profile %s. Skipping write.", profileId.c_str());
        return true;
    }

    // Записываем обновленное содержимое обратно в файл.
    File profileFileWrite = _fs->open(filePath, "w");
    if (!profileFileWrite) {
        ESP_LOGE(TAG, "Failed to open profile data file for writing during content update: %s", filePath.c_str());
        return false;
    }

    if (serializeJson(doc, profileFileWrite) == 0) {
        ESP_LOGE(TAG, "Failed to update content in profile data file: %s", filePath.c_str());
        profileFileWrite.close();
        return false;
    }
    profileFileWrite.close();

    // Если профиль активен, применяем его заново. В режиме «Только чтение»
    // запрещены только SET в SSVC: файл профиля и остальные секции (в том
    // числе настройки мессенджеров, порогов и реле) сохраняются, а секция
    // ssvcSettings пропускается и профиль помечается как не применённый.
    if (getActiveProfileId() == profileId) {
        const bool skipSsvc = ReadOnlyMode::isEnabled();
        ESP_LOGI(TAG, "Profile %s is active. %s", profileId.c_str(),
                 skipSsvc ? "Re-applying non-SSVC settings (read-only)" : "Re-applying settings.");
        if (!_applyProfileInternal(profileId, skipSsvc ? "ssvcSettings" : nullptr)) {
            // Режим чтения мог включиться между проверкой и отправкой SET:
            // файл профиля уже записан, а секция SSVC не применена. Не теряем
            // сохранение — помечаем профиль как ожидающий применения.
            if (!skipSsvc && ReadOnlyMode::isEnabled()) {
                _setPendingApplyInternal(profileId, true);
                ESP_LOGI(TAG,
                         "Profile %s saved while read-only turned on: SSVC settings pending apply",
                         profileId.c_str());
                return true;
            }
            return false;
        }
        if (skipSsvc) {
            _setPendingApplyInternal(profileId, true);
            ESP_LOGI(TAG, "Profile %s saved in read-only mode: SSVC settings pending apply", profileId.c_str());
        } else {
            _setPendingApplyInternal(profileId, false);
        }
    }

    return true;
}
