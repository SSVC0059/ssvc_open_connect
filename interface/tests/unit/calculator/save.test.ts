/**
 * Сохранение из мастера (Task 13): payload = результат `calculateProcess`
 * без `analytics`/`virtual_bw_*`, с вычисленными `ssvcSettings` и сохранённой
 * идентичностью профиля.
 *
 * Мастер не пересчитывает физику: `heads_timer` приходит из модели без
 * стабилизации, `start_delay` — равен stabilizationSec. Эти инварианты и
 * проверяются здесь; сам `ProfileEditor` только передаёт снимок черновика.
 */

import { describe, expect, it } from 'vitest';

import {
	DistillationCycleModel,
	createDefaultProfile,
	type RectificationProfile
} from '@ssvc/rectification';

import {
	buildWizardPayload,
	type WizardSaveMeta
} from '$lib/components/profiles/calculator/calculatorSave';
import type { OpenConnectRelayRules } from '$lib/types/ssvc';

const model = new DistillationCycleModel();

const META: WizardSaveMeta = {
	id: 'profile-42',
	name: 'Тестовый профиль',
	createdAt: '2026-02-03T04:05:06.000Z'
};

function makeDraft(overrides: Partial<RectificationProfile> = {}): RectificationProfile {
	return {
		...createDefaultProfile(),
		...overrides
	} as RectificationProfile;
}

describe('buildWizardPayload: состав профиля', () => {
	it('не сохраняет analytics и виртуальные пропускные способности', () => {
		const draft = makeDraft({ virtual_bw_late: 8100, virtual_bw_tails: 7100 });
		const calculated = model.calculateProcess(draft);
		const payload = buildWizardPayload(calculated, META);

		expect(calculated).toHaveProperty('analytics');
		expect(payload).not.toHaveProperty('analytics');
		expect(payload).not.toHaveProperty('virtual_bw_late');
		expect(payload).not.toHaveProperty('virtual_bw_tails');

		expect(payload.powerKw).toBe(draft.powerKw);
		expect(payload.volumeL).toBe(draft.volumeL);
		expect(payload.ssvcSettings).toEqual(calculated.ssvcSettings);
	});

	it('heads_timer не содержит стабилизации, start_delay равен ей', () => {
		const draft = makeDraft({ stabilizationMin: 30 });
		const calculated = model.calculateProcess(draft);
		const payload = buildWizardPayload(calculated, META);

		expect(calculated.analytics.stabilizationSec).toBe(1800);
		expect(payload.ssvcSettings.start_delay).toBe(1800);
		expect(payload.ssvcSettings.heads_timer).toBe(calculated.ssvcSettings.heads_timer);
		// Отображаемый таймер голов включает стабилизацию; сохраняется только отбор.
		expect(calculated.analytics.timers.heads - payload.ssvcSettings.heads_timer).toBeCloseTo(
			1800,
			6
		);
		expect(payload.ssvcSettings.heads_timer).toBeLessThan(calculated.analytics.timers.heads);
	});


	it('stabilizationSec сохраняет секунды и sync-минуты, start_delay в секундах', () => {
		const draft = makeDraft({ stabilizationMin: 20, stabilizationSec: 1230 });
		const calculated = model.calculateProcess(draft);
		const payload = buildWizardPayload(calculated, META);

		expect(calculated.analytics.stabilizationSec).toBe(1230);
		expect(payload.stabilizationSec).toBe(1230);
		expect(payload.stabilizationMin).toBe(20.5);
		expect(payload.ssvcSettings.start_delay).toBe(1230);
	});

	it('сохраняет id/name/createdAt и правила реле исходного профиля', () => {
		const relayRules: OpenConnectRelayRules = {
			schemaVersion: 3,
			rules: [
				{
					enabled: true,
					targetBit: 4,
					condition: { type: 'rectification', stageEquals: 'heads' }
				}
			]
		};
		const draft = makeDraft({ openConnectRelayRules: relayRules });
		const calculated = model.calculateProcess(draft);
		const payload = buildWizardPayload(calculated, META);

		expect(payload.id).toBe(META.id);
		expect(payload.name).toBe(META.name);
		expect(payload.createdAt).toBe(META.createdAt);
		expect(payload.openConnectRelayRules).toEqual(relayRules);
	});

	it('правила реле из исходного профиля приоритетнее расчётного снимка', () => {
		const fromMeta: OpenConnectRelayRules = {
			schemaVersion: 2,
			rules: [{ targetBit: 2, condition: { type: 'rectification', stageEquals: 'hearts' } }]
		};
		const calculated = model.calculateProcess(makeDraft());
		const payload = buildWizardPayload(calculated, {
			...META,
			openConnectRelayRules: fromMeta
		});

		expect(payload.openConnectRelayRules).toEqual(fromMeta);
	});
});
