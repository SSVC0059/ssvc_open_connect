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
		// Время вводится часами и минутами: 1200 с = 00:20.
		expect(within(row!).getByLabelText('Часы')).toHaveValue('00');
		expect(within(row!).getByLabelText('Минуты')).toHaveValue('20');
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
