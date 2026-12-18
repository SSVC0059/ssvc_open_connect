/**
 * Границы полей `SET` из спецификации UART API 1.10.
 *
 * Один источник для мастера запуска и настроек SSVC: раньше каждое поле
 * несло свои `min`/`max`, и они расходились с прошивкой — например, давление
 * в кубе правилось до 720 мм рт. ст., хотя API принимает не более 50, а
 * контроллер молча обрезал значение.
 *
 * Источник: `docs/ssvc_uart_api_docs.md`, раздел `SET`. Те же значения
 * продублированы в прошивке (`SsvcUartApiSpec`) и проверяются
 * `SettingsSetterHandlers` до постановки `SET` в очередь.
 */

/** Диапазон значения и шаг правки для поля формы. */
export type FieldLimit = {
	min: number;
	max: number;
	step: number;
	/** Контракт API принимает только целое значение. */
	integer?: boolean;
	/** Пояснение к границам — показывается подсказкой под полем. */
	hint?: string;
};

/**
 * Скорость отбора: `[время_включения, период]`.
 *
 * Общая для голов, подголовников, тела, хвостов и параллельного отбора.
 * `open ≤ 99.9`, `period ≤ 999`, и `open ≤ period` — последнее проверяется
 * отдельно, потому что это связь двух полей, а не диапазон одного.
 */
export const SPEED_OPEN = { min: 0, max: 99.9, step: 0.1 } as const;
export const SPEED_PERIOD = { min: 1, max: 999, step: 1 } as const;

/**
 * Число диапазонов `parallel_v3` по контракту SSVC 2.2.*: SET задаёт ровно
 * четыре диапазона `[температура, открытие, период]`. Пустой массив в профиле
 * означает «параллельный отбор не настроен».
 */
export const PARALLEL_V3_RANGES = 4;

/** Поле скорости отбора: пара «открытие — период» с проверкой связи. */
export function speedWithinLimits(open: number, period: number): boolean {
	return open >= SPEED_OPEN.min && open <= SPEED_OPEN.max && period >= SPEED_PERIOD.min && period <= SPEED_PERIOD.max && open <= period;
}

/** Округление времени открытия к шагу 0.1 с (как его печатает SET). */
export function roundToTenth(value: number): number {
	return Math.round(value * 10) / 10;
}

/** Значение укладывается в сетку 0.1 с (спецификация SET: одна десятичная). */
export function isTenth(value: number): boolean {
	return Number.isFinite(value) && Math.abs(Math.round(value * 10) - value * 10) < 1e-6;
}

/**
 * Максимум `release_speed`/`heads_final` для периода этапа голов.
 *
 * Документация API v1.10: значение должно быть строго меньше периода голов,
 * а также не больше 99.9 с. При неизвестном периоде (`<= 0`) ограничение
 * только 99.9 с.
 */
export function maxReleaseOpening(headsPeriod: number): number {
	if (!Number.isFinite(headsPeriod) || headsPeriod <= 0) {
		return API_LIMITS.release_speed.max;
	}
	return Math.min(API_LIMITS.release_speed.max, Number((headsPeriod - 0.1).toFixed(1)));
}

/** Проверка `release_speed`/`heads_final`: 0…99.9 и строго меньше периода голов. */
export function releaseOpeningWithinLimits(value: number, headsPeriod: number): boolean {
	if (!Number.isFinite(value) || value < 0 || value > API_LIMITS.release_speed.max) {
		return false;
	}
	if (!isTenth(value)) {
		return false;
	}
	if (!Number.isFinite(headsPeriod) || headsPeriod <= 0) {
		return true;
	}
	return roundToTenth(value) < headsPeriod;
}

export const API_LIMITS = {
	/** Гистерезис, °C: 0…50, прошивка хранит с двумя знаками. */
	hyst: { min: 0, max: 50, step: 0.01 } as FieldLimit,
	/** Декремент, %: целое 0…100. */
	decrement: { min: 0, max: 100, step: 1, integer: true } as FieldLimit,
	/** Давление в кубе относительно атмосферного: целое 0…50 мм рт. ст. */
	tank_mmhg: { min: 0, max: 50, step: 1, integer: true } as FieldLimit,
	/** Актуальное давление с датчика, мм рт. ст.: 0…50, один знак. */
	tank_mmhg_act: { min: 0, max: 50, step: 0.1 } as FieldLimit,
	/** Таймер отбора голов, с: до 86400, кратно 300. */
	heads_timer: { min: 0, max: 86400, step: 300, integer: true } as FieldLimit,
	/** Таймер отбора подголовников, с: до 86400, кратно 300. */
	late_heads_timer: { min: 0, max: 86400, step: 300, integer: true } as FieldLimit,
	/**
	 * Таймер фиксации температуры тела.
	 *
	 * В `GET_SETTINGS` и REST — секунды; в `SET` — минуты (0…30). Каноническое
	 * значение OpenConnect — секунды: 30 мин = 1800 с, шаг 60 с (целые минуты).
	 */
	hearts_timer: { min: 0, max: 1800, step: 60, integer: true } as FieldLimit,
	/** Отложенный пуск (стабилизация), с: 0…18000 (в UI — мин:сек до 300:00). */
	start_delay: { min: 0, max: 18000, step: 1, integer: true } as FieldLimit,
	/** Температура завершения тела на ТД2, °C: 0…110. */
	hearts_finish_temp: { min: 0, max: 110, step: 0.1 } as FieldLimit,
	/** Температура завершения хвостов, °C: 0…110. */
	tails_temp: { min: 0, max: 110, step: 0.1 } as FieldLimit,
	/** Начало формулы, °C: 84…100 (в режиме «Авто 92+» всегда 92). */
	formula_start_temp: { min: 84, max: 100, step: 0.1 } as FieldLimit,
	/** Пропускная способность клапана, мл/ч: 0…20000, целое. */
	valve_bw: { min: 0, max: 20000, step: 1, integer: true } as FieldLimit,
	/** Скорость сброса (время открытия), с: до 99.9. */
	release_speed: { min: 0, max: 99.9, step: 0.1 } as FieldLimit,
	/** Время сброса, с: 0…1200, целое. */
	release_timer: { min: 0, max: 1200, step: 1, integer: true } as FieldLimit,
	/** Скорость отбора к окончанию голов, с: до 99.9. */
	heads_final: { min: 0, max: 99.9, step: 0.1 } as FieldLimit,
	/** Температура точки параллельного отбора, °C: до 99.9. */
	parallel_temp: { min: 0, max: 99.9, step: 0.1 } as FieldLimit,
	/** Оперативная температура, °C: 0…110. */
	s_temp: { min: 0, max: 110, step: 0.1 } as FieldLimit,
	/** Оперативный гистерезис, °C: 0.06…50.06. */
	s_hyst: { min: 0.06, max: 50.06, step: 0.01 } as FieldLimit,
	/** Оперативный декремент, %: целое 0…100. */
	s_decrement: { min: 0, max: 100, step: 1, integer: true } as FieldLimit,
	/** Оперативный таймер, с: целое 0…86400. */
	s_timer: { min: 0, max: 86400, step: 1, integer: true } as FieldLimit
} as const;

export type ApiLimitField = keyof typeof API_LIMITS;

type SettingsLike = Record<string, unknown>;

/** Одна ошибка контракта API: поле и человекочитаемое сообщение. */
export type SsvcLimitError = {
	key: string;
	message: string;
};

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isPair(value: unknown): value is [number, number] {
	return Array.isArray(value) && value.length === 2;
}

/**
 * Проверяет значения полей `SET` из настроек SSVC по контракту API v1.10.
 *
 * Используется мастером запуска перед отправкой: `NumberInput` не мешает
 * набрать значение за пределами `max`, а контроллер такие SET отвергает.
 * `onlyKeys` ограничивает проверку изменёнными полями (но relation-правила
 * по-прежнему видят полный объект настроек).
 */
export function validateSsvcSettings(
	settings: SettingsLike,
	onlyKeys?: Iterable<string>
): SsvcLimitError[] {
	const errors: SsvcLimitError[] = [];
	const filter = onlyKeys ? new Set(onlyKeys) : null;
	const add = (key: string, message: string) => {
		if (filter && !filter.has(key)) return;
		errors.push({ key, message });
	};

	const pairFields: Array<[string, string]> = [
		['heads', 'Головы'],
		['late_heads', 'Подголовники'],
		['hearts', 'Тело'],
		['tails', 'Хвосты'],
		['parallel', 'Параллельный отбор клапаном №3'],
		['parallel_v1', 'Параллельный отбор клапаном №1'],
		['s_speed', 'Оперативная скорость отбора']
	];

	for (const [key, label] of pairFields) {
		const value = settings[key];
		if (value === undefined || value === null) continue;
		if (!isPair(value) || !isFiniteNumber(value[0]) || !isFiniteNumber(value[1])) {
			add(key, `${label}: пара должна состоять из двух чисел`);
			continue;
		}
		const [open, period] = value;
		if (open < SPEED_OPEN.min || open > SPEED_OPEN.max || !isTenth(open)) {
			add(
				key,
				`${label}: время открытия должно быть числом ${SPEED_OPEN.min}…${SPEED_OPEN.max} с с шагом 0.1`
			);
		}
		if (!Number.isInteger(period) || period < SPEED_PERIOD.min || period > SPEED_PERIOD.max) {
			add(
				key,
				`${label}: период должен быть целым числом ${SPEED_PERIOD.min}…${SPEED_PERIOD.max} с`
			);
		}
		if (isFiniteNumber(open) && isFiniteNumber(period) && roundToTenth(open) > period) {
			add(key, `${label}: время открытия не может превышать период`);
		}
	}

	const parallelV3 = settings.parallel_v3;
	if (parallelV3 !== undefined && parallelV3 !== null) {
		if (!Array.isArray(parallelV3)) {
			add('parallel_v3', 'Параллельный отбор клапаном №3 по температуре должен быть массивом диапазонов');
		} else {
			if (parallelV3.length !== 0 && parallelV3.length !== PARALLEL_V3_RANGES) {
				add(
					'parallel_v3',
					`Параллельный отбор клапаном №3 по температуре: должно быть ровно ${PARALLEL_V3_RANGES} диапазона`
				);
			}
			parallelV3.forEach((point, index) => {
				if (!Array.isArray(point) || point.length !== 3) {
					add('parallel_v3', `Параллельный отбор: диапазон ${index + 1} должен содержать 3 значения`);
					return;
				}
				const [temp, open, period] = point as [number, number, number];
				// Температура первого диапазона игнорируется (он всегда 0 °C);
				// для остальных требуется сетка 0.1 °C.
				if (
					index > 0 &&
					(!isFiniteNumber(temp) ||
						temp < API_LIMITS.parallel_temp.min ||
						temp > API_LIMITS.parallel_temp.max ||
						!isTenth(temp))
				) {
					add(
						'parallel_v3',
						`Параллельный отбор: температура диапазона ${index + 1} должна быть числом ${API_LIMITS.parallel_temp.min}…${API_LIMITS.parallel_temp.max} °C с шагом 0.1`
					);
				}
				if (!isFiniteNumber(open) || open < SPEED_OPEN.min || open > SPEED_OPEN.max || !isTenth(open)) {
					add(
						'parallel_v3',
						`Параллельный отбор: открытие диапазона ${index + 1} должно быть числом ${SPEED_OPEN.min}…${SPEED_OPEN.max} с с шагом 0.1`
					);
				}
				if (
					!Number.isInteger(period) ||
					period < SPEED_PERIOD.min ||
					period > SPEED_PERIOD.max
				) {
					add(
						'parallel_v3',
						`Параллельный отбор: период диапазона ${index + 1} должен быть целым числом ${SPEED_PERIOD.min}…${SPEED_PERIOD.max} с`
					);
				}
				if (isFiniteNumber(open) && isFiniteNumber(period) && roundToTenth(open) >= period) {
					add(
						'parallel_v3',
						`Параллельный отбор: открытие диапазона ${index + 1} должно быть меньше периода`
					);
				}
			});
		}
	}

	const numberInRange = (key: string, label: string, min: number, max: number) => {
		const value = settings[key];
		if (value === undefined || value === null) return;
		if (!isFiniteNumber(value) || value < min || value > max) {
			add(key, `${label} должно быть числом ${min}…${max}`);
		}
	};
	const integerInRange = (key: string, label: string, min: number, max: number) => {
		const value = settings[key];
		if (value === undefined || value === null) return;
		if (!isFiniteNumber(value) || !Number.isInteger(value) || value < min || value > max) {
			add(key, `${label} должно быть целым числом ${min}…${max}`);
		}
	};
	const multipleInRange = (
		key: string,
		label: string,
		min: number,
		max: number,
		step: number
	) => {
		const value = settings[key];
		if (value === undefined || value === null) return;
		if (
			!isFiniteNumber(value) ||
			!Number.isInteger(value) ||
			value < min ||
			value > max ||
			value % step !== 0
		) {
			add(key, `${label} должно быть целым числом ${min}…${max} с шагом ${step}`);
		}
	};

	numberInRange('hyst', 'Гистерезис', API_LIMITS.hyst.min, API_LIMITS.hyst.max);
	integerInRange('decrement', 'Декремент', API_LIMITS.decrement.min, API_LIMITS.decrement.max);
	integerInRange(
		'tank_mmhg',
		'Давление в кубе',
		API_LIMITS.tank_mmhg.min,
		API_LIMITS.tank_mmhg.max
	);
	numberInRange(
		'tank_mmhg_act',
		'Актуальное давление',
		API_LIMITS.tank_mmhg_act.min,
		API_LIMITS.tank_mmhg_act.max
	);
	multipleInRange(
		'heads_timer',
		'Время отбора голов',
		API_LIMITS.heads_timer.min,
		API_LIMITS.heads_timer.max,
		API_LIMITS.heads_timer.step
	);
	multipleInRange(
		'late_heads_timer',
		'Время отбора подголовников',
		API_LIMITS.late_heads_timer.min,
		API_LIMITS.late_heads_timer.max,
		API_LIMITS.late_heads_timer.step
	);
	multipleInRange(
		'hearts_timer',
		'Таймер фиксации температуры отбора тела',
		API_LIMITS.hearts_timer.min,
		API_LIMITS.hearts_timer.max,
		API_LIMITS.hearts_timer.step
	);
	const startDelay = settings['start_delay'];
	if (
		startDelay !== undefined &&
		startDelay !== null &&
		(!isFiniteNumber(startDelay) ||
			!Number.isInteger(startDelay) ||
			startDelay < API_LIMITS.start_delay.min ||
			startDelay > API_LIMITS.start_delay.max)
	) {
		add(
			'start_delay',
			`Отложенный пуск должен быть целым числом ${API_LIMITS.start_delay.min}…${API_LIMITS.start_delay.max} с (до 300:00)`
		);
	}
	numberInRange(
		'hearts_finish_temp',
		'Температура завершения тела',
		API_LIMITS.hearts_finish_temp.min,
		API_LIMITS.hearts_finish_temp.max
	);
	numberInRange(
		'tails_temp',
		'Температура завершения хвостов',
		API_LIMITS.tails_temp.min,
		API_LIMITS.tails_temp.max
	);
	const formulaStartTemp = settings.formula_start_temp;
	// 0 в старых профилях означает «не задано»: firmware клампит его к 84 °C.
	if (formulaStartTemp !== undefined && formulaStartTemp !== null && formulaStartTemp !== 0) {
		numberInRange(
			'formula_start_temp',
			'Температура начала формулы',
			API_LIMITS.formula_start_temp.min,
			API_LIMITS.formula_start_temp.max
		);
	}

	const valveBw = settings.valve_bw;
	if (Array.isArray(valveBw)) {
		if (valveBw.length !== 3) {
			add('valve_bw', 'Пропускная способность клапанов должна содержать 3 значения');
		}
		valveBw.forEach((value, index) => {
			if (
				!isFiniteNumber(value) ||
				!Number.isInteger(value) ||
				value < API_LIMITS.valve_bw.min ||
				value > API_LIMITS.valve_bw.max
			) {
				add(
					'valve_bw',
					`Пропускная способность клапана ${index + 1} должна быть целым числом ${API_LIMITS.valve_bw.min}…${API_LIMITS.valve_bw.max} мл/ч`
				);
			}
		});
	}

	const releaseTimer = settings.release_timer;
	// Отрицательное значение — внутренний sentinel «поле не задано».
	if (releaseTimer !== undefined && releaseTimer !== null && !(isFiniteNumber(releaseTimer) && releaseTimer < 0)) {
		integerInRange(
			'release_timer',
			'Время сброса',
			API_LIMITS.release_timer.min,
			API_LIMITS.release_timer.max
		);
	}

	const heads = settings.heads;
	const headsPeriod = isPair(heads) && isFiniteNumber(heads[1]) ? heads[1] : 0;
	for (const [key, label] of [
		['release_speed', 'Скорость сброса'],
		['heads_final', 'Скорость отбора к окончанию голов']
	] as const) {
		const value = settings[key];
		// Отрицательное значение — внутренний sentinel «поле не задано».
		if (value === undefined || value === null || (isFiniteNumber(value) && value < 0)) continue;
		const limit = API_LIMITS[key];
		if (!isFiniteNumber(value) || value < limit.min || value > limit.max || !isTenth(value)) {
			add(key, `${label} должно быть числом ${limit.min}…${limit.max} с шагом 0.1`);
			continue;
		}
		if (!releaseOpeningWithinLimits(value, headsPeriod)) {
			add(
				key,
				`${label} должно быть меньше периода этапа отбора голов (${headsPeriod} с)`
			);
		}
	}

	const formula = settings.formula;
	if (formula !== undefined && formula !== null) {
		if (formula !== 0 && formula !== 1 && formula !== 2) {
			add('formula', 'Формула должна быть 0, 1 или 2');
		}
	}
	const predec = settings.predec;
	if (predec !== undefined && predec !== null) {
		if (predec !== 0 && predec !== 7 && predec !== 13) {
			add('predec', 'Предекремент должен быть 0, 7 или 13');
		}
	}
	const extendedHeads = settings.extended_heads;
	if (extendedHeads !== undefined && extendedHeads !== null) {
		if (extendedHeads !== 0 && extendedHeads !== 1) {
			add('extended_heads', '«Сброс и снижение» должно быть 0 или 1');
		}
	}

	numberInRange(
		's_temp',
		'Оперативная температура',
		API_LIMITS.s_temp.min,
		API_LIMITS.s_temp.max
	);
	numberInRange(
		's_hyst',
		'Оперативный гистерезис',
		API_LIMITS.s_hyst.min,
		API_LIMITS.s_hyst.max
	);
	integerInRange(
		's_decrement',
		'Оперативный декремент',
		API_LIMITS.s_decrement.min,
		API_LIMITS.s_decrement.max
	);
	integerInRange(
		's_timer',
		'Оперативный таймер',
		API_LIMITS.s_timer.min,
		API_LIMITS.s_timer.max
	);

	return errors;
}
