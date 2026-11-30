/**
 * Данные шага «Проверка» (Task 13): строки фракций и КПН.
 *
 * Компонент `CalculatorStepReview` не считает физику сам: объёмы, остаток и
 * КПН приходят из `analytics` модели. Здесь только отбор полей для карточек.
 */

import type { CalcIssue, RectificationAnalytics, RectificationProfile } from '@ssvc/rectification';

import { STAGE_LABELS } from './calculatorLabels';

/** Шаг, на который ведёт клик по сегменту таймлайна. */
export const REVIEW_TIMELINE_STEP = 3;

/** Стадия отбора — ключ фракций и КПН. */
export type ReviewStageKey = 'heads' | 'late_heads' | 'hearts' | 'tails';

/**
 * Минимальный контракт состояния мастера для шага «Проверка».
 *
 * Узкий интерфейс (а не весь `CalculatorState`) нужен, чтобы шаг можно было
 * протестировать мок-состоянием и чтобы компонент не зависел от навигации
 * мастера целиком.
 */
export interface ReviewCalculatorState {
	readonly draft: RectificationProfile;
	readonly analytics: RectificationAnalytics;
	readonly issues: readonly CalcIssue[];
	readonly feasible: boolean;
	/** Переход на шаг мастера; `false`, если шага нет. */
	goTo(step: number): boolean;
}

export interface ReviewFractionRow {
	readonly key: ReviewStageKey;
	readonly label: string;
	readonly enabled: boolean;
	/** Объём продукта, мл; `null`, если стадия выключена (объём не отбирается). */
	readonly ml: number | null;
}

export interface ReviewKpnRow {
	readonly key: ReviewStageKey;
	readonly label: string;
	/** КПН стадии; `null`, если стадия выключена или отбор не рассчитан. */
	readonly value: number | null;
}

/** Стадия включена: выключенная не отбирает и не имеет объёма/КПН. */
function stageEnabled(draft: RectificationProfile, stage: ReviewStageKey): boolean {
	return draft[stage]?.enabled === true;
}

/**
 * Четыре строки фракций: подпись стадии и объём продукта из модели.
 *
 * У голов `fractions.headsMl` — весь объём, включая сброс; отдельной строки
 * для `releaseMl` нет, чтобы карточка оставалась компактной.
 */
export function reviewFractionRows(
	analytics: RectificationAnalytics,
	draft: RectificationProfile
): ReviewFractionRow[] {
	const stages: readonly { key: ReviewStageKey; ml: number }[] = [
		{ key: 'heads', ml: analytics.fractions.headsMl },
		{ key: 'late_heads', ml: analytics.fractions.lateHeadsMl },
		{ key: 'hearts', ml: analytics.fractions.heartsMl },
		{ key: 'tails', ml: analytics.fractions.tailsMl }
	];
	return stages.map((stage) => ({
		key: stage.key,
		label: STAGE_LABELS[stage.key],
		enabled: stageEnabled(draft, stage.key),
		ml: stageEnabled(draft, stage.key) ? stage.ml : null
	}));
}

/** Модель отдаёт 999 для выключенного отбора: это не значение КПН. */
const KPN_DISABLED = 999;

/** Четыре строки КПН по стадиям. */
export function reviewKpnRows(
	analytics: RectificationAnalytics,
	draft: RectificationProfile
): ReviewKpnRow[] {
	const stages: readonly ReviewStageKey[] = ['heads', 'late_heads', 'hearts', 'tails'];
	return stages.map((stage) => {
		const kpn = analytics.kpn[stage];
		const known =
			stageEnabled(draft, stage) && Number.isFinite(kpn) && kpn > 0 && kpn < KPN_DISABLED;
		return {
			key: stage,
			label: STAGE_LABELS[stage],
			value: known ? kpn : null
		};
	});
}
