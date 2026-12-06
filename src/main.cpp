#include "core/SsvcOpenConnect.h"
#include "core/DebugLog/DebugLog.h"
#include "core/WifiDiagnostics/WifiDiagnostics.h"
#include <esp_log.h>
#include <ESP32SvelteKit.h>
#include <ESPAsyncWebServer.h>
#include <esp_task_wdt.h>
#include <components/Led/StatusLed.h>

#define SERIAL_BAUD_RATE 115200

// #define configCHECK_FOR_STACK_OVERFLOW 2

portMUX_TYPE ssvcMux = portMUX_INITIALIZER_UNLOCKED;
SemaphoreHandle_t mutex = xSemaphoreCreateMutex();
EventGroupHandle_t eventGroup = xEventGroupCreate();

AsyncWebServer server(80);

ESP32SvelteKit esp32sveltekit(&server);

void setup() {
  // Инициализация последовательного порта
  Serial.begin(SERIAL_BAUD_RATE);

  // Лог и Wi-Fi-диагностика ставятся до ESP32SvelteKit: иначе логи инициализации
  // framework и первичный connect не попадут в RAM-кольцо/историю.
  DebugLog::instance().begin();
  WifiDiagnostics::instance().begin();

  // Вывод информации о памяти
  ESP_LOGI("main", "Total heap: %d", ESP.getHeapSize());
  ESP_LOGI("main", "Free heap: %d", ESP.getFreeHeap());
  ESP_LOGI("main", "Min free heap: %d", ESP.getMinFreeHeap());

  // Ночная CI-сборка передаёт уникальный BUILD_ID; в обычных сборках его нет.
#ifdef BUILD_ID
  ESP_LOGI("main", "Build ID: %s", BUILD_ID);
#endif

  // Настройка mDNS имени, если определено
#ifdef FACTORY_WIFI_HOSTNAME
  esp32sveltekit.setMDNSAppName(FACTORY_WIFI_HOSTNAME);
#endif

  // Запуск ESP32-SvelteKit
  esp32sveltekit.begin();

  ESP_LOGI("main", "setup: starting SsvcOpenConnect::begin()");
  // Получение экземпляра SsvcOpenConnect и его инициализация
  SsvcOpenConnect::getInstance().begin(
      server,
      esp32sveltekit,
      esp32sveltekit.getSocket(),
      esp32sveltekit.getSecurityManager()
  );
  ESP_LOGI("main", "setup: SsvcOpenConnect::begin() returned");
}

void loop() {
  vTaskDelete(nullptr);
}

extern "C" void vApplicationStackOverflowHook(TaskHandle_t xTask,
                                              char *pcTaskName) {
  ESP_LOGE("FreeRTOS", "Stack overflow in task %s", pcTaskName);
  abort(); // Остановка работы для диагностики
}