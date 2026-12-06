#include "TlsHeapAllocator.h"

#include <Arduino.h>
#include <esp_heap_caps.h>
#include <mbedtls/platform.h>

namespace tls_heap {
namespace {

// Блоки такого размера и больше — это буферы TLS-записей (16 КБ каждый)
// и крупные структуры рукопожатия. Их выносим в PSRAM.
constexpr size_t kPsramThreshold = 1024;

bool g_installed = false;
ReportFn g_reporter = nullptr;

void* tlsCallocInternal(size_t count, size_t size) {
    if (count == 0 || size == 0) {
        return nullptr;
    }
    // Переполнение size_t: mbedTLS так не запрашивает, но проверить дешевле,
    // чем потом искать повреждение кучи.
    if (count > (SIZE_MAX / size)) {
        return nullptr;
    }
    const size_t bytes = count * size;

    void* block = nullptr;
    if (bytes >= kPsramThreshold) {
        // MALLOC_CAP_8BIT обязателен: TLS пишет побайтово, а не словами.
        block = heap_caps_calloc(1, bytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    }
    if (block == nullptr) {
        // PSRAM нет или она кончилась — прежнее поведение IDF.
        block = heap_caps_calloc(1, bytes, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    }
    return block;
}

void tlsFree(void* ptr) {
    if (ptr == nullptr) {
        return;
    }
    // heap_caps_free определяет область по адресу, поэтому один free
    // обслуживает и internal, и PSRAM-блоки.
    heap_caps_free(ptr);
}

}  // namespace

void setReporter(ReportFn fn) {
    g_reporter = fn;
}

bool psramAvailable() {
    return psramFound() && ESP.getPsramSize() > 0;
}

void reportMissingPsram() {
    // Отсутствие PSRAM не смертельно: TLS продолжит работать из internal RAM,
    // если там хватит места. Но 45 КБ на сессию — большая доля бюджета,
    // поэтому сообщаем явно и в журнал, и в интерфейс. Повторные включения
    // подсистемы не должны заваливать пользователя одинаковыми уведомлениями.
    static bool s_reported = false;
    if (s_reported) {
        return;
    }
    s_reported = true;

    const char* title = "PSRAM не найдена";
    const char* detail =
        "TLS-буферы Telegram останутся во внутренней RAM (~45 КБ). "
        "Освободите память или отключите другой мессенджер.";
    ESP_LOGE("TlsHeap", "%s: %s", title, detail);
    if (g_reporter != nullptr) {
        g_reporter(title, detail);
    }
}

bool installPsramAllocator() {
    if (g_installed) {
        return true;
    }
    if (!psramAvailable()) {
        ESP_LOGW("TlsHeap", "PSRAM not found — mbedTLS keeps using internal RAM");
        return false;
    }
    // mbedtls_platform_set_calloc_free только записывает два указателя
    // (см. platform.c), память под это не нужна и ошибок не возвращает.
    const int rc = mbedtls_platform_set_calloc_free(tlsCallocInternal, tlsFree);
    if (rc != 0) {
        ESP_LOGE("TlsHeap", "mbedtls_platform_set_calloc_free failed: %d", rc);
        return false;
    }
    g_installed = true;
    ESP_LOGI("TlsHeap", "mbedTLS: blocks >= %u B -> PSRAM (free internal=%u, free psram=%u)",
             static_cast<unsigned>(kPsramThreshold),
             static_cast<unsigned>(
                 heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)),
             static_cast<unsigned>(heap_caps_get_free_size(MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)));
    return true;
}

bool psramAllocatorInstalled() {
    return g_installed;
}

}  // namespace tls_heap
