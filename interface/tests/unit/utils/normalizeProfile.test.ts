import { describe, expect, it } from 'vitest';

import type { Profile } from '$lib/types/ssvc';
import { normalizeProfile } from '$lib/utils/deepMerge';

describe('normalizeProfile: нули не заменяются дефолтами', () => {
	it('сохраняет formula_start_temp = 0 («не задано», прошивка клампит к 84 °C)', () => {
		const saved = { ssvcSettings: { formula_start_temp: 0 } } as unknown as Partial<Profile>;
		const profile = normalizeProfile(saved);

		expect(profile.ssvcSettings.formula_start_temp).toBe(0);
	});

	it('сохраняет нулевой процент голов и автоскорость (targetFlowMlh = 0)', () => {
		const saved = { heads: { percent: 0, targetFlowMlh: 0 } } as unknown as Partial<Profile>;
		const profile = normalizeProfile(saved);

		expect(profile.heads.percent).toBe(0);
		expect(profile.heads.targetFlowMlh).toBe(0);
	});

	it('подставляет дефолты для отсутствующих полей', () => {
		const profile = normalizeProfile({});

		expect(profile.ssvcSettings.formula_start_temp).toBe(92);
	});

	it('мигрирует старый hearts_timer из минут в секунды', () => {
		const saved = { ssvcSettings: { hearts_timer: 15 } } as unknown as Partial<Profile>;
		const profile = normalizeProfile(saved);
		expect(profile.ssvcSettings.hearts_timer).toBe(900);
	});

	it('не трогает hearts_timer, уже заданный в секундах', () => {
		const saved = { ssvcSettings: { hearts_timer: 600 } } as unknown as Partial<Profile>;
		const profile = normalizeProfile(saved);
		expect(profile.ssvcSettings.hearts_timer).toBe(600);
	});


	it('синхронизирует stabilizationMin из stabilizationSec для новых профилей', () => {
		const saved = { stabilizationMin: 20, stabilizationSec: 1230 } as unknown as Partial<Profile>;
		const profile = normalizeProfile(saved);
		expect(profile.stabilizationMin).toBe(20.5);
		expect(profile.stabilizationSec).toBe(1230);
	});

	it('мигрирует старые правила реле: tank_mmhg floatEquals → intEquals, hearts_timer минуты → секунды', () => {
		const saved = {
			openConnectRelayRules: {
				schemaVersion: 1,
				rules: [
					{
						targetBit: 2,
						condition: { type: 'ssvc_setting', key: 'tank_mmhg', floatEquals: 10.0 }
					},
					{
						targetBit: 3,
						condition: { type: 'ssvc_setting', key: 'hearts_timer', intEquals: 15 }
					}
				]
			}
		} as unknown as Partial<Profile>;
		const profile = normalizeProfile(saved);
		const rules = profile.openConnectRelayRules?.rules ?? [];
		expect(rules[0].condition).toEqual({ type: 'ssvc_setting', key: 'tank_mmhg', intEquals: 10 });
		expect(rules[1].condition).toEqual({
			type: 'ssvc_setting',
			key: 'hearts_timer',
			intEquals: 900
		});
	});
});
