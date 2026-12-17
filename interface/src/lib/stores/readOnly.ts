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
 * `true` после первой попытки чтения режима с контроллера. До этого гейты
 * считают состояние неизвестным и не дают открыть запись до ответа сервера.
 */
export const readOnlyInitialized = writable(false);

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
		try {
			const settings = await fetchGeneralSettings();
			if (settings && typeof settings.readOnly === 'boolean') {
				readOnly.set(settings.readOnly);
			}
		} catch {
			// Нет связи — оставляем последнее известное состояние.
		} finally {
			readOnlyInitialized.set(true);
		}
		return get(readOnly);
	})();
	try {
		return await refreshInFlight;
	} finally {
		refreshInFlight = null;
	}
}

/** Локально обновить признак (например, сразу после сохранения общих настроек). */
export function setReadOnlyState(enabled: boolean): void {
	readOnly.set(enabled);
	readOnlyInitialized.set(true);
}
