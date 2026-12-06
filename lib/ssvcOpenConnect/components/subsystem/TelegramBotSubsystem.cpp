//
// Created by Admin on 23.01.2026.
#include "TelegramBotSubsystem.h"
#include "external/telegramm/TelegramBotClient.h"
#include "core/TlsHeap/TlsHeapAllocator.h"

namespace {

void onTelegramBootDone(const bool ok, void* ctx) {
    auto* self = static_cast<TelegramBotSubsystem*>(ctx);
    if (!self) return;
    if (ok) {
        self->markEnabled();
        ESP_LOGI("TelegramBotSubsystem", "Telegram Bot ready");
    } else {
        // Не выключаем подсистему: недоступность api.telegram.org, сбой DNS или
        // нехватка памяти для TLS — временные причины. Клиент повторит попытку
        // в фоне, а выбранное пользователем состояние останется включённым.
        // Раньше здесь вызывался disableSubsystem(), и один неудачный getMe
        // навсегда сбрасывал telegram_bot=false в NVS — из-за этого включение
        // тумблера «не срабатывало» после перезагрузки.
        ESP_LOGW("TelegramBotSubsystem",
                 "Telegram API is not reachable yet — retrying in background");
    }
}

}  // namespace

void TelegramBotSubsystem::initialize() {
    if (!_initialized) {
        ESP_LOGI("TelegramBotSubsystem", "Initializing Telegram Bot subsystem");
        bot = &TelegramBotClient::bot();
        // isReadiness проверяется после init() — здесь только регистрируем указатель.
        _initialized = (bot != nullptr);
        if (!_initialized) {
            ESP_LOGE("TelegramBotSubsystem", "TelegramBotClient singleton unavailable");
        }
    }
}

void TelegramBotSubsystem::enable() {
    if (!_initialized) {
        ESP_LOGD("TelegramBotSubsystem", "Subsystem not initialized!");
        return;
    }

    _enabled = true;

    // Проверяем PSRAM до старта клиента: TLS-сессия занимает ~45 КБ, и от того,
    // уйдут ли буферы во внешнюю память, зависит, останется ли устройству
    // чем работать. При отсутствии PSRAM сообщаем о проблеме пользователю.
    if (!tls_heap::installPsramAllocator()) {
        tls_heap::reportMissingPsram();
    }

    // Готовности мало: после disable() клиент сбрасывает _apiReady не сразу,
    // а _runRequested — сразу. Проверять только isApiReady() нельзя: быстрый
    // enable() после disable() вернулся бы, не запустив воркер, и подсистема
    // осталась бы «включённой» с мёртвым ботом до перезагрузки.
    if (bot->isApiReady() && bot->isWorkerRunning()) {
        return;
    }

    TelegramSettingsService* settingsService = TelegramSettingsService::getInstance();
    if (!settingsService) {
        ESP_LOGE("TelegramBotSubsystem", "Failed to get TelegramSettingsService instance!");
        return;
    }

    if (bot->isBootInProgress()) {
        ESP_LOGD("TelegramBotSubsystem", "Boot already in progress");
        return;
    }

    ESP_LOGI("TelegramBotSubsystem", "Starting Telegram Bot (background boot)");
    // startBoot() идемпотентен: если воркер уже создан, он лишь выставит
    // _runRequested и не станет создавать вторую задачу.
    if (!bot->startBoot(settingsService, onTelegramBootDone, this)) {
        ESP_LOGE("TelegramBotSubsystem", "Failed to start Telegram Bot worker");
    }
}

void TelegramBotSubsystem::disable() {
    ESP_LOGI("TelegramBotSubsystem", "Disabling...");
    if (bot) {
        bot->shutoff();
    }
    _enabled = false;
}
