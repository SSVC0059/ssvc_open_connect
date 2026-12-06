#ifndef SSVC_OPEN_CONNECT_DEBUG_LOG_CAPTURE_H
#define SSVC_OPEN_CONNECT_DEBUG_LOG_CAPTURE_H

/**
 * Принудительно подключаемый заголовок (-include).
 *
 * Зачем: CONFIG_ARDUHAL_ESP_LOG=1 заменяет ESP_LOGx на Arduino log_i/log_w/log_e,
 * а те пишут через log_printf → ets_printf, минуя esp_log_set_vprintf. Линкерный
 * --wrap=log_printf уже занят libesp_diagnostics (esp_diagnostics_log_hook.c),
 * поэтому перехватываем сами макросы: после Arduino.h снимаем ESP_LOGx и
 * направляем их в debug_log_capture_line(), которая кладёт строку в DebugLog и
 * печатает её через оригинальный log_printf.
 *
 * Для C-файлов заголовок пуст: Arduino.h — C++.
 */

#ifdef __cplusplus

#include <Arduino.h>

#ifndef FT_DEBUG_LOG
#define FT_DEBUG_LOG 0
#endif

#if FT_DEBUG_LOG

extern "C" void debug_log_capture_line(char level, const char* tag, const char* file, int line,
                                       const char* func, const char* format, ...);

#undef ESP_LOGE
#undef ESP_LOGW
#undef ESP_LOGI
#undef ESP_LOGD
#undef ESP_LOGV

#if ARDUHAL_LOG_LEVEL >= ARDUHAL_LOG_LEVEL_ERROR
#define ESP_LOGE(tag, format, ...)                                                              \
    debug_log_capture_line('E', tag, __FILE__, __LINE__, __func__, format, ##__VA_ARGS__)
#else
#define ESP_LOGE(tag, format, ...) \
    do {                           \
    } while (0)
#endif

#if ARDUHAL_LOG_LEVEL >= ARDUHAL_LOG_LEVEL_WARN
#define ESP_LOGW(tag, format, ...)                                                              \
    debug_log_capture_line('W', tag, __FILE__, __LINE__, __func__, format, ##__VA_ARGS__)
#else
#define ESP_LOGW(tag, format, ...) \
    do {                           \
    } while (0)
#endif

#if ARDUHAL_LOG_LEVEL >= ARDUHAL_LOG_LEVEL_INFO
#define ESP_LOGI(tag, format, ...)                                                              \
    debug_log_capture_line('I', tag, __FILE__, __LINE__, __func__, format, ##__VA_ARGS__)
#else
#define ESP_LOGI(tag, format, ...) \
    do {                           \
    } while (0)
#endif

#if ARDUHAL_LOG_LEVEL >= ARDUHAL_LOG_LEVEL_DEBUG
#define ESP_LOGD(tag, format, ...)                                                              \
    debug_log_capture_line('D', tag, __FILE__, __LINE__, __func__, format, ##__VA_ARGS__)
#else
#define ESP_LOGD(tag, format, ...) \
    do {                           \
    } while (0)
#endif

#if ARDUHAL_LOG_LEVEL >= ARDUHAL_LOG_LEVEL_VERBOSE
#define ESP_LOGV(tag, format, ...)                                                              \
    debug_log_capture_line('V', tag, __FILE__, __LINE__, __func__, format, ##__VA_ARGS__)
#else
#define ESP_LOGV(tag, format, ...) \
    do {                           \
    } while (0)
#endif

#endif // FT_DEBUG_LOG

#endif // __cplusplus

#endif // SSVC_OPEN_CONNECT_DEBUG_LOG_CAPTURE_H
