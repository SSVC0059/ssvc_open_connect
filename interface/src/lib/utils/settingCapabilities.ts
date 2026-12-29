/**
 * Внутренний реестр редактируемости настроек SSVC.
 *
 * Источник истины — `/rest/oc/info` (`oc.settings.writable/readonly`),
 * собранный прошивкой по её обработчикам SET. Клиент не должен хранить
 * собственный «вечный» список запрещённых полей: когда прошивка начнёт
 * принимать поле через SET, оно само появится в writable и станет доступным.
 *
 * Если прошивка ещё не отдаёт реестр (старая версия openConnect), используем
 * запасной список только для того, чтобы не отправлять заведомо неподдерживаемые
 * поля.
 */

export interface SettingsCapabilities {
	writable?: readonly string[];
	readonly?: readonly string[];
}

/** Запасной список для прошивок без `oc.settings`: справочные поля GET_SETTINGS. */
export const FALLBACK_READONLY_SETTINGS: readonly string[] = [
	'sound',
	'pressure',
	'relay_inverted',
	'relay_autostart',
	'autoresume',
	'auto_mode',
	'hearts_temp_shift',
	'hearts_pause',
	'tp2_shift',
	'tp_filter',
	'signal_tp1_control',
	'signal_inverted',
	'tp1_control_temp',
	'tp1_control_start',
	'stab_limit_time',
	'stab_limit_finish',
	'backlight'
];

/**
 * Является ли поле справочным (не отправляется через SET).
 *
 * Оперативные параметры `s_*` и `tank_mmhg_act` не входят в GET_SETTINGS и всегда
 * доступны отдельным командам, поэтому их не блокируем.
 */
export function isReadonlySetting(
	field: string,
	capabilities?: SettingsCapabilities | null
): boolean {
	// Пустой массив от устройства — валидный ответ «справочных полей нет»,
	// поэтому проверяем наличие самого списка, а не его длину.
	if (capabilities?.readonly !== undefined) {
		return capabilities.readonly.includes(field);
	}
	if (capabilities?.writable !== undefined) {
		return (
			!capabilities.writable.includes(field) &&
			!field.startsWith('s_') &&
			field !== 'tank_mmhg_act'
		);
	}
	return FALLBACK_READONLY_SETTINGS.includes(field);
}

/** Убирает из тела PUT поля, которые прошивка не принимает через SET. */
export function filterWritableSettings<T extends object>(
	payload: T,
	capabilities?: SettingsCapabilities | null
): Partial<T> {
	const result: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(payload)) {
		if (!isReadonlySetting(key, capabilities)) {
			result[key] = value;
		}
	}
	return result as Partial<T>;
}
