/**
 * Ветка прошивки: какие этапы и поля доступны.
 *
 * Замечание: на прошивке 2.3.* в мастере появлялся шаг «Хвосты» (и карточка
 * «Параметры отбора хвостов» в настройках), потому что условие проверяло
 * наличие поля `tails` в `/rest/settings`. Но `tails` приходит и на 2.3.* —
 * из профиля, сохранённого на прошивке 2.2.*. Отправлять его бессмысленно:
 * `SET tails` такой контроллер не принимает.
 */
import { describe, it, expect } from 'vitest';
import {
	filterPayloadByFirmwareMode,
	lateHeadsStageAvailable,
	normalizeFirmwareMode,
	releaseFieldsAvailable,
	tailsStageAvailable
} from '$lib/utils/firmwareMode';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

describe('firmwareMode: этапы по ветке прошивки', () => {
	it('распознаёт известные ветки', () => {
		expect(normalizeFirmwareMode('late_heads')).toBe('late_heads');
		expect(normalizeFirmwareMode('tails')).toBe('tails');
		expect(normalizeFirmwareMode('unknown')).toBeUndefined();
		expect(normalizeFirmwareMode(undefined)).toBeUndefined();
	});

	it('на 2.3.* хвосты скрыты, даже если поле пришло из профиля', () => {
		const settings = createMockSsvcSettings({ tails: [2, 2], late_heads: [1.3, 60] });
		expect(tailsStageAvailable(settings, 'late_heads')).toBe(false);
		expect(lateHeadsStageAvailable(settings, 'late_heads')).toBe(true);
	});

	it('на 2.2.* подголовники скрыты, даже если поле пришло из профиля', () => {
		const settings = createMockSsvcSettings({ tails: [2, 2], late_heads: [1.3, 60] });
		expect(lateHeadsStageAvailable(settings, 'tails')).toBe(false);
		expect(tailsStageAvailable(settings, 'tails')).toBe(true);
	});

	it('ветка неизвестна — ориентируемся на наличие поля', () => {
		const settings = createMockSsvcSettings({ tails: [2, 2], late_heads: [1.3, 60] });
		expect(tailsStageAvailable(settings, undefined)).toBe(true);
		expect(lateHeadsStageAvailable(settings, undefined)).toBe(true);
	});

	it('пустое поле этап не включает', () => {
		const settings = createMockSsvcSettings({ tails: undefined as never });
		expect(tailsStageAvailable(settings, 'tails')).toBe(false);
	});

	it('release-поля есть только на ветке 2.3.*', () => {
		expect(releaseFieldsAvailable('late_heads')).toBe(true);
		expect(releaseFieldsAvailable('late_heads', false)).toBe(true);
		expect(releaseFieldsAvailable('tails')).toBe(false);
		expect(releaseFieldsAvailable('tails', true)).toBe(false);
	});

	it('ветка неизвестна — release-поля по флагу openConnect', () => {
		expect(releaseFieldsAvailable(undefined, true)).toBe(true);
		expect(releaseFieldsAvailable(undefined, undefined)).toBe(true);
		expect(releaseFieldsAvailable(undefined, false)).toBe(false);
	});
});

describe('firmwareMode: фильтрация полезной нагрузки', () => {
	it('на 2.3.* отбрасывает поля хвостов', () => {
		const payload = filterPayloadByFirmwareMode(
			{ tails: [2, 2], tails_temp: 95, heads_timer: 7200 },
			'late_heads'
		);
		expect(payload).toEqual({ heads_timer: 7200 });
	});

	it('на 2.2.* отбрасывает поля подголовников', () => {
		const payload = filterPayloadByFirmwareMode(
			{ late_heads: [1.3, 60], release_timer: 300, heads_timer: 7200 },
			'tails'
		);
		expect(payload).toEqual({ heads_timer: 7200 });
	});

	it('общие поля проходят в обеих ветках', () => {
		const common = { heads: [2.3, 120], hyst: 0.18, start_delay: 1200, valve_bw: [7, 12, 7] };
		expect(filterPayloadByFirmwareMode({ ...common }, 'late_heads')).toEqual(common);
		expect(filterPayloadByFirmwareMode({ ...common }, 'tails')).toEqual(common);
	});

	it('неизвестная ветка ничего не фильтрует', () => {
		const payload = { tails: [2, 2], late_heads: [1.3, 60] };
		expect(filterPayloadByFirmwareMode({ ...payload }, undefined)).toEqual(payload);
	});
});
