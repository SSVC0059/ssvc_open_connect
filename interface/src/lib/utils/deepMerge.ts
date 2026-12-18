import type { OpenConnectRelayRuleRow, OpenConnectRelayRules, Profile } from '$lib/types/ssvc';
import { createDefaultProfile } from '$lib/actions/DistillationCycleModel';
import { sanitizeIncomingProfileData } from './profileSanitize';

export { sanitizeIncomingProfileData, stripNumericKeysAtRoot } from './profileSanitize';

export function isObject(item: any): item is Record<string, any> {
	return (item && typeof item === 'object' && !Array.isArray(item));
}

export function deepMerge(target: any, source: any): any {
	const output = { ...target };
	if (isObject(target) && isObject(source)) {
		Object.keys(source).forEach((key) => {
			if (isObject(source[key]) && key in target && isObject(target[key])) {
				output[key] = deepMerge(target[key], source[key]);
			} else {
				output[key] = source[key];
			}
		});
	}
	return output;
}
/**
 * Нормализует профиль, гарантируя наличие всех фракций и настроек SSVC.
 * Если фракция отключена, её параметры обнуляются для корректного расчета.
 */
export function normalizeProfile(savedData: Partial<Profile>): Profile {
	// createDefaultProfile() типизирован как RectificationProfile (без id/name/createdAt
	// и analytics): это дефолт модели, а не сохранённый профиль интерфейса.
	const base = createDefaultProfile() as unknown as Profile;
	const incoming = sanitizeIncomingProfileData(savedData as unknown);

	const merged: Profile = {
		...base,
		...incoming,

		// Гарантируем наличие вложенных объектов фракций
		heads: mergeWithDefaults(incoming.heads, base.heads),
		late_heads: mergeWithDefaults(incoming.late_heads, base.late_heads),
		hearts: mergeWithDefaults(incoming.hearts, base.hearts),
		tails: mergeWithDefaults(incoming.tails, base.tails),

		ssvcSettings: normalizeSsvcSettingsForProfile(
			mergeWithDefaults(incoming.ssvcSettings, base.ssvcSettings)
		),

		openConnectRelayRules: normalizeRelayRules(
			incoming.openConnectRelayRules,
			base.openConnectRelayRules as OpenConnectRelayRules
		)
	};

	// В новых профилях секунды — канонический источник, минуты — совместимое
	// представление. Старый профиль без `stabilizationSec` не трогаем: модель и
	// мастер выведут секунды из `stabilizationMin`.
	if (
		typeof merged.stabilizationSec === 'number' &&
		Number.isFinite(merged.stabilizationSec)
	) {
		merged.stabilizationMin = merged.stabilizationSec / 60;
	}

	// Обработка отключенных фракций для математической модели
	if (!merged.late_heads?.enabled) {
		if (merged.late_heads) {
			merged.late_heads.percent = 0;
			merged.late_heads.targetFlowMlh = 0;
		}
	}

	if (!merged.tails?.enabled) {
		if (merged.tails) {
			merged.tails.percent = 0;
			merged.tails.targetFlowMlh = 0;
		}
	}

	return merged;
}

/**
 * Вспомогательная функция: если значение в объекте 'data' отсутствует,
 * берет значение из 'defaults'.
 */
function normalizeRelayRules(
	incoming: Partial<OpenConnectRelayRules> | undefined,
	base: OpenConnectRelayRules
): OpenConnectRelayRules {
	const rules = Array.isArray(incoming?.rules) ? incoming.rules : base.rules ?? [];
	return {
		schemaVersion: incoming?.schemaVersion ?? base.schemaVersion ?? 1,
		rules: rules.map(migrateRelayRule)
	};
}

/**
 * Миграция старых правил реле:
 * - `tank_mmhg` стал целым 0…50 (было float): целое `floatEquals` → `intEquals`;
 * - `hearts_timer` теперь секунды: старые минуты 1…30 → секунды (*60).
 */
function migrateRelayRule(rule: OpenConnectRelayRuleRow): OpenConnectRelayRuleRow {
	if (rule.condition?.type !== 'ssvc_setting') return rule;
	const cond = { ...rule.condition };
	if (cond.key === 'tank_mmhg' && cond.floatEquals !== undefined) {
		if (Number.isInteger(cond.floatEquals)) {
			cond.intEquals = cond.floatEquals;
			delete cond.floatEquals;
		}
	}
	if (cond.key === 'hearts_timer' && cond.intEquals !== undefined && cond.intEquals > 0 && cond.intEquals <= 30) {
		cond.intEquals = cond.intEquals * 60;
	}
	return { ...rule, condition: cond };
}

/**
 * Миграция старых профилей: `hearts_timer` раньше хранился в минутах (0…30),
 * теперь в секундах (0…1800, шаг 60). Значения 1…30 трактуем как минуты.
 */
function normalizeSsvcSettingsForProfile(settings: any): any {
	if (!settings || typeof settings !== 'object') return settings;
	const out = { ...settings };
	if (
		typeof out.hearts_timer === 'number' &&
		out.hearts_timer > 0 &&
		out.hearts_timer <= 30
	) {
		out.hearts_timer *= 60;
	}
	return out;
}

function mergeWithDefaults(data: any, defaults: any) {
	if (!data) return { ...defaults };

	const result = { ...defaults, ...data };

	// 0 — допустимое значение пользователя: `formula_start_temp = 0` значит
	// «не задано» для прошивки (она клампит к 84 °C), нулевые проценты и
	// `targetFlowMlh = 0` (автоскорость) тоже осмысленны. Поэтому дефолт
	// подставляем только для отсутствующих значений, а не для нулей.
	for (const key in defaults) {
		if (result[key] === undefined || result[key] === null) {
			result[key] = defaults[key];
		}
	}

	return result;
}

export function deepClone<T>(obj: T): T {
    if (obj === null || typeof obj !== 'object') {
        return obj;
    }

    if (obj instanceof Date) {
        return new Date(obj.getTime()) as any;
    }

    if (Array.isArray(obj)) {
        const arrCopy = [] as any[];
        for (const item of obj) {
            arrCopy.push(deepClone(item));
        }
        return arrCopy as any;
    }

    const objCopy = {} as { [key: string]: any };
    for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            objCopy[key] = deepClone((obj as any)[key]);
        }
    }

    return objCopy as T;
}
