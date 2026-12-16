import type { SsvcSettings } from '$lib/types/ssvc';

/**
 * Нормализует настройки для мастера запуска ректификации.
 * Issue #75: поля «Время сброса»/«Скорость сброса»/«Снижение» при открытии
 * мастера должны быть 0, а не -1 (внутренний признак «не задано» в профилях).
 */
export function normalizeSettingsForWizard(
	settings: SsvcSettings | undefined
): SsvcSettings | undefined {
	if (!settings) return undefined;
	const normalized = { ...settings };
	if (normalized.release_timer < 0) normalized.release_timer = 0;
	if (normalized.release_speed < 0) normalized.release_speed = 0;
	if (normalized.heads_final < 0) normalized.heads_final = 0;
	return normalized;
}
