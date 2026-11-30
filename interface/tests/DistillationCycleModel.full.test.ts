/**
 * Smoke-тест реэкспорта модели в интерфейсе (Task 15).
 *
 * Математика проверяется в `packages/rectification/test/model.test.js` — это
 * единственный источник истины. Здесь только контракт интеграции: `$lib/actions`
 * реэкспортирует тот же класс и ту же фабрику, а не копию модели.
 */

import { describe, expect, it } from 'vitest';

import {
	DistillationCycleModel as InterfaceModel,
	createDefaultProfile as interfaceDefaultProfile
} from '$lib/actions/DistillationCycleModel';
import {
	DistillationCycleModel as PackageModel,
	createDefaultProfile as packageDefaultProfile
} from '@ssvc/rectification';

describe('DistillationCycleModel: реэкспорт интерфейса', () => {
	it('класс и createDefaultProfile — те же объекты, что в пакете', () => {
		expect(InterfaceModel).toBe(PackageModel);
		expect(interfaceDefaultProfile).toBe(packageDefaultProfile);
	});

	it('createDefaultProfile отдаёт профиль модели без мёртвых полей', () => {
		const profile = interfaceDefaultProfile();
		expect(profile.ssvcSettings).toBeTruthy();
		expect(profile.ssvcSettings.valve_bw).toEqual([7000, 12000, 7000]);
		expect(
			Object.hasOwn(profile.ssvcSettings as Record<string, unknown>, 'valve_bw_tails')
		).toBe(false);
	});

	it('calculateProcess считает общий АС (20 л × 40 % = 8000 мл)', () => {
		const model = new InterfaceModel();
		const profile = interfaceDefaultProfile();
		profile.volumeL = 20;
		profile.strengthVol = 40;

		const result = model.calculateProcess(profile);

		expect(result.analytics.totalAS).toBe(8000);
		// D6: alias едет вместе с моделью.
		expect(result.analytics.fullEvaporationTime).toBe(result.analytics.oneCycleTime);
	});
});
