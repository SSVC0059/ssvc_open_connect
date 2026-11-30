/**
 * Сохранение профиля из мастера (Task 13).
 *
 * Мастер редактирует черновик, а в профиль устройства уходят не только его поля,
 * но и вычисленные моделью `ssvcSettings` (`heads_timer`, `start_delay`, пары
 * клапанов). Собираем payload из результата `calculateProcess`:
 * он уже содержит снимок черновика и вычисленные настройки, а также очищен от
 * артефактов (корневых числовых ключей, мёртвого `fraction.period`).
 *
 * Из результата вырезаем то, что не является содержимым профиля:
 * - `analytics` — результат расчёта, а не сохранённые данные (Task 9);
 * - `virtual_bw_*` — устаревшие виртуальные пропускные способности калькулятора:
 *   их заменил `ssvcSettings.valve_bw[2]`, в модель и профиль они не входят;
 *   вычищаем их из старых профилей (Task 2/F4).
 *
 * Идентичность профиля (`id`/`name`/`createdAt`) и правила реле берём из
 * исходного профиля: мастер их не редактирует и не должен терять при
 * сохранении.
 */

import type { CalculatedProfile, RectificationProfile } from '@ssvc/rectification';

import type { OpenConnectRelayRules, Profile } from '$lib/types/ssvc';

/** Поля исходного профиля, которые мастер не редактирует. */
export interface WizardSaveMeta {
	id: string;
	name: string;
	createdAt?: string;
	/** Правила реле из исходного профиля; приоритетнее значения из расчёта. */
	openConnectRelayRules?: OpenConnectRelayRules;
}

/** Префикс виртуальных полей калькулятора, которых не должно быть в профиле. */
const VIRTUAL_BW_PREFIX = 'virtual_bw_';

/** Снимок без proxy Svelte и без ссылок на состояние мастера. */
function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Payload профиля для сохранения из мастера.
 *
 * @param calculated Результат `model.calculateProcess(черновик)`.
 * @param meta Идентичность и правила реле исходного профиля.
 */
export function buildWizardPayload(
	calculated: CalculatedProfile<RectificationProfile>,
	meta: WizardSaveMeta
): Profile {
	const payload = clone(calculated) as unknown as Record<string, unknown>;

	delete payload.analytics;
	for (const key of Object.keys(payload)) {
		if (key.startsWith(VIRTUAL_BW_PREFIX)) {
			delete payload[key];
		}
	}

	payload.id = meta.id;
	payload.name = meta.name;
	const createdAt = meta.createdAt ?? payload.createdAt;
	if (typeof createdAt === 'string') {
		payload.createdAt = createdAt;
	} else {
		delete payload.createdAt;
	}

	const relayRules = meta.openConnectRelayRules ?? payload.openConnectRelayRules;
	if (relayRules !== undefined) {
		payload.openConnectRelayRules = clone(relayRules);
	} else {
		delete payload.openConnectRelayRules;
	}

	return payload as unknown as Profile;
}
