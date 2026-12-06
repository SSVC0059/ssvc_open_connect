#include "TelegramBotHandler.h"

#include "core/StatefulServices/TelegramSettingsService/TelegramSettingsService.h"
#include "core/SubsystemManager/SubsystemManager.h"
#include "external/telegramm/TelegramBotClient.h"

namespace {

/**
 * Убирает управляющие байты и окружающие пробелы.
 *
 * Токен из BotFather и числовой chat_id не содержат C0/DEL, но при вставке
 * из буфера туда попадают переводы строк и другие невидимые байты. Если
 * сохранить их как есть, GET /rest/telegram/config отдаёт невалидный JSON
 * и браузер показывает "Bad control character in string literal".
 */
String sanitizeTelegramValue(const String& value)
{
    String clean;
    clean.reserve(value.length());
    for (std::size_t i = 0; i < value.length(); ++i) {
        const unsigned char c = static_cast<unsigned char>(value[i]);
        if (c >= 0x20 && c != 0x7F) {
            clean += static_cast<char>(c);
        }
    }
    clean.trim();
    return clean;
}

} // namespace

TelegramBotHandler::TelegramBotHandler()
= default;

void TelegramBotHandler::settings(AsyncWebServerRequest* request)
{
    AsyncJsonResponse* response = new AsyncJsonResponse();
    JsonObject root = response->getRoot();

    ESP_LOGI(TAG, "TelegramBot::setToken");

    const std::string subsystemName = "telegram_bot";
    const bool enable = SubsystemManager::instance().isSubsystemEnabled(subsystemName);
    root["enable"] = enable;
    root["subsystem_name"] = subsystemName.c_str();
    if (enable) {
        root["status"] = "ok";
    } else {
        root["status"] = "telegram_bot disable";
        response->setLength();
        String str;
        serializeJson(root, str);
        request->send(423, "application/json", str);
        delete response;
        return;
    }
    response->setLength();
    request->send(response);
}

void TelegramBotHandler::updateSettings(AsyncWebServerRequest* request, JsonVariant& json)
{
    AsyncJsonResponse* response = new AsyncJsonResponse();
    JsonObject root = response->getRoot();
    bool result = false;
    bool tokenUpdated = false;
    bool chatIdUpdated = false;
    bool hasToken = false;
    bool hasChatId = false;
    String token;
    String chat_id;

    if (!json.is<JsonObject>()) {
        request->send(400, "text/plain", "Invalid JSON format");
        delete response;
        return;
    }

    // Сначала валидируем оба поля и только потом пишем в сервис: иначе запрос
    // с валидным токеном и пустым Chat ID уже сохранял токен, но отвечал 400.
    if (json["token"].is<std::string>()) {
        token = sanitizeTelegramValue(json["token"].as<String>());
        if (token.isEmpty()) {
            root["result"] = false;
            root["error"] = "empty_token";
            response->addHeader("Cache-Control", "no-store");
            response->setLength();
            String str;
            serializeJson(root, str);
            request->send(400, "application/json", str);
            delete response;
            return;
        }
        hasToken = true;
    }

    if (json["chat_id"].is<const char*>() || json["chat_id"].is<std::string>()) {
        chat_id = sanitizeTelegramValue(json["chat_id"].as<String>());
        if (chat_id.isEmpty()) {
            root["result"] = false;
            root["error"] = "empty_chat_id";
            response->addHeader("Cache-Control", "no-store");
            response->setLength();
            String str;
            serializeJson(root, str);
            request->send(400, "application/json", str);
            delete response;
            return;
        }
        hasChatId = true;
    } else if (!json["chat_id"].isNull()) {
        char buf[24];
        snprintf(buf, sizeof(buf), "%lld", (long long)json["chat_id"].as<int64_t>());
        chat_id = buf;
        hasChatId = true;
    }

    if (hasToken) {
        ESP_LOGD(TAG, "Received token (%u chars)", static_cast<unsigned>(token.length()));
        TelegramBotClient::bot().setBotToken(token);
        tokenUpdated = true;
        result = true;
    }

    if (hasChatId) {
        // Сам Chat ID в лог не пишем: это персональный идентификатор.
        ESP_LOGD(TAG, "Received chat_id (%u chars)",
                 static_cast<unsigned>(chat_id.length()));
        TelegramBotClient::bot().setChatID(chat_id);
        chatIdUpdated = true;
        result = true;
    }

    root["result"] = result;
    if (!result) {
        ESP_LOGD(TAG, "No valid settings provided");
        response->addHeader("Cache-Control", "no-store");
        response->setLength();
        String str;
        serializeJson(root, str);
        request->send(400, "application/json", str);
        delete response;
        return;
    }
    // Значения token/chat_id в лог не попадают: они дают доступ к боту.
    ESP_LOGI(TAG, "Telegram settings saved (token=%s, chat_id=%s)",
             tokenUpdated ? "updated" : "unchanged",
             chatIdUpdated ? "updated" : "unchanged");
    response->addHeader("Cache-Control", "no-store");
    response->setLength();
    request->send(response);
}

void TelegramBotHandler::getSettings(AsyncWebServerRequest* request)
{
    AsyncJsonResponse* response = new AsyncJsonResponse();
    JsonObject root = response->getRoot();

    // Источник истины — сохранённые настройки, а не runtime-поля клиента:
    // при выключенной подсистеме бот ещё не запускался и его token пуст,
    // хотя в /config/telegram.json токен уже может быть сохранён.
    //
    // Сам токен не возвращается: он даёт полный доступ к боту. Интерфейсу
    // достаточно знать, задан ли он (token_set), чтобы не требовать повторный
    // ввод при каждом сохранении Chat ID.
    String chat_id;
    bool tokenSet = false;
    if (TelegramSettingsService* settings = TelegramSettingsService::getInstance()) {
        settings->read([&](const TelegramSettings& value) {
            tokenSet = !sanitizeTelegramValue(value.botToken).isEmpty();
            chat_id = sanitizeTelegramValue(value.chatId);
        });
    } else {
        tokenSet = !sanitizeTelegramValue(TelegramBotClient::bot().getBotToken()).isEmpty();
        chat_id = sanitizeTelegramValue(TelegramBotClient::bot().getChatId());
    }

    root["token_set"] = tokenSet;
    root["chat_id"] = chat_id.c_str();
    response->addHeader("Cache-Control", "no-store");
    response->setLength();
    request->send(response);
}

bool TelegramBotHandler::checkSubsystemEnabled()
{
    return true;
}
