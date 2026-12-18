/**
 * Единственный источник подписей, единиц и подсказок калькулятора профиля.
 *
 * Модуль не знает про Svelte, модель и состояние: только тексты. Редактор
 * профиля и страница документации обязаны брать подписи отсюда, чтобы
 * одинаковые поля назывались одинаково (план §4.3, §5.6, Task 10).
 *
 * Ключи `FIELD_LABELS` — пути полей профиля ровно в том виде, в котором их
 * отдаёт модель в `analytics.issues[].field` (например,
 * `ssvcSettings.valve_bw[0]`). Это позволяет раскладывать проблемы модели по
 * шагам без второй таблицы соответствий.
 */

import {
	FORMULA_MODES,
	PREDEC_VALUES,
	formulaModeHint,
	formulaModeLabel,
	predecLabel
} from '$lib/actions/rectificationRules';

/** Шаги калькулятора: Сырьё → Оборудование → Фракции → Проверка. */
export type CalculatorStepId = 1 | 2 | 3 | 4;

export interface CalculatorStepMeta {
	readonly id: CalculatorStepId;
	readonly title: string;
	readonly subtitle: string;
	/** Одна строка цели шага (план §5.7). */
	readonly description: string;
}

export const CALCULATOR_STEPS = [
	{
		id: 1,
		title: 'Сырьё',
		subtitle: 'объём и крепость',
		description: 'Сколько сырца в кубе, его крепость и мощность нагрева.'
	},
	{
		id: 2,
		title: 'Оборудование',
		subtitle: 'клапаны и периоды',
		description: 'Пропускная способность клапанов и периоды ШИМ.'
	},
	{
		id: 3,
		title: 'Фракции',
		subtitle: 'доли и режимы',
		description: 'Доли фракций от АС, режимы отбора и стратегия формулы.'
	},
	{
		id: 4,
		title: 'Проверка',
		subtitle: 'таймлайн и итоги',
		description: 'Итоги, остаток, КПН и предупреждения модели.'
	}
] as const satisfies readonly CalculatorStepMeta[];

/** Количество шагов; участники навигации не должны хардкодить 4. */
export const CALCULATOR_STEP_COUNT = CALCULATOR_STEPS.length;

/** Метаданные шага по номеру. */
export function stepMeta(id: CalculatorStepId): CalculatorStepMeta {
	return CALCULATOR_STEPS[id - 1];
}

/** Название шага для `aria-label`, заголовков и тестов документации. */
export function stepTitle(id: CalculatorStepId): string {
	return stepMeta(id).title;
}

/** Одна подпись поля: текст, единица и необязательная подсказка. */
export interface CalculatorFieldLabel {
	readonly label: string;
	readonly unit?: string;
	readonly hint?: string;
	/** Значение вычисляется моделью и не редактируется вручную. */
	readonly readOnly?: boolean;
}

/**
 * Подписи полей по путям профиля.
 *
 * `unit` выводится отдельно от `label`, чтобы форма и таблицы могли
 * расположить единицу по-своему. Для процентов от АС `unit` — это семантика
 * «% от АС», а не физическая единица.
 */
export const FIELD_LABELS = {
	// --- Шаг 1. Сырьё ---------------------------------------------------
	volumeL: {
		label: 'Объём заливки',
		unit: 'л',
		hint: 'АС = объём × крепость.'
	},
	strengthVol: {
		label: 'Крепость сырца',
		unit: '% об.',
		hint: 'Показания ареометра; АС = объём × крепость.'
	},
	powerKw: {
		label: 'Мощность нагрева',
		unit: 'кВт',
		hint: 'Мощность нагрева колонны.'
	},
	stabilizationMin: {
		label: 'Стабилизация (ожидание)',
		unit: 'мин:с',
		hint: 'Ожидание перед отбором; вводится минутами и секундами (до 300:00), в API уходит start_delay в секундах.'
	},
	stabilizationSec: {
		label: 'Стабилизация (ожидание)',
		unit: 'мин:с',
		hint: 'Ожидание перед отбором; вводится минутами и секундами (до 300:00), в API уходит start_delay в секундах.'
	},

	// --- Шаг 2. Оборудование --------------------------------------------
	'ssvcSettings.valve_bw[0]': {
		label: 'Клапан голов',
		unit: 'мл/ч',
		hint: 'Пропускная способность при 100 % открытии — это не расход.'
	},
	'ssvcSettings.valve_bw[1]': {
		label: 'Клапан тела',
		unit: 'мл/ч',
		hint: 'Пропускная способность при 100 % открытии — это не расход.'
	},
	'ssvcSettings.valve_bw[2]': {
		label: 'Клапан 3 (подголовники/хвосты)',
		unit: 'мл/ч',
		hint: 'Один клапан на две поздние фракции — выбрать можно только одну.'
	},
	'ssvcSettings.heads[1]': {
		label: 'Период голов',
		unit: 'с',
		hint: 'Длина цикла ШИМ, с (1…999). Открытие клапана вводить не нужно — его считает модель, результат показан под полем.'
	},
	'ssvcSettings.late_heads[1]': {
		label: 'Период подголовников',
		unit: 'с',
		hint: 'Длина цикла ШИМ, с (1…999). Открытие клапана вводить не нужно — его считает модель, результат показан под полем.'
	},
	'ssvcSettings.hearts[1]': {
		label: 'Период тела',
		unit: 'с',
		hint: 'Длина цикла ШИМ, с (1…999). Открытие клапана вводить не нужно — его считает модель, результат показан под полем.'
	},
	'ssvcSettings.tails[1]': {
		label: 'Период хвостов',
		unit: 'с',
		hint: 'Длина цикла ШИМ, с (1…999). Открытие клапана вводить не нужно — его считает модель, результат показан под полем.'
	},
	'ssvcSettings.tank_mmhg': {
		label: 'Давление в кубе',
		unit: 'мм рт. ст.',
		hint: 'На сколько давление в кубе выше атмосферного (0…50): SSVC прибавляет это к барометру. Модель считает при 1 атм; значение больше 0 — только предупреждение.'
	},
	'ssvcSettings.start_delay': {
		label: 'Задержка старта',
		unit: 'мин:с',
		hint: 'Модель выводит задержку из стабилизации; в API — целые секунды 0…18000. Поле не редактируется.',
		readOnly: true
	},

	// --- Шаг 3. Фракции -------------------------------------------------
	'heads.percent': {
		label: 'Доля голов',
		unit: '% от АС',
		hint: '% от абсолютного спирта (АС), одинаково для всех фракций.'
	},
	'heads.targetCycles': {
		label: 'Циклы полного испарения АС',
		unit: 'шт.',
		hint: 'Режим «по циклам»: сколько полных испарений АС приходится на этап голов.'
	},
	'heads.targetFlowMlh': {
		label: 'Желаемая скорость голов',
		unit: 'мл/ч',
		hint: '0 — авто по циклам.'
	},
	'late_heads.enabled': {
		label: 'Подголовники включены',
		hint: 'Выключенная стадия не отбирает и не участвует в сумме фракций.'
	},
	'late_heads.percent': {
		label: 'Доля подголовников',
		unit: '% от АС',
		hint: '% от абсолютного спирта (АС), одинаково для всех фракций.'
	},
	'late_heads.targetFlowMlh': {
		label: 'Желаемая скорость подголовников',
		unit: 'мл/ч',
		hint: '0 — авто: скорость из мощности и целевого КПН.'
	},
	'late_heads.targetRefluxRatio': {
		label: 'Целевой КПН подголовников',
		hint: 'Для режима «Авто»; по умолчанию 15. Больше КПН — медленнее отбор.'
	},
	'hearts.enabled': {
		label: 'Тело включено',
		hint: 'Выключенное тело оставляет его АС в кубе.'
	},
	'hearts.percent': {
		label: 'Доля тела',
		unit: '% от АС',
		hint: '% от абсолютного спирта (АС), если тело завершается по проценту.'
	},
	'hearts.targetFlowMlh': {
		label: 'Желаемая скорость тела',
		unit: 'мл/ч',
		hint: '0 — режим «Авто» по целевому КПН.'
	},
	'hearts.targetRefluxRatio': {
		label: 'Целевой КПН тела',
		hint: 'Для режима «Авто»; по умолчанию 3,5. КПН — коэффициент паровой нагрузки.'
	},
	'tails.enabled': {
		label: 'Хвосты включены',
		hint: 'Клапан 3: подголовники ИЛИ хвосты, не обе стадии сразу.'
	},
	'tails.percent': {
		label: 'Доля хвостов',
		unit: '% от АС',
		hint: '% от абсолютного спирта (АС), одинаково для всех фракций.'
	},
	'tails.targetFlowMlh': {
		label: 'Желаемая скорость хвостов',
		unit: 'мл/ч',
		hint: '0 — авто.'
	},
	'tails.strengthPct': {
		label: 'Крепость хвостов',
		unit: '% об.',
		hint: 'По умолчанию 45 %; 0 недопустим. Крепость по температуре задаётся полем «Температура хвостов».'
	},
	'ssvcSettings.hearts_finish_temp': {
		label: 'Т куба (ТД2)',
		unit: '°C',
		hint: 'Температура куба, при которой тело завершается; 0 — по % от АС.'
	},
	'ssvcSettings.tails_temp': {
		label: 'Т завершения хвостов',
		unit: '°C',
		hint: 'Перекрывает крепость хвостов кривой кипения куба.'
	},
	'ssvcSettings.formula': {
		label: 'Формула снижения',
		hint: 'Выкл / Формула / Авто 92+. «Авто 92+» требует работающего предекремента.'
	},
	'ssvcSettings.formula_start_temp': {
		label: 'Начало формулы',
		unit: '°C',
		hint: 'В режиме «Авто 92+» начало всегда 92 °C.'
	},
	'ssvcSettings.hyst': {
		label: 'Гистерезис',
		unit: '°C',
		hint: 'Для предекремента 0,07 °C нужен гистерезис ≥ 0,12 °C, для 0,13 °C — ≥ 0,18 °C.'
	},
	'ssvcSettings.decrement': {
		label: 'Декремент',
		unit: '%',
		hint: 'Шаг снижения скорости на устройстве; время тела модель не сокращает.'
	},
	'ssvcSettings.predec': {
		label: 'Предекремент',
		hint: 'Выкл / 0,07 °C / 0,13 °C; без достаточного гистерезиса не сработает.'
	},
	'ssvcSettings.extended_heads': {
		label: 'Сброс и снижение',
		hint: 'Управляет release_timer, release_speed и heads_final.'
	},
	'ssvcSettings.release_timer': {
		label: 'Длительность сброса',
		unit: 'с',
		hint: 'Сброс голов: дополнительное открытие клапана в начале этапа.'
	},
	'ssvcSettings.release_speed': {
		label: 'Открытие при сбросе',
		unit: 'с',
		hint: 'Открытие клапана голов во время сброса.'
	},
	'ssvcSettings.heads_final': {
		label: 'Открытие в конце этапа голов',
		unit: 'с',
		hint: 'Снижение голов: открытие должно быть меньше периода голов.'
	},
	'planning.firstPredecTd2': {
		label: 'ТД2 первого предекремента',
		unit: '°C',
		hint: 'Ожидаемая температура по руководству 92…94 °C; влияет на оценку «Авто 92+».'
	},

	// --- Вычисляемые поля (read-only) -----------------------------------
	'ssvcSettings.heads[0]': {
		label: 'Расчётное открытие голов',
		unit: 'с',
		hint: 'Рассчитывается моделью; вручную не редактируется.',
		readOnly: true
	},
	'ssvcSettings.late_heads[0]': {
		label: 'Расчётное открытие подголовников',
		unit: 'с',
		hint: 'Рассчитывается моделью; вручную не редактируется.',
		readOnly: true
	},
	'ssvcSettings.hearts[0]': {
		label: 'Расчётное открытие тела',
		unit: 'с',
		hint: 'Рассчитывается моделью; вручную не редактируется.',
		readOnly: true
	},
	'ssvcSettings.tails[0]': {
		label: 'Расчётное открытие хвостов',
		unit: 'с',
		hint: 'Рассчитывается моделью; вручную не редактируется.',
		readOnly: true
	},
	'ssvcSettings.heads_timer': {
		label: 'Таймер голов (без стабилизации)',
		unit: 'с',
		hint: 'Стабилизация — отдельный этап и в этот таймер не входит.',
		readOnly: true
	},
	'ssvcSettings.late_heads_timer': {
		label: 'Таймер подголовников',
		unit: 'с',
		hint: 'Рассчитывается моделью.',
		readOnly: true
	},
	'ssvcSettings.hearts_timer': {
		label: 'Таймер тела',
		unit: 'с',
		hint: 'Рассчитывается моделью.',
		readOnly: true
	},
	'ssvcSettings.tails_timer': {
		label: 'Таймер хвостов',
		unit: 'с',
		hint: 'Рассчитывается моделью.',
		readOnly: true
	},
	fractions: {
		label: 'Фракции',
		hint: 'Сумма процентов включённых фракций от АС.',
		readOnly: true
	},
	ssvcSettings: {
		label: 'Настройки SSVC',
		hint: 'Вычисленные моделью пары и таймеры для контроллера.',
		readOnly: true
	},
	analytics: {
		label: 'Расчёт модели',
		hint: 'Результат расчёта процесса.',
		readOnly: true
	},
	'analytics.residualFortress': {
		label: 'Крепость остатка',
		unit: '% об.',
		hint: 'Крепость остатка в кубе после всех включённых стадий.',
		readOnly: true
	}
} as const satisfies Record<string, CalculatorFieldLabel>;

/** Ключ подписи поля — это путь поля профиля. */
export type CalculatorFieldKey = keyof typeof FIELD_LABELS;

function labelEntry(path: string): CalculatorFieldLabel | undefined {
	return FIELD_LABELS[path as CalculatorFieldKey] as CalculatorFieldLabel | undefined;
}

/** Подпись поля или сам путь, если подписи ещё нет. */
export function fieldLabel(path: string): string {
	return labelEntry(path)?.label ?? path;
}

/** Единица поля (может отсутствовать). */
export function fieldUnit(path: string): string | undefined {
	return labelEntry(path)?.unit;
}

/** Подсказка поля (может отсутствовать). */
export function fieldHint(path: string): string | undefined {
	return labelEntry(path)?.hint;
}

/** `true`, если поле вычисляет модель и его нельзя редактировать. */
export function isReadOnlyField(path: string): boolean {
	return labelEntry(path)?.readOnly === true;
}

/** Склонения стадий для таблиц и сводок. */
export const STAGE_LABELS = {
	heads: 'Головы',
	late_heads: 'Подголовники',
	hearts: 'Тело',
	tails: 'Хвосты'
} as const;

export type CalculatorStageKey = keyof typeof STAGE_LABELS;

/** Явные режимы вместо двух полей, которые очищают друг друга. */
export const MODE_LABELS = {
	heads: {
		cycles: 'По циклам',
		flow: 'По скорости'
	},
	lateHeads: {
		manual: 'Вручную',
		auto: 'Авто'
	},
	heartsSpeed: {
		auto: 'Авто (R)',
		manual: 'Вручную'
	},
	heartsFinish: {
		temp: 'По Т куба (ТД2)',
		percent: 'По % от АС'
	},
	tailsSpeed: {
		manual: 'Вручную',
		auto: 'Авто'
	},
	valve3: {
		late_heads: 'Подголовники',
		tails: 'Хвосты'
	},
	enabled: {
		on: 'Вкл',
		off: 'Выкл'
	}
} as const;

/**
 * Подписи шага 3: таблица фракций, инлайн-редакторы и сводка шага.
 *
 * Здесь только текст: режимы и подписи полей уже есть в `MODE_LABELS` и
 * `FIELD_LABELS`. Компоненты не должны содержать собственных строк (план §4.3).
 */
export const FRACTION_LABELS = {
	tableCaption: 'Фракции: включение, доля от АС, режим, расчётная скорость и время',
	columns: {
		stage: 'Фракция',
		enabled: 'Вкл.',
		percent: '% от АС',
		mode: 'Режим',
		flow: 'Скорость, мл/ч',
		time: 'Время',
		status: 'Статус'
	},
	rowNotes: {
		heads: 'обязательный этап',
		hearts: 'обязательный этап'
	},
	enabledYes: 'Да',
	enabledNo: 'Нет',
	expand: 'Раскрыть',
	collapse: 'Свернуть',
	tableHint: 'Вкладки переключают стадию; значения сохраняются при переключении.',
	status: {
		ok: 'OK',
		error: 'Ошибка',
		off: 'Выкл.'
	},
	overview: {
		sumTitle: 'Сумма включённых долей',
		sumUnit: '% от АС',
		sumRest: (share: string): string => `Сумма ${share} — остальное АС останется в кубе.`
	},
	editor: {
		readoutsTitle: 'Расчёт по модели',
		/** Подпись переключателя «включена» для поздних фракций. */
		toggleLabel: 'Включена',
		readouts: {
			volume: 'Объём',
			flow: 'Расчётная скорость',
			time: 'Время этапа',
			open: 'Расчётное открытие',
			openUnit: 'с',
			kpn: 'КПН'
		},
		heads: {
			modeLegend: 'Режим отбора голов',
			advanced: 'Дополнительно: сброс и снижение',
			extendedToggle: 'Включить сброс и снижение',
			extendedHint: 'Поля ниже участвуют в расчёте, пока режим включён.'
		},
		lateHeads: {
			modeLegend: 'Режим отбора подголовников',
			valveLegend: 'Клапан 3',
			valveHint: 'Один клапан на две поздние фракции: включение подголовников отключает хвосты.',
			/**
			 * Подсказка к «Авто»: та же физика, что у тела, — отбор от мощности.
			 * Видимая часть — только формула: справочник по колоннам раскрывается
			 * отдельно, иначе блок «Авто» вырастал на несколько строк.
			 */
			autoHint: 'Авто: скорость = пар при текущей мощности ÷ (КПН + 1).',
			/** Заголовок раскрывающегося справочника ориентиров. */
			autoReferenceTitle: 'Ориентиры отбора по колоннам',
			/**
			 * Ориентиры «диаметр — мощность — отбор».
			 *
			 * 1,5–2″ — литературный диапазон (300–1000 мл/ч при 1,5–3 кВт).
			 * 3″ — оценка по площади сечения: она ≈2,25× больше, чем у 2″,
			 * поэтому во столько же раз выше рабочая мощность и, при том же
			 * КПН, отбор (модель считает мл/ч строго пропорционально мощности).
			 */
			autoReferenceRows: [
				{ column: '1,5–2″', power: '1,5–3 кВт', flow: '300–1000 мл/ч' },
				{ column: '3″', power: '4–6 кВт', flow: '700–2200 мл/ч' }
			],
			autoReferenceNote:
				'КПН 10–20 — медленная промывка насадки, 5–8 — ближе к скорости тела. КПН — отношение, поэтому от диаметра не зависит: диаметр ограничивает мощность по захлёбу, а мощность задаёт мл/ч. Строка 3″ — оценка по площади сечения.'
		},
		hearts: {
			finishLegend: 'Критерий завершения тела',
			speedLegend: 'Режим скорости тела',
			formulaLegend: 'Формула снижения',
			autoHint: 'Авто: скорость из целевого КПН, поле скорости не используется.',
			formulaStartLocked: 'В режиме «Авто 92+» начало формулы всегда 92 °C.'
		},
		tails: {
			modeLegend: 'Режим отбора хвостов',
			valveLegend: 'Клапан 3',
			valveHint: 'Один клапан на две поздние фракции: включение хвостов отключает подголовники.',
			strengthDefaultHint: 'По умолчанию 45 % об.'
		},
		warnings: {
			predecWillNotWork:
				'Предекремент не сработает: для 0,07 °C нужен гистерезис ≥ 0,12 °C, для 0,13 °C — ≥ 0,18 °C.',
			autoWithoutPredec:
				'Авто 92+ без предекремента: скорость не снижается заранее, первая ступенька будет резкой.',
			/** Быстрое исправление: выставить минимальный гистерезис. */
			fixHyst: (value: string): string => `Гистерезис ${value} °C`,
			/** Быстрое исправление: включить предекремент, при котором работает «Авто 92+». */
			fixPredec: (label: string): string => `Включить предекремент ${label}`
		}
	}
} as const;

/**
 * Подпись режима голов «по циклам» для таблицы и редактора.
 *
 * Число циклов приходит из профиля; форматирование — часть подписи, чтобы
 * компонент не собирал текст из кусков.
 */
export function headsCyclesLabel(cycles: number | undefined): string {
	const value = Number.isFinite(cycles) ? (cycles as number) : 0;
	return `${MODE_LABELS.heads.cycles} · ${value}×`;
}

export interface CalculatorOption<T extends string | number = number> {
	readonly value: T;
	readonly label: string;
	readonly hint?: string;
}

/** Варианты предекремента: подписи из общего правила `rectificationRules`. */
export const PREDEC_OPTIONS = PREDEC_VALUES.map((value) => ({
	value,
	label: predecLabel(value)
})) satisfies readonly CalculatorOption<number>[];

/** Режимы формулы: подписи и пояснения из общего правила. */
export const FORMULA_OPTIONS = FORMULA_MODES.map((value) => ({
	value,
	label: formulaModeLabel(value),
	hint: formulaModeHint(value)
})) satisfies readonly CalculatorOption<number>[];

/** Заголовки и служебные подписи каркаса калькулятора. */
export const CALCULATOR_SECTION_LABELS = {
	title: 'Калькулятор профиля ректификации',
	steps: 'Шаги калькулятора',
	placeholder: 'Поля шага появятся в Tasks 11–13. Ниже — состав шага из общей схемы.',
	// Секции шагов 1–2 (Task 11). Один источник заголовков для мастера.
	sourceFields: 'Параметры сырья',
	sourceReadouts: 'Результат расчёта',
	equipmentValves: 'Клапаны',
	equipmentPeriods: 'Периоды ШИМ',
	/**
	 * Пояснение к секции периодов: поле одно (период), открытие — вычисляемое.
	 * Раньше подсказка поля описывала пару `[открытие, период]` как два ввода
	 * и не говорила, что длинный/короткий период меняет в отборе.
	 */
	equipmentPeriodsNote:
		'Вводится только период. Открытие клапана модель рассчитывает из скорости отбора и пропускной способности — результат показан под каждым полем. Короткий период — частые импульсы и грубее шаг расхода; длинный — точнее дозирование, но заметнее пульсация отбора.',
	/** Строка под полем периода: что модель посчитала из введённого периода. */
	periodOpeningReadout: (open: string, period: string, duty: string): string =>
		`Открытие ${open} с из ${period} с (${duty})`,
	periodOpeningUnavailable: '— расчёт появится, когда план станет выполнимым',
	periodStageOff: 'стадия выключена',
	/** Заголовок окна с полным текстом проблемы пары `[открытие, период]`. */
	periodIssueTitle: 'Проблема пары [открытие, период]',
	equipmentPressure: 'Давление и задержка старта',
	step4Placeholder: 'Таймлайн и итоги переносятся в Task 13. Ниже — проблемы модели.'
} as const;

/** Подписи результатов расчёта — общие для карточек шага 4 и документации. */
export const RESULT_LABELS = {
	totalAS: 'АС в кубе',
	boilingTemp: 'Т кипения',
	/**
	 * Read-only оценка нагрева (Task 11).
	 *
	 * Модель пока не отдаёт `heatUpSec` (план, M2 не принят), поэтому плитка
	 * показывает единственное связанное с нагревом время модели —
	 * `analytics.oneCycleTime` (полное испарение АС при текущей мощности).
	 * Собственную физику UI не считает.
	 */
	heating: 'Нагрев',
	oneCycleTime: 'Полное испарение АС',
	fractions: 'Фракции',
	residue: 'Остаток в кубе',
	residualStrength: 'Крепость остатка',
	stabilization: 'Стабилизация',
	totalTime: 'Время этапов (без нагрева)',
	kpn: 'КПН',
	formula: 'Формула',
	assumptions: 'Допущения'
} as const;

/** Пояснения к read-only плиткам шага 1 (не единицы и не подписи полей). */
export const READOUT_NOTES = {
	totalAS: 'объём × крепость',
	boilingTemp: 'при текущей крепости сырца',
	heating: 'полное испарение АС при текущей мощности'
} as const;

/** Подписи сводки результата. */
export const SUMMARY_LABELS = {
	title: 'Сводка',
	totalAS: RESULT_LABELS.totalAS,
	totalTime: RESULT_LABELS.totalTime,
	residue: RESULT_LABELS.residue,
	residualStrength: RESULT_LABELS.residualStrength,
	warnings: 'Предупреждения',
	errors: 'Ошибки',
	feasible: 'План выполним',
	infeasible: 'Есть блокирующие ошибки',
	readonly: 'рассчитывается',
	/** Подсказка-заголовок у счётчиков: число открывает список проблем. */
	issuesHint: 'Нажмите, чтобы открыть окно с полным описанием проблем.',
	issuesPanel: 'Проблемы плана'
} as const;

/** Подписи действий мастера. */
export const ACTION_LABELS = {
	next: 'Далее',
	back: 'Назад',
	reset: 'Сбросить',
	save: 'Сохранить профиль',
	/** Короткая подпись для нижней панели мастера, где рядом стоят ещё кнопки. */
	saveShort: 'Сохранить',
	cancel: 'Отмена',
	navigate: 'Перейти',
	close: 'Закрыть',
	/** Раскрыть полное описание проблемы в окне (в узкой сводке текст обрезан). */
	details: 'Подробнее'
} as const;

/**
 * Подписи шага «Проверка» (Task 13): таймлайн, итоговые карточки, допущения.
 *
 * Здесь только текст: единицы и форматирование — `$lib/utils/formatters`,
 * названия стадий — `STAGE_LABELS`, заголовки результатов — `RESULT_LABELS`.
 */
export const REVIEW_LABELS = {
	timelineTitle: 'Таймлайн',
	timelineCaption: 'Таймлайн процесса: стабилизация, головы, подголовники, тело и хвосты',
	timelineHint: 'Ширина сегмента пропорциональна длительности. Клик открывает шаг «Фракции».',
	timelineSegment: (label: string, duration: string): string =>
		`${label}: ${duration}. Открыть шаг «Фракции».`,
	fractionsTitle: RESULT_LABELS.fractions,
	fractionsNote: 'объём продукта; у голов указан весь объём, включая сброс',
	residueTitle: RESULT_LABELS.residue,
	residualTitle: RESULT_LABELS.residualStrength,
	totalTimeTitle: RESULT_LABELS.totalTime,
	totalTimeNote: 'включая стабилизацию; без нагрева',
	kpnTitle: RESULT_LABELS.kpn,
	kpnNote: 'КПН по стадиям; у выключенной стадии — прочерк.',
	kpnOff: '—',
	assumptionsTitle: RESULT_LABELS.assumptions,
	assumptions: [
		'Формула снижения — линейная, от 92 до 99 °C: точная кривая контроллера неизвестна.',
		'Время тела — нижняя оценка: стопы и повторные предекременты не моделируются.',
		'Стабилизация показана отдельным этапом: в таймер голов устройства она не входит.'
	],
	saveBlocked: 'Сохранение недоступно: исправьте ошибки модели.',
	savePending: 'Профиль сохранится с вычисленными настройками модели.',
	stageOff: 'выключено'
} as const;

/** Подсказки навигации. */
export const NAV_HINTS = {
	blocked: (count: number): string => `Сначала исправьте ошибки: ${count}.`,
	lastStep: 'Последний шаг: проверьте итоги и предупреждения.',
	stepIndicator: (step: CalculatorStepId, total: number): string => `Шаг ${step} из ${total}`,
	stepKicker: (step: CalculatorStepId, title: string): string => `Шаг ${step} · ${title}`,
	stepAnnounce: (step: CalculatorStepId, title: string): string =>
		`Шаг ${step} из ${CALCULATOR_STEP_COUNT}: ${title}.`
} as const;

/** Подписи списка проблем модели. */
export const ISSUE_LABELS = {
	empty: 'Ошибок и предупреждений нет.',
	errorsTitle: (count: number): string => `Ошибки (${count})`,
	warningsTitle: (count: number): string => `Предупреждения (${count})`,
	error: 'Ошибка',
	warning: 'Предупреждение',
	field: 'Поле',
	code: 'Код'
} as const;

/** severity → русская подпись. */
export const SEVERITY_LABELS = {
	error: ISSUE_LABELS.error,
	warning: ISSUE_LABELS.warning
} as const;

/**
 * Сводный объект подписей для страницы документации и теста сверки.
 *
 * Документация (Task 14) сравнивает свои `data-label` с `CALCULATOR_LABELS`,
 * а не с копией строк в разметке.
 */
export const CALCULATOR_LABELS = {
	title: CALCULATOR_SECTION_LABELS,
	steps: CALCULATOR_STEPS,
	fields: FIELD_LABELS,
	stages: STAGE_LABELS,
	modes: MODE_LABELS,
	fractions: FRACTION_LABELS,
	results: RESULT_LABELS,
	readoutNotes: READOUT_NOTES,
	summary: SUMMARY_LABELS,
	review: REVIEW_LABELS,
	actions: ACTION_LABELS,
	nav: NAV_HINTS,
	issues: ISSUE_LABELS,
	severity: SEVERITY_LABELS,
	predec: PREDEC_OPTIONS,
	formula: FORMULA_OPTIONS
} as const;
