# API Профили

Этот раздел описывает API для управления профилями настроек.

!!! note "Кто может обращаться"
    На всех маршрутах `/rest/profiles*` достаточно быть **любым вошедшим пользователем** —
    права администратора не нужны, гость тоже проходит. Это касается и операций,
    меняющих содержимое и удаляющих профили: разграничения прав между гостём и
    администратором здесь нет.

---

## Получение списка профилей

Возвращает список всех сохраненных профилей с их метаданными.

**Эндпоинт:** `GET /rest/profiles`
**Метод:** `GET`
**Аутентификация:** Требуется

### Пример запроса (curl)

```bash
curl -X GET http://DEVICE_IP/rest/profiles \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

### Ответы
*   **`200 OK`**: Успешный ответ со списком профилей.
    ```json
    [
      {"id": "0", "name": "Default Profile", "createdAt": "2024-01-01T12:00:00Z", "isApplied": true, "pendingApply": false},
      {"id": "1", "name": "Profile 1", "createdAt": "2024-01-02T10:30:00Z", "isApplied": false, "pendingApply": false}
    ]
    ```

    `pendingApply: true` у активного профиля означает, что профиль сохранён, но
    его настройки SSVC не отправлены на контроллер (например, профиль изменён в
    режиме «Только чтение»). После успешного применения профиля признак
    снимается.

---

## Получение активного профиля

Возвращает ID активного в данный момент профиля.

**Эндпоинт:** `GET /rest/profiles/active`
**Метод:** `GET`
**Аутентификация:** Требуется

### Пример запроса (curl)

```bash
curl -X GET http://DEVICE_IP/rest/profiles/active \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

### Ответы
*   **`200 OK`**:
    ```json
    {"id": "0"}
    ```
*   **`404 Not Found`**: Активный профиль не найден.
    ```json
    {"error": "No active profile found"}
    ```

---

## Получение содержимого профиля

Возвращает полное содержимое (все настройки) указанного профиля.

**Эндпоинт:** `GET /rest/profiles/content`
**Метод:** `GET`
**Аутентификация:** Требуется

### Параметры запроса (Query)
*   `id` (string, required): Идентификатор профиля.

### Пример запроса (curl)

```bash
curl -X GET "http://DEVICE_IP/rest/profiles/content?id=0" \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN"
```

### Ответы
*   **`200 OK`**:
    ```json
    {
      "id": "0",
      "name": "Default Profile",
      "createdAt": "2024-01-01T12:00:00Z",
      "ssvcSettings": {
        "powerKw": 2.0,
        "tank_mmhg": 0
      },
      "telegram": {
        "chatId": ""
      }
    }
    ```
*   **`400 Bad Request`**: Отсутствует параметр `id`.
    ```json
    {"error": "Missing 'id' parameter in request"}
    ```
*   **`404 Not Found`**: Профиль не найден или не удалось получить содержимое.
    ```json
    {"error": "Profile content not found or failed to retrieve"}
    ```

!!! warning "В содержимом профиля есть секреты"
    Профиль хранит настройки всех подсистем, а не только рецепт ректификации. В нём
    лежат, в частности:

    - `ssvcSettings` — настройки SSVC (мощность `powerKw`, разрежение `tank_mmhg`, клапаны и т.д.);
    - `telegram` — токен бота (`botToken`) и `chatId`;
    - `vk` — ключ доступа сообщества (`access_token`);
    - `alarmThresholds` — пороги тревог;
    - `openConnectRelayRules` — правила реле.

    Поэтому выгруженный файл профиля — это файл с секретами: не пересылайте его
    в мессенджерах и не публикуйте. При применении профиля токены мессенджеров
    не перезаписываются (это настройки устройства), но меняются рецепт, пороги
    тревог и правила реле.

---

## Создание нового профиля

Создает новый профиль. ID профиля генерируется автоматически.

**Эндпоинт:** `POST /rest/profiles`
**Метод:** `POST`
**Аутентификация:** Требуется

### Тело запроса
```json
{
  "name": "Имя нового профиля",
  "content": { "ssvcSettings": { "powerKw": 2.0 } }
}
```

*   `name` (string, required) — имя профиля.
*   `content` (object, необязательно) — начальное содержимое профиля. Если не передан,
    профиль заполняется **текущими настройками контроллера**. Именно этим пользуется
    импорт из файла в веб-интерфейсе: содержимое файла передаётся как `content`.

### Пример запроса (curl)

```bash
# Профиль из текущих настроек контроллера
curl -X POST http://DEVICE_IP/rest/profiles \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"name": "Мой новый профиль"}'
```

### Ответы
*   **`201 Created`**: Профиль успешно создан.
    ```json
    {"success": true, "id": "1"}
    ```
*   **`400 Bad Request`**: Неверный JSON или отсутствует поле `name`.
    ```json
    {"error": "Missing or invalid 'name' field"}
    ```
*   **`500 Internal Server Error`**: Не удалось сохранить профиль.
    ```json
    {"error": "Failed to save profile"}
    ```

---

## Обновление или удаление содержимого профиля

Обновляет или удаляет ключи в содержимом указанного профиля.

**Эндпоинт:** `POST /rest/profiles/content`
**Метод:** `POST`
**Аутентификация:** Требуется

### Тело запроса
```json
{
  "id": "идентификатор_профиля",
  "content": {
    "ключ_для_обновления": "новое_значение",
    "ключ_для_удаления": null
  }
}
```
*   Для **обновления** или **добавления** ключа, передайте его с новым значением.
*   Для **удаления** ключа, передайте его со значением `null`.

!!! warning "Слияние только верхнего уровня"
    Ключи внутри `content` заменяются целиком. Передача `{"ssvcSettings": {"powerKw": 2}}`
    **заменит всю секцию** `ssvcSettings`, а не изменит в ней одно поле, — остальные
    настройки SSVC в профиле пропадут.

    Ключи верхнего уровня, которых нет в `content`, остаются нетронутыми. `null`
    удаляет только ключ верхнего уровня; вложенный `null` просто запишется в файл
    как значение.

    Чтобы изменить одно поле, сначала прочитайте профиль через
    `GET /rest/profiles/content`, поменяйте нужное значение и отправьте секцию целиком.

### Пример запроса (обновление и удаление)

```bash
curl -X POST http://DEVICE_IP/rest/profiles/content \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"id": "1", "content": {"ssvcSettings": {"powerKw": 2.0, "tank_mmhg": 0}, "old_module": null}}'
```

### Ответы
*   **`200 OK`**: Содержимое профиля успешно обновлено.
    ```json
    {"success": "Profile content updated", "pendingApply": false}
    ```

    В режиме «Только чтение» файл профиля сохраняется, но секция `ssvcSettings`
    не применяется к контроллеру: для активного профиля возвращается
    `"pendingApply": true`.
*   **`400 Bad Request`**: Неверный JSON или отсутствуют поля `id` или `content`.
    ```json
    {"error": "Missing or invalid 'content' field"}
    ```
*   **`404 Not Found`**: Профиль не найден или не удалось обновить.
    ```json
    {"error": "Profile not found or failed to update content"}
    ```

---

## Удаление профиля

Удаляет указанный профиль.

**Эндпоинт:** `DELETE /rest/profiles/delete`
**Метод:** `DELETE`
**Аутентификация:** Требуется

### Тело запроса
```json
{
  "id": "идентификатор_профиля"
}
```

### Пример запроса (curl)

```bash
curl -X DELETE http://DEVICE_IP/rest/profiles/delete \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"id": "1"}'
```

### Ответы
*   **`200 OK`**: Профиль успешно удален.
    ```json
    {"success": "Profile deleted"}
    ```
*   **`400 Bad Request`**: Неверный JSON или отсутствует поле `id`.
    ```json
    {"error": "Missing or invalid 'id' field in request body"}
    ```
*   **`404 Not Found`**: Профиль не найден или не удалось удалить.
    ```json
    {"error": "Profile not found or failed to delete"}
    ```

---

## Копирование профиля

Создает копию существующего профиля с новым ID.

**Эндпоинт:** `POST /rest/profiles/copy`
**Метод:** `POST`
**Аутентификация:** Требуется

### Тело запроса
```json
{
  "sourceId": "идентификатор_исходного_профиля",
  "newName": "Имя копии профиля"
}
```

### Пример запроса (curl)

```bash
curl -X POST http://DEVICE_IP/rest/profiles/copy \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"sourceId": "0", "newName": "Копия дефолтного"}'
```

### Ответы
*   **`201 Created`**: Копия успешно создана.
    ```json
    {"success": true, "id": "2"}
    ```
*   **`400 Bad Request`**: Неверный JSON или отсутствуют поля `sourceId` или `newName`.
    ```json
    {"error": "Missing or invalid 'sourceId' field in request body"}
    ```
*   **`409 Conflict`**: Не удалось скопировать профиль (например, исходный профиль не найден).
    ```json
    {"error": "Failed to copy profile. source not found "}
    ```

---

## Обновление имени профиля

Обновляет метаданные профиля, а именно его имя.

**Эндпоинт:** `PUT /rest/profiles/meta`
**Метод:** `PUT`
**Аутентификация:** Требуется

### Тело запроса
```json
{
  "id": "идентификатор_профиля",
  "name": "Новое имя профиля"
}
```

### Пример запроса (curl)

```bash
curl -X PUT http://DEVICE_IP/rest/profiles/meta \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"id": "2", "name": "Переименованная копия"}'
```

### Ответы
*   **`200 OK`**: Метаданные успешно обновлены.
    ```json
    {"success": "Profile updated"}
    ```
*   **`400 Bad Request`**: Неверный JSON или отсутствуют поля `id` или `name`.
    ```json
    {"error": "Missing or invalid 'id' field in request body"}
    ```
*   **`404 Not Found`**: Профиль не найден или не удалось обновить.
    ```json
    {"error": "Profile not found or failed to update"}
    ```

---

## Установка активного профиля и его применение

Устанавливает указанный профиль как активный и немедленно применяет его настройки к системе.

**Эндпоинт:** `POST /rest/profiles/set-active`
**Метод:** `POST`
**Аутентификация:** Требуется

### Тело запроса
```json
{
  "id": "идентификатор_профиля"
}
```

### Пример запроса (curl)

```bash
curl -X POST http://DEVICE_IP/rest/profiles/set-active \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"id": "2"}'
```

### Ответы
*   **`200 OK`**: Профиль помечен активным, и его настройки переданы подсистемам.
    ```json
    {"success": "Profile set as active and applied"}
    ```
*   **`400 Bad Request`**: Неверный JSON или отсутствует поле `id`.
    ```json
    {"error": "Missing or invalid 'id' field in request body"}
    ```
*   **`404 Not Found`**: Профиль не найден или не удалось установить как активный.
    ```json
    {"error": "Profile not found or failed to set as active"}
    ```
*   **`409 Conflict`**: включён режим «Только чтение» — профиль не помечен
    активным и настройки не отправлены.
    ```json
    {"success": false, "error": "read_only", "message": "Включён режим только чтения: применение профиля запрещено"}
    ```
*   **`500 Internal Server Error`**: Не удалось применить профиль.
    ```json
    {"error": "Failed to set active and apply profile"}
    ```

!!! warning "`200` не гарантирует, что контроллер принял все настройки"
    Ответ `200` означает, что профиль прочитан, помечен активным и его настройки
    отправлены в подсистемы. Если наблюдатель SSVC отказал (режим «Только чтение»
    включился во время применения или очередь отвергла SET), активным остаётся
    прежний профиль, а маршрут отвечает `500`. Поля, которых нет на устройстве
    этой версии API, по-прежнему пропускаются и в отчёт не попадают.

    Если профиль остался активным, но настройки не применились, проверьте
    действующие значения через `GET /rest/settings` и повторите применение.
    Для гарантированного результата с кодом ошибки используйте
    `PUT /rest/settings`: он отвечает `503`, когда SET-команды не встали в очередь.

---

## Сохранение текущих настроек в профиль

Сохраняет текущие настройки системы в указанный профиль, перезаписывая его содержимое.

**Эндпоинт:** `POST /rest/profiles/save`
**Метод:** `POST`
**Аутентификация:** Требуется

### Тело запроса
```json
{
  "id": "идентификатор_профиля",
  "stabilizationSec": 1230
}
```

*   `id` (string, required) — идентификатор профиля.
*   `stabilizationSec` (number, необязательно) — точные секунды стабилизации
    (`start_delay`, 0…18000). Передаётся, когда `start_delay` изменён в мастере
    запуска: профиль хранит `stabilizationSec` и синхронный `stabilizationMin`,
    чтобы не потерять секундную точность при следующем открытии калькулятора.

### Пример запроса (curl)

```bash
curl -X POST http://DEVICE_IP/rest/profiles/save \
     -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"id": "2", "stabilizationSec": 1230}'
```

### Ответы
*   **`200 OK`**: Текущие настройки успешно сохранены в профиль.
    ```json
    {"success": true, "message": "Current settings saved to profile."}
    ```
*   **`400 Bad Request`**: Неверный JSON или отсутствует поле `id`.
    ```json
    {"error": "Missing or invalid 'id' field in request body"}
    ```
*   **`404 Not Found`**: Профиль с указанным ID не найден или произошла ошибка при сохранении.
    ```json
    {"success": false, "message": "Profile not found or failed to save current settings."}
    ```