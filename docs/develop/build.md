# Сборка прошивки

## Локальная сборка

```bash
pio run
```

Сборка по всем целям (8m, 8m-secure, 16m, 16m-secure, kincony-kc868-a6, kincony-kc868-a6-secure):

```bash
pio run -e esp32-s3-devkitc-1-8m -e esp32-s3-devkitc-1-8m-secure \
       -e esp32-s3-devkitc-1-16m -e esp32-s3-devkitc-1-16m-secure \
       -e kincony-kc868-a6 -e kincony-kc868-a6-secure
```

`pio run` без `-e` собирает только среду из `default_envs` (`esp32-s3-devkitc-1-16m`).

## CORS: когда включать

CORS (Cross-Origin Resource Sharing) нужен только доверенному стороннему
браузерному клиенту — странице на другом origin, которой нужно читать `/rest/*`
устройства напрямую. Веб-интерфейс прошивки работает с того же origin, поэтому по
умолчанию CORS **выключен**: заголовок `Access-Control-Allow-Origin` разрешает
любой открытой в браузере странице обращаться к API устройства, и это ослабляет
защиту от вредоносных страниц. Обычные сборки CORS не включают.

Включение — разовая осознанная правка сборки, без изменения `platformio.ini`:

```bash
PLATFORMIO_BUILD_FLAGS="-DENABLE_CORS" pio run -e esp32-s3-devkitc-1-8m
```

Отдельных `*-cors` сред в `platformio.ini` намеренно нет: ни веб-интерфейсу (тот
же origin), ни MCP-серверу (это процесс, а не браузер) CORS не нужен, а лишняя
среда в списке сборок провоцирует «включить на всякий случай». Флаг добавляется
только на конкретный прогон, поэтому в обычных сборках кода CORS нет вовсе.

### Какие заголовки отдаются

При `ENABLE_CORS` заголовки добавляются к каждому ответу:

| Заголовок | Значение |
|-----------|----------|
| `Access-Control-Allow-Origin` | `CORS_ORIGIN` (по умолчанию `*`) |
| `Access-Control-Allow-Methods` | `GET, POST, PUT, DELETE, OPTIONS` |
| `Access-Control-Allow-Headers` | `Accept, Content-Type, Authorization` |
| `Access-Control-Allow-Credentials` | `true` только при явном `CORS_ORIGIN`; при `*` не отдаётся |

`Access-Control-Allow-Origin: *` и `Access-Control-Allow-Credentials: true`
несовместимы по Fetch-спеке — браузер отклоняет такой ответ. Поэтому при
дефолтном `*` credentials отключены. Клиенту с Bearer-токеном в заголовке
`Authorization` этого достаточно; cookies (или HTTP-auth) требуют явного origin:

```ini
; в build_flags своей среды, например вместо дефолтного "*"
-D CORS_ORIGIN=\"https://app.example\"
```

### Preflight и проверка

OPTIONS на `/rest/*` обрабатывается одним обработчиком: `204 No Content` без тела
и без аутентификации (preflight браузера не несёт `Authorization`, иначе он не
смог бы пройти). Заголовки CORS при этом добавляются как обычно. Проверка
preflight вручную:

```bash
curl -i -X OPTIONS http://DEVICE_IP/rest/oc/snapshot
```

Ожидается `HTTP/1.1 204 No Content` и заголовки `Access-Control-Allow-Origin`,
`Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`. Обычный запрос:

```bash
curl -i http://DEVICE_IP/rest/oc/info -H "Authorization: Bearer TOKEN"
```

В его ответе должны быть те же CORS-заголовки.

!!! note "CORS не открывает API в интернет"
    CORS — только браузерная политика. Доступ к API из интернета по-прежнему
    требует TLS-прокси (reverse proxy) и токена: `-cors` не делает устройство
    доступным снаружи и не заменяет аутентификацию. Не включайте CORS в обычных
    сборках.

## Скрипты обновления docs/firmware

Скрипты копируют `*_webflash.bin` в `docs/firmware/`, создают JSON-манифесты и обновляют `manifest_index.json` для страницы флешера.

### update_firmware_docs.py

Основной скрипт. Источники: локальная сборка, артефакты CI или релизы GitHub.

| Режим | Команда | Описание |
|-------|---------|----------|
| Локально | `python scripts/docs/update_firmware_docs.py` | Сборка PlatformIO + копирование из `build/` |
| Из build/ | `python scripts/docs/update_firmware_docs.py build` | Копирование из `build/` без сборки |
| Из артефактов | `python scripts/docs/update_firmware_docs.py all-artifacts 0-2-6-1` | Копирование из `all-artifacts/`, версия в формате `0-2-6-1` |
| С GitHub | `python scripts/docs/update_firmware_docs.py --github` | Загрузка стабильной и тестовой версий с GitHub Releases |
| Только индекс | `python scripts/docs/update_firmware_docs.py --manifest-only` | Пересоздать `manifest_index.json` по файлам в `docs/firmware/` |

При `--github` скрипт создаёт `release_meta.json` с метаданными (stable/test из API GitHub).

### Флаг --manifest-only

Только пересоздать `manifest_index.json` (файлы уже в `docs/firmware/`):

```bash
python scripts/docs/update_firmware_docs.py --manifest-only
```

Логика manifest_index:
- Если есть `release_meta.json` (от `--github`): использует stable/test из него; версии новее тестовой попадают в секцию `local`.
- Иначе: stable = предпоследняя версия, test = последняя.

### Логика категорий на странице флешера

| Категория | Источник | Описание |
|-----------|----------|----------|
| Стабильная версия | `prerelease=false` на GitHub | Последний стабильный релиз |
| Тестовая версия | `prerelease=true` на GitHub | Последний предрелиз |
| Локальная сборка | Версии новее тестовой | Неопубликованные сборки (собраны локально) |

---

## CI (GitHub Actions)

Workflow: `.github/workflows/firmware.yaml`

### Триггеры

- `push` в любую ветку
- `push` тега `v*` (например `v0.2.6.1`)
- `pull_request` в main/master
- `workflow_dispatch` (ручной запуск)

### Jobs

```mermaid
flowchart TD
    subgraph parallel [Параллельно]
        lint
        frontend[frontend-checks]
        native[native-tests]
    end
    build[build]
    release[create-release]
    elf[release-elf-files]
    docs[update-docs-firmware]
    
    frontend --> build
    native --> build
    build --> release
    release --> elf
    release --> docs
```

| Job | Условие | Описание |
|-----|---------|----------|
| lint | всегда | PlatformIO check (continue-on-error) |
| frontend-checks | всегда | npm build, тесты Vitest |
| native-tests | всегда | `pio test -e native` |
| build | после frontend, native | Сборка по 6 окружениям (matrix): 4 devkit + 2 kincony |
| create-release | при теге `v*` | Создание релиза, загрузка bin/zip |
| release-elf-files | при теге `v*` | Добавление elf-files.zip в релиз |
| update-docs-firmware | при теге `v*` | Обновление docs/firmware: PR в очередь слияния, при запрете — прямой push в main |

### update-docs-firmware (сборочная линия)

При пуше тега `v*`:

1. Checkout `main`
2. Скачивание артефактов сборки в `all-artifacts/` (структура: `all-artifacts/firmware-esp32-s3-devkitc-1-8m/`, …)
3. Запуск: `python scripts/docs/update_firmware_docs.py all-artifacts 0-2-6-1`
4. Коммит в ветку `bot/docs-firmware-<тег>-run-<id>` и попытка открыть PR в `main`
5. Если PR создать нельзя (организация запрещает Actions создавать PR) — шаг предупреждает и публикует ветку напрямую в `main`; иначе PR уходит в очередь слияния с авто-слиянием

!!! note "Почему два пути"
    В организации SSVC0059 политика запрещает GitHub Actions создавать pull request.
    Без запасного пути job падал на шаге `gh pr create`, хотя прошивка уже
    опубликована в релизе; `docs/firmware/` при этом не обновлялся. Прямой push
    правилами `main` не запрещён (там только `deletion`, `non_fast_forward` и
    `merge_queue`), поэтому он и выбран запасным вариантом.

Скрипт ищет `*_webflash.bin` в `all-artifacts/` (включая подпапки), копирует в `docs/firmware/`, создаёт JSON-манифесты и `manifest_index.json`.

!!! note "release_meta.json"
    При запуске из CI `release_meta.json` не обновляется (используется `all-artifacts`, а не `--github`). Категории stable/test берутся из существующего `release_meta.json` или из логики по версиям.

### Версия в сборке

- При теге `v0.2.6.1` → версия `0-2-6-1`
- При PR → версия `pr-{sha8}`

### Ночная сборка

Workflow: `.github/workflows/nightly.yaml`, запускается вручную через
`workflow_dispatch`.

- Версия остаётся плавающей: `APP_VERSION` = `<три сегмента>-nightly`
  (для `0.2.10.1` → `0.2.10-nightly`).
- В каждую ночную прошивку передаётся `BUILD_ID` вида `<run_number>-<sha7>`.
  Он уникален для запуска и встраивается через `PLATFORMIO_BUILD_FLAGS`.
- `BUILD_ID` виден в **Система → Диагностика**, в JSON-отчёте
  (`firmware.build_id`) и в заголовке скачиваемого лога (`# firmware=... build=...`).
- Тег релиза остаётся `v<версия>-nightly`; старый ночной релиз удаляется.
  В названии релиза указываются версия, Build ID и дата:
  `Nightly 0.2.10-nightly (1234-a1b2c3d) — 2026-12-06`.
- Имена файлов прошивки не меняются между ночными сборками. Чтобы понять,
  какой файл скачан, смотрите Build ID в названии релиза и в диагностике
  после прошивки; MD5 лежит рядом с `.bin`.

---

## Локальный предпросмотр документации

Запускайте через скрипт:

```powershell
.\scripts\docs\docs_serve.ps1          # Windows
```

```bash
./scripts/docs/docs_serve.sh           # Linux, macOS, Git Bash
./scripts/docs/docs_serve.sh 8010      # другой порт
```

Адрес по умолчанию — `http://127.0.0.1:8000/ssvc_open_connect/`. Страница
пересобирается и перезагружается сама при сохранении файла в `docs/` или правке
`mkdocs.yml`.

### Почему скрипт, а не просто `mkdocs serve`

В Click 8.3 изменился разбор опций с одинаковым именем, и это ломает живое
обновление MkDocs. В `mkdocs` 1.6 у `--livereload` и `--no-livereload` одно
внутреннее имя `livereload`, и теперь по умолчанию побеждает значение второй
опции — `False`. Слежение за файлами молча выключается: сервер отвечает, но
правки не подхватывает.

Скрипт передаёт `--livereload` явно — на любой версии Click это даёт верное
значение. Откатывать Click не нужно.

Если запускаете вручную, добавляйте флаг:

```bash
mkdocs serve --livereload
```

### Как проверить, что слежение включено

В выводе должна быть строка:

```
INFO -  [12:27:18] Watching paths for changes: 'docs', 'mkdocs.yml'
```

**Нет этой строки — значит выключено.** Строка `Serving on …` сама по себе
ничего не доказывает: сервер поднимается и без слежения.
