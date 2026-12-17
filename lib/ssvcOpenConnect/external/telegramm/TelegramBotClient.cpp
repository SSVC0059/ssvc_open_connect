#include "TelegramBotClient.h"
#include "core/SsvcConnector.h"
#include "core/SsvcCommandsQueue.h"
#include "core/StatefulServices/AlarmThresholdService/AlarmThresholdService.h"
#include "core/StatefulServices/SensorDataService/SensorDataService.h"
#include "core/TlsHeap/TlsHeapAllocator.h"
#include "core/rectification/RectificationProcess.h"
#include "core/SsvcSettings/SsvcSettings.h"

#include <cstdio>
#include <sstream>

#include <esp_heap_caps.h>

namespace {

constexpr time_t kMinValidSystemTime = 1704067200;  // 2024-01-01 UTC
constexpr char kTelegramHost[] = "api.telegram.org";

/**
 * Снимок внутренней heap. Внешняя PSRAM нас не интересует: mbedTLS, задачи
 * и Arduino String живут только в internal RAM, а именно её не хватает.
 *
 * total_allocated_bytes — ключевой счётчик для поиска утечки: он растёт только
 * когда память реально занята и не возвращена аллокатору. free_heap при этом
 * может колебаться из-за фрагментации.
 */
struct HeapSnapshot {
    uint32_t freeBytes;
    uint32_t allocatedBytes;
    uint32_t largestBlock;
    uint32_t minFreeBytes;
};

HeapSnapshot takeHeapSnapshot() {
    multi_heap_info_t info{};
    heap_caps_get_info(&info, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    return HeapSnapshot{
        info.total_free_bytes,
        info.total_allocated_bytes,
        info.largest_free_block,
        info.minimum_free_bytes,
    };
}

void logHeapSnapshot(const char* tag, const char* phase, const HeapSnapshot& snap,
                     const HeapSnapshot* baseline = nullptr, const bool debugLevel = false) {
    char line[192];
    int written;
    if (baseline != nullptr) {
        written = snprintf(line, sizeof(line),
                           "%s: free=%u alloc=%u largest=%u min_free=%u | d_alloc=%d",
                           phase, static_cast<unsigned>(snap.freeBytes),
                           static_cast<unsigned>(snap.allocatedBytes),
                           static_cast<unsigned>(snap.largestBlock),
                           static_cast<unsigned>(snap.minFreeBytes),
                           static_cast<int>(static_cast<int32_t>(snap.allocatedBytes) -
                                            static_cast<int32_t>(baseline->allocatedBytes)));
    } else {
        written = snprintf(line, sizeof(line),
                           "%s: free=%u alloc=%u largest=%u min_free=%u",
                           phase, static_cast<unsigned>(snap.freeBytes),
                           static_cast<unsigned>(snap.allocatedBytes),
                           static_cast<unsigned>(snap.largestBlock),
                           static_cast<unsigned>(snap.minFreeBytes));
    }
    if (written <= 0) {
        return;
    }
    if (debugLevel) {
        ESP_LOGD(tag, "%s", line);
    } else {
        ESP_LOGI(tag, "%s", line);
    }
}

bool waitWifiConnected(uint32_t timeoutMs) {
    const uint32_t deadline = millis() + timeoutMs;
    uint32_t lastLogMs = 0;
    while (!WiFi.isConnected() && millis() < deadline) {
        const uint32_t now = millis();
        if (now - lastLogMs >= 30000) {
            ESP_LOGV("TelegramBotClient", "Waiting for WiFi...");
            lastLogMs = now;
        }
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
    return WiFi.isConnected();
}

bool waitSystemTime(uint32_t timeoutMs) {
    const uint32_t deadline = millis() + timeoutMs;
    uint32_t lastLogMs = 0;
    while (time(nullptr) < kMinValidSystemTime && millis() < deadline) {
        const uint32_t now = millis();
        if (now - lastLogMs >= 30000) {
            ESP_LOGV("TelegramBotClient", "Waiting for SNTP time sync...");
            lastLogMs = now;
        }
        vTaskDelay(pdMS_TO_TICKS(500));
    }
    const bool ok = time(nullptr) >= kMinValidSystemTime;
    if (!ok) {
        ESP_LOGW("TelegramBotClient", "System time not synced — TLS may still work (setInsecure)");
    }
    return ok;
}

void logTelegramSendFailure(const char* ctx, fb::Result& result) {
    if (result.isError()) {
        String err;
        String code;
        result.getError().toString(err);
        result.getErrorCode().toString(code);
        ESP_LOGE("TelegramBotClient", "%s: Telegram API error (code=%s): %s", ctx,
                 code.length() ? code.c_str() : "?",
                 err.length() ? err.c_str() : "(no description)");
    } else {
        ESP_LOGE(
            "TelegramBotClient",
            "%s: no Telegram API payload (TLS/HTTP failure or timeout). WiFi=%d IP=%s heap=%u block=%u",
            ctx, static_cast<int>(WiFi.status()),
            WiFi.localIP().toString().c_str(),
            static_cast<unsigned>(ESP.getFreeHeap()),
            static_cast<unsigned>(heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)));
    }
}

}  // namespace

TelegramBotClient& TelegramBotClient::bot() {
    static TelegramBotClient instance;
    return instance;
}

TelegramBotClient::TelegramBotClient() = default;

TelegramBotClient::~TelegramBotClient() {
    shutoff();
}

bool TelegramBotClient::resolveTelegramHost(IPAddress& outIp) {
    // Отдельное разрешение имени нужно только для диагностики: если DNS не
    // отвечает, в журнале это будет видно до 12-секундного таймаута TLS.
    if (!WiFi.hostByName(kTelegramHost, outIp)) {
        ESP_LOGE("TelegramBotClient", "DNS: cannot resolve %s (dns=%s)",
                 kTelegramHost, WiFi.dnsIP().toString().c_str());
        return false;
    }
    ESP_LOGI("TelegramBotClient", "DNS: %s -> %s", kTelegramHost, outIp.toString().c_str());
    return true;
}

bool TelegramBotClient::probeTelegramApi() {
    if (token.isEmpty()) {
        ESP_LOGW("TelegramBotClient", "probeTelegramApi: empty token");
        return false;
    }

    IPAddress ip;
    (void)resolveTelegramHost(ip);

    // Keep-alive важен для понимания расхода памяти: если сокет остаётся
    // открытым, mbedTLS держит ~20 КБ буферов всё время работы подсистемы.
    const bool wasConnected = _bot.client.connected();
    const HeapSnapshot before = takeHeapSnapshot();

    fb::Result result = _bot.sendCommand(tg_cmd::getMe, true);

    const bool isConnected = _bot.client.connected();
    const HeapSnapshot after = takeHeapSnapshot();
    ESP_LOGI("TelegramBotClient",
             "probe mem: conn_before=%d conn_after=%d d_alloc=%d d_free=%d largest=%u",
             static_cast<int>(wasConnected), static_cast<int>(isConnected),
             static_cast<int>(static_cast<int32_t>(after.allocatedBytes) -
                              static_cast<int32_t>(before.allocatedBytes)),
             static_cast<int>(static_cast<int32_t>(after.freeBytes) -
                              static_cast<int32_t>(before.freeBytes)),
             static_cast<unsigned>(after.largestBlock));

    if (result && !result.isError()) {
        ESP_LOGI("TelegramBotClient", "probeTelegramApi: getMe OK");
        return true;
    }
    logTelegramSendFailure("probeTelegramApi", result);
    return false;
}

bool TelegramBotClient::init(TelegramSettingsService* settingsService) {
    return startBoot(settingsService);
}

bool TelegramBotClient::startBoot(TelegramSettingsService* settingsService, BootDoneFn onDone,
                                  void* onDoneCtx) {
    if (settingsService == nullptr) {
        ESP_LOGE("TelegramBotClient", "Settings service is not provided!");
        return false;
    }

    // Поля _settingsService/_bootDoneFn/_bootDoneCtx читает воркер, а пишет
    // REST-задача. Записывать их при каждом enable() — гонка, даже если
    // значение то же самое. Аргументы постоянны (сервис-синглтон и одна
    // статическая функция-колбэк), поэтому привязываем их один раз — до
    // создания задачи, когда читать их ещё некому.
    if (_bootDoneFn == nullptr) {
        _settingsService = settingsService;
        _bootDoneFn  = onDone;
        _bootDoneCtx = onDoneCtx;
    }

    if (_runRequested) {
        // Подсистема уже запущена: повторный enable() не должен создавать вторую
        // задачу. Если предыдущая попытка не удалась, воркер сам повторит её.
        return true;
    }

    if (_workerTask == nullptr) {
        // Воркер один на всё время работы прошивки: TLS-клиент и его буферы
        // создаются один раз, а не при каждом включении подсистемы.
        constexpr uint32_t kWorkerStack = 12288;
        const BaseType_t ok = xTaskCreatePinnedToCore(
            workerTaskEntry, "tg_worker", kWorkerStack, this, tskIDLE_PRIORITY + 1,
            &_workerTask, 1);
        if (ok != pdPASS) {
            ESP_LOGE("TelegramBotClient", "Failed to create worker task");
            _workerTask = nullptr;
            return false;
        }
    }

    _runRequested = true;
    ESP_LOGI("TelegramBotClient", "Telegram worker started (background)");
    return true;
}

void TelegramBotClient::workerTaskEntry(void* param) {
    auto* self = static_cast<TelegramBotClient*>(param);
    self->runWorker();
    // runWorker() не возвращается, но vTaskDelete оставлен на случай будущих изменений.
    self->_workerTask = nullptr;
    vTaskDelete(nullptr);
}

void TelegramBotClient::startSession() {
    // end() в closeTransport() останавливает внутренний ghttp-клиент; begin()
    // возвращает FastBot2 в рабочее состояние для новой сессии.
    _bot.begin();

    // Poll::Sync (умолчание библиотеки) каждые 4 с делает БЛОКИРУЮЩИЙ
    // getUpdates и держит TLS-соединение до 12 с. На одной задаче это
    // останавливает отправку статуса и реакции на кнопки. Async отправляет
    // запрос без ожидания ответа и разбирает его на следующем тике.
    _bot.setPollMode(fb::Poll::Async, kPollPeriodMs);

    // setTimeout() ограничивает только ожидание ответа на HTTP-запрос.
    // Рукопожатие TLS идёт в отдельном цикле с handshake_timeout, который в
    // arduino-esp32 2.0.17 по умолчанию 120 с: при молчащем TCP воркер висел
    // бы две минуты, игнорируя shutoff(). Задаём те же 12 с, что и для HTTP.
    _bot.client.setHandshakeTimeout(kHandshakeTimeoutSec);

    // Инлайн-кнопки приходят как callback_query. Без явной подписки FastBot2
    // вычитывает update'ы, но обработчик не вызывается, и кнопка молча «висит».
    _bot.attachUpdate([](fb::Update& update) {
        if (update.isQuery()) {
            bot().handleCallbackQuery(update);
        }
    });

    _sessionActive = true;
    _timeWaitDone = false;
    _bootAttempt = 0;
    _nextBootAttemptMs = 0;
    _nextStatusMs = 0;
    // 0 означает «опрос ещё не выполнялся»: условие millis() - 0 >= 0 истинно,
    // значит настройки прочитаются сразу, а не через 5 с. При старте задаём
    // явный deadline: после 24,8 суток uptime millis() переходит за 2^31, и
    // знаковая разность с нулём становится отрицательной — иначе первый опрос
    // откладывался бы до переполнения счётчика.
    _nextSettingsPollMs = millis();
    _bootFailureReported = false;
    _helloSent = false;
    _apiReady = false;
    statusMessageID = 0;
    token = "";
    chatID = "";
    _bot.setToken("");
    readSettingsFromService();
}

void TelegramBotClient::closeTransport(const char* reason) {
    // FastBot2 держит TLS-соединение открытым между вызовами (keep-alive).
    // Это экономит рукопожатия, но mbedTLS всё это время держит два буфера
    // по MBEDTLS_SSL_MAX_CONTENT_LEN (по умолчанию 16 КБ каждый) и контекст
    // сессии. Без явного end() память оставалась занятой и после выключения
    // подсистемы — со стороны это выглядело как утечка ~32 КБ на включение.
    const bool hadConnection = _bot.client.connected();
    const HeapSnapshot before = takeHeapSnapshot();
    _bot.end();  // -> ghttp::Client::stop() -> WiFiClientSecure::stop() -> mbedtls_ssl_free()
    const HeapSnapshot after = takeHeapSnapshot();
    if (hadConnection) {
        ESP_LOGI("TelegramBotClient",
                 "transport closed (%s): released %d bytes, free=%u largest=%u",
                 reason,
                 static_cast<int>(static_cast<int32_t>(after.freeBytes) -
                                  static_cast<int32_t>(before.freeBytes)),
                 static_cast<unsigned>(after.freeBytes),
                 static_cast<unsigned>(after.largestBlock));
    }
}

void TelegramBotClient::resetSession() {
    closeTransport("session reset");
    _sessionActive = false;
    _apiReady = false;
    _timeWaitDone = false;
    _bootAttempt = 0;
    _nextStatusMs = 0;
    statusMessageID = 0;
    token = "";
    chatID = "";
    _bot.setToken("");
    ESP_LOGI("TelegramBotClient", "Telegram worker idle");
}

void TelegramBotClient::readSettingsFromService() {
    if (_settingsService == nullptr) {
        return;
    }
    String newToken;
    String newChat;
    _settingsService->read([&](const TelegramSettings& settings) {
        newToken = settings.botToken;
        newChat  = settings.chatId;
    });
    token  = newToken;
    chatID = newChat;
}

void TelegramBotClient::runWorker() {
    ESP_LOGI("TelegramBotClient", "worker task started");

    for (;;) {
        if (!_runRequested) {
            if (_sessionActive) {
                resetSession();
            }
            vTaskDelay(pdMS_TO_TICKS(200));
            continue;
        }

        if (!_sessionActive) {
            startSession();
        }

        if (!WiFi.isConnected()) {
            if (_apiReady) {
                ESP_LOGW("TelegramBotClient", "WiFi lost — pausing Telegram");
                _apiReady = false;
            }
            // Сокет всё равно мёртв: держать его — это те же ~32 КБ впустую.
            closeTransport("wifi lost");
            if (!waitWifiConnected(30000)) {
                ESP_LOGW("TelegramBotClient", "WiFi not connected, will retry");
            }
            continue;
        }

        if (!_apiReady) {
            if (!_timeWaitDone) {
                (void)waitSystemTime(15000);
                _timeWaitDone = true;
            }

            // Подбираем актуальные настройки на каждой попытке: токен и Chat ID
            // можно сохранить из интерфейса, не дожидаясь перезапуска.
            // Не чаще раза в 5 с: read() берёт мьютекс сервиса и копирует две
            // String, а при недоступном API эта ветка крутится минутами.
            if (static_cast<int32_t>(millis() - _nextSettingsPollMs) >= 0) {
                _nextSettingsPollMs = millis() + kSettingsPollMs;
                const String prevToken = token;
                const String prevChat  = chatID;
                readSettingsFromService();
                if (token != prevToken) {
                    _bot.setToken(token.c_str());
                }
                if (prevToken != token || prevChat != chatID) {
                    _bootAttempt = 0;
                    _nextBootAttemptMs = 0;
                }
            }

            if (token.isEmpty() || chatID.isEmpty()) {
                if (!_bootFailureReported) {
                    ESP_LOGE("TelegramBotClient",
                             "Settings incomplete: token=%s, chat_id=%s",
                             token.isEmpty() ? "empty" : "set",
                             chatID.isEmpty() ? "empty" : "set");
                    _bootFailureReported = true;
                }
                _nextBootAttemptMs = millis() + kBootRetryMaxMs;
            } else if (millis() >= _nextBootAttemptMs) {
                const uint32_t freeHeap = ESP.getFreeHeap();
                const uint32_t largest =
                    heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);

                // Гейт должен соответствовать тому, какой аллокатор реально
                // обслуживает mbedTLS. Если буферы TLS уходят в PSRAM, требовать
                // крупный блок во внутренней RAM бессмысленно: там остаются
                // только мелкие контексты, и проверка 20 КБ откладывала бы
                // подключение при живой PSRAM. Когда аллокатор не установлен,
                // требование к internal сохраняется.
                const bool psramAllocator = tls_heap::psramAllocatorInstalled();
                const uint32_t largestPsram =
                    psramAllocator
                        ? heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)
                        : 0;
                const bool internalStarved =
                    psramAllocator ? (freeHeap < kMinFreeHeapForTls)
                                   : (freeHeap < kMinFreeHeapForTls ||
                                      largest < kMinBlockForTls);
                const bool psramStarved = psramAllocator && largestPsram < kMinBlockForTls;

                if (internalStarved || psramStarved) {
                    // Ждём, не тратя 12 с на заведомо провальный таймаут.
                    ESP_LOGW("TelegramBotClient",
                             "Not enough memory for TLS: free=%u internal=%u psram=%u%s — waiting",
                             static_cast<unsigned>(freeHeap),
                             static_cast<unsigned>(largest),
                             static_cast<unsigned>(largestPsram),
                             psramAllocator ? " (psram)" : "");
                    _nextBootAttemptMs = millis() + kStatusIntervalMs;
                } else {
                    ++_bootAttempt;
                    ESP_LOGI("TelegramBotClient",
                             "Probe attempt %u: heap=%u block=%u",
                             static_cast<unsigned>(_bootAttempt),
                             static_cast<unsigned>(freeHeap), static_cast<unsigned>(largest));
                    // closeTransport()/end() останавливает внутренний клиент, а
                    // после потери Wi-Fi сессия не пересоздаётся через
                    // startSession(). Без begin() FastBot2 не опрашивает
                    // update'ы, и inline-кнопки перестают работать.
                    _bot.begin();
                    _bot.setToken(token.c_str());
                    _bot.setTimeout(12000);

                    if (probeTelegramApi()) {
                        if (!_runRequested) {
                            // Подсистему выключили, пока шла проверка: не объявляем
                            // готовность и не шлём приветствие.
                            continue;
                        }
                        _apiReady = true;
                        // shutoff() мог выполниться сразу после проверки выше.
                        // Перепроверяем флаг уже после публикации готовности:
                        // если подсистему выключили, снимаем _apiReady, чтобы
                        // isApiReady() не врал, и не шлём колбэк с приветствием.
                        if (!_runRequested) {
                            _apiReady = false;
                            continue;
                        }
                        _bootAttempt = 0;
                        _nextStatusMs = millis() + kStatusIntervalMs;
                        _bootFailureReported = false;
                        notifyBootDone(true);

#ifdef TG_HEAP_SELFTEST
                        // Диагностический прогон: N одинаковых вызовов getMe подряд.
                        // Если allocated растёт на каждом шаге — это утечка внутри
                        // пути запроса, а не фрагментация.
                        {
                            constexpr int kRounds = 8;
                            const HeapSnapshot baseline = takeHeapSnapshot();
                            logHeapSnapshot("TG_MEM", "selftest baseline", baseline);
                            for (int i = 1; i <= kRounds; ++i) {
                                const HeapSnapshot before = takeHeapSnapshot();
                                probeTelegramApi();
                                const HeapSnapshot after = takeHeapSnapshot();
                                logHeapSnapshot("TG_MEM", "selftest call", after, &before);
                                ESP_LOGI("TG_MEM",
                                         "selftest round=%d total_d_alloc=%d total_d_free=%d",
                                         i,
                                         static_cast<int>(static_cast<int32_t>(after.allocatedBytes) -
                                                          static_cast<int32_t>(baseline.allocatedBytes)),
                                         static_cast<int>(static_cast<int32_t>(after.freeBytes) -
                                                          static_cast<int32_t>(baseline.freeBytes)));
                                vTaskDelay(pdMS_TO_TICKS(1000));
                            }
                            logHeapSnapshot("TG_MEM", "selftest final", takeHeapSnapshot(), &baseline);
                        }
#endif

                        // Приветствие — один раз за сессию. Без флага каждый обрыв
                        // Wi-Fi и переподключение слали бы в чат новое «Привет!».
                        if (!_helloSent) {
                            sendHello();
                            _helloSent = true;
                        }
                    } else {
                        if (!_runRequested) {
                            continue;
                        }
                        if (!_bootFailureReported) {
                            notifyBootDone(false);
                            _bootFailureReported = true;
                        }
                        const uint32_t shift =
                            _bootAttempt > 5 ? 5 : _bootAttempt - 1;
                        uint32_t backoff = kBootRetryMinMs << shift;
                        if (backoff < kBootRetryMinMs) {
                            backoff = kBootRetryMinMs;
                        }
                        if (backoff > kBootRetryMaxMs) {
                            backoff = kBootRetryMaxMs;
                        }
                        _nextBootAttemptMs = millis() + backoff;
                        ESP_LOGW("TelegramBotClient",
                                 "Telegram API unreachable, retry in %u s (subsystem stays enabled)",
                                 static_cast<unsigned>(backoff / 1000));
                    }
                }
            }
        } else {
            // Токен и Chat ID можно изменить из интерфейса на работающем боте.
            // Chat ID подхватывается сразу, смена токена требует новой проверки API.
            // Опрашиваем настройки не чаще раза в 5 с: копирование двух String
            // каждые полсекунды — лишний дёргающий аллокатор шум.
            if (static_cast<int32_t>(millis() - _nextSettingsPollMs) >= 0) {
                _nextSettingsPollMs = millis() + kSettingsPollMs;
                const String prevToken = token;
                const String prevChat  = chatID;
                readSettingsFromService();
                if (token != prevToken) {
                    ESP_LOGI("TelegramBotClient", "Token changed — restarting session");
                    resetSession();
                    continue;
                }
                if (chatID != prevChat) {
                    // statusMessageID относится к прежнему чату: редактировать
                    // его в новом нельзя — сообщения там нет, и каждая попытка
                    // падала бы с «message to edit not found». Сбрасываем id,
                    // чтобы следующая отправка создала новое сообщение.
                    ESP_LOGI("TelegramBotClient", "Chat ID changed — new status message");
                    statusMessageID = 0;
                    _helloSent = false;
                }
            }
            // Нажатия inline-кнопок приходят как update'ы: их нужно вычитывать,
            // иначе Telegram держит их в очереди и кнопки «не работают».
            pollUpdates();
            sendStatusIfDue();
        }

        vTaskDelay(pdMS_TO_TICKS(500));
    }
}

void TelegramBotClient::notifyBootDone(const bool ok) {
    if (_bootDoneFn != nullptr) {
        // Копируем перед вызовом: колбэк может изменить состояние подсистемы.
        BootDoneFn fn = _bootDoneFn;
        void* ctx = _bootDoneCtx;
        fn(ok, ctx);
    }
}

void TelegramBotClient::sendStatusIfDue() {
    if (millis() < _nextStatusMs) {
        return;
    }
    // FastBot2 переподключается, если отправить сообщение при незавершённом
    // getUpdates: это лишнее рукопожатие и ~1 с простоя задачи. Пропускаем
    // цикл, не сдвигая дедлайн, — статус уйдёт на следующей итерации.
    if (_bot.isPolling()) {
        return;
    }
    _nextStatusMs = millis() + kStatusIntervalMs;

    // Сборка HTML-сообщения и HTTPS-запрос требуют заметной свободной памяти.
    // Если её нет — пропускаем цикл и ждём: лучше пропустить одно обновление
    // статуса, чем получить OOM и потерять связь с контроллером целиком.
    const HeapSnapshot guard = takeHeapSnapshot();
    if (guard.freeBytes < kMinFreeHeapForSend) {
        if (++_statusLogCounter % 8 == 0) {
            ESP_LOGW("TelegramBotClient",
                     "skip status: low heap free=%u largest=%u",
                     static_cast<unsigned>(guard.freeBytes),
                     static_cast<unsigned>(guard.largestBlock));
        }
        return;
    }

    const HeapSnapshot before = guard;
    try {
        std::string msg = createStatusMessage();
        if (statusMessageID != 0) {
            updateMessage(msg, statusMessageID);
        } else {
            if (!WiFi.isConnected()) {
                ESP_LOGE("TelegramBotClient", "No network!");
                return;
            }
            statusMessageID = sendMessage(msg);
        }
    } catch (...) {
        ESP_LOGE("TelegramBotClient", "Exception in status sender");
    }
    // Отправка статуса идёт каждые 5 с. Замеры heap пишем только на DEBUG:
    // на INFO они занимали заметную часть кольца журнала (256 записей) и
    // вытесняли полезные события. Снимки для отладки утечек доступны при
    // CORE_DEBUG_LEVEL=4, а нехватка памяти по-прежнему логируется WARN.
    const HeapSnapshot after = takeHeapSnapshot();
    const int32_t dAlloc = static_cast<int32_t>(after.allocatedBytes) -
                           static_cast<int32_t>(before.allocatedBytes);
    if (++_statusLogCounter % 12 == 0 || dAlloc > 2048 || dAlloc < -2048) {
        logHeapSnapshot("TG_MEM", statusMessageID != 0 ? "status update" : "status send",
                        after, &before, true);
    }
}

void TelegramBotClient::pollUpdates() {
    if (!_runRequested || !_apiReady) {
        return;
    }
    // tick() сам решает, пора ли опрашивать getUpdates (Poll::Async, 5 с),
    // и вызывает attachUpdate-обработчик для каждого пришедшего update.
    _bot.tick();
}

void TelegramBotClient::handleCallbackQuery(fb::Update& update) {
    String data;
    update.query().data().toString(data);
    // id и данные callback'а живут в буфере парсера, который существует только
    // во время обработки update — поэтому отвечаем сразу, а не откладываем.
    Text callbackId = update.query().id();

    // Кнопка остаётся живой в том чате, куда сообщение было отправлено. Если
    // Chat ID потом поменяли, старое сообщение в прежнем чате продолжает
    // работать, а в группе нажать кнопку может любой участник. Принимаем
    // команду только из чата, который сейчас настроен.
    // Если message в update нет, id() вернёт пустой Text, и проверка ниже
    // отклонит такой callback.
    String callbackChatId;
    update.query().message().chat().id().toString(callbackChatId);
    if (callbackChatId.isEmpty() || callbackChatId != chatID) {
        ESP_LOGW("TelegramBotClient",
                 "Callback from foreign chat rejected (configured chat %s)",
                 chatID.isEmpty() ? "not set" : "differs");
        _bot.answerCallbackQuery(callbackId, Text("Команда не из настроенного чата"),
                                 /*show_alert=*/true);
        return;
    }

    if (data == "/rect_stop") {
        // emergencyStop() подтверждает только постановку в safety-очередь:
        // отправка в SSVC идёт асинхронно, и результат здесь неизвестен.
        const bool accepted = SsvcCommandsQueue::getQueue().emergencyStop();
        ESP_LOGW("TelegramBotClient", "Telegram button: rect_stop -> %s",
                 accepted ? "queued" : "rejected (command queue not ready)");
        _bot.answerCallbackQuery(callbackId,
                                 accepted ? Text("STOP поставлен в очередь")
                                          : Text("Не удалось: очередь команд не готова"),
                                 /*show_alert=*/!accepted);
        return;
    }

    ESP_LOGW("TelegramBotClient", "Unknown callback data (%u chars)",
             static_cast<unsigned>(data.length()));
    _bot.answerCallbackQuery(callbackId, Text("Неизвестная команда"));
}

void TelegramBotClient::appendThresholds(std::ostringstream& text) const {
    if (_thresholds == nullptr) {
        return;
    }

    // Адрес -> читаемое имя зоны, чтобы в сообщении было понятно, о каком
    // датчике речь, без полного hex-адреса.
    std::map<std::string, std::string> addressToZone;
    if (SensorDataService* sensors = SensorDataService::getInstance()) {
        sensors->read([&](const SensorDataState& state) {
            for (const auto& zonePair : state.readings_by_zone) {
                const std::string zoneName = SensorZoneHelper::translateZone(
                    SensorZoneHelper::toString(zonePair.first));
                for (const auto& reading : zonePair.second) {
                    addressToZone[reading.first] = zoneName;
                }
            }
        });
    }

    std::ostringstream lines;
    std::size_t count = 0;
    _thresholds->read([&](const AlarmThresholdsState& state) {
        for (const auto& pair : state.sensor_thresholds) {
            const ThresholdSettings& t = pair.second;
            if (!t.enabled) {
                continue;
            }
            // Полный адрес длинный: оставляем последние 4 символа, как в строках
            // с температурой, чтобы подписи совпадали.
            std::string shortAddress = pair.first;
            if (shortAddress.length() > 4) {
                shortAddress = shortAddress.substr(shortAddress.length() - 4);
            }

            const auto zoneIt = addressToZone.find(pair.first);
            lines << "  " << shortAddress;
            if (zoneIt != addressToZone.end()) {
                lines << " (" << zoneIt->second << ")";
            }
            lines << ": мин " << std::fixed << std::setprecision(1) << t.min_threshold
                  << " · опасно " << t.dangerous_threshold
                  << " · крит " << t.critical_threshold << "\n";
            ++count;
        }
    });

    if (count > 0) {
        text << "\n<b>Пороги датчиков:</b>\n" << lines.str();
    }
}

void TelegramBotClient::shutoff() {
    const bool wasActive = _runRequested;
    _runRequested = false;
    _apiReady = false;
    // Колбэк не обнуляем: воркер может уже выполнять проверку API и вызвать его
    // после возврата из shutoff(). Подсистема при этом только пишет журнал.
    if (wasActive) {
        ESP_LOGI("TelegramBotClient", "Stop requested (worker will go idle)");
    }
}

void TelegramBotClient::updateSensorInfo() {
    SensorDataService* sensorService = SensorDataService::getInstance();

    if (sensorService == nullptr) {
        if (!cachedStatus.sensorZones.empty()) {
            cachedStatus.sensorZones.clear();
        }
        ESP_LOGE("TelegramBotClient", "SensorDataService is not initialized!");
        return;
    }

    sensorService->read([&](const SensorDataState& currentState) {

        if (currentState.readings_by_zone.empty()) {
            cachedStatus.sensorZones.clear();
            return;
        }

        std::map<std::string, std::vector<std::string>> newSensorZones;
        bool dataChanged = false;

        for (const auto& zonePair : currentState.readings_by_zone) {
            const SensorZone zone = zonePair.first;
            const auto& readings = zonePair.second;
            const std::string zoneName = SensorZoneHelper::toString(zone);
            std::vector<std::string> sensorTexts;

            for (auto it = readings.rbegin(); it != readings.rend(); ++it) {
                const std::string& address = it->first;
                const float sensorValue = it->second;

                std::string shortAddress;
                if (address.length() > 4) {
                    shortAddress = address.substr(address.length() - 4);
                } else {
                    shortAddress = address;
                }

                char tempBuffer[64];
                snprintf(tempBuffer, sizeof(tempBuffer), "  %s: <b>%.2f°C</b>\n",
                             shortAddress.c_str(), sensorValue);

                sensorTexts.emplace_back(tempBuffer);
            }

            if (!sensorTexts.empty()) {
                 newSensorZones[zoneName] = sensorTexts;
            }
        }

        if (cachedStatus.sensorZones.size() != newSensorZones.size() || cachedStatus.sensorZones != newSensorZones) {
            dataChanged = true;
        }

        if (dataChanged) {
            cachedStatus.sensorZones = std::move(newSensorZones);
            cachedStatus.lastUpdateTime = millis();
        }

    });
}

void TelegramBotClient::initializeMessageStructure() {
    if (messageStructureInitialized) return;
    cachedStatus.header = STATUS_HEADER;
    messageStructureInitialized = true;
}


void TelegramBotClient::updateRectificationInfo() {
    RectificationProcess::Snapshot snap{};
    if (!RectificationProcess::rectController().getSnapshot(snap)) {
        // Мьютекс занят: оставляем прежнюю картинку и прежнее решение о кнопке,
        // чтобы она не мигала на каждом пропущенном снимке.
        return;
    }
    const RectificationProcess::Metrics& metrics = snap.metric;

    // Кнопка «Прервать ректификацию» нужна, только когда прерывать есть что.
    // Наличие телеметрии для этого не годится: в дежурном режиме SSVC тоже
    // присылает кадры (tp1/tp2), и раньше кнопка висела в статусе постоянно.
    const bool processActive =
        snap.state == RectificationProcess::ProcessState::RUNNING ||
        snap.state == RectificationProcess::ProcessState::PAUSED;
    if (processActive != cachedStatus.showControlButtons) {
        // Пишем только на переходах: состояние меняется редко, а строка
        // помогает понять, почему кнопка появилась или пропала.
        ESP_LOGI("TelegramBotClient", "Process %s -> control button %s",
                 processActive ? "active" : "idle",
                 processActive ? "shown" : "hidden");
    }
    cachedStatus.showControlButtons = processActive;

    struct LastValidData {
        float tp1 = 0;
        float tp2 = 0;
        std::string type;
        uint32_t lastValidTime = 0;
    };

    static LastValidData lastValidData;

    const auto temps = RectificationParseUtils::selectTelemetryTemperatures(
        metrics.common.tp1, metrics.tp1_sap, metrics.common.tp2, metrics.tp2_sap);

    const bool hasTp1Data = (temps.tp1 != 0);
    const bool hasTp2Data = (temps.tp2 != 0);
    const bool hasTypeData = !metrics.type.empty();

    if (hasTp1Data) {
        lastValidData.tp1 = temps.tp1;
    }
    if (hasTp2Data) {
        lastValidData.tp2 = temps.tp2;
    }
    if (hasTypeData) {
        lastValidData.type = RectificationProcess::translateRectificationStage(metrics.type);
        lastValidData.lastValidTime = millis();
    }

    const bool hasAnyData = hasTp1Data || hasTp2Data || hasTypeData;
    const bool cacheValid = (millis() - lastValidData.lastValidTime < 30000) &&
                          (!lastValidData.type.empty() || lastValidData.tp1 != 0 || lastValidData.tp2 != 0);

    if (!hasAnyData && !cacheValid) {
        cachedStatus.rectificationInfo.clear();
        return;
    }

    std::ostringstream buffer;
    cachedStatus.rectificationInfo.clear();

    const time_t now = time(nullptr);
    struct tm timeInfo{};
    localtime_r(&now, &timeInfo);

    char time_buffer[64];
    strftime(time_buffer, sizeof(time_buffer), "%d.%m.%Y %H:%M:%S", &timeInfo);

    buffer << "Время обновления: <b>" << time_buffer << "</b>\n\n";

    if (hasTypeData || !lastValidData.type.empty()) {
        buffer << "<b>"
               << (hasTypeData ? RectificationProcess::translateRectificationStage(metrics.type)
                               : lastValidData.type)
               << "</b>\n";
    }

    if (hasTp1Data || (cacheValid && lastValidData.tp1 != 0)) {
        const float value = hasTp1Data ? temps.tp1 : lastValidData.tp1;
        buffer << "<b>Колонна:</b> " << std::fixed << std::setprecision(2) << value << "°C\n";
    }

    if (hasTp2Data || (cacheValid && lastValidData.tp2 != 0)) {
        const float value = hasTp2Data ? temps.tp2 : lastValidData.tp2;
        buffer << "<b>Куб:</b> " << std::fixed << std::setprecision(2) << value << "°C\n";
    }

    if ((!hasTp1Data && lastValidData.tp1 != 0) ||
        (!hasTp2Data && lastValidData.tp2 != 0) ||
        (!hasTypeData && !lastValidData.type.empty())) {
        buffer << "<i>(данные из кэша)</i>\n";
    }
    cachedStatus.rectificationInfo = buffer.str();
}

std::string TelegramBotClient::createStatusMessage() {
    initializeMessageStructure();
    updateRectificationInfo();
    updateSensorInfo();

    std::ostringstream text;
    text << cachedStatus.header;

    if (SsvcConnector::getConnector().uartCommunicationError) {
        text << "⚠️ <b>Нет связи с SSVC</b>\n"
             << "Проверьте подключение по UART и включено ли устройство.\n\n";
    }

    if (!cachedStatus.rectificationInfo.empty()) {
        text << cachedStatus.rectificationInfo;
    }

    if (!cachedStatus.sensorZones.empty()) {
        text << "\n<b>Температуры датчиков:</b>\n";
        for (const auto& zone_sensors : cachedStatus.sensorZones) {
            text << "\n<b>" << SensorZoneHelper::translateZone(zone_sensors.first) << "</b>:\n";
            for (const auto& sensorText : zone_sensors.second) {
                text << sensorText;
            }
        }
    }

    appendThresholds(text);

    if (text.str() == cachedStatus.header) {
        text << "<i>Нет данных для отображения</i>\n";
    }

    return text.str();
}


void TelegramBotClient::setBotToken(const String& botToken) {
    if (botToken == "") {
        return;
    }
    // Подсистема может быть выключена: тогда startBoot() ещё не вызывался и
    // _settingsService == nullptr. Настройки всё равно должны сохраняться,
    // иначе токен нельзя ввести до первого включения Telegram.
    TelegramSettingsService* settings =
        _settingsService != nullptr ? _settingsService : TelegramSettingsService::getInstance();
    if (settings != nullptr) {
        settings->update([&](TelegramSettings& value) {
            value.botToken = botToken;
            return StateUpdateResult::CHANGED;
        }, "api");
    }
    // Поле token принадлежит воркеру: он перечитает настройки на следующей
    // итерации. Если воркер ещё не запущен, читать token всё равно некому —
    // getBotToken() отдаёт значение из сервиса настроек.
}

String TelegramBotClient::getBotToken() const
{
    // token принадлежит воркеру, поэтому наружу отдаём значение из сервиса
    // настроек: он защищён собственным мьютексом. Читать поле токена из
    // HTTP-задачи нельзя — это гонка с воркером.
    if (TelegramSettingsService* settings = TelegramSettingsService::getInstance()) {
        String current;
        settings->read([&](const TelegramSettings& value) { current = value.botToken; });
        return current;
    }
    return String();
}

void TelegramBotClient::setChatID(const String& chatIDValue)
{
    if (chatIDValue.length() == 0) {
        return;
    }
    TelegramSettingsService* settings =
        _settingsService != nullptr ? _settingsService : TelegramSettingsService::getInstance();
    if (settings != nullptr) {
        settings->update([&](TelegramSettings& value) {
            value.chatId = chatIDValue;
            return StateUpdateResult::CHANGED;
        }, "api");
    }
}

String TelegramBotClient::getChatId() const
{
    // См. getBotToken(): поле chatID читает только воркер.
    if (TelegramSettingsService* settings = TelegramSettingsService::getInstance()) {
        String current;
        settings->read([&](const TelegramSettings& value) { current = value.chatId; });
        return current;
    }
    return String();
}

void TelegramBotClient::setPullMode(int _pullMode)
{
    pollMode = _pullMode;
}

uint32_t TelegramBotClient::sendMessage(const std::string& message)
{
    fb::Message msg;
    msg.mode = fb::Message::Mode::HTML;
    msg.text = message.c_str();
    msg.chatID = fb::ID(chatID);

    // Меню должно жить до makePacket(), который вызывается внутри sendMessage(),
    // поэтому создаём его на стеке вызывающей функции, а не в хелпере.
    fb::InlineMenu menu;
    if (cachedStatus.showControlButtons) {
        menu.addButton("❌ Прервать ректификацию", "/rect_stop");
        msg.setInlineMenu(menu);
    }

    fb::Result result = _bot.sendMessage(msg);
    if (!result || result.isError()) {
        logTelegramSendFailure("sendMessage", result);
        return 0;
    }
    vTaskDelay(pdMS_TO_TICKS(100));
    return _bot.lastBotMessage();
}

void TelegramBotClient::updateMessage(const std::string& message, uint32_t messageId)
{
    fb::TextEdit et;
    et.mode = fb::Message::Mode::HTML;
    et.text = message.c_str();
    et.chatID = fb::ID(chatID);
    et.messageID = messageId;

    // Клавиатуру прикрепляем и к редактированию: иначе после первого
    // editMessageText кнопка исчезает из статусного сообщения.
    fb::InlineMenu menu;
    if (cachedStatus.showControlButtons) {
        menu.addButton("❌ Прервать ректификацию", "/rect_stop");
        et.setInlineMenu(menu);
    } else {
        // editMessageText без reply_markup НЕ убирает ранее показанную
        // inline-клавиатуру: Telegram оставляет её от прошлой версии сообщения.
        // Пустой inline_keyboard — единственный способ снять кнопку, когда
        // процесс завершился и прерывать уже нечего. removeMenu() здесь не
        // подходит: он шлёт remove_keyboard, а это флаг для обычных клавиатур.
        //
        // Собираем фрагмент штатным API GSON. Присваивать строку в json нельзя:
        // operator=(const char*) оборачивает значение в кавычки и экранирует,
        // и в пакет уходит невалидный JSON — Telegram отвечает 400 и статус
        // перестаёт обновляться. operator[] добавляет ключ, operator() — символ
        // как есть, без кавычек.
        et.json["reply_markup"]('{')["inline_keyboard"]('[')(']')('}');
    }

    fb::Result result = _bot.editText(et);
    if (result && !result.isError()) {
        return;
    }

    // Ошибки редактирования делятся на три вида, и реагировать на них нужно
    // по-разному. Раньше все они сбрасывали statusMessageID, из-за чего в чате
    // появлялся дубль статуса, а старое сообщение с кнопкой «Прервать
    // ректификацию» оставалось навсегда — и кнопка на нём продолжала работать
    // даже после завершения процесса.
    if (result.isError()) {
        String description;
        result.getError().toString(description);

        // Штатный ответ, когда текст не изменился (например, температуры
        // стабильны). Это не ошибка: сообщение на месте, id менять нельзя.
        if (description.indexOf("message is not modified") >= 0) {
            return;
        }

        // Сообщение удалено или уже не редактируется — только здесь имеет
        // смысл создать новое при следующей отправке.
        if (description.indexOf("message to edit not found") >= 0 ||
            description.indexOf("message can't be edited") >= 0) {
            statusMessageID = 0;
            ESP_LOGW("TelegramBotClient", "Status message unavailable (%s) — will resend",
                     description.c_str());
        }
    }
    // Сетевой сбой (!result) id не трогает: сообщение цело, следующий цикл
    // отредактирует его как обычно.

    // Пишем не чаще раза в минуту, чтобы не вытеснять журнал на 256 записей.
    static uint32_t s_lastEditErrorMs = 0;
    const uint32_t now = millis();
    if (s_lastEditErrorMs == 0 || (now - s_lastEditErrorMs) > 60000) {
        s_lastEditErrorMs = now;
        logTelegramSendFailure("editText", result);
    }
}

void TelegramBotClient::sendHello() {
    static const String version = "v" + String(APP_VERSION);

    const std::string apiVersion = SsvcSettings::init().getSsvcApiVersion();
    std::ostringstream msgText;
    msgText << "👋 <b>Привет! Это SSVC open connect</b>\n\n"
            << "📦 <b>Версия OpenConnect:</b> " << version.c_str() << "\n"
            << "🤖 <b>Версия SSVC:</b> " << SsvcSettings::init().getSsvcVersion() << "\n";

    if (!apiVersion.empty()) {
        msgText << "🔌 <b>Версия API:</b> " << apiVersion;
        if (SsvcSettings::init().apiSsvcIsSupport()) {
            msgText << " (✅ <b>Совместима</b>)\n";
        } else {
            msgText << " (❌ <b>Несовместима</b>)\n"
                    << "    Требуется версия: <b>" << SSVC_API_VERSION_MIN << "</b> или выше.\n"
                    << "    <a href=\"https://smartmodule.ru/portfolio/0059_v2/\">Обновите прошивку на сайте производителя.</a>\n";
        }
    } else {
        msgText << "🔌 <b>Версия API не загружена</b>\n";
    }

    msgText << "🖥️ <b>Адрес:</b> http://" << WiFi.localIP().toString().c_str() << "\n";

    const std::string helloBody = msgText.str();

    fb::Message msg;
    msg.mode = fb::Message::Mode::HTML;
    msg.text = helloBody.c_str();
    msg.chatID = fb::ID(chatID);

    constexpr int kHelloAttempts = 3;
    for (int attempt = 1; attempt <= kHelloAttempts; ++attempt) {
        fb::Result result = _bot.sendMessage(msg);
        if (result && !result.isError()) {
            if (attempt > 1) {
                ESP_LOGI("TelegramBotClient", "Hello sent OK on attempt %d", attempt);
            }
            return;
        }
        logTelegramSendFailure("sendHello", result);
        if (attempt < kHelloAttempts) {
            vTaskDelay(pdMS_TO_TICKS(2000));
        }
    }
}

bool TelegramBotClient::isReadiness()
{
    return bot()._apiReady;
}
