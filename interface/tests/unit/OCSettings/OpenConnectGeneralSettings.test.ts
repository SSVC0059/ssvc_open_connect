/**
 * Тесты вкладки «Общие» Open Connect: переключатель режима «Только чтение».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';

vi.mock('$lib/api/ssvcApi', () => ({
	fetchGeneralSettings: vi.fn(),
	saveGeneralSettings: vi.fn(),
	resetInfoCache: vi.fn(),
	getInfo: vi.fn(),
	infoCacheVersion: (() => {
		let value = 0;
		const subscribers = new Set<(v: number) => void>();
		return {
			subscribe(run: (v: number) => void) {
				subscribers.add(run);
				run(value);
				return () => subscribers.delete(run);
			},
			update(fn: (v: number) => number) {
				value = fn(value);
				subscribers.forEach((run) => run(value));
			}
		};
	})()
}));

vi.mock('$lib/components/toasts/notifications', () => ({
	notifications: { success: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import OpenConnectGeneralSettings from '$lib/components/OCSettings/OpenConnectGeneralSettings.svelte';
import { fetchGeneralSettings, saveGeneralSettings, resetInfoCache } from '$lib/api/ssvcApi';
import { notifications } from '$lib/components/toasts/notifications';
import { readOnly } from '$lib/stores/readOnly';

describe('OpenConnectGeneralSettings', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		readOnly.set(false);
		vi.mocked(saveGeneralSettings).mockResolvedValue(true);
		vi.mocked(fetchGeneralSettings).mockResolvedValue({ readOnly: false });
	});

	it('загружает состояние и включает режим только чтения', async () => {
		render(OpenConnectGeneralSettings);

		const checkbox = await screen.findByRole('checkbox');
		expect(checkbox).not.toBeChecked();

		await userEvent.setup().click(checkbox);

		await waitFor(() => {
			expect(saveGeneralSettings).toHaveBeenCalledWith({ readOnly: true });
		});
		expect(get(readOnly)).toBe(true);
		expect(resetInfoCache).toHaveBeenCalled();
	});

	it('открывает модальное окно с описанием режима по кнопке «?»', async () => {
		render(OpenConnectGeneralSettings);

		await screen.findByRole('checkbox');
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

		await userEvent.setup().click(
			screen.getByRole('button', { name: 'Что делает режим «Только чтение»' })
		);

		const dialog = await screen.findByRole('dialog');
		expect(dialog).toHaveTextContent('Режим «Только чтение»');
		expect(dialog).toHaveTextContent('Запрещает Open Connect отправлять команду SET в SSVC');

		expect(screen.getByRole('button', { name: /Понятно/i })).toBeInTheDocument();
	});

	it('показывает ошибку, если сохранить режим не удалось', async () => {
		vi.mocked(saveGeneralSettings).mockResolvedValue(false);
		render(OpenConnectGeneralSettings);

		const checkbox = await screen.findByRole('checkbox');
		await userEvent.setup().click(checkbox);

		await waitFor(() => {
			expect(notifications.error).toHaveBeenCalledWith(
				'Не удалось сохранить режим только чтения',
				5000
			);
		});
		expect(get(readOnly)).toBe(false);
		await waitFor(() => {
			expect(screen.getByRole('checkbox')).not.toBeChecked();
		});
	});
});
