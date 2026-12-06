#ifndef TELEGRAM_BOT_CLIENT_H
#define TELEGRAM_BOT_CLIENT_H

#include <functional>
#include <unordered_map>
#include <iomanip>
#include <atomic>
#include <map>
#include <string>
#include <vector>

#include <WiFi.h>
#include <FastBot2.h>

#include "core/StatefulServices/TelegramSettingsService/TelegramSettingsService.h"
#include <components/subsystem/ThermalSubsystem.h>
#include "commons/commons.h"

class AlarmThresholdService;

#define FB_USE_LOG Serial
#define MESSAGE_LIMIT_BY_UPDATE 3

/**
 * Клиент Telegram Bot API.
 *
 * Вся работа с сетью (проверка API, приветствие, телеметрия) идёт в одном
 * фоновом воркере. FastBot2/WiFiClientSecure не потокобезопасны, поэтому
 * обращение к _bot из разных задач недопустимо: раньше boot-задача и задача
 * телеметрии могли одновременно использовать один TLS-клиент.
 *
 * Воркер не завершается при неудачной проверке API: он ждёт с нарастающей
 * задержкой и повторяет попытку, пока подсистема включена. Временная
 * недоступность api.telegram.org больше не выключает Telegram в NVS.
 */
class TelegramBotClient {
public:
    static TelegramBotClient& bot();

    ~TelegramBotClient();

    using BootDoneFn = void (*)(bool ok, void* ctx);

    bool init(TelegramSettingsService* settingsService);
    bool startBoot(TelegramSettingsService* settingsService, BootDoneFn onDone = nullptr,
                   void* onDoneCtx = nullptr);
    /// true, пока подсистема включена, но бот ещё не готов к работе.
    bool isBootInProgress() const { return _runRequested && !_apiReady; }
    /// true, пока воркер должен работать. После shutoff() становится false
    /// раньше, чем воркер успевает сбросить _apiReady, поэтому проверять
    /// готовность нужно вместе с этим флагом.
    bool isWorkerRunning() const { return _runRequested.load(); }
    /// Останавливает воркер. Задача и TLS-клиент сохраняются для повторного включения.
    void shutoff();

    void setBotToken(const String& botToken);
    String getBotToken() const;

    /// Сервис порогов нужен для строки «порог/опасно/критично» в статусе.
    void setAlarmThresholdService(AlarmThresholdService* service) { _thresholds = service; }

    void setChatID(const String& chatID);
    String getChatId() const;
    void setPullMode(int pullMode);

    uint32_t sendMessage(const std::string& message);
    void updateMessage(const std::string& message, uint32_t messageId);

    // Возвращает true, если Telegram Bot API доступен (проверяется при boot).
    static bool isReadiness();
    bool isApiReady() const { return _apiReady; }

    TelegramBotClient(const TelegramBotClient&) = delete;
    TelegramBotClient& operator=(const TelegramBotClient&) = delete;

private:
    TelegramBotClient();

    static void workerTaskEntry(void* param);
    void runWorker();
    void startSession();
    void resetSession();
    /// Закрывает TLS-соединение и возвращает занятые mbedTLS буферы в heap.
    void closeTransport(const char* reason);
    void readSettingsFromService();
    /// Обрабатывает нажатия inline-кнопок (например, «Прервать ректификацию»).
    void pollUpdates();
    void handleCallbackQuery(fb::Update& update);
    /// Добавляет к тексту сообщения пороги датчиков из сервиса порогов.
    void appendThresholds(std::ostringstream& text) const;
    bool resolveTelegramHost(IPAddress& outIp);
    bool probeTelegramApi();
    void notifyBootDone(bool ok);
    void sendHello();
    void sendStatusIfDue();

    struct CachedMessage {
        std::string header;
        std::string rectificationInfo;
        std::map<std::string, std::vector<std::string>> sensorZones;
        uint32_t lastUpdateTime = 0;
        bool showControlButtons = false;
    };

    CachedMessage cachedStatus;
    bool messageStructureInitialized = false;

    void initializeMessageStructure();
    void updateRectificationInfo();
    void updateSensorInfo();
    std::string createStatusMessage();

    FastBot2 _bot;

    // Задача-воркер создаётся один раз и живёт всё время работы прошивки.
    // Останавливается флагом _runRequested, а не vTaskDelete: удаление задачи
    // посреди TLS-запроса оставляло занятыми сокет и память, а vSemaphoreDelete
    // на _botMutex делал повторное включение неработоспособным.
    TaskHandle_t _workerTask = nullptr;
    std::atomic<bool> _runRequested{false};
    std::atomic<bool> _apiReady{false};

    // Состояние сессии: доступно только воркеру.
    bool _sessionActive = false;
    bool _timeWaitDone = false;
    bool _bootFailureReported = false;
    /// Приветствие отправлено в текущей сессии: не дублируем его при
    /// переподключении после обрыва Wi-Fi.
    bool _helloSent = false;
    uint32_t _bootAttempt = 0;
    uint32_t _nextBootAttemptMs = 0;
    uint32_t _nextStatusMs = 0;
    uint32_t _nextSettingsPollMs = 0;
    uint32_t _statusLogCounter = 0;

    BootDoneFn _bootDoneFn = nullptr;
    void* _bootDoneCtx = nullptr;
    TelegramSettingsService* _settingsService = nullptr;
    AlarmThresholdService* _thresholds = nullptr;

    // Снимок настроек, с которым работает текущий _bot. Воркер обновляет его сам.
    String token = "";
    String chatID = "";
    int pollMode = 30000;

    uint32_t statusMessageID = 0;

    static constexpr auto STATUS_HEADER = "👋 <b>Статус телеметрии</b>\n\n";
    // Раньше статус уходил каждые 5 с. Каждое обновление — это HTTPS-запрос
    // плюс сборка HTML-строки; на 5-секундном интервале процесс почти всё
    // время проводил в сети и дёргал аллокатор. Температуры меняются медленно,
    // 15 с достаточно, а нагрузка на внутреннюю RAM падает втрое.
    static constexpr uint32_t kStatusIntervalMs = 15000;
    static constexpr uint32_t kSettingsPollMs = 5000;
    /// Период getUpdates для inline-кнопок. Async-режим не блокирует задачу.
    static constexpr uint16_t kPollPeriodMs = 5000;
    /// Таймаут рукопожатия TLS и ожидания HTTP-ответа, секунды.
    static constexpr unsigned long kHandshakeTimeoutSec = 12;
    static constexpr uint32_t kBootRetryMinMs = 15000;
    static constexpr uint32_t kBootRetryMaxMs = 300000;
    // Ниже этих значений TLS-рукопожатие mbedTLS почти гарантированно падает.
    // Лучше подождать, чем каждый раз упираться в 12-секундный таймаут.
    static constexpr uint32_t kMinFreeHeapForTls = 48 * 1024;
    static constexpr uint32_t kMinBlockForTls = 20 * 1024;
    // Порог для уже открытой сессии: если память просела, отправку статуса
    // пропускаем. Иначе следующая же сборка сообщения упирается в OOM,
    // и контроллер перестаёт отвечать (так и было на живом устройстве:
    // min_free_heap падал до 7 КБ перед зависанием).
    static constexpr uint32_t kMinFreeHeapForSend = 24 * 1024;
};

#endif
