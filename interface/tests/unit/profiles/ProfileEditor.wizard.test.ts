/**
 * Мастер редактора профиля (Task 11): 4 шага по умолчанию, «Назад/Далее»,
 * фокус на заголовок и сохранение значений при переходах.
 *
 * Рендерится настоящий `ProfileEditor`: так проверяется интеграция
 * `ProfileCalculator` с сохранением и вкладками редактора.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import { createDefaultProfile } from '@ssvc/rectification';

import ProfileEditor from '$lib/components/profiles/ProfileEditor.svelte';
import { fetchSettings } from '$lib/api/ssvcApi';
import { ACTION_LABELS } from '$lib/components/profiles/calculator/calculatorLabels';
import { readOnly } from '$lib/stores/readOnly';
import type { Profile } from '$lib/types/ssvc';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), data: {} }
}));
vi.mock('$lib/api/Profiles', () => ({ getProfileContent: vi.fn() }));
vi.mock('$lib/api/ssvcApi', () => ({
	getInfo: vi.fn().mockResolvedValue({ oc: { api_features: [] } }),
	infoCacheVersion: {
		subscribe: (run: (value: number) => void) => {
			run(0);
			return () => {};
		}
	},
	fetchRelayRuleMetadata: vi.fn(),
	fetchSettings: vi.fn()
}));

function makeProfileInfo(): Profile {
	return {
		...(createDefaultProfile() as unknown as Profile),
		id: '',
		name: 'Тестовый профиль',
		createdAt: ''
	};
}

async function renderWizard() {
	const user = userEvent.setup();
	render(ProfileEditor, {
		props: { profileInfo: makeProfileInfo(), onSave: vi.fn(), onCancel: vi.fn() }
	});
	await screen.findByTestId('step-indicator');
	return user;
}

describe('ProfileEditor: мастер (Task 11)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		readOnly.set(false);
		vi.mocked(fetchSettings).mockResolvedValue(createMockSsvcSettings());
	});

	it('по умолчанию (без параметра) показывает 4 шага, первый активен и сводку', async () => {
		await renderWizard();

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 1 из 4');
		for (const step of [1, 2, 3, 4]) {
			expect(screen.getByTestId(`step-${step}`)).toBeInTheDocument();
		}
		expect(screen.getByTestId('step-1')).toHaveAttribute('aria-current', 'step');
		expect(screen.getByTestId('step-2')).not.toHaveAttribute('aria-current');
		expect(screen.getByRole('heading', { level: 2, name: 'Сырьё' })).toBeInTheDocument();
		expect(screen.getByTestId('calculator-summary')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeEnabled();
	});

	it('«Далее» и «Назад» двигают шаг и переносят фокус на заголовок', async () => {
		const user = await renderWizard();

		await user.click(screen.getByRole('button', { name: ACTION_LABELS.next }));

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 2 из 4');
		expect(screen.getByTestId('step-2')).toHaveAttribute('aria-current', 'step');
		expect(screen.getByTestId('step-1')).not.toHaveAttribute('aria-current');
		expect(screen.getByRole('heading', { level: 2, name: 'Оборудование' })).toBeInTheDocument();
		await waitFor(() => expect(screen.getByTestId('step-heading')).toHaveFocus());

		await user.click(screen.getByRole('button', { name: ACTION_LABELS.back }));

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 1 из 4');
		expect(screen.getByRole('heading', { level: 2, name: 'Сырьё' })).toBeInTheDocument();
		await waitFor(() => expect(screen.getByTestId('step-heading')).toHaveFocus());
	});

	it('клик по шагу 3 показывает таблицу фракций, а шаг 4 — проблемы модели', async () => {
		const user = await renderWizard();

		await user.click(screen.getByTestId('step-3'));

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 3 из 4');
		expect(screen.getByTestId('step-3')).toHaveAttribute('aria-current', 'step');
		expect(screen.getByTestId('fractions-tabs')).toBeInTheDocument();

		await user.click(screen.getByTestId('step-4'));

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 4 из 4');
		expect(screen.getByTestId('review-step')).toBeInTheDocument();
		expect(screen.getByTestId('result-timeline')).toBeInTheDocument();
		expect(screen.getByTestId('issue-list')).toBeInTheDocument();
	});

	it('значения полей шага 1 не теряются при переходе вперёд и назад', async () => {
		const user = await renderWizard();

		const volume = screen.getByLabelText(/Объём заливки/) as HTMLInputElement;
		const stabilizationMinutes = screen.getByLabelText(/Стабилизация/) as HTMLInputElement;
		await user.clear(volume);
		await user.type(volume, '25');
		await user.clear(stabilizationMinutes);
		await user.type(stabilizationMinutes, '45');
		await user.tab();

		await user.click(screen.getByRole('button', { name: ACTION_LABELS.next }));
		await user.click(screen.getByRole('button', { name: ACTION_LABELS.back }));

		expect(screen.getByLabelText(/Объём заливки/)).toHaveValue(25);
		expect(screen.getByLabelText(/Стабилизация/)).toHaveValue('45');
	});

	it('в режиме «Только чтение» предупреждает, но расчёт и сохранение доступны', async () => {
		readOnly.set(true);
		await renderWizard();

		expect(screen.getByTestId('profile-editor-readonly-note')).toHaveTextContent(
			/настройки SSVC не будут применены к контроллеру/
		);
		expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeEnabled();
		expect(screen.getByTestId('calculator-save')).toBeEnabled();
	});

	it('в режиме «Только чтение» на шаге «Оборудование» показывает текущие настройки SSVC', async () => {
		readOnly.set(true);
		vi.mocked(fetchSettings).mockResolvedValue(
			createMockSsvcSettings({
				valve_bw: [6500, 11500, 6800],
				heads: [1.2, 90]
			})
		);
		const user = await renderWizard();

		await user.click(screen.getByRole('button', { name: ACTION_LABELS.next }));

		await waitFor(() => {
			expect(screen.getByTestId('ssvc-current-summary')).toBeInTheDocument();
		});
		expect(screen.getByTestId('ssvc-current-valve_bw-0')).toHaveTextContent('6 500 мл/ч');
		expect(screen.getByTestId('ssvc-current-period-heads')).toHaveTextContent('1,2 / 90 с');
	});
});
