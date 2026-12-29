# API OpenConnect

Этот раздел описывает API для получения информации о состоянии OpenConnect.

---

## Получение информации о состоянии OpenConnect

Запрашивает общую информацию о состоянии модуля OpenConnect.

**Эндпоинт:** `GET /rest/oc/info`

**Метод:** `GET`

**Аутентификация:** Требуется

### Пример запроса (curl)

```bash
curl -X GET http://DEVICE_IP/rest/oc/info \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

### Ответы

*   **`200 OK`**: Успешный ответ с информацией о состоянии.

    **Пример ответа:**

    ```json
    {
      "ssvc": {
        "version": "1.10",
        "api": "1.10",
        "api_code": 110,
        "mode": "late_heads"
      },
      "oc": {
        "version": "0.2.9.1",
        "is_support_api": true,
        "is_support_release": false,
        "read_only": false,
        "api_min": "1.7",
        "api_target": "1.10",
        "api_compatibility": "supported",
        "api_features": [
          { "name": "get_log", "min_api": "1.10", "available": true }
        ],
        "settings": {
          "writable": ["heads", "hyst", "predec", "..."],
          "readonly": ["tp2_shift", "tp_filter", "hearts_pause", "..."]
        }
      }
    }
    ```
    `oc.settings` — внутренний реестр для клиентов: `writable` — поля настроек, для
    которых в прошивке есть обработчик `SET` (в том числе оперативные `s_*` и
    `tank_mmhg_act`); `readonly` — справочные поля `GET_SETTINGS`, которые нельзя
    записать через `PUT /rest/settings`. На старых прошивках openConnect поле
    может отсутствовать.
*   **`401 Unauthorized`**: Ошибка аутентификации.
*   **`500 Internal Server Error`**: Внутренняя ошибка сервера.

---

## Агрегированный снимок состояния (snapshot)

Один запрос вместо четырёх: `info`, текущая телеметрия, статус, показания
датчиков и аппаратные сбои в одном согласованном ответе. Нужен клиентам (в том
числе MCP-серверу), которым важен срез на один момент: телеметрия обновляется
раз в 2 с, и четыре отдельных запроса дают данные из разных моментов.

**Эндпоинт:** `GET /rest/oc/snapshot`

**Метод:** `GET`

**Аутентификация:** только администратор. `/rest/telemetry` и `/rest/sensor` в
прошивке доступны только администратору, поэтому снимок не должен становиться
обходом этих прав для гостя.

### Пример запроса (curl)

```bash
curl -X GET http://DEVICE_IP/rest/oc/snapshot \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

### Формат ответа (`200`)

| Поле | Тип | Что содержит |
|------|-----|--------------|
| `observed_at` | number | `millis()` устройства на момент сборки ответа |
| `info` | object | ровно ответ `GET /rest/oc/info`: `ssvc` и `oc` (включая `api_features`) |
| `telemetry` | object | поле `telemetry` из состояния `TelemetryService` |
| `status` | object | поле `status` того же состояния, включая `uartConnectionError` |
| `lastUpdate` | number | `millis()` последнего изменения телеметрии, **не epoch** |
| `sensor` | object | ровно ответ `GET /rest/sensor` |
| `faults` | object | ровно ответ `GET /rest/oc/hardware-faults` |
| `partial` | array of string | имена частей, которые не удалось получить; пустой массив — всё хорошо |

**Пример ответа (сокращён):**

```json
{
  "observed_at": 123456,
  "info": {
    "ssvc": { "version": "1.10", "api": "1.10", "api_code": 110, "mode": "late_heads" },
    "oc": { "version": "0.2.9.1", "is_support_api": true, "api_features": [] }
  },
  "telemetry": { "temperature": 78.4 },
  "status": { "stage": "heads", "uartConnectionError": false },
  "lastUpdate": 123000,
  "sensor": {},
  "faults": { "faults": [], "count": 0, "i2cBusActive": true, "i2cScan": [72] },
  "partial": []
}
```

`info`, `telemetry`, `sensor` и `faults` содержат все поля одноимённых одиночных
маршрутов; в примере они сокращены.

### Части и поле `partial`

Части собираются независимо и не роняют ответ. Если сервис телеметрии ещё не
создан или её состояние пустое/повреждено, `telemetry` и `status` приходят
пустыми объектами, а имена `"telemetry"` / `"status"` попадают в `partial`. Если
не создан сервис датчиков — пустой `sensor` и `"sensor"` в `partial`. Ответ при
этом остаётся `200`: снимок нужен, чтобы видеть доступные части, а не падать
из-за одной неготовой.

`lastUpdate` — `millis()` устройства (время с загрузки), а не Unix-время: NTP
может быть не настроен. Возраст телеметрии — разность `observed_at - lastUpdate`
(оба значения в millis); сравнивать их с epoch нельзя.

### Ответы

*   **`200 OK`**: снимок состояния; недоступные части перечислены в `partial`.
*   **`401 Unauthorized`**: нет токена, токен неверен или принадлежит гостю
    (маршрут только для администратора).

---

## Общие настройки Open Connect

Хранят опции Open Connect, не относящиеся к профилю ректификации. Сейчас там
одно поле — режим «Только чтение».

**Эндпоинты:** `GET /rest/oc/general-settings`, `PUT /rest/oc/general-settings`

**Аутентификация:** чтение — требуется вход (`IS_AUTHENTICATED`), запись — только администратор (`IS_ADMIN`).

### Пример запроса

```bash
curl -X GET http://DEVICE_IP/rest/oc/general-settings      -H "Authorization: Bearer YOUR_AUTH_TOKEN"

curl -X PUT http://DEVICE_IP/rest/oc/general-settings      -H "Authorization: Bearer YOUR_AUTH_TOKEN"      -H "Content-Type: application/json"      -d '{"readOnly": true}'
```

### Поля

| Поле | Тип | По умолчанию | Что делает |
|------|-----|--------------|------------|
| `readOnly` | boolean | `false` | Запрещает отправку `SET` в SSVC из любого канала: `/rest/settings`, `/rest/profiles/set-active`, `/rest/commands` (`set`), MQTT, ботов и ректификации. Чтение, `GET_SETTINGS`, `VERSION`, `STATUS`, `START`/`STOP`/`PAUSE`/`RESUME`/`NEXT` работают. Сохранение профиля и настройки Open Connect (мессенджеры, оборудование, общие настройки) не блокируются; при сохранении активного профиля его секция `ssvcSettings` не отправляется, а профиль получает `pendingApply: true` |

Значение сохраняется в `/config/oc_general.json` и дублируется в
`/rest/oc/info` как `oc.read_only`. Попытка `PUT /rest/settings`,
`POST /rest/profiles/set-active` или команды `set` в этом режиме отвечает
`409 Conflict` с `{"success":false,"error":"read_only","message":"..."}`.

### Ответы

*   **`200 OK`**: текущие общие настройки (после `PUT` — уже сохранённые).
*   **`400 Bad Request`**: тело не JSON-объект или `readOnly` не boolean.
*   **`401 Unauthorized`**: ошибка аутентификации.
*   **`403 Forbidden`**: запись доступна только администратору (`IS_ADMIN`).
*   **`500 Internal Server Error`**: не удалось записать `/config/oc_general.json`
    (`error: "persist_failed"`); значение в памяти откатывается к прежнему.

---

## Калибровка барометра SSVC по BMP581

```
POST /rest/oc/pressure/calibrate
```

Тела у запроса нет: значения читаются с самих приборов на контроллере. Так результат
не зависит от того, что пришлёт клиент, и исключает случайную запись поправки,
которая не соответствует реальному расхождению приборов.

!!! note "Кто может вызвать"
    Маршрут доступен любому вошедшему пользователю (`IS_AUTHENTICATED`), включая
    гостя, — так же, как остальные `/rest/oc/*`. Учтите: поправку можно задать и
    напрямую через `PUT /rest/oc/hardware-config` (поле `pressureOffsetMmhg`,
    проверка того же предела ±30 мм рт. ст.). Поэтому калибровка — это удобный
    способ измерить смещение, а не отдельный барьер прав.

### Назначение

`common.mmhg` в телеметрии — показание барометра на плате SSVC0059, то есть
**атмосферное** давление, по которому SSVC пересчитывает `tp1_sap`/`tp2_sap` к
нормальному атмосферному. У этого барометра есть систематическое смещение
относительно более точного BMP581 — на проверенном стенде около
0,9 мм рт. ст. (1,2 hPa).

Калибровка измеряет это смещение, когда оба датчика стоят в одной среде:

```
offset = BMP581 − SSVC
```

и сохраняет его в конфиг оборудования (`pressureOffsetMmhg`). Дальше поправка
применяется как `SSVC + offset` — при отображении атмосферного давления и при
расчёте избыточного давления в кубе (`tank_mmhg_act`).

### Ответы

| Поле | Тип | Что содержит |
|------|-----|--------------|
| `status` | string | `ok` или `error` |
| `bmp581` | number | показание BMP581 на момент калибровки, мм рт. ст. |
| `ssvc` | number | показание барометра SSVC, мм рт. ст. |
| `offset` | number | вычисленная поправка до сохранения |
| `pressureOffsetMmhg` | number | сохранённая поправка (при `ok`); `0` при отказе записи |
| `reason` | string | машинная причина отказа: `no_pressure_sensor`, `no_ssvc_pressure`, `offset_out_of_range`, `save_failed` |
| `message` | string | текст причины для пользователя |
| `limit` | number | допустимый предел поправки, мм рт. ст., при `offset_out_of_range` |

Поправка ограничена ±30 мм рт. ст.: большее расхождение означает, что датчики
стоят в разных средах или один из них неисправен. Ноль — законное значение
(«поправка не требуется») и сохраняется, чтобы прежнюю калибровку можно было
отменить.

```json
{
  "status": "ok",
  "bmp581": 758.63,
  "ssvc": 757.7,
  "offset": 0.93,
  "pressureOffsetMmhg": 0.93
}
```

### HTTP-статусы

*   **`200 OK`**: калибровка выполнена или отклонена по причине в `status`/`reason`.
    Тело всегда JSON, чтобы UI показал причину, а не «ошибку без объяснения».
*   **`401 Unauthorized`**: нет токена. Гость проходит: маршрут требует только
    авторизации, а не прав администратора (см. [API безопасности](security.md)).

---
