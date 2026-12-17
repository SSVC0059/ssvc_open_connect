import { writable, get } from 'svelte/store';
import { fetchGeneralSettings } from '$lib/api/ssvcApi';

/**
 * Глобальный признак режима «Только чтение».
 *
 * Источник — `oc.read_only` в `/rest/oc/info` (сервер хранит его в
 * `/config/oc_general.json`). Store нужен, чтобы меню, телеметрия и страницы
 * настроек обновлялись без перезагрузки после переключения опции.
 */
export const readOnly = writable(false);

/**
 * `true` после первого валидного ответа о режиме (или явной установки после
 * сохранения). Ошибка сети не делает состояние известным: до валидного ответа
 * гейты считают режим неизвестным и не дают открыть запись.
 */
export const readOnlyInitialized = writable(false);

/** Поколение изменений: успешное сохранение отменяет более старые чтения. */
let revision = 0;

/** Текущее поколение для ordering-guard в `OpenConnectGeneralSettings.load()`. */
export function getReadOnlyRevision(): number {
	return revision;
}

let refreshInFlight: Promise<boolean> | null = null;

/**
 * Перечитать режим с контроллера (`GET /rest/oc/general-settings`).
 *
 * Запрос идёт мимо кеша `/rest/oc/info`: режим могли переключить в другой
 * вкладке или из API, а `getInfo()` после первого ответа закеширован до
 * переподключения. При сетевой ошибке сохраняется последнее известное значение.
 */
export async function refreshReadOnlyState(): Promise<boolean> {
	if (refreshInFlight) return refreshInFlight;
	refreshInFlight = (async () => {
		const startedAt = revision;
		try {
			const settings = await fetchGeneralSettings();
			if (settings && typeof settings.readOnly === 'boolean') {
				// Ответ на чтение, начатое до успешного сохранения, устарел:
				// не перезаписываем им только что сохранённый режим.
				if (startedAt === revision) {
					readOnly.set(settings.readOnly);
					readOnlyInitialized.set(true);
				}
				return true;
			}
		} catch {
			// Нет связи — оставляем последнее известное состояние.
		}
		return false;
	})();
	try {
		return await refreshInFlight;
	} finally {
		refreshInFlight = null;
	}
}

/** Локально обновить признак (например, сразу после сохранения общих настроек). */
export function setReadOnlyState(enabled: boolean): void {
	revision += 1;
	readOnly.set(enabled);
	readOnlyInitialized.set(true);
}
