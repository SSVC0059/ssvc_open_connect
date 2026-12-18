/**
 * Тесты выбора профиля на телеметрии: профиль применяется только по кнопке
 * «Применить», а не сразу при выборе в списке; в режиме «Только чтение»
 * показывается активный профиль текстом, а шестерёнка открывает его на чтение.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$lib/stores/readOnly', async () => {
	const { writable } = await import('svelte/store');
	return {
		readOnly: writable(false),
		readOnlyInitialized: writable(true),
		refreshReadOnlyState: vi.fn(),
		setReadOnlyState: vi.fn()
	};
});

vi.mock('$lib/api/Profiles', () => ({
	getProfiles: vi.fn(),
	setActiveAndApplyProfile: vi.fn()
}));

import ProfileSelector from '$lib/components/profiles/ProfileSelector.svelte';
import { getProfiles, setActiveAndApplyProfile } from '$lib/api/Profiles';
import { readOnly } from '$lib/stores/readOnly';
import { goto } from '$app/navigation';

const PROFILES = [
	{ id: '1', name: 'Первый', isApplied: true },
	{ id: '2', name: 'Второй', isApplied: false }
];

describe('ProfileSelector', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		readOnly.set(false);
		vi.mocked(getProfiles).mockResolvedValue(PROFILES as never);
		vi.mocked(setActiveAndApplyProfile).mockResolvedValue(true);
	});

	it('не применяет профиль сразу при выборе, только по кнопке «Применить»', async () => {
		render(ProfileSelector);
		const select = await screen.findByLabelText('Профиль');
		await waitFor(() => expect(select).toHaveValue('1'));

		await userEvent.setup().selectOptions(select, '2');
		expect(setActiveAndApplyProfile).not.toHaveBeenCalled();

		const apply = screen.getByRole('button', { name: /Применить/i });
		await userEvent.setup().click(apply);

		await waitFor(() => {
			expect(setActiveAndApplyProfile).toHaveBeenCalledWith('2');
		});
	});

	it('шестерёнка открывает профили с выбранным профилем, а не вкладку «Общие»', async () => {
		render(ProfileSelector);
		await screen.findByLabelText('Профиль');
		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'Управление профилями' })).toBeInTheDocument();
		});

		await userEvent.setup().click(screen.getByRole('button', { name: 'Управление профилями' }));

		expect(goto).toHaveBeenCalledWith('/oc/settings?tab=profiles&profile=1');
	});

	it('в режиме только чтения показывает профиль текстом вместо списка выбора', async () => {
		readOnly.set(true);
		render(ProfileSelector);

		await waitFor(() => expect(screen.getByText('Первый')).toBeInTheDocument());

		expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Применить/i })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Открыть профиль на чтение' })).toBeInTheDocument();
	});

	it('в режиме только чтения шестерёнка открывает активный профиль на чтение', async () => {
		readOnly.set(true);
		render(ProfileSelector);
		await waitFor(() => expect(screen.getByText('Первый')).toBeInTheDocument());

		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: 'Открыть профиль на чтение' }));

		expect(goto).toHaveBeenCalledWith('/oc/settings?tab=profiles&profile=1');
	});

	it('помечает активный профиль как не применённый в режиме чтения', async () => {
		readOnly.set(true);
		vi.mocked(getProfiles).mockResolvedValue([
			{ id: '1', name: 'Первый', isApplied: true, pendingApply: true },
			{ id: '2', name: 'Второй', isApplied: false }
		] as never);
		render(ProfileSelector);

		await waitFor(() => {
			expect(screen.getByText(/не применён/)).toBeInTheDocument();
		});
		expect(screen.queryByRole('button', { name: /Применить/i })).not.toBeInTheDocument();
	});

	it('активный, но не применённый профиль можно применить кнопкой вне режима чтения', async () => {
		vi.mocked(getProfiles).mockResolvedValue([
			{ id: '1', name: 'Первый', isApplied: true, pendingApply: true },
			{ id: '2', name: 'Второй', isApplied: false }
		] as never);
		render(ProfileSelector);

		const apply = await screen.findByRole('button', { name: 'Применить выбранный профиль' });
		await userEvent.setup().click(apply);

		await waitFor(() => {
			expect(setActiveAndApplyProfile).toHaveBeenCalledWith('1');
		});
	});
});
