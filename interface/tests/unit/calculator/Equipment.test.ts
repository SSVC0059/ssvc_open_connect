/**
 * Шаг 2 «Оборудование»: что именно меняет период ШИМ.
 *
 * Поле ввода одно (период), открытие клапана вычисляет модель. Тест
 * фиксирует, что под полем видно расчётное открытие и что ошибка пары
 * (`OPEN_EXCEEDS_LIMIT`, адресованная `ssvcSettings.<stage>[0]`) показывается
 * у периода, а не молча на следующем шаге.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import {
	createDefaultProfile,
	type CalcIssue,
	type RectificationProfile
} from '@ssvc/rectification';

import CalculatorStepEquipment from '$lib/components/profiles/calculator/CalculatorStepEquipment.svelte';
import {
	CALCULATOR_SECTION_LABELS,
	ISSUE_LABELS
} from '$lib/components/profiles/calculator/calculatorLabels';
import { asEditableProfile } from '$lib/components/profiles/calculator/calculatorDraft';
import { createCalculatorState } from '$lib/components/profiles/calculator/calculatorState.svelte.js';

function renderEquipment(
	profile: RectificationProfile = createDefaultProfile(),
	options: { onShowIssues?: (issues: readonly CalcIssue[], title: string) => void } = {}
) {
	const state = createCalculatorState({ initialProfile: profile });
	const draft = asEditableProfile(state.draft);
	render(CalculatorStepEquipment, {
		props: {
			draft,
			issues: state.issues,
			startDelay: state.calculated.ssvcSettings.start_delay ?? 0,
			ssvcSettings: state.calculated.ssvcSettings,
			feasible: state.feasible,
			onShowIssues: options.onShowIssues
		}
	});
	return { state, draft };
}

describe('CalculatorStepEquipment: периоды ШИМ', () => {
	it('под каждым периодом показывает расчётное открытие', () => {
		renderEquipment();

		for (const stage of ['heads', 'late_heads', 'hearts'] as const) {
			const readout = screen.getByTestId(`period-opening-${stage}`);
			expect(readout).toHaveTextContent('Открытие');
			expect(readout).toHaveTextContent('из');
		}
	});

	it('подпись поля периода не обещает второе поле открытия', () => {
		renderEquipment();

		const headsField = screen.getByTestId('period-opening-heads').parentElement;
		expect(headsField).not.toBeNull();
		// Подсказка прежней формулировки «пара [открытие, период]» описывала
		// два ввода, которых в секции нет.
		expect(headsField).not.toHaveTextContent('Период ШИМ пары');
	});

	it('выключенная стадия помечена, а не показывает чужой расчёт', () => {
		const profile = createDefaultProfile();
		profile.tails.enabled = false;
		renderEquipment(profile);

		expect(screen.getByTestId('period-opening-tails')).toHaveTextContent(
			CALCULATOR_SECTION_LABELS.periodStageOff
		);
	});

	it('пояснение секции говорит, что вводится только период', () => {
		renderEquipment();

		expect(screen.getByText(CALCULATOR_SECTION_LABELS.equipmentPeriodsNote)).toBeInTheDocument();
	});

	it('ошибка пары открывается окном, а не обрезается в колонке поля', async () => {
		const user = userEvent.setup();
		const onShowIssues = vi.fn();
		// Период 1 с при большой пропускной способности: нужное открытие не
		// влезает в период, модель даёт OPEN_EXCEEDS_LIMIT на `[0]`.
		const profile = createDefaultProfile();
		profile.heads.targetFlowMlh = 20000;
		profile.ssvcSettings.valve_bw[0] = 1000;
		profile.ssvcSettings.heads[1] = 1;
		const { state } = renderEquipment(profile, { onShowIssues });

		const pairError = state.issues.find(
			(issue) => issue.field === 'ssvcSettings.heads[0]' && issue.severity === 'error'
		);
		expect(pairError).toBeDefined();

		// Длинный текст не выводится инлайном — только компактная метка.
		expect(screen.queryByText(pairError?.message ?? '')).not.toBeInTheDocument();

		const trigger = screen.getByTestId('period-issues-heads');
		expect(trigger).toHaveTextContent(ISSUE_LABELS.error);

		await user.click(trigger);

		expect(onShowIssues).toHaveBeenCalledTimes(1);
		const [shown, title] = onShowIssues.mock.calls[0];
		expect(shown).toContainEqual(expect.objectContaining({ code: pairError?.code }));
		expect(title).toContain(CALCULATOR_SECTION_LABELS.periodIssueTitle);
	});

	it('предупреждение пары помечено как предупреждение', () => {
		// Открытие положительное, но меньше шага 0.1 с — OPEN_BELOW_RESOLUTION.
		const profile = createDefaultProfile();
		profile.heads.targetFlowMlh = 5;
		profile.ssvcSettings.valve_bw[0] = 7000;
		profile.ssvcSettings.heads[1] = 60;
		const { state } = renderEquipment(profile, { onShowIssues: vi.fn() });

		expect(
			state.issues.some(
				(issue) => issue.field === 'ssvcSettings.heads[0]' && issue.severity === 'warning'
			)
		).toBe(true);
		expect(screen.getByTestId('period-issues-heads')).toHaveTextContent(ISSUE_LABELS.warning);
	});
});
