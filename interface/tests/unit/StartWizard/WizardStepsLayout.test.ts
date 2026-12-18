/**
 * Шаги мастера после правок по замечаниям 0.2.10.0:
 *
 * - отсрочка (`start_delay`) — в шаге «Головы», а не «Тело»;
 * - «Пауза стабилизации Т1» (`hearts_pause`) — в шаге «Тело», не в «Основных»;
 * - шаг «Подголовники» показывает скорость и ожидаемый объём отбора.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import { writable } from 'svelte/store';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

vi.mock('$lib/api/ssvcApi', () => ({
	getInfo: vi.fn(async () => ({ oc: { api_features: [] } })),
	infoCacheVersion: writable(0)
}));

import WizardStep1 from '$lib/components/StartWizard/steps/WizardStep1.svelte';
import WizardStep3 from '$lib/components/StartWizard/steps/WizardStep3.svelte';
import WizardStep4 from '$lib/components/StartWizard/steps/WizardStep4.svelte';
import WizardStep5 from '$lib/components/StartWizard/steps/WizardStep5.svelte';
import WizardStep6 from '$lib/components/StartWizard/steps/WizardStep6.svelte';
import WizardStep7 from '$lib/components/StartWizard/steps/WizardStep7.svelte';

/** Строка настройки по имени поля `PUT /rest/settings`. */
function rowByField(field: string): HTMLElement | null {
	return document.querySelector<HTMLElement>(`[data-setting="${field}"]`);
}

describe('Мастер: отсрочка в шаге «Головы»', () => {
	it('start_delay правится в «Головах»', () => {
		const settings = createMockSsvcSettings({ start_delay: 1200 });
		render(WizardStep3, { props: { settings } });

		const row = rowByField('start_delay');
		expect(row).toBeTruthy();
		expect(row!.textContent).toContain('Время отсрочки');
		// Время вводится минутами и секундами: 1200 с = 20:00.
		expect(within(row!).getByLabelText('Минуты')).toHaveValue('20');
		expect(within(row!).getByLabelText('Секунды')).toHaveValue('00');
	});

	it('в шаге «Тело» отсрочки больше нет', () => {
		const settings = createMockSsvcSettings();
		render(WizardStep5, { props: { settings } });

		expect(rowByField('start_delay')).toBeNull();
	});
});

describe('Мастер: пауза стабилизации Т1 в шаге «Тело»', () => {
	it('показывается в «Теле» со значением из настроек', () => {
		const settings = createMockSsvcSettings({ hearts_pause: true });
		render(WizardStep5, { props: { settings } });

		const row = rowByField('hearts_pause');
		expect(row).toBeTruthy();
		expect(row!.textContent).toContain('Пауза стабилизации Т1');
		expect(row!.textContent).toContain('Включено');
	});

	it('в шаге «Основные» паузы больше нет', () => {
		const settings = createMockSsvcSettings({ hearts_pause: true });
		render(WizardStep1, { props: { settings } });

		expect(rowByField('hearts_pause')).toBeNull();
	});
});

describe('Мастер: подголовники показывают расчёт отбора', () => {
	it('скорость считается по открытию, периоду и клапану 3', () => {
		const settings = createMockSsvcSettings({
			late_heads: [3, 60],
			valve_bw: [7000, 12000, 6000]
		});
		render(WizardStep4, { props: { settings } });

		// 6000 мл/ч × 3/60 = 300 мл/ч.
		expect(screen.getByLabelText('Скорость отбора подголовников')).toHaveTextContent('300');
	});

	it('ожидаемый объём = скорость × время отбора', () => {
		const settings = createMockSsvcSettings({
			late_heads: [3, 60],
			late_heads_timer: 3600,
			valve_bw: [7000, 12000, 6000]
		});
		render(WizardStep4, { props: { settings } });

		// 300 мл/ч за 3600 с = 300 мл.
		expect(screen.getByLabelText('Ожидаемый объём отбора подголовников')).toHaveTextContent('300');
	});

	it('при нулевом периоде объём не превращается в NaN', () => {
		const settings = createMockSsvcSettings({
			late_heads: [0, 0],
			late_heads_timer: 3600
		});
		render(WizardStep4, { props: { settings } });

		const volume = screen.getByLabelText('Ожидаемый объём отбора подголовников');
		expect(volume.textContent).not.toContain('NaN');
	});
});

describe('Мастер: скорость каждого этапа считается по своему клапану', () => {
	/**
	 * Данные со скриншота: открытие 0,3 при периоде 19 и 2 при периоде 14.
	 * Раньше оба этапа считались по valve_bw[2] (4813 мл/ч) — 76,0 и 687,9 мл/ч
	 * вместо 104,2 и 898,6 мл/ч по клапанам голов (0) и тела (1).
	 */
	const valve_bw: [number, number, number] = [6600, 6290, 4813];

	it('головы считаются по valve_bw[0]', () => {
		const settings = createMockSsvcSettings({
			heads: [0.3, 19],
			valve_bw
		});
		render(WizardStep3, { props: { settings } });

		// 6600 × 0,3 / 19 = 104,21 мл/ч.
		expect(screen.getByLabelText('Скорость отбора голов')).toHaveTextContent('104,2');
	});

	it('тело считается по valve_bw[1]', () => {
		const settings = createMockSsvcSettings({
			hearts: [2, 14],
			valve_bw
		});
		render(WizardStep5, { props: { settings } });

		// 6290 × 2 / 14 = 898,57 мл/ч.
		expect(screen.getByLabelText('Скорость отбора тела')).toHaveTextContent('898,6');
	});

	it('подголовники и хвосты считаются по клапану 3', () => {
		const settings = createMockSsvcSettings({
			late_heads: [3, 60],
			tails: [2, 14],
			valve_bw
		});
		render(WizardStep4, { props: { settings } });
		render(WizardStep7, { props: { settings } });

		// Подголовники форматируются округлённо (formatFlow): 4813 × 3 / 60 ≈ 241 мл/ч;
		// хвосты — с одним знаком: 4813 × 2 / 14 ≈ 687,6 мл/ч.
		expect(screen.getByLabelText('Скорость отбора подголовников')).toHaveTextContent('241');
		expect(screen.getByLabelText('Скорость отбора хвостов')).toHaveTextContent('687,6');
	});

	it('параллельный отбор клапаном 1 и клапаном 3 считаются по своим клапанам', () => {
		const settings = createMockSsvcSettings({
			parallel: [0.2, 10],
			parallel_v1: [1, 20],
			parallel_v3: [
				[0, 0.3, 19],
				[0, 0.3, 19],
				[0, 0.3, 19],
				[0, 0.3, 19]
			],
			valve_bw
		});
		render(WizardStep6, { props: { settings, firmwareMode: 'late_heads' } });

		// parallel (клапан 3): 4813 × 0,2 / 10 = 96,26 мл/ч.
		expect(screen.getByText('96,3 мл/ч')).toBeInTheDocument();
	});

	it('parallel_v1 считает по клапану 1', () => {
		const settings = createMockSsvcSettings({
			parallel_v1: [1, 20],
			valve_bw
		});
		render(WizardStep6, { props: { settings, firmwareMode: 'tails' } });

		// 6600 × 1 / 20 = 330,0 мл/ч.
		expect(screen.getByText('330,0 мл/ч')).toBeInTheDocument();
	});
});
