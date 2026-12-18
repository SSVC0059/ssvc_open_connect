/**
 * Валидация шага 1 мастера (Task 11): блокирующие ошибки модели
 * (`volume=0`, `power=0`, `strength=98`) не дают «Далее», а значения полей
 * не теряются при исправлении одного из них.
 *
 * Отдельных правил в тесте нет: ожидаемые сообщения — из `analytics.issues`
 * модели, поэтому тест не дублирует валидацию.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import { createDefaultProfile } from '@ssvc/rectification';

import ProfileEditor from '$lib/components/profiles/ProfileEditor.svelte';
import { ACTION_LABELS } from '$lib/components/profiles/calculator/calculatorLabels';
import type { Profile } from '$lib/types/ssvc';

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
	fetchSettings: vi.fn().mockResolvedValue(undefined)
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

async function setNumber(
	user: ReturnType<typeof userEvent.setup>,
	label: RegExp,
	value: string
): Promise<void> {
	const input = screen.getByLabelText(label) as HTMLInputElement;
	await user.clear(input);
	await user.type(input, value);
	await user.tab();
}

describe('ProfileEditor: блокирующая валидация шага 1', () => {
	it('volume=0 блокирует «Далее» и показывает ошибку модели', async () => {
		const user = await renderWizard();

		await setNumber(user, /Объём заливки/, '0');

		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeDisabled()
		);
		expect(screen.getByText(/Объём заливки должен быть положительным/)).toBeInTheDocument();
		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 1 из 4');

		await setNumber(user, /Объём заливки/, '20');

		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeEnabled()
		);
	});

	it('power=0 блокирует «Далее» и не теряет остальные значения', async () => {
		const user = await renderWizard();

		await setNumber(user, /Объём заливки/, '30');
		await setNumber(user, /Мощность нагрева/, '0');

		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeDisabled()
		);
		expect(screen.getByText(/Мощность нагрева должна быть больше 0/)).toBeInTheDocument();
		expect(screen.getByLabelText(/Объём заливки/)).toHaveValue(30);

		await user.click(screen.getByRole('button', { name: ACTION_LABELS.next }));

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 1 из 4');

		await setNumber(user, /Мощность нагрева/, '3');

		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeEnabled()
		);
		expect(screen.getByLabelText(/Объём заливки/)).toHaveValue(30);
	});

	it('strength=98 блокирует «Далее»: предел азеотропа', async () => {
		const user = await renderWizard();

		await setNumber(user, /Крепость сырца/, '98');

		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeDisabled()
		);
		expect(screen.getByText(/Крепость сырца должна быть в диапазоне/)).toBeInTheDocument();
		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 1 из 4');
	});

	it('исправление одного поля не сбрасывает другие значения шага', async () => {
		const user = await renderWizard();

		await setNumber(user, /Объём заливки/, '0');
		await setNumber(user, /Мощность нагрева/, '0');
		await setNumber(user, /Стабилизация/, '35');

		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeDisabled()
		);

		await setNumber(user, /Объём заливки/, '18');

		// Мощность всё ещё 0 — «Далее» по-прежнему заблокировано.
		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeDisabled()
		);
		expect(screen.getByLabelText(/Мощность нагрева/)).toHaveValue(0);
		expect(screen.getByLabelText(/Стабилизация/)).toHaveValue('35');

		await setNumber(user, /Мощность нагрева/, '3');

		await waitFor(() =>
			expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeEnabled()
		);
		expect(screen.getByLabelText(/Объём заливки/)).toHaveValue(18);
		expect(screen.getByLabelText(/Стабилизация/)).toHaveValue('35');
	});
});
