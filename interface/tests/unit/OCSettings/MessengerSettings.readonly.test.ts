/**
 * Мессенджеры в режиме «Только чтение»: ограничение касается SSVC, а не
 * настроек Telegram/VK, поэтому поля и кнопки сохранения остаются активными,
 * а пользователь видит пояснение.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import { writable } from 'svelte/store';

vi.mock('$app/stores', () => ({
	page: writable({ data: { features: { security: false, vk_bot: true } } })
}));

vi.mock('$lib/stores/user', () => ({
	user: writable({ username: 'admin', admin: true, bearer_token: '' })
}));

vi.mock('svelte-modals', () => ({
	modals: { open: vi.fn(), close: vi.fn() }
}));

vi.mock('$lib/api/ssvcApi', () => ({
	getTelegramSettings: vi.fn(),
	saveTelegramSettings: vi.fn(),
	requestRestart: vi.fn(),
	getVkSettings: vi.fn(),
	saveVkSettings: vi.fn(),
	fetchVkConversationPeers: vi.fn(),
	fetchGeneralSettings: vi.fn()
}));

vi.mock('$lib/components/toasts/notifications', () => ({
	notifications: { success: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import MessengerSettings from '$lib/components/OCSettings/MessengerSettings.svelte';
import {
	fetchVkConversationPeers,
	getTelegramSettings,
	getVkSettings,
	requestRestart,
	saveTelegramSettings,
	saveVkSettings
} from '$lib/api/ssvcApi';
import { readOnly } from '$lib/stores/readOnly';

describe('MessengerSettings в режиме «Только чтение»', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		readOnly.set(true);
		vi.mocked(getTelegramSettings).mockResolvedValue({
			token_set: true,
			chat_id: '-100123456'
		});
		vi.mocked(getVkSettings).mockResolvedValue({
			access_token: 'vk1.a.token',
			api_version: '5.199',
			group_id: '123',
			peer_id: '456',
			live_enabled: true,
			alerts_enabled: false,
			summary_enabled: false,
			wall_post_enabled: false
		});
		vi.mocked(saveTelegramSettings).mockResolvedValue(true);
		vi.mocked(saveVkSettings).mockResolvedValue(true);
		vi.mocked(requestRestart).mockResolvedValue({ ok: true });
	});

	it('показывает пояснение и не блокирует настройки Telegram и VK', async () => {
		render(MessengerSettings, {
			props: {
				subsystemsState: {
					atm_sensor: false,
					i2c_bus: false,
					settings: false,
					telegram_bot: true,
					vk_bot: true,
					thermal: false
				},
				onToggleTelegram: vi.fn(),
				onToggleVk: vi.fn()
			}
		});

		await waitFor(() => {
			expect(screen.getByTestId('messengers-readonly-note')).toHaveTextContent(
				'Настройки Telegram и VK остаются доступны'
			);
		});

		const telegramToken = await screen.findByLabelText('Telegram Bot Token');
		const chatId = screen.getByLabelText('Chat ID');
		const vkToken = await screen.findByLabelText('Ключ доступа сообщества');

		expect(telegramToken).toBeEnabled();
		expect(chatId).toBeEnabled();
		expect(vkToken).toBeEnabled();

		const saveButtons = screen.getAllByRole('button', { name: 'Сохранить' });
		expect(saveButtons).toHaveLength(2);
		for (const button of saveButtons) {
			expect(button).toBeEnabled();
		}
	});
});
