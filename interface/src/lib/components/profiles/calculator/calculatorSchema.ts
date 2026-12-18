/**
 * Схема калькулятора: какие поля относятся к какому шагу и как проблемы
 * модели раскладываются по шагам.
 *
 * Валидация не дублируется: единственный источник правил — `analytics.issues`
 * модели (`@ssvc/rectification`). Схема только сопоставляет `issue.field` с
 * шагом и решает, блокирует ли ошибка переход. Числовые диапазоны здесь
 * намеренно не хранятся — иначе редактор и docs разошлись бы с моделью
 * (план Task 10, §4.3).
 *
 * Шаги: 1 — Сырьё, 2 — Оборудование, 3 — Фракции, 4 — Проверка.
 */

import type { CalcIssue } from '@ssvc/rectification';

import {
	CALCULATOR_STEPS,
	FIELD_LABELS,
	type CalculatorFieldKey,
	type CalculatorStepId
} from './calculatorLabels';

/** Тип поля — только для выбора контрола, не для валидации. */
export type CalculatorFieldKind =
	| 'number'
	| 'integer'
	| 'volume'
	| 'percent'
	| 'temperature'
	| 'flow'
	| 'duration'
	| 'ratio'
	| 'flag'
	| 'choice'
	| 'group';

export interface CalculatorFieldSchema {
	/** Путь поля профиля; совпадает с ключом `FIELD_LABELS`. */
	readonly path: CalculatorFieldKey;
	readonly step: CalculatorStepId;
	readonly kind: CalculatorFieldKind;
	/** Поле вычисляется моделью и не редактируется. */
	readonly readOnly?: boolean;
}

const SOURCE_FIELDS = [
	{ path: 'volumeL', step: 1, kind: 'volume' },
	{ path: 'strengthVol', step: 1, kind: 'percent' },
	{ path: 'powerKw', step: 1, kind: 'number' },
	{ path: 'stabilizationMin', step: 1, kind: 'duration' },
	{ path: 'stabilizationSec', step: 1, kind: 'duration' }
] as const satisfies readonly CalculatorFieldSchema[];

const EQUIPMENT_FIELDS = [
	{ path: 'ssvcSettings.valve_bw[0]', step: 2, kind: 'flow' },
	{ path: 'ssvcSettings.valve_bw[1]', step: 2, kind: 'flow' },
	{ path: 'ssvcSettings.valve_bw[2]', step: 2, kind: 'flow' },
	{ path: 'ssvcSettings.heads[1]', step: 2, kind: 'duration' },
	{ path: 'ssvcSettings.late_heads[1]', step: 2, kind: 'duration' },
	{ path: 'ssvcSettings.hearts[1]', step: 2, kind: 'duration' },
	{ path: 'ssvcSettings.tails[1]', step: 2, kind: 'duration' },
	{ path: 'ssvcSettings.tank_mmhg', step: 2, kind: 'number' },
	{ path: 'ssvcSettings.start_delay', step: 2, kind: 'duration', readOnly: true }
] as const satisfies readonly CalculatorFieldSchema[];

const FRACTION_FIELDS = [
	{ path: 'heads.percent', step: 3, kind: 'percent' },
	{ path: 'heads.targetCycles', step: 3, kind: 'integer' },
	{ path: 'heads.targetFlowMlh', step: 3, kind: 'flow' },
	{ path: 'late_heads.enabled', step: 3, kind: 'flag' },
	{ path: 'late_heads.percent', step: 3, kind: 'percent' },
	{ path: 'late_heads.targetFlowMlh', step: 3, kind: 'flow' },
	{ path: 'late_heads.targetRefluxRatio', step: 3, kind: 'ratio' },
	{ path: 'hearts.enabled', step: 3, kind: 'flag' },
	{ path: 'hearts.percent', step: 3, kind: 'percent' },
	{ path: 'hearts.targetFlowMlh', step: 3, kind: 'flow' },
	{ path: 'hearts.targetRefluxRatio', step: 3, kind: 'ratio' },
	{ path: 'tails.enabled', step: 3, kind: 'flag' },
	{ path: 'tails.percent', step: 3, kind: 'percent' },
	{ path: 'tails.targetFlowMlh', step: 3, kind: 'flow' },
	{ path: 'tails.strengthPct', step: 3, kind: 'percent' },
	{ path: 'ssvcSettings.hearts_finish_temp', step: 3, kind: 'temperature' },
	{ path: 'ssvcSettings.tails_temp', step: 3, kind: 'temperature' },
	{ path: 'ssvcSettings.formula', step: 3, kind: 'choice' },
	{ path: 'ssvcSettings.formula_start_temp', step: 3, kind: 'temperature' },
	{ path: 'ssvcSettings.hyst', step: 3, kind: 'temperature' },
	{ path: 'ssvcSettings.decrement', step: 3, kind: 'percent' },
	{ path: 'ssvcSettings.predec', step: 3, kind: 'choice' },
	{ path: 'ssvcSettings.extended_heads', step: 3, kind: 'flag' },
	{ path: 'ssvcSettings.release_timer', step: 3, kind: 'duration' },
	{ path: 'ssvcSettings.release_speed', step: 3, kind: 'duration' },
	{ path: 'ssvcSettings.heads_final', step: 3, kind: 'duration' },
	{ path: 'planning.firstPredecTd2', step: 3, kind: 'temperature' },
	// Вычисляемые значения — read-only колонки шага 3 и причины проблем плана.
	{ path: 'ssvcSettings.heads[0]', step: 3, kind: 'duration', readOnly: true },
	{ path: 'ssvcSettings.late_heads[0]', step: 3, kind: 'duration', readOnly: true },
	{ path: 'ssvcSettings.hearts[0]', step: 3, kind: 'duration', readOnly: true },
	{ path: 'ssvcSettings.tails[0]', step: 3, kind: 'duration', readOnly: true },
	{ path: 'ssvcSettings.heads_timer', step: 3, kind: 'duration', readOnly: true },
	{ path: 'ssvcSettings.late_heads_timer', step: 3, kind: 'duration', readOnly: true },
	{ path: 'ssvcSettings.hearts_timer', step: 3, kind: 'duration', readOnly: true },
	{ path: 'ssvcSettings.tails_timer', step: 3, kind: 'duration', readOnly: true },
	{ path: 'fractions', step: 3, kind: 'group', readOnly: true }
] as const satisfies readonly CalculatorFieldSchema[];

const REVIEW_FIELDS = [
	{ path: 'ssvcSettings', step: 4, kind: 'group', readOnly: true },
	{ path: 'analytics', step: 4, kind: 'group', readOnly: true },
	{ path: 'analytics.residualFortress', step: 4, kind: 'percent', readOnly: true }
] as const satisfies readonly CalculatorFieldSchema[];

/** Все поля калькулятора в порядке шагов. */
export const CALCULATOR_FIELDS = [
	...SOURCE_FIELDS,
	...EQUIPMENT_FIELDS,
	...FRACTION_FIELDS,
	...REVIEW_FIELDS
] as const;

/** Все поля, которые знает калькулятор, по шагам. */
export const STEP_FIELDS: Readonly<Record<CalculatorStepId, readonly CalculatorFieldSchema[]>> = {
	1: SOURCE_FIELDS,
	2: EQUIPMENT_FIELDS,
	3: FRACTION_FIELDS,
	4: REVIEW_FIELDS
};

/** Поля выбранного шага. */
export function fieldsForStep(step: CalculatorStepId): readonly CalculatorFieldSchema[] {
	return STEP_FIELDS[step];
}

/** Поле по пути (для шагов, которые рисуют отдельные контролы). */
export function fieldSchema(path: string): CalculatorFieldSchema | undefined {
	for (const step of CALCULATOR_STEPS) {
		const match = STEP_FIELDS[step.id].find((field) => field.path === path);
		if (match) {
			return match;
		}
	}
	return undefined;
}

const FIELD_STEP = new Map<string, CalculatorStepId>();
for (const step of CALCULATOR_STEPS) {
	for (const field of STEP_FIELDS[step.id]) {
		FIELD_STEP.set(field.path, step.id);
	}
}

/**
 * Шаг, к которому относится поле профиля.
 *
 * Точное совпадение со схемой — основной путь. Регулярные выражения нужны для
 * вычисленных полей, которые модель может добавить без изменения UI
 * (`ssvcSettings.<stage>[0]` и `_timer`), и для будущих полей планирования.
 * Неизвестное поле относится к шагу «Проверка» — безопасный вариант: ошибка
 * станет видимой, но не будет блокировать не тот шаг.
 */
export function stepForField(field: string | null | undefined): CalculatorStepId {
	if (!field) {
		return 4;
	}
	const exact = FIELD_STEP.get(field);
	if (exact !== undefined) {
		return exact;
	}
	if (/^ssvcSettings\.(heads|late_heads|hearts|tails)\[0\]$/.test(field)) {
		return 3;
	}
	if (/^ssvcSettings\.(heads|late_heads|hearts|tails)_timer$/.test(field)) {
		return 3;
	}
	if (field.startsWith('planning.')) {
		return 3;
	}
	return 4;
}

/** Шаг проблемы: по `field`; проблемы без поля — шаг «Проверка». */
export function stepForIssue(issue: Pick<CalcIssue, 'field'>): CalculatorStepId {
	return stepForField(issue.field);
}

/** Открытие пары: `ssvcSettings.<stage>[0]`. */
const PAIR_OPENING_FIELD = /^ssvcSettings\.(heads|late_heads|hearts|tails)\[0\]$/;

/**
 * Куда вести пользователя по проблеме.
 *
 * Открытие пары — вычисляемое поле: ошибки `OPEN_EXCEEDS_LIMIT` и
 * `OPEN_BELOW_RESOLUTION` адресованы `ssvcSettings.<stage>[0]`, но исправить
 * их можно только периодом (шаг 2) или пропускной способностью клапана.
 * Поэтому такие проблемы ведут на шаг «Оборудование» к полю периода, а не на
 * шаг «Фракции» к read-only значению.
 */
export function issueNavigationTarget(issue: Pick<CalcIssue, 'field'>): {
	step: CalculatorStepId;
	field: string | undefined;
} {
	const field = issue.field;
	const pair = field?.match(PAIR_OPENING_FIELD);
	if (pair) {
		return { step: 2, field: `ssvcSettings.${pair[1]}[1]` };
	}
	return { step: stepForIssue(issue), field };
}

/** Проблемы конкретного шага (при необходимости — только одного severity). */
export function issuesForStep(
	issues: readonly CalcIssue[],
	step: CalculatorStepId,
	severity?: CalcIssue['severity']
): CalcIssue[] {
	return issues.filter(
		(issue) =>
			stepForIssue(issue) === step && (severity === undefined || issue.severity === severity)
	);
}

/** Раскладка проблем по четырём шагам; порядок проблем сохраняется. */
export function groupIssuesByStep(
	issues: readonly CalcIssue[]
): Record<CalculatorStepId, CalcIssue[]> {
	const result: Record<CalculatorStepId, CalcIssue[]> = { 1: [], 2: [], 3: [], 4: [] };
	for (const issue of issues) {
		result[stepForIssue(issue)].push(issue);
	}
	return result;
}

/** Ошибки — единственный severity, который блокирует переход и сохранение. */
export function isBlockingIssue(issue: CalcIssue): boolean {
	return issue.severity === 'error';
}

/**
 * Первая ошибка, которая мешает уйти с шага.
 *
 * Учитываются ошибки текущего и предыдущих шагов: если пользователь вернулся
 * назад и сломал поле, обойти его переходом дальше нельзя. Ошибки будущих
 * шагов не блокируют — их ещё не показывали.
 */
export function firstBlockingIssue(
	issues: readonly CalcIssue[],
	step: CalculatorStepId
): CalcIssue | null {
	return issues.find((issue) => isBlockingIssue(issue) && stepForIssue(issue) <= step) ?? null;
}

/** Можно ли уйти с шага `step` (шаг 4 — последний). */
export function canAdvanceFrom(issues: readonly CalcIssue[], step: CalculatorStepId): boolean {
	if (step >= CALCULATOR_STEPS.length) {
		return false;
	}
	return firstBlockingIssue(issues, step) === null;
}

/** Можно ли сохранить профиль: warning не мешает, error — мешает. */
export function canSave(issues: readonly CalcIssue[]): boolean {
	return !issues.some(isBlockingIssue);
}

/** Счётчики проблем для сводки. */
export function countIssues(issues: readonly CalcIssue[]): {
	errors: number;
	warnings: number;
} {
	let errors = 0;
	let warnings = 0;
	for (const issue of issues) {
		if (issue.severity === 'error') {
			errors += 1;
		} else {
			warnings += 1;
		}
	}
	return { errors, warnings };
}

/**
 * Все подписи полей схемы существуют.
 *
 * Экспортируется для будущего теста docs/редактора: схема и словарь подписей не
 * должны разъезжаться. Проверка дешёвая и чистая.
 */
export function schemaLabelPaths(): CalculatorFieldKey[] {
	return Object.keys(FIELD_LABELS) as CalculatorFieldKey[];
}
