/**
 * Типы черновика мастера для двусторонних полей (Task 11).
 *
 * Контракт SSVC знает `ssvcSettings.tank_mmhg`, но `RectificationSsvcSettings`
 * не объявляет его явно — он попадает в index signature `unknown`, и `bind:value`
 * на таком поле не типизируется. Модель не меняем: расширяем тип только на
 * стороне UI, не добавляя второй валидации или значений по умолчанию.
 */

import { resolveStabilizationSeconds } from '@ssvc/rectification';
import type { RectificationProfile, RectificationSsvcSettings } from '@ssvc/rectification';

/** Настройки SSVC с явно объявленным давлением в кубе (мм рт. ст.). */
export type EditableSsvcSettings = RectificationSsvcSettings & {
	tank_mmhg: number;
};

/** Черновик профиля, поля которого можно безопасно биндить к `<input>`. */
export type EditableProfile = RectificationProfile & {
	ssvcSettings: EditableSsvcSettings;
	/** Всегда заполняется `withEditableDefaults`: секунды — канонический источник. */
	stabilizationSec: number;
};

/**
 * Готовит профиль к редактированию.
 *
 * `virtual_bw_late`/`virtual_bw_tails` — устаревшие пропускные способности
 * калькулятора: их место занимает `ssvcSettings.valve_bw[2]`, а в сохраняемый
 * профиль они не попадают (`buildWizardPayload`). Удаляем их из черновика,
 * чтобы предпросмотр совпадал с тем, что уйдёт на устройство.
 *
 * Мутирует переданный объект: вызывается только для свежей копии черновика
 * при создании состояния мастера, а не в `$derived`.
 */
export function withEditableDefaults(profile: RectificationProfile): EditableProfile {
	const draft = profile as RectificationProfile & {
		virtual_bw_late?: number | null;
		virtual_bw_tails?: number | null;
	};
	delete draft.virtual_bw_late;
	delete draft.virtual_bw_tails;
	// Секунды стабилизации — канонический источник точности для `start_delay`.
	// Старые профили хранят только минуты: вычисляем секунды один раз здесь,
	// чтобы шаг 1 редактировал их в формате мин:сек, а не терял точность.
	const stabilizationSec = resolveStabilizationSeconds(draft);
	draft.stabilizationSec = stabilizationSec;
	draft.stabilizationMin = stabilizationSec / 60;
	return draft as EditableProfile;
}

/**
 * Приводит черновик к типу с полями формы.
 *
 * Возвращается тот же объект (proxy состояния), поэтому запись через поля
 * компонента меняет черновик мастера, а не копию. Подготовка полей —
 * `withEditableDefaults` — выполняется один раз при создании состояния.
 */
export function asEditableProfile(profile: RectificationProfile): EditableProfile {
	return profile as EditableProfile;
}
