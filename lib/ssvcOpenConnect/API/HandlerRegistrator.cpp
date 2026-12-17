#include "HandlerRegistrator.h"
#include <AsyncJson.h>
#include <Features.h>
#include "handlers/VkBot/VkBotHandler.h"
#include "core/SsvcCommandsQueue.h"
#include "core/SsvcLogProtocol/SsvcLogProtocol.h"
#include "core/SsvcSettings/SsvcSettings.h"

#include <cstdlib>
#include <limits>

#define TAG "HandlerRegistrar"

HandlerRegistrator::HandlerRegistrator(AsyncWebServer& server,
                                 SecurityManager* securityManager,
                                 SettingsHandler& settingsHandler,
                                 CommandHandler& commandHandler,
                                 SensorHandler& sensorHandler,
                                 TelegramBotHandler& telegramBot,
                                 SubsystemHandler& subsystemHandler,
                                 OpenConnectHandler& openConnectHandler,
                                 ProfileHandler& profileHandler,
                                 FileHandler& fileHandler)
    : _server(server),
      _securityManager(securityManager),
      _settingsHandler(settingsHandler),
      _commandHandler(commandHandler),
      _sensorHandler(sensorHandler),
      _telegramBot(telegramBot),
      _subsystemHandler(subsystemHandler),
      _openConnectHandler(openConnectHandler),
      _profileHandler(profileHandler),
      _fileHandler(fileHandler)
{}

void HandlerRegistrator::registerAllHandlers() const
{
    ESP_LOGI(TAG, "Registering all HTTP handlers");

    registerSettingsHandlers();
    registerCommandHandlers();
    registerSensorHandlers();
    registerTelegramBot();
    registerVkBot();
    registerSubsystemHandler();
    registerTelegramBotHandler();
    registerProfileHandler();
    registerFileHandler();
    registerLogHandlers();
    registerDebugHandlers();

    ESP_LOGI(TAG, "All HTTP handlers registered successfully");
}

void HandlerRegistrator::registerSettingsHandlers() const
{
    _server.on("/rest/settings", HTTP_PUT,
              _securityManager->wrapCallback(
                  [](AsyncWebServerRequest* request, JsonVariant& json) {
                      SettingsHandler::updateSettings(request, json);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/settings", HTTP_GET,
      _securityManager->wrapRequest(
          [](AsyncWebServerRequest* request) {
              SettingsHandler::getSettings(request);
          },
          AuthenticationPredicates::IS_AUTHENTICATED));
}

void HandlerRegistrator::registerCommandHandlers() const
{
    _server.on("/rest/commands", HTTP_POST,
              _securityManager->wrapCallback(
                  [](AsyncWebServerRequest* request, JsonVariant& json) {
                      CommandHandler::handleCommand(request, json);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    // GET /rest/commands/{id}: судьба команды по commandId из ответа POST.
    // Путь заканчивается на "/*" — матчер Prefix с базой "/rest/commands/",
    // поэтому POST /rest/commands не задевается (к тому же canHandle сверяет
    // метод), а GET /rest/commands/ попадает сюда с пустым id и получает 400.
    // Завершающего слеша в базе нет — иначе поведение разошлось бы (§ H.1.6).
    _server.on("/rest/commands/*", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      CommandHandler::getCommand(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));
}

void HandlerRegistrator::registerSensorHandlers() const
{
    _server.on("/rest/sensors/zone", HTTP_PUT,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      SensorHandler::updateSensorZone(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));
}


void HandlerRegistrator::registerTelegramBot() const
{

    // Токен бота даёт полный доступ к боту, поэтому и чтение, и запись —
    // только для администратора. Раньше здесь стоял IS_AUTHENTICATED, и
    // любой пользователь с валидным JWT мог прочитать или подменить токен.
    _server.on("/rest/telegram/config", HTTP_PUT,
      _securityManager->wrapCallback(
          [](AsyncWebServerRequest* request, JsonVariant& json) {
              TelegramBotHandler::updateSettings(request, json);
          },
          AuthenticationPredicates::IS_ADMIN));


    _server.on("/rest/telegram/config", HTTP_GET,
    _securityManager->wrapRequest(
      [](AsyncWebServerRequest* request) {
          TelegramBotHandler::getSettings(request);
      },
      AuthenticationPredicates::IS_ADMIN));

}

void HandlerRegistrator::registerVkBot() const
{
#if FT_ENABLED(FT_VK_BOT)
    _server.on("/rest/vk/config", HTTP_PUT,
      _securityManager->wrapCallback(
          [](AsyncWebServerRequest* request, JsonVariant& json) {
              VkBotHandler::updateSettings(request, json);
          },
          AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/vk/config", HTTP_GET,
    _securityManager->wrapRequest(
      [](AsyncWebServerRequest* request) {
          VkBotHandler::getSettings(request);
      },
      AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/vk/peers", HTTP_POST,
              _securityManager->wrapCallback(
                  [](AsyncWebServerRequest* request, JsonVariant& json) {
                      VkBotHandler::listConversationPeers(request, json);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));
#endif
}

void HandlerRegistrator::registerSubsystemHandler() const
{
    _server.on("/rest/subsystem", HTTP_GET,
          _securityManager->wrapRequest(
              [](AsyncWebServerRequest* request) {
                  SubsystemHandler::getStatus(request);
              },
              AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/subsystem", HTTP_PUT,
      _securityManager->wrapCallback(
          [](AsyncWebServerRequest* request, JsonVariant& json) {
             SubsystemHandler::state(request, json);
          },
          AuthenticationPredicates::IS_AUTHENTICATED
      )
    );
}

void HandlerRegistrator::registerTelegramBotHandler() const
{
    _server.on("/rest/oc/info", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getInfo(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    // Агрегированный снимок состояния (info + telemetry + status + sensor + faults).
    // Путь без завершающего слеша: клиент обращается ровно к /rest/oc/snapshot.
    // Только IS_ADMIN: /rest/telemetry и /rest/sensor в прошивке admin-only, иначе
    // снимок стал бы обходом прав для гостя.
    _server.on("/rest/oc/snapshot", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getSnapshot(request);
                  },
                  AuthenticationPredicates::IS_ADMIN));

    _server.on("/rest/oc/hardware-config", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getHardwareConfig(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/oc/hardware-config", HTTP_PUT,
              _securityManager->wrapCallback(
                  [](AsyncWebServerRequest* request, JsonVariant& json) {
                      OpenConnectHandler::putHardwareConfig(request, json);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/oc/general-settings", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getGeneralSettings(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    // Режим «Только чтение» — общая политика записи для всех каналов:
    // менять её может только администратор (гостю доступно лишь чтение).
    _server.on("/rest/oc/general-settings", HTTP_PUT,
              _securityManager->wrapCallback(
                  [](AsyncWebServerRequest* request, JsonVariant& json) {
                      OpenConnectHandler::putGeneralSettings(request, json);
                  },
                  AuthenticationPredicates::IS_ADMIN));

    _server.on("/rest/oc/hardware-faults", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getHardwareFaults(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    // Калибровка барометра SSVC по BMP581: оба прибора должны стоять в одной
    // среде. POST без тела — значения читаются с самих приборов; принимать их
    // от клиента значило бы позволить записать произвольную поправку.
    _server.on("/rest/oc/pressure/calibrate", HTTP_POST,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::postPressureCalibrate(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/oc/xkc25/status", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getXkc25Status(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    // Результат асинхронного шага verify_return: POST только ставит задание (202),
    // терминальное состояние забирается этим запросом.
    _server.on("/rest/oc/xkc25/verify-status", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getXkc25VerifyStatus(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/oc/xkc25/calibrate", HTTP_POST,
              _securityManager->wrapCallback(
                  [](AsyncWebServerRequest* request, JsonVariant& json) {
                      OpenConnectHandler::postXkc25Calibrate(request, json);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/oc/relay/capabilities", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getRelayCapabilities(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));
    _server.on("/rest/oc/relay/metadata", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getRelayMetadata(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/oc/relay/state", HTTP_GET,
              _securityManager->wrapRequest(
                  [](AsyncWebServerRequest* request) {
                      OpenConnectHandler::getRelayState(request);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/oc/relay/override", HTTP_POST,
              _securityManager->wrapCallback(
                  [](AsyncWebServerRequest* request, JsonVariant& json) {
                      OpenConnectHandler::postRelayOverride(request, json);
                  },
                  AuthenticationPredicates::IS_AUTHENTICATED));
}

void HandlerRegistrator::registerProfileHandler() const
{
    // Важно: более длинные пути ДО /rest/profiles. Иначе ESPAsyncWebServer сопоставляет
    // GET /rest/profiles первым и запросы к /rest/profiles/content и /rest/profiles/active
    // попадают в handleGetProfiles (список метаданных как JSON-массив), а не в нужные обработчики.

    // GET /rest/profiles/active - Get the ID of the active profile
    _server.on("/rest/profiles/active", HTTP_GET,
                _securityManager->wrapRequest([](AsyncWebServerRequest* request) {
                    ProfileHandler::handleGetActiveProfile(request);
        }, AuthenticationPredicates::IS_AUTHENTICATED));

    // GET /rest/profiles/content - Get full content of a specific profile (ID in query param)
    _server.on("/rest/profiles/content", HTTP_GET,
                _securityManager->wrapRequest([](AsyncWebServerRequest* request) {
                    ProfileHandler::handleGetProfileContent(request);
                }, AuthenticationPredicates::IS_AUTHENTICATED));

    // GET /rest/profiles - Get list of all profiles (metadata)
    _server.on("/rest/profiles", HTTP_GET,
                _securityManager->wrapRequest(
                        [](AsyncWebServerRequest* request) {
                            ProfileHandler::handleGetProfiles(request);
                        }, AuthenticationPredicates::IS_AUTHENTICATED));

    // Важно: все специфические POST-пути /rest/profiles/* регистрируются ДО общего
    // POST /rest/profiles, потому что AsyncURIMatcher в режиме BackwardCompatible
    // сопоставляет "/rest/profiles" с любым путём вида "/rest/profiles/*".
    // Если POST /rest/profiles зарегистрирован раньше, он перехватит запросы к
    // /rest/profiles/set-active, /rest/profiles/copy и т.д., вызывая ошибку 400.

    // POST /rest/profiles/content - Update profile content
    _server.on("/rest/profiles/content", HTTP_POST,
            _securityManager->wrapCallback([](AsyncWebServerRequest* request, JsonVariant& json) {
                ProfileHandler::handleUpdateProfileContent(request, json);
            }, AuthenticationPredicates::IS_AUTHENTICATED));

    // POST /rest/profiles/set-active - Set a profile as active and apply it (ID in body)
    _server.on("/rest/profiles/set-active", HTTP_POST,
        _securityManager->wrapCallback([](AsyncWebServerRequest* request, JsonVariant& json) {
            ProfileHandler::handleSetActiveAndApplyProfile(request, json);
        }, AuthenticationPredicates::IS_AUTHENTICATED));

    // POST /rest/profiles/copy - Copy a profile (source ID and new name in body)
    _server.on("/rest/profiles/copy", HTTP_POST,
                _securityManager->wrapCallback([](AsyncWebServerRequest* request, JsonVariant& json) {
                    ProfileHandler::handleCopyProfile(request, json);
                }, AuthenticationPredicates::IS_AUTHENTICATED));

    // POST /rest/profiles/save - Save current settings to a profile (ID in body)
    _server.on("/rest/profiles/save", HTTP_POST,
        _securityManager->wrapCallback([](AsyncWebServerRequest* request, JsonVariant& json) {
            ProfileHandler::handleSaveSettingsToProfile(request, json);
        }, AuthenticationPredicates::IS_AUTHENTICATED));

    // POST /rest/profiles - Create a new profile (generic path — must be LAST among POSTs)
    _server.on("/rest/profiles", HTTP_POST,
                _securityManager->wrapCallback([](AsyncWebServerRequest* request, JsonVariant& json) {
                    ProfileHandler::handleCreateProfile(request, json);
                }, AuthenticationPredicates::IS_AUTHENTICATED));

    // PUT /rest/profiles/meta - Update profile metadata (e.g., name) (ID and new name in body)
    _server.on("/rest/profiles/meta", HTTP_PUT,
        _securityManager->wrapCallback([](AsyncWebServerRequest* request, JsonVariant& json) {
            ProfileHandler::handleUpdateProfileMeta(request, json);
        }, AuthenticationPredicates::IS_AUTHENTICATED));

    // DELETE /rest/profiles/delete - Delete a profile (ID in body)
    _server.on("/rest/profiles/delete", HTTP_DELETE,
            _securityManager->wrapCallback([](AsyncWebServerRequest* request, JsonVariant& json) {
                ProfileHandler::handleDeleteProfile(request, json);
            }, AuthenticationPredicates::IS_AUTHENTICATED));
}

void HandlerRegistrator::registerFileHandler() const
{
    _fileHandler.registerHandlers(_server, _securityManager);
}

void HandlerRegistrator::registerDebugHandlers() const
{
    // Маршруты admin-only и exact; при FT_DEBUG_LOG=0 регистрация внутри
    // DebugHandler::registerHandlers сама ничего не делает.
    DebugHandler::registerHandlers(_server, _securityManager);
}

void HandlerRegistrator::registerLogHandlers() const
{
    const auto statusName = [](const SsvcLogProtocol::Status status) -> const char* {
        switch (status) {
        case SsvcLogProtocol::Status::IDLE:
            return "idle";
        case SsvcLogProtocol::Status::LIST_RECEIVED:
            return "list";
        case SsvcLogProtocol::Status::COMPLETED:
            return "completed";
        case SsvcLogProtocol::Status::ERROR:
            return "error";
        default:
            // Все состояния «в работе» (резерв, ожидание LIST/START, приём,
            // дренирование) отдаются как receiving: UI продолжает опрос, а не
            // подменяет прогресс устаревшим списком.
            return "receiving";
        }
    };

    // Готовый журнал удерживается в памяти ограниченное время: иначе до
    // LOG_TOTAL_RAW_MAX байт остаются занятыми, пока клиент не запросит иное.
    constexpr unsigned long kCompletedHoldMs = 5UL * 60UL * 1000UL;

    // Точный матчер обязателен. Обычная строка даёт BackwardCompatible-матчер
    // (`_value == path || path.startsWith(_value + "/")`), а этот обработчик
    // зарегистрирован раньше "/rest/logs/*". Тогда GET /rest/logs/72 попадал бы
    // сюда и вместо файла возвращал список (200 + files), из-за чего клиент
    // показывал «Контроллер вернул не CSV». С exact-матчером специфичный путь
    // /rest/logs/<id> достаётся обработчику файла.
    _server.on(AsyncURIMatcher::exact("/rest/logs"), HTTP_GET,
               _securityManager->wrapRequest(
                   [statusName](AsyncWebServerRequest* request) {
                       if (!SsvcApiCapabilities::featureAvailable(
                               SsvcSettings::init().getSsvcApiVersionCode(),
                               SsvcApiCapabilities::FEATURE_GET_LOG)) {
                           // Отказ сообщает, чего именно не хватает: UI показывает
                           // «требуется API x.y, устройство сообщает z».
                           const String requiredApi =
                               SsvcUartApiSpec::formatApiVersion(SsvcApiCapabilities::featureMinVersion(
                                       SsvcApiCapabilities::FEATURE_GET_LOG))
                                   .c_str();
                           const String deviceApi = SsvcSettings::init().getSsvcApiVersion().c_str();
                           request->send(409, "application/json",
                                         String("{\"error\":\"api_version_unsupported\","
                                                "\"feature\":\"get_log\",\"required_api\":\"") +
                                             requiredApi + "\",\"device_api\":\"" + deviceApi + "\"}");
                           return;
                       }

                       auto& transfer = SsvcLogProtocol::getTransfer();
                       // Deadline незавершённых ожиданий проверяется до чтения
                       // снимка: зависший LIST не должен выглядеть активным.
                       transfer.checkTimeout(millis());
                       transfer.releaseExpiredResult(millis(), kCompletedHoldMs);

                       const bool statusOnly = request->hasParam("statusOnly");
                       const bool refresh = request->hasParam("refresh");

                       if (refresh && transfer.isFileSession()) {
                           // Явное обновление списка не вытесняет активную файловую
                           // сессию: её reset() потерял бы прогресс передачи.
                           request->send(409, "application/json",
                                         R"({"error":"log_transfer_busy"})");
                           return;
                       }

                       // GET без параметров остаётся совместимым: список запрашивается
                       // только из IDLE. statusOnly — чистый snapshot без новой
                       // команды, refresh — явный повторный запрос списка.
                       const bool needList =
                           !statusOnly &&
                           (refresh || transfer.snapshot().status == SsvcLogProtocol::Status::IDLE);

                       if (needList) {
                           const SsvcLogProtocol::ReserveResult reserved =
                               transfer.reserveList(millis());
                           if (reserved == SsvcLogProtocol::ReserveResult::Busy) {
                               // Занято файловой сессией или дренированием: новый
                               // список её не вытесняет.
                               request->send(409, "application/json",
                                             R"({"error":"log_transfer_busy"})");
                               return;
                           }
                           if (reserved == SsvcLogProtocol::ReserveResult::Accepted &&
                               !SsvcCommandsQueue::getQueue().getLog("", transfer.generation())) {
                               // Резерв сделан до постановки команды; при отказе
                               // очереди он снимается, и клиент получает причину.
                               transfer.releaseReservation();
                               request->send(503, "application/json",
                                             R"({"error":"queue_full"})");
                               return;
                           }
                       }

                       const SsvcLogProtocol::Snapshot snap = transfer.snapshot();
                       JsonDocument response;
                       response["status"] = statusName(snap.status);
                       response["total"] = snap.totalChunks;
                       response["received"] = snap.receivedChunks;
                       if (!snap.error.empty()) {
                           response["error"] = snap.error;
                       }
                       if (snap.status == SsvcLogProtocol::Status::LIST_RECEIVED) {
                           JsonArray files = response["files"].to<JsonArray>();
                           for (const auto& file : snap.files) {
                               files.add(file);
                           }
                       }
                       String serialized;
                       serializeJson(response, serialized);
                       request->send(200, "application/json", serialized);
                   },
                   AuthenticationPredicates::IS_AUTHENTICATED));

    _server.on("/rest/logs/*", HTTP_GET,
               _securityManager->wrapRequest(
                   [statusName](AsyncWebServerRequest* request) {
                       const String prefix = "/rest/logs/";
                       const String process = request->url().substring(prefix.length());
                       char* end = nullptr;
                       const long processNumber = std::strtol(process.c_str(), &end, 10);
                       if (end == process.c_str() || *end != '\0' || processNumber <= 0 ||
                           processNumber > std::numeric_limits<int>::max()) {
                           request->send(400, "application/json", R"({"error":"invalid_process_id"})");
                           return;
                       }

                       if (!SsvcApiCapabilities::featureAvailable(
                               SsvcSettings::init().getSsvcApiVersionCode(),
                               SsvcApiCapabilities::FEATURE_GET_LOG)) {
                           // Отказ сообщает, чего именно не хватает: UI показывает
                           // «требуется API x.y, устройство сообщает z».
                           const String requiredApi =
                               SsvcUartApiSpec::formatApiVersion(SsvcApiCapabilities::featureMinVersion(
                                       SsvcApiCapabilities::FEATURE_GET_LOG))
                                   .c_str();
                           const String deviceApi = SsvcSettings::init().getSsvcApiVersion().c_str();
                           request->send(409, "application/json",
                                         String("{\"error\":\"api_version_unsupported\","
                                                "\"feature\":\"get_log\",\"required_api\":\"") +
                                             requiredApi + "\",\"device_api\":\"" + deviceApi + "\"}");
                           return;
                       }

                       auto& transfer = SsvcLogProtocol::getTransfer();
                       const std::string expectedName = process.c_str() + std::string(".CSV");
                       transfer.checkTimeout(millis());
                       transfer.releaseExpiredResult(millis(), kCompletedHoldMs);

                       // Резерв до enqueue: повторный запрос того же файла получает
                       // текущий статус без новой команды, чужой запрос — 409.
                       const SsvcLogProtocol::ReserveResult reserved =
                           transfer.reserveFile(static_cast<int>(processNumber), millis());

                       if (reserved == SsvcLogProtocol::ReserveResult::Unavailable) {
                           request->send(400, "application/json",
                                         R"({"error":"invalid_process_id"})");
                           return;
                       }

                       if (reserved == SsvcLogProtocol::ReserveResult::Busy) {
                           request->send(409, "application/json",
                                         R"({"error":"log_transfer_busy"})");
                           return;
                       }

                       if (reserved == SsvcLogProtocol::ReserveResult::Accepted &&
                           !SsvcCommandsQueue::getQueue().getLog(std::to_string(processNumber),
                                                                 transfer.generation())) {
                           // Очередь отказала — резерв снимается до ответа, чтобы
                           // сессия не осталась занятой без команды.
                           transfer.releaseReservation();
                           request->send(503, "application/json",
                                         R"({"error":"queue_full"})");
                           return;
                       }

                       const SsvcLogProtocol::Snapshot snap = transfer.snapshot();
                       if (snap.status == SsvcLogProtocol::Status::COMPLETED &&
                           snap.fileName == expectedName) {
                           // Копия берётся под lock, а результат остаётся в Transfer:
                           // обрыв HTTP или повторный GET того же процесса отдаёт те же
                           // байты без новой UART-команды. Ресурс освобождается при новом
                           // резерве или отмене. Пиковая память — исходный буфер плюс две
                           // копии (std::string и String ответа), поэтому куча проверяется
                           // здесь: при сборке без исключений нехватка памяти — это abort.
                           const std::size_t need =
                               snap.dataBytes * 2 + SsvcLogProtocol::LOG_HEAP_SAFETY_MARGIN;
                           if (SsvcLogProtocol::freeHeapBytes() < need) {
                               request->send(503, "application/json",
                                             R"({"error":"log_heap_low"})");
                               return;
                           }
                           const std::string data = transfer.data();
                           const String csv(data.c_str(), static_cast<unsigned int>(data.size()));
                           const String disposition =
                               String("attachment; filename=\"") + expectedName.c_str() + "\"";
                           auto* response = request->beginResponse(200, "text/csv", csv);
                           response->addHeader("Content-Disposition", disposition);
                           request->send(response);
                           return;
                       }

                       JsonDocument response;
                       response["status"] = statusName(snap.status);
                       response["total"] = snap.totalChunks;
                       response["received"] = snap.receivedChunks;
                       if (!snap.error.empty()) {
                           response["error"] = snap.error;
                       }
                       String serialized;
                       serializeJson(response, serialized);
                       request->send(202, "application/json", serialized);
                   },
                   AuthenticationPredicates::IS_AUTHENTICATED));

    // Отмена текущей передачи журнала (GET_LOG). До отправки резерв снимается,
    // после отправки сессия переходит в DRAINING: новый запрос не принимается,
    // пока не показана граница старого потока кадров.
    _server.on("/rest/logs", HTTP_DELETE,
               _securityManager->wrapRequest(
                   [statusName](AsyncWebServerRequest* request) {
                       auto& transfer = SsvcLogProtocol::getTransfer();
                       transfer.cancel();
                       const SsvcLogProtocol::Snapshot snap = transfer.snapshot();
                       JsonDocument response;
                       response["status"] = statusName(snap.status);
                       String serialized;
                       serializeJson(response, serialized);
                       request->send(200, "application/json", serialized);
                   },
                   AuthenticationPredicates::IS_AUTHENTICATED));
}
