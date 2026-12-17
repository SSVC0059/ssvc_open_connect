/**
 * Ветка прошивки SSVC и доступность полей.
 *
 * В 2.2.* этап отбора заканчивается хвостами (`tails`, `tails_temp`,
 * `parallel_v1`, `parallel_v3`), в 2.3.* — подголовниками (`late_heads`,
 * `late_heads_timer`, `release_*`, `heads_final`, `parallel`).
 *
 * Ориентироваться на наличие поля в `/rest/settings` нельзя: профиль может
 * содержать поля обеих веток (например, `tails` остался от профиля 2.2.*),
 * и тогда мастер показывал шаг «Хвосты» на устройстве 2.3.*, а `PUT` с этими
 * полями контроллер молча отбрасывал. Источник истины — `ssvc.mode` из
 * `/rest/oc/info`, который формируется по версии прошивки контроллера.
 */
import type { SsvcSettings } from '$lib/types/ssvc';

export type FirmwareMode = 'late_heads' | 'tails';

/** Поля, которые есть только у ветки 2.3.* (подголовники). */
export const LATE_HEADS_FIELDS: readonly string[] = [
	'late_heads',
	'late_heads_timer',
	'release_speed',
	'release_timer',
	'heads_final',
	'extended_heads',
	'parallel'
];

/** Поля, которые есть только у ветки 2.2.* (хвосты). */
export const TAILS_FIELDS: readonly string[] = [
	'tails',
	'tails_temp',
	'parallel_v1',
	'parallel_v3'
];

/** Ветка прошивки 2.3.*: отбор заканчивается подголовниками. */
export function isLateHeadsMode(mode: string | undefined): boolean {
	return mode === 'late_heads';
}

/** Ветка прошивки 2.2.*: отбор заканчивается хвостами. */
export function isTailsMode(mode: string | undefined): boolean {
	return mode === 'tails';
}

/**
 * Нормализует ответ `/rest/oc/info`; неизвестное значение — «ветка не
 * определена», вызывающий решает сам (обычно ориентируется на наличие полей).
 */
export function normalizeFirmwareMode(mode: string | undefined): FirmwareMode | undefined {
	return mode === 'late_heads' || mode === 'tails' ? mode : undefined;
}

/**
 * Доступен ли этап подголовников.
 *
 * Известная ветка 2.2.* — нет, даже если `late_heads` пришёл из профиля.
 * Ветка неизвестна (старая прошивка без `mode`) — по наличию поля.
 */
export function lateHeadsStageAvailable(
	settings: SsvcSettings | undefined,
	mode: string | undefined
): boolean {
	if (isTailsMode(mode)) return false;
	return Boolean(settings?.late_heads);
}

/** Доступен ли этап хвостов; логика зеркальна подголовникам. */
export function tailsStageAvailable(
	settings: SsvcSettings | undefined,
	mode: string | undefined
): boolean {
	if (isLateHeadsMode(mode)) return false;
	return Boolean(settings?.tails);
}

/**
 * Доступны ли поля «Сброса и снижения» (`release_timer`, `release_speed`,
 * `heads_final`, `extended_heads`).
 *
 * По документации API и руководству SSVC они есть только у прошивки 2.3.*
 * (ветка с подголовниками). У 2.2.* поля не отправляются контроллером и не
 * принимаются им, поэтому секция скрывается целиком. При неизвестной ветке
 * (старая прошивка OpenConnect без `ssvc.mode`) используется флаг
 * `is_support_release`, а без него — прежний фолбэк.
 */
export function releaseFieldsAvailable(
	mode: string | undefined,
	isSupportRelease?: boolean
): boolean {
	if (isTailsMode(mode)) return false;
	if (isLateHeadsMode(mode)) return true;
	return isSupportRelease !== false;
}

/**
 * Убирает из полезной нагрузки поля чужой ветки.
 *
 * Мастер собирает частичное обновление из изменённых полей; если профиль
 * принёс поля обеих веток, часть `SET` не поддерживается контроллером и
 * молча отбрасывается (очередь вернёт их в `skipped`). Такой пакет выглядит
 * успешным, но настройка не применяется — поэтому фильтруем до отправки.
 * Неизвестная ветка ничего не фильтрует.
 */
export function filterPayloadByFirmwareMode<T extends Record<string, unknown>>(
	payload: T,
	mode: string | undefined
): Partial<T> {
	if (!isLateHeadsMode(mode) && !isTailsMode(mode)) return payload;

	const forbidden = isLateHeadsMode(mode) ? TAILS_FIELDS : LATE_HEADS_FIELDS;
	const filtered: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(payload)) {
		if (!forbidden.includes(key)) filtered[key] = value;
	}
	return filtered as Partial<T>;
}
