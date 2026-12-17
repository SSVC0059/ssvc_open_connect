/**
 * Интеграционный тест страницы Settings: проверка вызова updateSetting (REST API)
 * при сохранении из вкладки «Параметры отбора».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { writable } from 'svelte/store';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';
import { SPEED_SETTINGS_EXPECTED_REQUESTS } from '../../lib/speedSettingsExpectedRequests';

const pageUrlRef = vi.hoisted(() => ({ href: 'http://test/oc/ssvc?tab=speed' }));

// Предотвращает загрузку @sveltejs/kit и ошибку "Cannot find package '__sveltekit'"
vi.mock('$app/stores', () => ({
	page: {
		subscribe: (fn: (v: unknown) => void) => {
			fn({
				url: new URL(pageUrlRef.href),
				params: {},
				data: {},
				status: 200,
				error: null
			});
			return () => {};
		}
	},
	navigating: {
		subscribe: (fn: (v: unknown) => void) => {
			fn(null);
			return () => {};
		}
	},
	updated: {
		subscribe: (fn: (v: unknown) => void) => {
			fn(false);
			return () => {};
		}
	}
}));

vi.mock('$app/navigation', () => ({
	goto: vi.fn()
}));

// Общая оболочка вкладок (`TabbedPage`) читает текущий адрес из `$app/state` —
// современный API Kit; без мока подтягивается настоящий китовский рантайм.
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(pageUrlRef.href);
		},
		data: {}
	}
}));

vi.mock('$app/environment', () => ({
	browser: true
}));

vi.mock('$lib/api/ssvcApi', () => ({
	fetchSettings: vi.fn(),
	fetchTelemetry: vi.fn(),
	updateSetting: vi.fn(),
	fetchGeneralSettings: vi.fn(),
	getInfo: vi.fn(),
	infoCacheVersion: writable(0)
}));

vi.mock('$lib/api/Profiles', () => ({
	getActiveProfile: vi.fn(),
	saveCurrentSettingsToProfile: vi.fn()
}));

vi.mock('$lib/components/toasts/notifications', () => ({
	notifications: { success: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

import Settings from '../../../src/routes/oc/ssvc/Settings.svelte';
import { fetchGeneralSettings, fetchSettings, fetchTelemetry, updateSetting } from '$lib/api/ssvcApi';
import { getActiveProfile, saveCurrentSettingsToProfile } from '$lib/api/Profiles';
import { notifications } from '$lib/components/toasts/notifications';
import { readOnly } from '$lib/stores/readOnly';

describe('Settings — Параметры отбора (updateSetting)', () => {
	const headsSpec = SPEED_SETTINGS_EXPECTED_REQUESTS.heads;

	/**
	 * Вкладка «Общие» разложена по разделам: открываем «Параметры отбора» и
	 * возвращаем кнопку правки гистерезиса. В jsdom присутствуют оба дерева
	 * (md+ и мобильное), поэтому берём первый — десктопный — экземпляр.
	 */
	async function openHysteresisEditor(): Promise<Element> {
		await waitFor(() => {
			expect(screen.getAllByText('Защита от стопа').length).toBeGreaterThan(0);
		});
		await userEvent
			.setup()
			.click(screen.getAllByRole('button', { name: /^Гистерезис и таймеры/ })[0]);
		await waitFor(() => {
			expect(screen.getAllByText('Гистерезис при отборе тела').length).toBeGreaterThan(0);
		});
		const row = screen.getAllByText('Гистерезис при отборе тела')[0].closest('[data-setting]');
		const editButton = row?.querySelector('button');
		expect(editButton).toBeTruthy();
		return editButton!;
	}

	beforeEach(() => {
		readOnly.set(false);
		vi.mocked(fetchGeneralSettings).mockReset();
		vi.mocked(fetchGeneralSettings).mockResolvedValue({ readOnly: false });
		pageUrlRef.href = 'http://test/oc/ssvc?tab=speed';
		vi.mocked(updateSetting).mockReset();
		vi.mocked(updateSetting).mockResolvedValue(true);
		vi.mocked(fetchSettings).mockReset();
		vi.mocked(fetchSettings).mockResolvedValue(
			createMockSsvcSettings({ heads: headsSpec.expectedRequestBody })
		);
		vi.mocked(fetchTelemetry).mockReset();
		vi.mocked(fetchTelemetry).mockResolvedValue(null);
		vi.mocked(getActiveProfile).mockReset();
		vi.mocked(getActiveProfile).mockResolvedValue({ id: 'p1' } as never);
		vi.mocked(saveCurrentSettingsToProfile).mockReset();
		vi.mocked(saveCurrentSettingsToProfile).mockResolvedValue(true);
		vi.mocked(notifications.error).mockClear();
		vi.mocked(notifications.warning).mockClear();
	});

	it('при сохранении параметров отбора вызывает updateSetting с телом запроса из реестра', async () => {
		render(Settings);

		await waitFor(() => {
			expect(screen.getAllByText(headsSpec.sectionTitle).length).toBeGreaterThan(0);
		});

		// На md+ и max-md оба дерева могут присутствовать в jsdom; берём первый экземпляр
		const section = screen
			.getAllByText(headsSpec.sectionTitle)[0]
			.closest('[data-setting="heads"]');
		const editButton = section?.querySelector('button.edit-button');
		expect(editButton).toBeTruthy();
		await userEvent.setup().click(editButton!);

		await waitFor(() => {
			expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
		});

		const dialog = screen.getByRole('dialog', { hidden: true });
		await userEvent
			.setup()
			.click(within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true }));

		await waitFor(() => {
			expect(updateSetting).toHaveBeenCalledTimes(1);
		});

		expect(updateSetting).toHaveBeenCalledWith(headsSpec.field, headsSpec.expectedRequestBody);
	});

	it('при нажатии «Перезагрузить настройки» вызывается fetchSettings снова', async () => {
		render(Settings);
		await waitFor(() => {
			expect(screen.getAllByTitle(/Перезагрузить настройки/i).length).toBeGreaterThan(0);
		});
		const callCount = vi.mocked(fetchSettings).mock.calls.length;
		const refreshBtn = screen.getAllByTitle(/Перезагрузить настройки/i)[0];
		await userEvent.setup().click(refreshBtn);
		await waitFor(() => {
			expect(fetchSettings).toHaveBeenCalledTimes(callCount + 1);
		});
	});

	it('без query в URL рендерятся все секции с якорями', async () => {
		pageUrlRef.href = 'http://test/oc/ssvc';
		const { container } = render(Settings);
		await waitFor(() => {
			expect(
				screen.getByRole('heading', { level: 1, name: /Настройки SSVC/i })
			).toBeInTheDocument();
		});
		expect(container.querySelector('#oc-ssvc-section-general')).toBeTruthy();
		expect(container.querySelector('#oc-ssvc-section-flow')).toBeTruthy();
	});

	it('не показывает вкладку «Параллельный отбор», если параллельных полей нет', async () => {
		vi.mocked(fetchSettings).mockResolvedValue(
			createMockSsvcSettings({
				parallel: [],
				parallel_v1: [],
				parallel_v3: []
			} as never)
		);
		render(Settings);
		await waitFor(() => {
			expect(screen.getAllByText('Защита от стопа').length).toBeGreaterThan(0);
		});
		expect(screen.queryByText('Параллельный отбор')).not.toBeInTheDocument();
	});

	it('при ошибке updateSetting (false) показывается notifications.error', async () => {
		vi.mocked(updateSetting).mockResolvedValue(false);
		pageUrlRef.href = 'http://test/oc/ssvc?tab=general';
		render(Settings);

		const editButton = await openHysteresisEditor();
		await userEvent.setup().click(editButton);
		await waitFor(() => {
			expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
		});
		const dialog = screen.getByRole('dialog', { hidden: true });
		await userEvent
			.setup()
			.click(within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true }));

		await waitFor(() => {
			expect(notifications.error).toHaveBeenCalledWith('Ошибка сохранения настроек', 5000);
		});
	});

	it('после updateSetting сохраняет настройки в активный профиль (persistActiveProfile)', async () => {
		pageUrlRef.href = 'http://test/oc/ssvc?tab=general';
		render(Settings);

		const editButton = await openHysteresisEditor();
		await userEvent.setup().click(editButton);
		await waitFor(() => {
			expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
		});
		const dialog = screen.getByRole('dialog', { hidden: true });
		await userEvent
			.setup()
			.click(within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true }));

		await waitFor(() => {
			expect(saveCurrentSettingsToProfile).toHaveBeenCalledWith('p1');
		});
		expect(notifications.warning).not.toHaveBeenCalled();
	});

	it('в режиме только чтения показывает баннер и блокирует редактирование', async () => {
		vi.mocked(fetchGeneralSettings).mockResolvedValue({ readOnly: true });
		readOnly.set(true);
		pageUrlRef.href = 'http://test/oc/ssvc?tab=general';
		render(Settings);

		await waitFor(() => {
			expect(screen.getAllByText(/Режим «Только чтение»/).length).toBeGreaterThan(0);
		});
		const editButton = await openHysteresisEditor();
		expect(editButton).toBeDisabled();
		readOnly.set(false);
	});

	it('если профиль не сохранён, показывает предупреждение о перезагрузке', async () => {
		vi.mocked(saveCurrentSettingsToProfile).mockResolvedValue(false);
		pageUrlRef.href = 'http://test/oc/ssvc?tab=general';
		render(Settings);

		const editButton = await openHysteresisEditor();
		await userEvent.setup().click(editButton);
		await waitFor(() => {
			expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
		});
		const dialog = screen.getByRole('dialog', { hidden: true });
		await userEvent
			.setup()
			.click(within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true }));

		await waitFor(() => {
			expect(notifications.warning).toHaveBeenCalledWith(
				expect.stringContaining('не сохранена в активный профиль'),
				7000
			);
		});
	});
});
