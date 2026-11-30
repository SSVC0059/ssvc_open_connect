/**
 * Границы полей `SET` из спецификации UART API 1.10.
 *
 * Один источник для мастера запуска и настроек SSVC: раньше каждое поле
 * несло свои `min`/`max`, и они расходились с прошивкой — например, давление
 * в кубе правилось до 720 мм рт. ст., хотя API принимает не более 50, а
 * контроллер молча обрезал значение.
 *
 * Источник: `docs/ssvc_uart_api_docs.md`, раздел `SET`; значения совпадают с
 * клампами `SsvcSettings::Builder` в прошивке.
 */

/** Диапазон значения и шаг правки для поля формы. */
export type FieldLimit = {
	min: number;
	max: number;
	step: number;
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

/** Поле скорости отбора: пара «открытие — период» с проверкой связи. */
export function speedWithinLimits(open: number, period: number): boolean {
	return open >= SPEED_OPEN.min && open <= SPEED_OPEN.max && period >= SPEED_PERIOD.min && period <= SPEED_PERIOD.max && open <= period;
}

export const API_LIMITS = {
	/** Гистерезис, °C: 0…50, прошивка хранит с двумя знаками. */
	hyst: { min: 0, max: 50, step: 0.01 } as FieldLimit,
	/** Декремент, %: целое 0…100. */
	decrement: { min: 0, max: 100, step: 1 } as FieldLimit,
	/** Давление в кубе относительно атмосферного: 0…50 мм рт. ст. */
	tank_mmhg: { min: 0, max: 50, step: 1 } as FieldLimit,
	/** Таймер отбора голов, с: до 86400, кратно 300. */
	heads_timer: { min: 0, max: 86400, step: 300 } as FieldLimit,
	/** Таймер отбора подголовников, с: до 86400, кратно 300. */
	late_heads_timer: { min: 0, max: 86400, step: 300 } as FieldLimit,
	/** Таймер фиксации температуры тела, мин: 0…30. */
	hearts_timer: { min: 0, max: 30, step: 1 } as FieldLimit,
	/** Отложенный пуск (стабилизация), с: 0…18000. */
	start_delay: { min: 0, max: 18000, step: 300 } as FieldLimit,
	/** Температура завершения тела на ТД2, °C: 0…110. */
	hearts_finish_temp: { min: 0, max: 110, step: 0.1 } as FieldLimit,
	/** Температура завершения хвостов, °C: 0…110. */
	tails_temp: { min: 0, max: 110, step: 0.1 } as FieldLimit,
	/** Начало формулы, °C: 84…100 (в режиме «Авто 92+» всегда 92). */
	formula_start_temp: { min: 84, max: 100, step: 0.1 } as FieldLimit,
	/** Пропускная способность клапана, мл/ч: 0…20000. */
	valve_bw: { min: 0, max: 20000, step: 100 } as FieldLimit,
	/** Скорость сброса (время открытия), с: до 99.9. */
	release_speed: { min: 0, max: 99.9, step: 0.1 } as FieldLimit,
	/** Время сброса, с: 0…1200. */
	release_timer: { min: 0, max: 1200, step: 300 } as FieldLimit,
	/** Скорость отбора к окончанию голов, с: до 99.9. */
	heads_final: { min: 0, max: 99.9, step: 0.1 } as FieldLimit,
	/** Температура точки параллельного отбора, °C: до 99.9. */
	parallel_temp: { min: 0, max: 99.9, step: 0.1 } as FieldLimit
} as const;

export type ApiLimitField = keyof typeof API_LIMITS;
