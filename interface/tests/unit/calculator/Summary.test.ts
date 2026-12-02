/**
 * Сводка мастера: счётчики проблем открывают окно с полным описанием.
 *
 * Сводка — узкая колонка (≈240 px), поэтому полный текст проблемы в ней не
 * помещается: счётчик отдаёт список наружу (`onShowIssues`), а не рисует
 * обрезанную панель внутри себя.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import {
	DistillationCycleModel,
	createDefaultProfile,
	type RectificationProfile
} from '@ssvc/rectification';

import CalculatorSummary from '$lib/components/profiles/calculator/CalculatorSummary.svelte';
import { ISSUE_LABELS } from '$lib/components/profiles/calculator/calculatorLabels';

const model = new DistillationCycleModel();

function analyticsFor(profile: RectificationProfile = createDefaultProfile()) {
	return model.calculateProcess(profile).analytics;
}

/**
 * Профиль с ошибкой и предупреждением: нулевой клапан даёт error, а
 * «Авто 92+» без предекремента — warning (`FORMULA_AUTO_MODE`).
 */
function profileWithIssues(): RectificationProfile {
	const profile = createDefaultProfile();
	profile.ssvcSettings.valve_bw[0] = 0;
	profile.ssvcSettings.formula = 2;
	profile.ssvcSettings.predec = 0;
	return profile;
}

describe('CalculatorSummary: счётчики проблем', () => {
	it('без проблем счётчики неактивны и ничего не открывают', async () => {
		const user = userEvent.setup();
		const onShowIssues = vi.fn();
		const analytics = analyticsFor();
		expect(analytics.issues).toHaveLength(0);

		render(CalculatorSummary, { props: { analytics, onShowIssues } });

		const errors = screen.getByRole('button', { name: 'Ошибки: 0' });
		const warnings = screen.getByRole('button', { name: 'Предупреждения: 0' });
		expect(errors).toBeDisabled();
		expect(warnings).toBeDisabled();

		await user.click(errors);
		await user.click(warnings);
		expect(onShowIssues).not.toHaveBeenCalled();
	});

	it('число ошибок отдаёт наружу проблемы ошибок с заголовком', async () => {
		const user = userEvent.setup();
		const onShowIssues = vi.fn();
		const analytics = analyticsFor(profileWithIssues());
		const errors = analytics.issues.filter((issue) => issue.severity === 'error');

		render(CalculatorSummary, { props: { analytics, onShowIssues } });

		await user.click(screen.getByRole('button', { name: /^Ошибки: \d+$/ }));

		expect(onShowIssues).toHaveBeenCalledTimes(1);
		const [shown, title] = onShowIssues.mock.calls[0];
		expect(shown).toHaveLength(errors.length);
		expect(shown.every((issue: { severity: string }) => issue.severity === 'error')).toBe(true);
		expect(title).toBe(ISSUE_LABELS.errorsTitle(errors.length));
	});

	it('число предупреждений отдаёт только предупреждения', async () => {
		const user = userEvent.setup();
		const onShowIssues = vi.fn();
		const analytics = analyticsFor(profileWithIssues());
		const warnings = analytics.issues.filter((issue) => issue.severity === 'warning');

		render(CalculatorSummary, { props: { analytics, onShowIssues } });

		await user.click(screen.getByRole('button', { name: /^Предупреждения: \d+$/ }));

		const [shown, title] = onShowIssues.mock.calls[0];
		expect(shown).toHaveLength(warnings.length);
		expect(shown[0].severity).toBe('warning');
		expect(title).toBe(ISSUE_LABELS.warningsTitle(warnings.length));
	});

	it('не рисует список проблем внутри узкой сводки', () => {
		const analytics = analyticsFor(profileWithIssues());

		render(CalculatorSummary, { props: { analytics, onShowIssues: vi.fn() } });

		// Полное описание живёт в окне: в самой сводке списка нет.
		expect(screen.queryByTestId('issue-list')).not.toBeInTheDocument();
		expect(screen.queryByTestId('summary-issues-panel')).not.toBeInTheDocument();
	});
});
