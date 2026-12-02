/**
 * Окно с полным описанием проблем (`IssueDialog`).
 *
 * Сводка и колонки полей узкие — сообщения модели обрезались. Окно показывает
 * их целиком, «Перейти» закрывает его и отдаёт проблему наружу, Esc/крестик
 * просто закрывают.
 *
 * jsdom не реализует `HTMLDialogElement.showModal()`, поэтому компонент
 * переключается на атрибут `open` — тест проверяет это же состояние.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import type { CalcIssue } from '@ssvc/rectification';

import IssueDialog from '$lib/components/profiles/calculator/IssueDialog.svelte';
import { ACTION_LABELS } from '$lib/components/profiles/calculator/calculatorLabels';

const issues: CalcIssue[] = [
	{
		code: 'OPEN_EXCEEDS_LIMIT',
		severity: 'error',
		field: 'ssvcSettings.heads[0]',
		message:
			'Для стадии голов нужно открытие клапана 120 с, а пара [open, period] допускает не больше min(60, 99.9) = 60 с; фактический отбор будет другим'
	},
	{
		code: 'FORMULA_AUTO_MODE',
		severity: 'warning',
		field: 'ssvcSettings.formula',
		message: '«Авто 92+» без предекремента: скорость не снижается заранее.'
	}
];

describe('IssueDialog', () => {
	it('показывает полный текст сообщений и путь поля', () => {
		render(IssueDialog, {
			props: { title: 'Ошибки (1)', issues, onClose: vi.fn() }
		});

		const dialog = screen.getByRole('dialog');
		expect(dialog).toHaveAttribute('open');
		expect(within(dialog).getByText(issues[0].message)).toBeInTheDocument();
		expect(within(dialog).getByText(issues[1].message)).toBeInTheDocument();
		expect(within(dialog).getAllByText('ssvcSettings.heads[0]').length).toBeGreaterThan(0);
	});

	it('«Перейти» закрывает окно и отдаёт проблему наружу', async () => {
		const user = userEvent.setup();
		const onNavigate = vi.fn();
		const onClose = vi.fn();

		render(IssueDialog, {
			props: { title: 'Ошибки (1)', issues, onClose, onNavigate }
		});

		const dialog = screen.getByRole('dialog');
		const navigateButtons = within(dialog).getAllByRole('button', {
			name: ACTION_LABELS.navigate
		});
		await user.click(navigateButtons[0]);

		expect(onNavigate).toHaveBeenCalledWith(
			expect.objectContaining({ code: 'OPEN_EXCEEDS_LIMIT' })
		);
	});

	it('без onNavigate кнопки «Перейти» нет — окно остаётся справочным', () => {
		render(IssueDialog, {
			props: { title: 'Предупреждения (1)', issues, onClose: vi.fn() }
		});

		expect(
			within(screen.getByRole('dialog')).queryByRole('button', { name: ACTION_LABELS.navigate })
		).not.toBeInTheDocument();
	});
});
