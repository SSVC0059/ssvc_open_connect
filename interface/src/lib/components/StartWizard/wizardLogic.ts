import type { SsvcSettings } from '$lib/types/ssvc';

/**
 * Скорость отбора в мл/ч по времени открытия, периоду и пропускной способности.
 *
 * `valveIndex` — индекс в `valve_bw`: 0 — головы, 1 — тело, 2 — подголовники
 * или хвосты. Значение справочное: контроллер считает отбор сам, здесь оно
 * нужно, чтобы пользователь видел ожидаемую производительность до запуска.
 */
export function getSamplingRate(
	openTime: number,
	period: number,
	settings: SsvcSettings,
	valveIndex: number = 2
): number {
	if (!Number.isFinite(openTime) || !Number.isFinite(period) || period <= 0) return 0;
	const flowRate = settings.valve_bw?.[valveIndex] ?? 0;
	return flowRate * (openTime / period);
}
