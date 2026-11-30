/**
 * WizardStep1: формула/предекремент.
 *
 * Проверяет перенесённый из main UI: диапазон начала формулы 84…100 °C,
 * фиксированные 92 °C в «Авто 92+», селект предекремента и предупреждения
 * о несовместимых сочетаниях. Гейт по API 1.9 (formula_auto92/predec) —
 * через мок /rest/oc/info.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import { writable } from 'svelte/store';
import WizardStep1 from '$lib/components/StartWizard/steps/WizardStep1.svelte';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

const features = [
	{ name: 'formula', min_api: '1.7', available: true },
	{ name: 'formula_auto92', min_api: '1.9', available: true },
	{ name: 'predec', min_api: '1.9', available: true }
];

vi.mock('$lib/api/ssvcApi', () => ({
	getInfo: vi.fn(async () => ({ oc: { api_features: [] } })),
	infoCacheVersion: writable(0)
}));

import { getInfo } from '$lib/api/ssvcApi';

describe('WizardStep1 — формула и предекремент', () => {
	it('в обычной формуле начало — 84…100 °C, предекремент из {0,7,13}', async () => {
		vi.mocked(getInfo).mockResolvedValue({ oc: { api_features: features } } as never);
		const settings = createMockSsvcSettings({
			formula: 1,
			formula_start_temp: 92,
			predec: 7,
			hyst: 0.25
		});
		render(WizardStep1, { props: { settings } });

		const start = screen.getByPlaceholderText('Начальная температура') as HTMLInputElement;
		expect(start.min).toBe('84');
		expect(start.max).toBe('100');
		expect(start.value).toBe('92');
		expect(start.disabled).toBe(false);

		const predec = screen.getByLabelText('Предекремент') as HTMLSelectElement;
		await waitFor(() => expect(predec.disabled).toBe(false));
		expect(Array.from(predec.options).map((o) => o.value)).toEqual(['0', '7', '13']);
	});

	it('в «Авто 92+» начало формулы зафиксировано на 92 °C', async () => {
		vi.mocked(getInfo).mockResolvedValue({ oc: { api_features: features } } as never);
		const settings = createMockSsvcSettings({ formula: 2, formula_start_temp: 88, predec: 13, hyst: 0.25 });
		render(WizardStep1, { props: { settings } });

		const start = screen.getByPlaceholderText('Начальная температура') as HTMLInputElement;
		expect(start.value).toBe('92');
		expect(start.disabled).toBe(true);
		expect(start.title).toContain('92');
	});

	it('«Авто 92+» без предекремента показывает предупреждение', async () => {
		vi.mocked(getInfo).mockResolvedValue({ oc: { api_features: features } } as never);
		const settings = createMockSsvcSettings({ formula: 2, predec: 0, hyst: 0.25 });
		render(WizardStep1, { props: { settings } });

		await waitFor(() => {
			expect(screen.getByText(/«Авто 92\+» не сработает/)).toBeInTheDocument();
		});
	});

	it('предекремент с малым гистерезисом показывает предупреждение', async () => {
		vi.mocked(getInfo).mockResolvedValue({ oc: { api_features: features } } as never);
		const settings = createMockSsvcSettings({ formula: 0, predec: 13, hyst: 0.06 });
		render(WizardStep1, { props: { settings } });

		await waitFor(() => {
			expect(screen.getByText(/контроллер отключит его/)).toBeInTheDocument();
		});
	});
});
