import type { SsvcSettings } from '$lib/types/ssvc';

/**
 * Скорость отбора в мл/ч по времени открытия, периоду и пропускной способности.
 *
 * `valveIndex` — индекс в `valve_bw` (см. `VALVE_INDEX` из
 * `@ssvc/rectification`): 0 — головы, 1 — тело, 2 — клапан 3 (подголовники,
 * хвосты, параллельный отбор). Индекс обязателен: значение по умолчанию
 * приводило к тому, что головы и тело считались по пропускной способности
 * клапана 3, и скорость в мастере расходилась с подписью под полем.
 *
 * Значение справочное: контроллер считает отбор сам, здесь оно нужно, чтобы
 * пользователь видел ожидаемую производительность до запуска.
 */
export function getSamplingRate(
	openTime: number,
	period: number,
	settings: SsvcSettings,
	valveIndex: number
): number {
	if (!Number.isFinite(openTime) || !Number.isFinite(period) || period <= 0) return 0;
	const flowRate = settings.valve_bw?.[valveIndex] ?? 0;
	return flowRate * (openTime / period);
}
