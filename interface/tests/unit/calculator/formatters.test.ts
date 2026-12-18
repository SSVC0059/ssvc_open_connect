/**
 * Форматтеры калькулятора (Task 10).
 *
 * Фиксируем границы: ноль — валидная длительность, отрицательные и
 * нечисловые значения не попадают в текст, температура — с одним знаком и
 * запятой. Русская запись разрядов проверяется через обычный пробел.
 */

import { describe, expect, it } from 'vitest';

import {
	convertSeconds,
	formatDuration,
	formatMinutesSeconds,
	parseMinutesSeconds,
	formatFlow,
	formatPercent,
	formatTemp,
	formatVolume
} from '$lib/utils/formatters';

describe('formatDuration', () => {
	it.each([
		[0, '0:00:00'],
		[59, '0:00:59'],
		[60, '0:01:00'],
		[3600, '1:00:00'],
		[3661, '1:01:01'],
		[86399, '23:59:59'],
		[86400, '24:00:00']
	])('formatDuration(%i) → %s', (seconds, expected) => {
		expect(formatDuration(seconds)).toBe(expected);
	});

	it('округляет доли секунды до целых', () => {
		expect(formatDuration(59.4)).toBe('0:00:59');
		expect(formatDuration(59.6)).toBe('0:01:00');
	});

	it.each([
		[-1, '—'],
		[-3600, '—'],
		[Number.POSITIVE_INFINITY, '—'],
		[Number.NEGATIVE_INFINITY, '—'],
		[Number.NaN, '—']
	])('formatDuration(%s) → %s', (seconds, expected) => {
		expect(formatDuration(seconds)).toBe(expected);
	});
});

describe('formatVolume', () => {
	it('до 1000 мл показывает миллилитры целым числом', () => {
		expect(formatVolume(0)).toBe('0 мл');
		expect(formatVolume(225)).toBe('225 мл');
		expect(formatVolume(999.4)).toBe('999 мл');
	});

	it('от 1000 мл переключается на литры', () => {
		expect(formatVolume(1000)).toBe('1 л');
		expect(formatVolume(7200)).toBe('7,2 л');
		expect(formatVolume(1250)).toBe('1,25 л');
	});

	it('явная единица миллилитров сохраняет масштаб', () => {
		expect(formatVolume(7200, { unit: 'ml' })).toBe('7 200 мл');
		expect(formatVolume(2.5, { unit: 'l' })).toBe('0 л');
	});

	it('нечисловое значение → «—»', () => {
		expect(formatVolume(Number.NaN)).toBe('—');
		expect(formatVolume(Number.POSITIVE_INFINITY)).toBe('—');
	});
});

describe('formatTemp', () => {
	it('один знак после запятой и запятая', () => {
		expect(formatTemp(84)).toBe('84,0 °C');
		expect(formatTemp(84.14)).toBe('84,1 °C');
	});

	it('поддерживает явное число знаков', () => {
		expect(formatTemp(84.156, 2)).toBe('84,16 °C');
	});

	it('нечисловое значение → «—»', () => {
		expect(formatTemp(Number.NaN)).toBe('—');
		expect(formatTemp(Number.NEGATIVE_INFINITY)).toBe('—');
	});
});

describe('formatFlow', () => {
	it('целые мл/ч с русскими разрядами', () => {
		expect(formatFlow(106)).toBe('106 мл/ч');
		expect(formatFlow(2500)).toBe('2 500 мл/ч');
		expect(formatFlow(0)).toBe('0 мл/ч');
	});

	it('округляет дробный расход', () => {
		expect(formatFlow(106.4)).toBe('106 мл/ч');
	});

	it('нечисловое значение → «—»', () => {
		expect(formatFlow(Number.NaN)).toBe('—');
		expect(formatFlow(Number.POSITIVE_INFINITY)).toBe('—');
	});
});

describe('formatPercent', () => {
	it('один знак после запятой по умолчанию', () => {
		expect(formatPercent(9.3)).toBe('9,3 %');
		expect(formatPercent(100)).toBe('100,0 %');
	});

	it('нечисловое значение → «—»', () => {
		expect(formatPercent(Number.NaN)).toBe('—');
	});
});

describe('convertSeconds', () => {
	it('остаётся совместимым для существующих потребителей', () => {
		expect(convertSeconds(3661)).toBe('1 hour 1 minute 1 second');
	});
});

describe('formatMinutesSeconds / parseMinutesSeconds', () => {
	it.each([
		[0, '00:00'],
		[59, '00:59'],
		[60, '01:00'],
		[1200, '20:00'],
		[1230, '20:30'],
		[18000, '300:00']
	])('formatMinutesSeconds(%i) → %s', (seconds, expected) => {
		expect(formatMinutesSeconds(seconds)).toBe(expected);
	});

	it.each([[-1, '—'], [Number.NaN, '—'], [Number.POSITIVE_INFINITY, '—']])(
		'formatMinutesSeconds(%s) → %s',
		(seconds, expected) => {
			expect(formatMinutesSeconds(seconds)).toBe(expected);
		}
	);

	it('parseMinutesSeconds собирает минуты и секунды', () => {
		expect(parseMinutesSeconds(20, 30)).toBe(1230);
		expect(parseMinutesSeconds(0, 5)).toBe(5);
		expect(parseMinutesSeconds(-1, -2)).toBe(0);
	});
});
