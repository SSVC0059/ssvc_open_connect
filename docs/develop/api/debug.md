# API диагностики

Эндпоинты для разбора отвалов UART и Wi-Fi. Доступны только администратору и
только в сборке с `FT_DEBUG_LOG=1`. Если фича выключена, обработчики не
регистрируются: `GET`-запросы попадают в SPA-обработчик и возвращают
`index.html` с `200`, остальные методы — `404`.

Ответы эндпоинтов диагностики отдаются с `Cache-Control: no-store`. Лог и отчёт
не содержат паролей Wi-Fi/MQTT, JWT-секрета, паролей пользователей и токенов
Telegram/VK, но перед публикацией файла проверьте его: в нём есть SSID, BSSID,
IP, MAC и кадры UART.

---

## Статус

Компактный снимок счётчиков без полного текста лога и конфигурации.

**Эндпоинт:** `GET /rest/debug/status`
**Аутентификация:** администратор

```bash
curl -sS http://DEVICE_IP/rest/debug/status \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

Ответ:

```json
{
  "schema": 1,
  "generated_by": "SSVC OpenConnect",
  "generated_at_ms": 123456,
  "firmware": {
    "version": "0.2.10.1",
    "target": "esp32-s3-devkitc-1-16m",
    "reset_reason": "power_on",
    "uptime_ms": 123456
  },
  "system": {"free_heap": 0, "min_free_heap": 0, "fs_total": 0, "fs_used": 0},
  "uart": {
    "link_state": "ready",
    "error": false,
    "frames_ok": 120,
    "parse_errors": 0,
    "silence_steps": 3,
    "silence_steps_blocked": 0,
    "current_error_counter": 0,
    "threshold": 5,
    "last_rx_age_ms": 240
  },
  "wifi": {"status": "connected", "rssi": -61, "disconnect_count": 0},
  "commands": {"queue_depth": 0, "accepted": 15, "rejected": 0},
  "log_transfer": {"status": "idle", "blocked": false},
  "log": {"installed": true, "entries": 20, "capacity": 256, "dropped": 0},
  "faults": []
}
```

Значения `last_*_age_ms` равны `-1`, если событие ещё не происходило.

---

## Отладочный лог

**Эндпоинт:** `GET /rest/debug/log`
**Аутентификация:** администратор
**Ответ:** `text/plain; charset=utf-8`

```bash
curl -sS http://DEVICE_IP/rest/debug/log \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

С `?download=1` добавляется `Content-Disposition: attachment`:

```bash
curl -sS -OJ "http://DEVICE_IP/rest/debug/log?download=1" \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

Тело начинается с заголовка `#`:

```text
# SSVC OpenConnect debug log
# firmware=0.2.10.1 target=esp32-s3-devkitc-1-16m uptime_ms=123456 reset=power_on
# log: entries=20 capacity=256 dropped=0 overwritten=0 level=INFO
# uart: link=ready error=false rx=8400 tx=1200 frames=120 parse_errors=0 ...
# wifi: status=connected ssid=Home rssi=-61 disconnects=0 last_reason=none
# --- log ---
[  1234][I][SsvcConnector.cpp:52] [SsvcConnector] begin: инициализация UART-тракта
```

Лог хранится в RAM-кольце: **256 записей по 224 байта в PSRAM** (при отсутствии
PSRAM — 64 записи во внутренней RAM). Старые записи вытесняются новыми, при
перезагрузке лог очищается. Хранятся только уровни INFO/WARN/ERROR; DEBUG и
VERBOSE отфильтровываются.

### Очистка

**Эндпоинт:** `DELETE /rest/debug/log`
**Аутентификация:** администратор

```bash
curl -sS -X DELETE http://DEVICE_IP/rest/debug/log \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

```json
{"cleared": true}
```

---

## Единый файл диагностики (отчёт и лог)

**Эндпоинт:** `GET /rest/debug/bundle`
**Аутентификация:** администратор
**Ответ:** `text/plain; charset=utf-8`

Содержимое файла:

1. Полный JSON-отчёт (те же секции, что у `/rest/debug/report`, но без
   дублирования `log.text`).
2. Пустая строка и текстовый лог: заголовок `# SSVC OpenConnect debug log`
   со сводкой версии, UART и Wi-Fi, затем последние 32 КБ журнала.

Если RAM-журнал не инициализирован, отчёт всё равно отдаётся, а вместо лога
в файл пишется строка `# log unavailable: RAM log is not initialized`. Такое
состояние дополнительно сообщается заголовком `X-Debug-Log-Status: unavailable`
(при доступном журнале — `ok`), чтобы интерфейс предупредил пользователя.
Занятый журнал (не удалось взять мьютекс за 100 мс) — это ошибка: `503` с
`{"error":"log_busy"}`, неполный файл не отдаётся.

С `?download=1` отдаётся вложением `oc-diagnostics-*.txt`:

```bash
curl -sS -OJ "http://DEVICE_IP/rest/debug/bundle?download=1" \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

---

## Полный отчёт

**Эндпоинт:** `GET /rest/debug/report`
**Аутентификация:** администратор
**Ответ:** `application/json; charset=utf-8`

Содержит те же секции, что статус, плюс:

- `config` — настройки оборудования, SSVC и сети (без паролей и токенов);
- `uart.last_message`, `uart.last_response` — последний кадр и ответ UART;
- `uart.parse_error_history`, `uart.link_events` — история ошибок разбора и
  потери/восстановления связи;
- `wifi.disconnect_history`, `wifi.scan_history`, `wifi.rssi_history` — причины
  отключений, сканирования и выборки RSSI;
- `commands.journal` — последние команды очереди;
- `system.tasks` — задачи FreeRTOS, если они доступны в данной сборке;
- `log.text` — последние 16 КБ лога (`log.text_unavailable: true` вместо него,
  если RAM-журнал не инициализирован).

Если журнал занят и снимок снять не удалось, эндпоинт отвечает
`503 {"error":"log_busy"}`, а не отдаёт отчёт с текстом-заглушкой.

С `?download=1` отдаётся вложением `oc-report-*.json`.

```bash
curl -sS -OJ "http://DEVICE_IP/rest/debug/report?download=1" \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

---

## Ошибки

| Код | Тело | Причина |
| --- | ---- | ------- |
| `401` | — | Нет токена или пользователь не администратор |
| `503` | `{"error":"log_unavailable"}` | Кольцо не выделено (нет памяти) |
| `503` | `{"error":"log_busy"}` | Не удалось снять снимок журнала: мьютекс занят дольше 100 мс |
| `503` | `{"error":"low_heap"}` | Недостаточно heap для ответа |
| `500` | `{"error":"report_failed"}` | Не удалось сериализовать отчёт |

Отдельного `403` нет: `wrapRequest()` для любого недопустимого пользователя
отвечает `401`. Если сборка без `FT_DEBUG_LOG`, диагностических ответов с этими
кодами не будет вообще — см. вступление.

---

## Что смотреть при отвале UART

1. `uart.error` — поднят ли флаг потери связи.
2. `uart.last_rx_age_ms` — как давно был любой байт от SSVC.
3. `uart.parse_errors` и `uart.current_error_counter` — растут ли ошибки разбора
   подряд (порог `threshold = 5`).
4. `uart.last_parse_error.frame` — что именно пришло; кадр обрезан до 160 байт,
   очищен от секретов, а управляющие байты показаны как `\xNN` (иначе ответ
   перестаёт быть валидным JSON).
5. `uart.silence_steps` против `uart.silence_steps_blocked` — шаги тишины во время
   GET_LOG не считаются ошибкой связи.
6. `uart.link_events` — причина и время потери/восстановления.
7. `log_transfer.blocked/status` — не идёт ли передача журнала, во время которой
   телеметрия штатно приостановлена.

## Что смотреть при отвале Wi-Fi

1. `wifi.disconnect_history[].reason_name` — `beacon_timeout`, `no_ap_found`,
   `auth_fail`, `handshake_timeout` и т. п.
2. `wifi.rssi_min/avg/max` — не проваливается ли сигнал.
3. `wifi.scan_fail_count` и `wifi.scan_empty_count`.
4. `wifi.connected_since_ms` — сколько держится текущее подключение.
