# Рабочий справочник по разметке и стилям

Практическая шпаргалка для перевода страниц и компонентов на текущий стиль.
Всё, что здесь описано, проверено на реальных экранах (`/oc/settings`,
`/oc/ssvc`, `/oc/telemetry`). Теория и история решений — в
[styling.md](./styling.md) и [frontend.md](./frontend.md).

**Главное правило:** новый код — Tailwind + DaisyUI. SCSS остаётся для легаси;
если пишешь SCSS в новом компоненте, это повод проверить, нельзя ли обойтись
утилитами.

---

## 1. Быстрый старт: как выглядит «правильный» экран

Скелет переведённой страницы — три уровня, без стеклянных карточек:

```svelte
<!-- routes/<page>/+page.svelte — отступы страницы -->
<div class="mx-0 my-1 flex flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<MyPage />
</div>
```

```svelte
<!-- routes/<page>/MyPage.svelte — каркас -->
<div class="flex min-w-0 flex-col gap-5">
	<!-- 1. Строка состояния: ключевые показания одной линией -->
	<div class="border-base-content/10 flex flex-wrap items-baseline justify-between
	            gap-x-6 gap-y-2 border-b pb-3">
		<span class="text-lg font-semibold">Заголовок</span>
		<dl class="m-0 flex flex-wrap items-baseline gap-x-5 gap-y-1">
			<div class="flex items-baseline gap-1.5">
				<dt class="text-base-content/60 text-xs uppercase">T1</dt>
				<dd class="text-sm font-semibold tabular-nums">27,31 °C</dd>
			</div>
		</dl>
	</div>

	<!-- 2. Рабочая область -->
	<div class="grid min-w-0 items-start gap-x-5 gap-y-5
	            xl:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)]">
		<aside class="flex min-w-0 flex-col gap-5"><!-- управление --></aside>
		<section class="flex min-w-0 flex-col gap-2"><!-- контент --></section>
	</div>
</div>
```

Что здесь принципиально:

- **`items-start`** — колонки не растягиваются на высоту соседа. Растягивание
  (`items-stretch`, значение по умолчанию) давало пустые панели под коротким
  содержимым на сотни пикселей.
- **`min-w-0`** на каждом уровне вложенности — без него `flex`/`grid` не дают
  содержимому сжиматься, и появляется горизонтальный скролл.
- **Заголовок раздела** — всегда
  `text-base-content/50 text-xs font-semibold tracking-wide uppercase`.
- **Разделитель** — `border-base-content/10`, не `border` (это 1px вообще без
  цвета и берёт `currentColor`).

---

## 2. Токены

### 2.1 Цвета: только DaisyUI

Тема переключается атрибутом `data-theme` на `<html>`: `corporate` (светлая,
по умолчанию) и `business` (тёмная). Утилиты Tailwind на DaisyUI 5 сами следуют
теме — хардкод `#fff` / `black` / `rgb()` **запрещён**.

| Задача | Утилита |
| :--- | :--- |
| фон поверхности | `bg-base-100` (страница), `bg-base-200` (утопленная), `bg-base-300` |
| текст | `text-base-content` |
| приглушённый текст | `text-base-content/60`, `/50`, `/40` — через слэш, не отдельным цветом |
| акцент | `text-primary`, `bg-primary`, `text-primary-content` |
| состояния | `text-error` / `text-warning` / `text-success` / `text-info` |
| граница | `border-base-content/10` (тонкая), `/15`, `/20` (заметнее) |
| полупрозрачная подложка | `bg-base-200/40` |

Для произвольных значений — `color-mix`, не rgba от hex:

```css
color: color-mix(in oklab, var(--color-base-content) 70%, transparent);
border: 1px solid color-mix(in oklab, var(--color-base-content) 12%, transparent);
```

### 2.2 Легаси-переменные (`app.css`)

Существуют, но **в новом коде не нужны**. Если встретились — это легаси:

- Палитра: `--primary-100…800`, `--blue-*`, `--green-*`, `--yellow-*`,
  `--red-*`, `--cyan-500`, `--gray-*`, `--white`, `--black`.
  В тёмной теме переопределены (`[data-theme="business"]`), поэтому читаемы,
  но семантики не несут.
- Стекло: `--glass-background`, `--glass-border`, `--glass-shadow`.
- Тени/оверлеи: `--bg-overlay`, `--dark-*` (только `business`).

### 2.3 Радиусы, отступы, типографика

| Токен | Значение | Хелпер Tailwind |
| :--- | :--- | :--- |
| `--radius-sm/md/lg` | 0.5 / 0.75 / 1rem | `rounded-lg` / `rounded-xl` / `rounded-2xl` |
| `--border-radius` | = `--radius-md` | — |
| `--space-1…6` | 0.25 / 0.5 / 0.75 / 1 / 1.5 / 2rem | `gap-1` … `gap-6` |
| `--text-xs…2xl` | 0.75 / 0.875 / 1 / 1.125 / 1.25 / 1.5rem | `text-xs` … `text-2xl` |
| `--transition` | фон, граница, цвет, тень, opacity по 0.2s | `transition` |
| `--z-modal` / `--z-modal-backdrop` | 50 / 45 | `z-50` |

### 2.4 Масштаб интерфейса на больших мониторах

В `app.css` корневой шрифт растёт: `1920px → 18px`, `2560px → 20px`,
`3200px → 22px`. Вся вёрстка в `rem`, поэтому **не задавай размеры в `px`** —
иначе элемент выпадет из общего масштаба на 2K.

---

## 3. Брейкпоинты

Значения Tailwind и Sass синхронизированы.

| Имя | Ширина | Где использовать |
| :--- | :--- | :--- |
| `xs` | 480px | только SCSS-переменная, утилит нет |
| `sm` | 640px | переход от телефона к планшету |
| `md` | 768px | граница мобильной вёрстки страниц (`hidden md:block`) |
| `lg` | 1024px | двух-/трёхколоночные сетки |
| `xl` | 1280px | полные десктопные сетки |
| `2xl` | 1536px | широкие мониторы, увеличенные боковые колонки |

**В JS** — только из `$lib/breakpoints`, не строкой:

```ts
import { MOBILE_MQ, COMPACT_MQ } from '$lib/breakpoints';
// MOBILE_MQ  = '(max-width: 767px)'
// COMPACT_MQ = '(max-width: 1023px)'
```

**В SCSS** — `@use "$lib/styles/base/variables" as v;` → `v.$breakpoint-md`.
Медиазапрос «до» пишется как `$breakpoint-md - 1px`, чтобы не пересекаться с
`min-width` правилами Tailwind.

---

## 4. Компоненты-строительные блоки

Всё новое собирается из них, а не из самописных обёрток.

### 4.1 `Field.svelte` — анатомия поля формы

`src/lib/components/ui/Field.svelte`. Подпись сверху, контрол сниппетом,
подсказка и ошибка снизу.

```svelte
<Field id="hyst" label="Гистерезис" hint="Допустимо 0…50" error={err} required>
	{#snippet children({ describedBy })}
		<label class="input w-full" class:input-error={!!err}>
			<input id="hyst" type="number" aria-describedby={describedBy} />
			<span class="label">°C</span>
		</label>
	{/snippet}
</Field>
```

Даёт: `text-sm font-medium` у подписи, `text-xs text-base-content/60` у
подсказки, `text-xs text-error` у ошибки, `*` при `required`, связку
`aria-describedby` и якорь `data-field` для навигации из мастера.

### 4.2 `FormSection.svelte` — карточка-секция

`src/lib/components/ui/FormSection.svelte`.

```svelte
<FormSection title="Параметры процесса" description="Что учитывает модель">
	<!-- содержимое -->
</FormSection>
```

`bg-base-100 border-base-content/10 rounded-xl border p-3 shadow-xs sm:p-4`,
заголовок `text-sm font-semibold`. Используй в мастере и там, где нужны
настоящие карточки. На плоских экранах (`/oc/ssvc`, `/oc/telemetry`) карточек
нет — секции разделяются заголовком и линией.

### 4.3 `SettingRow.svelte` — строка настройки

`src/lib/components/SsvcSettings/SettingRow.svelte`.

```svelte
<SettingRow label="Гистерезис при отборе тела" field="hyst" hint="Требуется API 1.9">
	<span class="text-sm font-semibold tabular-nums">0,12 °C</span>
</SettingRow>
```

Подпись слева (`text-sm`), контрол справа (`shrink-0`), подсказка второй
строкой на всю ширину. Атрибут `data-setting={field}` — по нему тесты и e2e
находят строку.

### 4.4 `Toggle.svelte` — самописный переключатель

`src/lib/components/Toggle.svelte`, пропсы `checked` (`$bindable`),
`disabled`, `onchange`. Внутри `.toggle-container` / `.toggle-input` /
`.toggle-slider`.

**Для справочных (read-only) значений тумблер не нужен** — выключенный тумблер
читается как «можно включить». Пиши текстом «Включено» / «Выключено».

### 4.5 Модальные окна

Два пути, оба на DaisyUI:

```svelte
<!-- Императивно: ConfirmDialog / InputDialog через svelte-modals -->
modals.open(ConfirmDialog, {
	title: 'Удалить профиль',
	message: `Удалить «${name}»?`,
	labels: { cancel: { label: 'Отмена', icon: IconX }, confirm: { label: 'Удалить', icon: IconTrash } },
	onConfirm: async () => { /* ... */ }
});
```

```svelte
<!-- Декларативно: свой диалог, как в EditNumbersModal -->
<Portal>
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button type="button" class="absolute inset-0 bg-black/40 backdrop-blur-sm"
		        aria-label="Закрыть" onclick={close}></button>
		<div role="dialog" aria-modal="true" aria-labelledby="title"
		     class="border-base-content/10 bg-base-100 relative z-10 flex w-full max-w-md
		            flex-col gap-3 rounded-2xl border p-4 shadow-2xl"
		     transition:fly={{ y: 50, duration: 200 }} use:focusTrap>
			<h2 id="title" class="text-lg font-semibold">Заголовок</h2>
			<!-- поля -->
			<div class="border-base-content/10 flex justify-end gap-2 border-t pt-3">
				<button class="btn btn-primary btn-sm">Сохранить</button>
				<button class="btn btn-ghost btn-sm">Отменить</button>
			</div>
		</div>
	</div>
</Portal>
```

Легаси `.modal-overlay` / `.modal-dialog` / `.modal-content` (стекло) в новом
коде не используются. Кнопка «Отменить» — `btn-ghost`, не `btn-warning`.

### 4.6 Датчики и схемы
- `Telemetry/ThermalSensors.svelte` — строки «наименование слева, значение
  справа»: флекс `label / spacer / value`, `nowrap`, подпись `truncate`.
- `Telemetry/RectImg.svelte` — SVG-схема установки. Все числа и подписи —
  отдельным HTML-слоем поверх полотна (`xPct` / `yPct` от `VIEW`), цвета — только
  токены темы.

### 4.7 Общие примитивы страниц (`src/lib/components/ui/`)

Три компонента закрывают повторяющиеся куски всех переведённых экранов.
Не копируй их разметку — импортируй.

```svelte
<!-- Заголовок раздела: капс, приглушённый, с необязательным действием справа -->
<SectionHeading hint="Пояснение под заголовком">Монитор системы</SectionHeading>
<SectionHeading level={3}>
	Параметры подключения
	{#snippet actions()}
		<button class="btn btn-sm">Показать настройки</button>
	{/snippet}
</SectionHeading>

<!-- Строка «подпись — значение» / «подпись — контрол» -->
<StatusRow label="Статус подсистемы" hint="Текст под строкой">
	<span class="badge badge-success badge-sm">Работает</span>
</StatusRow>
<StatusRow label="Client ID" value={mqttStatus.client_id} />
```

- **`SectionHeading`** — заголовок раздела (`h2`, с `level={3}` — `h3`).
  Действие рендерится в той же строке (`flex-nowrap`): при `flex-wrap`
  кнопка на телефоне уезжала вниз и между заголовком и действием появлялась полоса.
- **`StatusRow`** — пара «подпись слева, значение справа» с разделителем
  `border-base-content/10`. Без `value` рендерит сниппет контрола. Пустое
  значение не создаёт строку (§5.4).
- **`TabbedPage`** — оболочка страницы с вкладками: `?tab=<id>`, восстановление
  выбранной вкладки из URL, `SettingsMobileScroll` на узком экране с прокруткой
  к разделу из ссылки. Используется в `/system`, `/oc/settings` и `/oc/ssvc`;
  раньше эта логика была скопирована в каждую страницу по-своему.

```svelte
<TabbedPage tabs={tabItems} sectionIdPrefix="system" mobileTitle="Система" />
```

`TabItem` — `{ id, title, component, props? }`.

#### Раскрытие секции — в её заголовке

`SectionHeading` умеет быть переключателем: передай `expanded` и `onToggle`,
а состояние держи на странице.

```svelte
<!-- состояние на странице: секции разных колонок должны открываться независимо -->
<SectionHeading level={3} expanded={settingsOpen} onToggle={() => (settingsOpen = !settingsOpen)}>
	Параметры сети
</SectionHeading>
```

Почему так, а не кнопкой под содержимым:

- **Выравнивание без пустых строк.** На двухколоночных экранах (`/wifi`,
  `/network`) колонки разной высоты: у станции четыре строки, у точки доступа
  три. Кнопки «Показать настройки» внизу колонок вставали на разной высоте, и
  экран выглядел перекошенным. В заголовке они на одной линии при любом
  содержимом.
- **Не растягиваем колонки.** `items-stretch` выровнял бы кнопки, но под
  короткой колонкой осталась бы пустая полоса (§6.6) — это признано неудачным.
- **Состояние — у страницы**, потому что заголовок и содержимое живут в разных
  компонентах: страница передаёт его в `SectionHeading` и `bind:`-ом в тело
  секции. Внутри компонента состояние прятать нельзя — кнопка окажется вне
  заголовка.
- **Вся левая часть заголовка — `<button>`** с `aria-expanded`: попадает в Tab и
  сообщает состояние скринридеру. Справа — подпись «Показать/Скрыть настройки».
- Если у секции два независимых раскрытия (детали и настройки), второе остаётся
  обычным `actions`-действием в заголовке.

---

## 5. Паттерны, которые уже отработаны

### 5.1 Строка «подпись — значение»

Для списков, где важна иерархия, а не сетка:

```svelte
<div class="border-base-content/10 flex items-baseline justify-between gap-3
            border-b py-1.5 last:border-b-0">
	<dt class="text-base-content/60 min-w-0 text-sm leading-snug">Время старта</dt>
	<dd class="shrink-0 text-sm font-semibold tabular-nums">17:05</dd>
</div>
```

`justify-between` растягивает пару по ширине контейнера. Если колонка шире
содержимого и появляется «полоса» между подписью и значением — задай контейнеру
`w-fit` и колонку в гриде `auto`.

### 5.2 Список с неизменной шириной

Чтобы элементы не прыгали при появлении/исчезновении строк, ширина колонки
задаётся фиксированно (`grid-cols-[18rem_auto_auto]`), а не по содержимому
(`auto`, `1fr`, `w-fit` сбоку от длинного соседа).

### 5.3 Сетка карточек

```svelte
<div class="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
```

Растёт/сжимается сам, без медиазапросов. Для равных по важности элементов.

### 5.4 Пустые значения не создают строку

Правило одно на блок: `undefined`, нулевая длительность (`0:00:00`), нулевой
счётчик не рендерятся. Если содержательных строк нет — блок скрывается целиком,
иначе он занимает место и сдвигает компоновку.

### 5.5 Числа

Русская десятичная запись, `tabular-nums` везде, где числа обновляются:

```svelte
<span class="text-sm font-semibold tabular-nums">
	{value.toFixed(1).replace('.', ',')} °C
</span>
```

Для сложных случаев — `$lib/utils/formatters`: `formatDuration`, `formatVolume`,
`formatTemp`, `formatFlow`, `formatPercent`, `formatRatio`. Не дублируй
форматирование в компонентах.

### 5.6 Кнопки

| Роль | Классы |
| :--- | :--- |
| главное действие | `btn btn-primary` |
| второстепенное | `btn` |
| отмена / закрытие | `btn btn-ghost` |
| разрушительное | `btn btn-error` (но см. п. 6.1) |
| компактное | `btn btn-sm` |

⚠️ Глобальный `.btn` в `+layout.svelte` задаёт `background: none; border: none`
поверх DaisyUI. Поэтому `btn-error`, `btn-success`, `btn-outline` **не дают
фона** — проверяй глазами. Если нужен цветной вариант, добавь локальный класс:

```svelte
<button class="btn btn-block stop-all">Аварийная остановка</button>
<style>
	.stop-all { background-color: var(--red-600); color: var(--white); }
</style>
```

### 5.7 Фокус и клавиатура

Глобальный `:focus-visible` уже задан (`outline: 2px solid var(--color-primary)`).
Не перекрывай его `outline: none` без замены. Интерактивные `div`/`span`
недопустимы — только `button`/`a`, либо `tabindex="0"` + обработка Enter/Space.

---

## 6. Грабли (проверено на практике)

### 6.1 `btn-error` / `btn-success` / `btn-outline` без фона

См. 5.6. Глобальный `.btn` перебивает модификаторы DaisyUI.

### 6.2 `width: 100%` у высоких картинок

Если контент портретный (например, схема 280×470), `width: 100%` в широкой
колонке раздувает высоту далеко за экран. Задавай размер от **высоты**:

```css
height: clamp(16rem, calc(100dvh - 13rem), 54rem);
aspect-ratio: 280 / 470;
width: auto;
max-width: 100%;
```

### 6.3 `height: 100%` в колонке `auto`

Процентная высота разрешается в ноль — элемент исчезает. Либо задай родителю
явную высоту, либо используй `calc(100dvh - N)`.

### 6.4 `flex: 1 1 0` без ограничения родителя

Растёт только до `min-height` и останавливается. Нужен либо ограниченный
родитель (`min-h-0` + `flex-1` по цепочке), либо `dvh`-формула.

### 6.5 Вложенная прокрутка

`overflow-y: auto` внутри страницы = две прокрутки на одном экране. Это уже
признавалось неудачным. Прокручивается страница; если контент длинный —
перестраивай компоновку, а не добавляй скролл колонке.

То же для горизонтали: **навигация не должна прокручиваться вбок.** Список
разделов на телефоне — вертикальный (`flex-col`), а не лента с
`overflow-x-auto` и `whitespace-nowrap`. Лента обрезала длинные названия
(«Датчик давления (BMP581)», «Часы реального времени») и выглядела как
случайно появившаяся полоса. Горизонтальный скролл допустим только там, где
без него нельзя: таблица с колонками (`ProfileOpenConnectRelayTab`,
`EditParallelV3`) или график.

### 6.6 `items-stretch` в гриде

Значение по умолчанию. Колонка с коротким содержимым растягивается на высоту
высокого соседа и остаётся пустой. Всегда пиши `items-start`, если не нужна
равная высота.

### 6.7 Дублирование заголовка

Если этап/заголовок уже показан в строке состояния сверху — не повторяй его
над контентом: лишняя строка и пустая полоса под ней.

### 6.8 Prettier и большие SVG

`npx prettier --write` переформатирует всю геометрию SVG (тысячи строк диффа).
Правь такие файлы вручную или откатывай форматирование:

```bash
git checkout -- path/to/BigSvg.svelte   # откатить, если правка была мала
```

При откате легко потерять свои же изменения — сначала сохрани копию.

### 6.9 `mx-0` на обёртке страницы

Стандартная обёртка страниц — `mx-0 my-1 sm:mx-8 sm:my-8`, горизонтальных
отступов на телефоне нет. У страниц с карточками это нормально (у карточки свой
`padding`), но у плоской разметки содержимое прилипает к краям. Добавляй
`px-3 py-2 sm:px-0`.

---

## 7. Иконки

Только Tabler через `unplugin-icons`. Никаких FontAwesome и `svelte-fa`.

```svelte
import IconCheck from '~icons/tabler/check';
<IconCheck class="size-4 shrink-0" />
```

Размер — `size-4` (в кнопках) или `size-3.5` (в строках), всегда `shrink-0`
рядом с текстом. Часто используемые: `x`, `check`, `pencil`, `trash`, `plus`,
`reload`, `alert-triangle`, `info-circle`, `chevron-down`, `circle-check`,
`circle-x`, `loader-2`, `temperature`, `wifi`, `settings`.

---

## 8. Доступность: минимум

- `<button>` вместо `<div onclick>`; иконка-кнопка — с `aria-label` и `title`.
- Заголовки по уровням: `h1` один на страницу, разделы — `h2`/`h3`.
- Модалка: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `use:focusTrap`.
- Скрытая подпись состояния — `<span class="sr-only">`.
- `aria-pressed` у кнопок-переключателей, `aria-current` у активного пункта списка.
- Анимации — только под `@media (prefers-reduced-motion: no-preference)`.

---

## 9. Чек-лист перед сдачей

```bash
cd interface
npx svelte-check --tsconfig ./tsconfig.json --output machine   # 0 ошибок
npx vitest run                                                  # всё зелёное
npx prettier --write <изменённые файлы>                         # формат
```

Глазами:

- [ ] 390px — нет горизонтального скролла, отступы от краёв есть.
- [ ] 1280×720 и 1440×900 — нет вертикальной прокрутки (или она осознанная).
- [ ] 1920 и 2560 — интерфейс не выглядит мелким (масштаб из 2.4 работает).
- [ ] Обе темы: `corporate` и `business` — текст читается, границы видны.
- [ ] Все интерактивные элементы достижимы Tab, фокус виден.
- [ ] Числа обновляются без «прыжков» ширины (`tabular-nums`).
- [ ] Пустые значения не создают пустых строк.

Проверить тему в консоли браузера:

```js
document.documentElement.dataset.theme = 'business';  // и обратно 'corporate'
```

---

## 10. Локальная проверка без контроллера

Поднять mock-сервер с правдоподобными ответами (`/rest/telemetry`,
`/rest/sensor`, `/rest/settings`, `/rest/alarms`, `/rest/oc/info`) и направить
на него dev-прокси:

```bash
cd interface
DEV_OC_PROXY_HTTP=http://127.0.0.1:8795 npx vite dev --port 5195 --host 127.0.0.1
```

Полезные трюки в консоли браузера:

```js
// подменить поле ответа, не трогая mock
const orig = window.fetch;
window.fetch = async (u, i) => {
  const r = await orig(u, i);
  if (String(u).includes('/rest/telemetry')) {
    const j = await r.clone().json();
    j.telemetry.volume = { heads: 0, late_heads: 0, hearts: 0, tails: 0 };
    return new Response(JSON.stringify(j), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  return r;
};
```

Замеры размеров:

```js
const b = document.querySelector('.svg-column')?.getBoundingClientRect();
const s = document.querySelector('.drawer-content > div.overflow-y-auto');
({ svg: [Math.round(b.width), Math.round(b.height)],
   pageScroll: s.scrollHeight > s.clientHeight + 1,
   hScroll: document.documentElement.scrollWidth > innerWidth + 1 });
```

---

## 11. Карта файлов

| Что нужно | Где |
| :--- | :--- |
| Токены, темы, масштаб, `:focus-visible` | `src/app.css` |
| Глобальные `.btn`, `.input-field`, `.edit-button`, `.values-container` | `src/routes/+layout.svelte` (`:global`) |
| Каркас приложения, область прокрутки | `src/routes/+layout.svelte` (`drawer-content`) |
| Брейкпоинты для JS | `src/lib/breakpoints.ts` |
| Брейкпоинты и миксины для SCSS | `src/lib/styles/base/_variables.scss`, `_mixins.scss` |
| Глобальные SCSS-модули | `src/lib/styles/open-connect-main.scss` — точка входа и список того, что удалено |
| Строки настроек легаси | `src/lib/styles/components/_setting-containers.scss` — только `.settings-item` формы профиля |
| Мобильные секции настроек | `src/lib/styles/components/_settings-page-mobile.scss`, `settings-layout/SettingsMobileScroll.svelte` |
| Поле формы | `src/lib/components/ui/Field.svelte` |
| Карточка-секция | `src/lib/components/ui/FormSection.svelte` |
| Заголовок раздела | `src/lib/components/ui/SectionHeading.svelte` |
| Строка «подпись — значение» | `src/lib/components/ui/StatusRow.svelte` |
| Строка настройки с контролом | `src/lib/components/SsvcSettings/SettingRow.svelte` |
| Оболочка страницы с вкладками | `src/lib/components/ui/TabbedPage.svelte` |
| Тумблер | `src/lib/components/Toggle.svelte` |
| Модалки | `ConfirmDialog.svelte`, `InputDialog.svelte`, `SsvcSettings/EditNumbersModal.svelte` |
| Пароль с глазом | `src/lib/components/InputPassword.svelte` |
| Форматтеры чисел | `src/lib/utils/formatters.ts` |
| Иконки | `~icons/tabler/*` через `unplugin-icons` |

---

## 12. Куда смотреть дальше

- [styling.md](./styling.md) — стратегия Tailwind + DaisyUI, что допустимо в SCSS.
- [frontend.md](./frontend.md) — конкретные экраны: где какие классы остались,
  история решений по `/oc/settings`, `/oc/ssvc`, `/oc/telemetry`.
- [frontend-styles-review.md](./frontend-styles-review.md) — аудит стилей,
  список известных проблем и незакрытых задач.
- [telemetry-schematic-redesign-prompt.md](./telemetry-schematic-redesign-prompt.md) —
  промт для редизайна схемы колонны.
