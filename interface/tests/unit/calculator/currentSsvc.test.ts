/**
 * Сопоставление полей шага «Оборудование» с текущими настройками SSVC.
 *
 * В режиме «Только чтение» значения контроллера показываются рядом с полями
 * и служат целью сброса. Хелперы не должны принимать значения вне контракта
 * API: иначе сброс записал бы в профиль заведомо невалидную пару.
 */

import { describe, expect, it } from 'vitest';

import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';
import {
	currentStagePair,
	currentStartDelay,
	currentTankMmhg,
	currentValveBw,
	valuesDiffer
} from '$lib/components/profiles/calculator/currentSsvc';

describe('currentSsvc', () => {
	it('читает клапаны, пары, давление и задержку из настроек SSVC', () => {
		const settings = createMockSsvcSettings({
			valve_bw: [6500, 11500, 6800],
			heads: [1.2, 90],
			tank_mmhg: 3,
			start_delay: 600
		});

		expect(currentValveBw(settings, 0)).toBe(6500);
		expect(currentValveBw(settings, 2)).toBe(6800);
		expect(currentStagePair(settings, 'heads')).toEqual([1.2, 90]);
		expect(currentTankMmhg(settings)).toBe(3);
		expect(currentStartDelay(settings)).toBe(600);
	});

	it('отсутствующие и невалидные значения считает недоступными', () => {
		const settings = createMockSsvcSettings({
			valve_bw: [-1, 25000, 7000],
			heads: [6, 5],
			tank_mmhg: 50.5,
			start_delay: -1
		});

		expect(currentValveBw(settings, 0)).toBeNull();
		expect(currentValveBw(settings, 1)).toBeNull();
		expect(currentValveBw(settings, 2)).toBe(7000);
		expect(currentStagePair(settings, 'heads')).toBeNull();
		expect(currentStagePair(settings, 'late_heads')).toBeNull();
		expect(currentStagePair(null, 'heads')).toBeNull();
		expect(currentTankMmhg(settings)).toBeNull();
		expect(currentStartDelay(settings)).toBeNull();
	});

	it('valuesDiffer не считает разницей отсутствие значения и допускает хвосты float', () => {
		expect(valuesDiffer(2.3, 2.3)).toBe(false);
		expect(valuesDiffer(2.3, 2.3 + 1e-9)).toBe(false);
		expect(valuesDiffer(2.3, 2.4)).toBe(true);
		expect(valuesDiffer(2.3, null)).toBe(false);
		expect(valuesDiffer(undefined, 2.3)).toBe(false);
	});
});
