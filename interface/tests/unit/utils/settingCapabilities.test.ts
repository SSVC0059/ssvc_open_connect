import { describe, expect, it } from 'vitest';
import {
	FALLBACK_READONLY_SETTINGS,
	filterWritableSettings,
	isReadonlySetting
} from '$lib/utils/settingCapabilities';

describe('settingCapabilities', () => {
	it('без реестра от устройства использует запасной список', () => {
		expect(isReadonlySetting('tp2_shift', null)).toBe(true);
		expect(isReadonlySetting('sound', undefined)).toBe(true);
		expect(isReadonlySetting('hyst', null)).toBe(false);
		expect(isReadonlySetting('s_temp', null)).toBe(false);
	});

	it('реестр устройства приоритетнее встроенного: поле может стать редактируемым', () => {
		const capabilities = {
			writable: ['heads', 'hyst', 'tp2_shift'],
			readonly: ['auto_mode']
		};
		expect(isReadonlySetting('tp2_shift', capabilities)).toBe(false);
		expect(isReadonlySetting('auto_mode', capabilities)).toBe(true);
		expect(isReadonlySetting('heads', capabilities)).toBe(false);
	});

	it('пустые списки от устройства не подменяются запасным списком', () => {
		expect(
			isReadonlySetting('tp2_shift', { writable: ['hyst', 'tp2_shift'], readonly: [] })
		).toBe(false);
		expect(isReadonlySetting('auto_mode', { writable: ['hyst'], readonly: [] })).toBe(false);
		expect(
			filterWritableSettings(
				{ hyst: 0.5, tp2_shift: 0.1 } as Record<string, unknown>,
				{ writable: ['hyst', 'tp2_shift'], readonly: [] }
			)
		).toEqual({ hyst: 0.5, tp2_shift: 0.1 });
	});

	it('убирает справочные поля из тела PUT', () => {
		const payload = filterWritableSettings(
			{ hyst: 0.5, tp2_shift: 0.1, sound: 1, s_temp: 80 } as Record<string, unknown>,
			{ writable: ['hyst', 's_temp'], readonly: ['tp2_shift', 'sound'] }
		);
		expect(payload).toEqual({ hyst: 0.5, s_temp: 80 });
	});

	it('запасной список не пуст и не содержит редактируемых полей', () => {
		expect(FALLBACK_READONLY_SETTINGS).toContain('tp2_shift');
		expect(FALLBACK_READONLY_SETTINGS).toContain('hearts_pause');
		expect(FALLBACK_READONLY_SETTINGS).not.toContain('hyst');
		expect(FALLBACK_READONLY_SETTINGS).not.toContain('predec');
	});
});
