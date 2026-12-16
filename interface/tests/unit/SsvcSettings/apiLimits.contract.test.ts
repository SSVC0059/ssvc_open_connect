/**
 * Контрактный тест лимитов SSVC UART API.
 *
 * Эталон — `test/fixtures/api_limits.json`, собранный из
 * `docs/ssvc_uart_api_docs.md`. Тест ловит расхождение `API_LIMITS`
 * с документацией до того, как оно попадёт в форму настроек.
 */
import { describe, expect, it } from 'vitest';
import limits from '../../../../test/fixtures/api_limits.json';
import {
	API_LIMITS,
	PARALLEL_V3_RANGES,
	SPEED_OPEN,
	SPEED_PERIOD,
	releaseOpeningWithinLimits,
	validateSsvcSettings
} from '$lib/utils/apiLimits';

type LimitSpec = {
	min: number;
	max: number;
	step: number;
	integer?: boolean;
};

type Fixture = {
	parallel_v3_ranges: number;
	fields: Record<
		string,
		LimitSpec & {
			unit: string;
			integer: boolean;
			set?: LimitSpec & { unit: string };
			get?: { unit: string };
			doc: string;
		}
	>;
};

const fixture = limits as Fixture;

function limitsFromApi(): Record<string, LimitSpec> {
	const result: Record<string, LimitSpec> = {};
	for (const [field, spec] of Object.entries(API_LIMITS)) {
		result[field] = {
			min: spec.min,
			max: spec.max,
			step: spec.step,
			integer: spec.integer ?? false
		};
	}
	result.speed_open = { ...SPEED_OPEN, integer: false };
	result.speed_period = { ...SPEED_PERIOD, integer: true };
	return result;
}

describe('API_LIMITS соответствует документации', () => {
	const api = limitsFromApi();

	for (const [field, expected] of Object.entries(fixture.fields)) {
		it(`${field}: min/max/step/integer`, () => {
			expect(api[field], `для ${field} нет записи в API_LIMITS`).toBeDefined();
			expect(api[field]).toEqual({
				min: expected.min,
				max: expected.max,
				step: expected.step,
				integer: expected.integer
			});
		});
	}

	it('parallel_v3: ровно 4 диапазона по контракту SSVC 2.2.*', () => {
		expect(PARALLEL_V3_RANGES).toBe(fixture.parallel_v3_ranges);
		expect(PARALLEL_V3_RANGES).toBe(4);
	});

	it('hearts_timer: SET в минутах, REST/GET в секундах', () => {
		const heartsTimer = fixture.fields.hearts_timer;
		expect(heartsTimer.set).toBeDefined();
		expect(heartsTimer.get?.unit).toBe('s');
		expect(heartsTimer.unit).toBe('s');
		expect(heartsTimer.max / 60).toBe(heartsTimer.set?.max);
	});

	it('в фикстуре нет полей, которых нет в API_LIMITS', () => {
		for (const field of Object.keys(fixture.fields)) {
			expect(api[field], `поле ${field} отсутствует в API_LIMITS`).toBeDefined();
		}
	});

	it('у каждого поля API_LIMITS есть запись в фикстуре', () => {
		for (const field of Object.keys(api)) {
			expect(fixture.fields[field], `поле ${field} отсутствует в фикстуре`).toBeDefined();
		}
	});
});

describe('validateSsvcSettings: границы и связи полей', () => {
	it('принимает значения на границах контракта', () => {
		expect(
			validateSsvcSettings({
				heads: [99.9, 999],
				hearts: [0, 1],
				hyst: 50,
				decrement: 100,
				tank_mmhg: 50,
				heads_timer: 86400,
				late_heads_timer: 86400,
				hearts_timer: 1800,
				start_delay: 18000,
				hearts_finish_temp: 110,
				tails_temp: 110,
				formula: 2,
				formula_start_temp: 100,
				valve_bw: [0, 10000, 20000],
				release_timer: 1200,
				release_speed: 99.9,
				heads_final: 99.9,
				parallel: [99.9, 999],
				parallel_v1: [99.9, 999],
				parallel_v3: [
					[0, 0.4, 10],
					[81.1, 0.5, 50],
					[86.2, 0.6, 50],
					[96.3, 1.1, 100]
				],
				predec: 13,
				extended_heads: 1,
				s_temp: 110,
				s_hyst: 50.06,
				s_decrement: 100,
				s_timer: 86400
			})
		).toEqual([]);
	});

	it('ловит выход за верхнюю границу и дробные значения целых полей', () => {
		const errors = validateSsvcSettings({
			heads: [100, 999],
			hyst: 50.01,
			decrement: 101,
			tank_mmhg: 10.5,
			heads_timer: 301,
			late_heads_timer: 301,
			hearts_timer: 90,
			start_delay: 18001,
			hearts_finish_temp: 110.1,
			tails_temp: -1,
			formula: 3,
			formula_start_temp: 100.1,
			valve_bw: [0, 20001, 0],
			release_timer: 1201,
			release_speed: 100,
			heads_final: 100,
				parallel: [100, 1000],
				parallel_v1: [10, 5],
				s_speed: [10, 5],
			parallel_v3: [
				[0, 10, 10],
				[100, 0.5, 1000],
				[86.2, 0.6, 50],
				[96.3, 1.1, 100]
			],
			predec: 8,
			extended_heads: 2,
			s_temp: 110.1,
			s_hyst: 50.07,
			s_decrement: 101,
			s_timer: 86401
		});
		const keys = errors.map((error) => error.key);
		expect(keys).toEqual(
			expect.arrayContaining([
				'heads',
				'hyst',
				'decrement',
				'tank_mmhg',
				'heads_timer',
				'late_heads_timer',
				'hearts_timer',
				'start_delay',
				'hearts_finish_temp',
				'tails_temp',
				'formula',
				'formula_start_temp',
				'valve_bw',
				'release_timer',
				'release_speed',
				'heads_final',
				'parallel',
				'parallel_v1',
				'parallel_v3',
				's_speed',
				'predec',
				'extended_heads',
				's_temp',
				's_hyst',
				's_decrement',
				's_timer'
			])
		);
	});

	it('release_speed и heads_final строго меньше периода голов', () => {
		expect(releaseOpeningWithinLimits(49.9, 50)).toBe(true);
		expect(releaseOpeningWithinLimits(50, 50)).toBe(false);
		expect(releaseOpeningWithinLimits(99.9, 100)).toBe(true);
		expect(releaseOpeningWithinLimits(99.9, 50)).toBe(false);
		// Период ещё не известен (<= 0): проверяется только диапазон 0…99.9.
		expect(releaseOpeningWithinLimits(0, 0)).toBe(true);
		expect(releaseOpeningWithinLimits(0.1, 0)).toBe(true);
		expect(releaseOpeningWithinLimits(100, 0)).toBe(false);

		const errors = validateSsvcSettings({
			heads: [1.5, 50],
			release_speed: 50,
			heads_final: 50
		});
		expect(errors.map((error) => error.key)).toEqual(
			expect.arrayContaining(['release_speed', 'heads_final'])
		);
	});

	it('parallel_v3: ровно 4 диапазона или пустой массив; первый диапазон — 0 °C', () => {
		const full = [
			[0, 0.4, 10],
			[81.1, 0.5, 50],
			[86.2, 0.6, 50],
			[96.3, 1.1, 100]
		] as [number, number, number][];

		expect(validateSsvcSettings({ parallel_v3: [] })).toEqual([]);
		expect(validateSsvcSettings({ parallel_v3: full })).toEqual([]);

		for (const length of [1, 2, 3, 5]) {
			const points = [...full, [99, 0.5, 10]].slice(0, length);
			const errors = validateSsvcSettings({ parallel_v3: points });
			expect(errors.map((error) => error.key)).toContain('parallel_v3');
		}

		// Температура первого диапазона игнорируется (всегда 0 °C), но открытие
		// не может быть равно периоду.
		expect(
			validateSsvcSettings({
				parallel_v3: [
					[55, 0.4, 10],
					[81.1, 0.5, 50],
					[86.2, 0.6, 50],
					[96.3, 1.1, 100]
				]
			})
		).toEqual([]);
		const errors = validateSsvcSettings({
			parallel_v3: [
				[0, 10, 10],
				[81.1, 0.5, 50],
				[86.2, 0.6, 50],
				[96.3, 1.1, 100]
			]
		});
		expect(errors.map((error) => error.key)).toContain('parallel_v3');
	});

	it('onlyKeys ограничивает проверку выбранными полями', () => {
		const errors = validateSsvcSettings(
			{
				heads: [1.5, 120],
				release_speed: 100,
				hyst: 50.01
			},
			['hyst']
		);
		expect(errors).toHaveLength(1);
		expect(errors[0].key).toBe('hyst');
	});
});
