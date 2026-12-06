/**
 * Чистые функции проверки версии API SSVC.
 *
 * Модуль намеренно не импортирует `$lib/api/ssvcApi`: тот тянет клиентский
 * runtime SvelteKit, из-за чего логику нельзя покрыть обычным unit-тестом.
 * Загрузка сведений о контроллере остаётся в `versioning.ts` и компонентах.
 */

/**
 * Преобразует версию API в целочисленный код major*100+minor.
 * Версию с двузначным minor передавайте строкой: число 1.10 в JS равно 1.1.
 *
 * Возвращает `NaN` для всего, что не является строкой вида "major.minor":
 * `'1.10.1'` и мусор прошивка отвергает (`setSsvcApiVersion` оставляет
 * `api_code = 0`), поэтому считать такие значения совместимыми нельзя. Без
 * этой проверки `Number('garbage')` давал `NaN`, сравнение `NaN < required`
 * было `false`, и гейт показывал «поддерживается» при неизвестной версии.
 */
export function apiVersionCode(version: number | string): number {
	const text = String(version).trim();
	if (!/^\d+\.\d+$/.test(text)) {
		return Number.NaN;
	}
	const [major, minor] = text.split('.');
	return Number(major) * 100 + Number(minor);
}

/**
 * Состояние проверки версии для гейта интерфейса.
 *
 * - `loading` — сведения ещё запрашиваются;
 * - `unknown` — сведения пришли, но версия API в них пустая (VERSION не ответил);
 * - `too_old` — версия известна и ниже требуемой;
 * - `supported` — версия известна и достаточна;
 * - `unavailable` — сведения о контроллере не получены вовсе (сеть, 5xx).
 */
export type ApiGateState = 'loading' | 'unknown' | 'too_old' | 'supported' | 'unavailable';

/**
 * Различает «версия неизвестна» и «версия слишком старая».
 *
 * Раньше оба случая сводились к «не поддерживается», и интерфейс советовал
 * обновить прошивку SSVC даже когда версия просто не пришла: ответ на VERSION
 * мог потеряться, а `/rest/oc/info` при этом отвечал успешно.
 */
export function apiGateState(options: {
	/** Идёт запрос сведений о контроллере. */
	loading: boolean;
	/** Сведения о контроллере не получены вовсе — это не про версию SSVC. */
	infoUnavailable?: boolean;
	/** Версия API из ответа контроллера, если была. */
	deviceVersion?: string;
	/** Минимальная версия API, обычно `oc.api_min`. */
	requiredVersion: number | string;
}): ApiGateState {
	if (options.loading) {
		return 'loading';
	}
	if (options.infoUnavailable) {
		return 'unavailable';
	}
	if (!options.deviceVersion) {
		return 'unknown';
	}
	const deviceCode = apiVersionCode(options.deviceVersion);
	const requiredCode = apiVersionCode(options.requiredVersion);
	// Нераспознанная версия — это тоже «неизвестна», а не «слишком старая» и не
	// «поддерживается»: бэкенд считает такую версию unknown и режет SET.
	if (!Number.isFinite(deviceCode)) {
		return 'unknown';
	}
	if (!Number.isFinite(requiredCode)) {
		// Требование задано некорректно — не блокируем интерфейс из-за опечатки
		// в константе, но и не выдаём ложную совместимость.
		return 'unknown';
	}
	return deviceCode < requiredCode ? 'too_old' : 'supported';
}
