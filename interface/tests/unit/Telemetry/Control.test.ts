/**
 * Тесты панели управления на телеметрии: в режиме «Только чтение» кнопка
 * «Настройки этапа» скрыта, а «Старт» не открывает мастер (он отправляет SET),
 * а спрашивает подтверждение запуска с текущими настройками.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

const modalState = vi.hoisted(() => ({
	opened: null as any
}));

vi.mock('svelte-modals', () => ({
	modals: {
		open: vi.fn((component: any, props: any) => {
			modalState.opened = { component, props };
		}),
		close: vi.fn()
	}
}));

vi.mock('$lib/components/StartWizard/StartWizard.svelte', async () => {
	const { default: M } = await import('../../mocks/MockStep.svelte');
	return { default: M };
});

const confirmDialog = vi.hoisted(() => ({ name: 'ConfirmDialog' }));
vi.mock('$lib/components/ConfirmDialog.svelte', () => ({
	default: confirmDialog
}));

vi.mock('$lib/components/profiles/ProfileSelector.svelte', async () => {
	const { default: M } = await import('../../mocks/MockStep.svelte');
	return { default: M };
});

vi.mock('$lib/api/ssvcApi', () => ({
	sendCommand: vi.fn()
}));

vi.mock('$lib/stores/readOnly', async () => {
	const { writable } = await import('svelte/store');
	return {
		readOnly: writable(false),
		readOnlyInitialized: writable(true),
		refreshReadOnlyState: vi.fn(),
		setReadOnlyState: vi.fn()
	};
});

import Control from '$lib/components/Telemetry/Control.svelte';
import { readOnly } from '$lib/stores/readOnly';
import { sendCommand } from '$lib/api/ssvcApi';

const STATUS = {
	stage: 'waiting',
	status: 'idle',
	startTime: '',
	endTime: '',
	stages: {}
};

describe('Control (телеметрия)', () => {
	beforeEach(() => {
		modalState.opened = null;
		vi.clearAllMocks();
		readOnly.set(false);
		vi.mocked(sendCommand).mockResolvedValue({ success: true, message: 'ok' });
	});

	it('в обычном режиме показывает «Настройки этапа» и открывает мастер запуска', async () => {
		render(Control, { props: { status: STATUS } });

		expect(screen.getByRole('button', { name: 'Настройки этапа' })).toBeInTheDocument();
		await userEvent.setup().click(screen.getByRole('button', { name: /Старт/i }));

		expect(modalState.opened?.component?.name).toBe('MockStep');
	});

	it('в режиме «Только чтение» скрывает «Настройки этапа»', async () => {
		readOnly.set(true);
		render(Control, { props: { status: STATUS } });

		await waitFor(() => {
			expect(screen.queryByRole('button', { name: 'Настройки этапа' })).not.toBeInTheDocument();
		});
	});

	it('в режиме «Только чтение» «Старт» открывает подтверждение, а не мастер', async () => {
		readOnly.set(true);
		render(Control, { props: { status: STATUS } });

		await userEvent.setup().click(screen.getByRole('button', { name: /Старт/i }));

		expect(modalState.opened?.component).toBe(confirmDialog);
		expect(modalState.opened?.props?.title).toBe('Запуск ректификации');
	});
});
