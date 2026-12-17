#ifndef SSVC_OPEN_CONNECT_READ_ONLY_MODE_H
#define SSVC_OPEN_CONNECT_READ_ONLY_MODE_H

/**
 *   SSVC Open Connect
 *
 *   A firmware for ESP32 to interface with SSVC 0059 distillation controller
 *   via UART protocol. Features a responsive SvelteKit web interface for
 *   monitoring and controlling the distillation process.
 *   https://github.com/SSVC0059/ssvc_open_connect
 *
 *   Copyright (C) 2024 SSVC Open Connect Contributors
 *
 *   This software is independent and not affiliated with SSVC0059 company.
 *   All Rights Reserved. This software may be modified and distributed under
 *   the terms of the LGPL v3 license. See the LICENSE file for details.
 *
 *   Disclaimer: Use at your own risk. High voltage safety precautions required.
 **/

#include <atomic>

/**
 * @brief Глобальный флаг режима «Только чтение».
 *
 * Включается одноимённой опцией в общих настройках Open Connect и запрещает
 * отправку команды SET в SSVC из любой точки: HTTP `/rest/settings`, профилей,
 * MQTT, ректификации и оперативных настроек. Флаг отдельный от сервиса
 * настроек, чтобы очередь команд не зависела от LittleFS/HTTP и могла
 * проверять его без блокировок.
 */
namespace ReadOnlyMode {

inline std::atomic<bool>& flag() {
  static std::atomic<bool> enabled{false};
  return enabled;
}

inline bool isEnabled() {
  return flag().load(std::memory_order_acquire);
}

inline void setEnabled(const bool enabled) {
  flag().store(enabled, std::memory_order_release);
}

} // namespace ReadOnlyMode

#endif // SSVC_OPEN_CONNECT_READ_ONLY_MODE_H
