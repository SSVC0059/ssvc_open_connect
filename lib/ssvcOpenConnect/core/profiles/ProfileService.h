#ifndef ProfileService_h
#define ProfileService_h

#include "IProfileObserver.h"
#include <vector>
#include <mutex>
#include <FS.h>
#include <ArduinoJson.h>
#include <set>

struct ProfileMetadata {
    String id;
    String name;
    String createdAt;
    bool isApplied;
    /**
     * Активный профиль сохранён, но его настройки SSVC не отправлены на
     * контроллер (например, из-за режима «Только чтение»). Файл профиля и
     * настройки Open Connect обновлены, а SSVC остаётся прежним до применения.
     */
    bool pendingApply = false;
};

class ProfileService {
public:
    static ProfileService* getInstance();
    void begin(FS* fs);

    void subscribe(IProfileObserver* observer);

    // Profile management methods
    std::vector<ProfileMetadata> getProfileList() const;
    String getActiveProfileId() const;
    String createProfile(const String& displayName, const JsonObject& content = JsonObject()) const;
    bool deleteProfile(const String& profileId) const;
    String copyProfile(const String& sourceProfileId, const String& newDisplayName) const;
    bool updateProfile(const String& profileId, const String& newDisplayName) const;
    bool setActiveAndApplyProfile(const String& profileId) const; // Combined method
    bool getProfileContent(const String& profileId, String& dest) const;
    void getProfileListAsJson(String& dest) const;
    bool saveCurrentSettingsToProfile(const String& profileId,
                                      const JsonObject& rootOverrides = JsonObject()) const;
    bool updateProfileContent(const String& profileId, const JsonObject& content) const;

    /** true, если профиль помечен как не применённый к SSVC. */
    bool getProfilePendingApply(const String& profileId) const;

    /**
     * Снять признак pendingApply с активного профиля после успешного
     * применения его секции ssvcSettings (например, при загрузке).
     */
    bool markActiveProfileApplied() const;

    /**
     * Re-read active profile file and invoke IProfileObserver::onProfileApply.
     *
     * @param skipKey observer key to skip (nullptr — apply to all). Boot passes
     *        "ssvcSettings" so the controller profile is applied only after
     *        VERSION and GET_SETTINGS have completed.
     */
    bool applyActiveProfileObservers(const char* skipKey = nullptr) const;

    /** Apply the active profile only to one observer key ("ssvcSettings", ...). */
    bool applyActiveProfileObserver(const char* onlyKey) const;

private:
    ProfileService();

    bool _createOrUpdateProfile(const String& profileId, const String& displayName, const JsonObject& content) const;
    String _generateNewProfileId() const;

    static ProfileService* _instance;

    FS* _fs;
    const char* _profilesDir = "/profiles";
    const char* _metadataFilePath = "/profiles/profiles_metadata.json";
    std::vector<IProfileObserver*> _observers;
    /**
     * Операции профилей читают/пишут общие файлы и рассылают наблюдателям.
     * Вызываются из HTTP-задач, задачи загрузки и фоновых задач — без
     * сериализации они одновременно работают с одними и теми же документами.
     */
    mutable std::recursive_mutex _mutex;

    static String getCurrentTimestamp();

    bool _readMetadata(JsonDocument& doc) const;
    bool _writeMetadata(const JsonDocument& doc) const;
    bool _getProfileMetadata(const String& profileId, JsonObject& profileObj) const;
    bool _profileFileExists(const String& profileId) const;
    bool _addProfileToMetadata(const String& profileId, const String& displayName) const; // Добавлено
    bool _getProfileDocument(const String& profileId, JsonDocument& doc) const; // Добавлено
    bool _writeProfileDocument(const String& profileId, const JsonDocument& doc) const; // Добавлено

    // Private helper methods for applying and setting active
    bool _applyProfileInternal(const String& profileId, const char* skipKey = nullptr,
                               const char* onlyKey = nullptr) const;
    bool _setActiveProfileInternal(const String& profileId) const;
    bool _clearActiveProfileInternal() const;
    bool _setPendingApplyInternal(const String& profileId, bool pending) const;
};

#endif // ProfileService_h
