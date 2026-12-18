/**
 * Сопоставление полей шага «Оборудование» с текущими настройками SSVC.
 *
 * В режиме «Только чтение» мастер считает профиль по модели, а контроллер
 * остаётся со своими фактическими настройками. Чтобы расхождение было видно
 * и его можно было устранить, шаг показывает текущие значения SSVC и сбрасывает
 * на них поля черновика.
 */

import type { SsvcSettings } from '$lib/types/ssvc';
import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';

export type EquipmentStage = 'heads' | 'late_heads' | 'hearts' | 'tails';

export type StagePair = [number, number];

type Numeric = number | null | undefined;

function finiteNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Значение, которое контроллер реально исполняет (в пределах контракта API). */
function withinLimits(value: number | null, min: number, max: number): value is number {
	return value !== null && value >= min && value <= max;
}

/** Открытие кодируется с шагом 0.1 с. */
function isTenth(value: number): boolean {
	return Math.abs(Math.round(value * 10) - value * 10) < 1e-6;
}

/** Текущая пропускная способность клапана `index` из настроек SSVC. */
export function currentValveBw(
	settings: SsvcSettings | null | undefined,
	index: number
): number | null {
	const value = finiteNumber(settings?.valve_bw?.[index]);
	return Number.isInteger(value) &&
		withinLimits(value, API_LIMITS.valve_bw.min, API_LIMITS.valve_bw.max)
		? value
		: null;
}

/**
 * Текущая пара `[открытие, период]` стадии.
 *
 * В ответе `/rest/settings` отсутствующая ветка (например, `tails` на прошивке
 * 2.3.*) приходит `null`; значения вне контракта API считаем отсутствующими,
 * чтобы сброс не записал в профиль заведомо невалидную пару.
 */
export function currentStagePair(
	settings: SsvcSettings | null | undefined,
	stage: EquipmentStage
): StagePair | null {
	const pair: unknown = settings?.[stage];
	if (!Array.isArray(pair) || pair.length < 2) {
		return null;
	}
	const open = finiteNumber(pair[0]);
	const period = finiteNumber(pair[1]);
	if (
		!withinLimits(open, SPEED_OPEN.min, SPEED_OPEN.max) ||
		!isTenth(open) ||
		!Number.isInteger(period) ||
		!withinLimits(period, SPEED_PERIOD.min, SPEED_PERIOD.max) ||
		open > period
	) {
		return null;
	}
	return [open, period];
}

/** Текущее давление в кубе, мм рт. ст. */
export function currentTankMmhg(settings: SsvcSettings | null | undefined): number | null {
	const value = finiteNumber(settings?.tank_mmhg);
	return Number.isInteger(value) &&
		withinLimits(value, API_LIMITS.tank_mmhg.min, API_LIMITS.tank_mmhg.max)
		? value
		: null;
}

/** Текущая задержка старта (стабилизация), с. */
export function currentStartDelay(settings: SsvcSettings | null | undefined): number | null {
	const value = finiteNumber(settings?.start_delay);
	return Number.isInteger(value) &&
		withinLimits(value, API_LIMITS.start_delay.min, API_LIMITS.start_delay.max)
		? value
		: null;
}

/**
 * Различаются ли значения полей профиля и контроллера.
 *
 * Допуск защищает от хвостов чисел в JSON (`2.2999999999999998`).
 * Неизвестное значение контроллера не считается различием.
 */
export function valuesDiffer(a: Numeric, b: Numeric, epsilon = 1e-6): boolean {
	if (a == null || b == null) {
		return false;
	}
	return Math.abs(a - b) > epsilon;
}
