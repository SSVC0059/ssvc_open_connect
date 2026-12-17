/**
 * Тесты настроек VK: значения из формы уходят на контроллер полным набором
 * полей, а успех/ошибка сохранения отражаются в уведомлениях.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { writable } from 'svelte/store';

vi.mock('$app/stores', () => ({
	page: writable({ data: { features: { security: false } } })
}));

vi.mock('$lib/stores/user', () => ({
	user: writable({ username: 'admin', admin: true, bearer_token: '' })
}));

vi.mock('svelte-modals', () => ({
	modals: { open: vi.fn(), close: vi.fn() }
}));

vi.mock('$lib/api/ssvcApi', () => ({
	getVkSettings: vi.fn(),
	saveVkSettings: vi.fn(),
	fetchVkConversationPeers: vi.fn()
}));

vi.mock('$lib/components/toasts/notifications', () => ({
	notifications: { success: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import VkSettings from '$lib/components/OCSettings/VkSettings.svelte';
import { getVkSettings, saveVkSettings } from '$lib/api/ssvcApi';
import { notifications } from '$lib/components/toasts/notifications';

describe('VkSettings', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(getVkSettings).mockResolvedValue({
			access_token: 'vk1.a.saved-token',
			api_version: '5.199',
			group_id: '123',
			peer_id: '456',
			live_enabled: true,
			alerts_enabled: false,
			summary_enabled: false,
			wall_post_enabled: false
		});
		vi.mocked(saveVkSettings).mockResolvedValue(true);
	});

	it('загружает настройки и сохраняет введённые значения', async () => {
		render(VkSettings, { props: { disabled: false, onToggle: vi.fn() } });

		const tokenInput = await screen.findByLabelText('Ключ доступа сообщества');
		const peerInput = screen.getByLabelText('Peer ID');

		await waitFor(() => {
			expect(tokenInput).toHaveValue('vk1.a.saved-token');
			expect(peerInput).toHaveValue('456');
		});

		const user = userEvent.setup();
		await user.clear(tokenInput);
		await user.type(tokenInput, 'vk1.a.new-token');
		await user.clear(peerInput);
		await user.type(peerInput, '789');

		await user.click(screen.getByRole('button', { name: 'Сохранить' }));

		await waitFor(() => {
			expect(saveVkSettings).toHaveBeenCalledWith({
				access_token: 'vk1.a.new-token',
				api_version: '5.199',
				group_id: '123',
				peer_id: '789',
				live_enabled: true,
				alerts_enabled: false,
				summary_enabled: false,
				wall_post_enabled: false
			});
		});
		expect(notifications.success).toHaveBeenCalledWith('Настройки VK сохранены', 3000);
	});

	it('показывает ошибку, если контроллер не сохранил настройки', async () => {
		vi.mocked(saveVkSettings).mockResolvedValue(false);
		render(VkSettings, { props: { disabled: false, onToggle: vi.fn() } });

		await screen.findByLabelText('Ключ доступа сообщества');
		await userEvent.setup().click(screen.getByRole('button', { name: 'Сохранить' }));

		await waitFor(() => {
			expect(notifications.error).toHaveBeenCalledWith(
				'Не удалось сохранить настройки VK',
				5000
			);
		});
		expect(notifications.success).not.toHaveBeenCalled();
	});
});
