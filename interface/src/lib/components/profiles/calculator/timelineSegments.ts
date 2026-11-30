/**
 * Горизонтальные сегменты таймлайна шага «Проверка» (Task 13).
 *
 * Чистая функция без DOM: UI рисует то, что здесь посчитано, а тест
 * сравнивает сумму сегментов с `analytics.timers.total_process`.
 *
 * `analytics.timers.heads` — время ДЛЯ ОТОБРАЖЕНИЯ и уже содержит
 * стабилизацию (`heads_timer + stabilizationSec`). Поэтому стабилизация и
 * головы — два непересекающихся сегмента:
 * `stabilization + max(0, heads − stabilization) = heads`,
 * а вся сумма равна `timers.heads + late_heads + hearts + tails`, то есть
 * ровно `timers.total_process` модели.
 */

import type { RectificationAnalytics } from '@ssvc/rectification';

import { RESULT_LABELS, STAGE_LABELS } from './calculatorLabels';

/** Ключ сегмента: стабилизация и четыре стадии отбора. */
export type TimelineSegmentKey = 'stabilization' | 'heads' | 'late_heads' | 'hearts' | 'tails';

export interface TimelineSegment {
	readonly key: TimelineSegmentKey;
	readonly label: string;
	/** Длительность сегмента, с. */
	readonly seconds: number;
	/** Поле шага для фокуса после перехода; стабилизация редактируется на шаге 1. */
	readonly field: string;
	/** Доля от общей длительности, 0…1. */
	readonly share: number;
}

/** Описание сегмента до расчёта доли. */
interface SegmentShape {
	readonly key: TimelineSegmentKey;
	readonly label: string;
	readonly field: string;
	readonly seconds: number;
}

/** Положительная длительность или 0: отрицательное время не рисуется. */
function positive(seconds: number): number {
	return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

/**
 * Сегменты таймлайна в порядке процесса.
 *
 * @param analytics Результат модели.
 */
export function timelineSegments(analytics: RectificationAnalytics): TimelineSegment[] {
	const stabilization = positive(analytics.stabilizationSec);
	const shapes: readonly SegmentShape[] = [
		{
			key: 'stabilization',
			label: RESULT_LABELS.stabilization,
			field: 'stabilizationMin',
			seconds: stabilization
		},
		{
			key: 'heads',
			label: STAGE_LABELS.heads,
			field: 'heads.percent',
			seconds: positive(analytics.timers.heads - analytics.stabilizationSec)
		},
		{
			key: 'late_heads',
			label: STAGE_LABELS.late_heads,
			field: 'late_heads.percent',
			seconds: positive(analytics.timers.late_heads)
		},
		{
			key: 'hearts',
			label: STAGE_LABELS.hearts,
			field: 'hearts.percent',
			seconds: positive(analytics.timers.hearts)
		},
		{
			key: 'tails',
			label: STAGE_LABELS.tails,
			field: 'tails.percent',
			seconds: positive(analytics.timers.tails)
		}
	];

	const total = timelineTotalSeconds(
		shapes.map((shape) => shape.seconds),
		analytics.timers.total_process
	);

	return shapes.map((shape) => ({
		...shape,
		share: total > 0 ? shape.seconds / total : 0
	}));
}

/**
 * Сумма сегментов, с.
 *
 * `total_process` — знаменатель для долей, если он положителен; иначе
 * берётся сумма самих сегментов (пустой процесс). Это только масштаб
 * ширины, поэтому сумма `seconds` сегментов не зависит от него.
 */
export function timelineTotalSeconds(
	seconds: readonly number[],
	modelTotal = seconds.reduce((sum, value) => sum + value, 0)
): number {
	if (Number.isFinite(modelTotal) && modelTotal > 0) {
		return modelTotal;
	}
	return seconds.reduce((sum, value) => sum + positive(value), 0);
}
