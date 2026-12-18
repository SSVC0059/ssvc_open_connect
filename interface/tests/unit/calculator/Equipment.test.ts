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
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

function renderEquipment(
	profile: RectificationProfile = createDefaultProfile(),
	options: {
		onShowIssues?: (issues: readonly CalcIssue[], title: string) => void;
		showCurrentSsvc?: boolean;
		currentSsvcSettings?: ReturnType<typeof createMockSsvcSettings> | null;
		currentSsvcLoading?: boolean;
	} = {}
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
			onShowIssues: options.onShowIssues,
			showCurrentSsvc: options.showCurrentSsvc,
			currentSsvcSettings: options.currentSsvcSettings,
			currentSsvcLoading: options.currentSsvcLoading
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

describe('CalculatorStepEquipment: текущие настройки SSVC в режиме чтения', () => {
	const currentSettings = () =>
		createMockSsvcSettings({
			valve_bw: [6500, 11500, 6800],
			heads: [1.2, 90],
			late_heads: [0.8, 45],
			hearts: [2.1, 10],
			tails: [0, 2],
			tank_mmhg: 3,
			start_delay: 600
		});

	it('без режима чтения не показывает текущие настройки', () => {
		renderEquipment(createDefaultProfile(), {
			currentSsvcSettings: currentSettings()
		});

		expect(screen.queryByTestId('ssvc-current-summary')).not.toBeInTheDocument();
		expect(screen.queryByTestId('ssvc-current-valve_bw-0')).not.toBeInTheDocument();
	});

	it('показывает текущие значения для каждого поля и сбрасывает поле на них', async () => {
		const user = userEvent.setup();
		const profile = createDefaultProfile();
		profile.ssvcSettings.valve_bw[0] = 7000;
		const { draft } = renderEquipment(profile, {
			showCurrentSsvc: true,
			currentSsvcSettings: currentSettings()
		});

		expect(screen.getByTestId('ssvc-current-summary')).toHaveTextContent('отличия');
		const valveLine = screen.getByTestId('ssvc-current-valve_bw-0');
		expect(valveLine).toHaveTextContent('SSVC: 6 500 мл/ч');

		const reset = valveLine.querySelector('button');
		expect(reset).toBeTruthy();
		await user.click(reset!);
		expect(draft.ssvcSettings.valve_bw[0]).toBe(6500);
	});

	it('сброс периода возвращает оба значения пары из текущих настроек SSVC', async () => {
		const user = userEvent.setup();
		const profile = createDefaultProfile();
		profile.ssvcSettings.heads[1] = 120;
		const { draft } = renderEquipment(profile, {
			showCurrentSsvc: true,
			currentSsvcSettings: currentSettings()
		});

		const reset = screen.getByTestId('ssvc-current-period-heads').querySelector('button');
		expect(reset).toBeTruthy();
		await user.click(reset!);

		expect(draft.ssvcSettings.heads[0]).toBe(1.2);
		expect(draft.ssvcSettings.heads[1]).toBe(90);
	});

	it('«сбросить все» применяет все поля шага, включая давление и стабилизацию', async () => {
		const user = userEvent.setup();
		const profile = createDefaultProfile();
		profile.ssvcSettings.tank_mmhg = 0;
		profile.ssvcSettings.valve_bw = [7000, 12000, 7000];
		profile.stabilizationMin = 20;
		const { draft } = renderEquipment(profile, {
			showCurrentSsvc: true,
			currentSsvcSettings: currentSettings()
		});

		const summary = screen.getByTestId('ssvc-current-summary');
		const resetAll = summary.querySelector('button');
		expect(resetAll).toBeTruthy();
		await user.click(resetAll!);

		expect(draft.ssvcSettings.valve_bw).toEqual([6500, 11500, 6800]);
		expect(draft.ssvcSettings.heads).toEqual([1.2, 90]);
		expect(draft.ssvcSettings.late_heads).toEqual([0.8, 45]);
		expect(draft.ssvcSettings.tank_mmhg).toBe(3);
		expect(draft.stabilizationSec).toBe(600);
		expect(draft.stabilizationMin).toBe(10);
	});

	it('сброс задержки старта сохраняет точные секунды и синхронные минуты', async () => {
		const user = userEvent.setup();
		const settings = currentSettings();
		settings.start_delay = 650;
		const { draft } = renderEquipment(createDefaultProfile(), {
			showCurrentSsvc: true,
			currentSsvcSettings: settings
		});

		const reset = screen.getByTestId('ssvc-current-start_delay').querySelector('button');
		expect(reset).toBeTruthy();
		await user.click(reset!);
		expect(draft.stabilizationSec).toBe(650);
		expect(draft.stabilizationMin).toBeCloseTo(650 / 60, 10);
	});

	it('во время загрузки показывает ожидание', () => {
		renderEquipment(createDefaultProfile(), {
			showCurrentSsvc: true,
			currentSsvcSettings: null,
			currentSsvcLoading: true
		});
		expect(screen.getByTestId('ssvc-current-summary')).toHaveTextContent('Загрузка');
	});

	it('без текущих настроек сообщает об их недоступности', () => {
		renderEquipment(createDefaultProfile(), {
			showCurrentSsvc: true,
			currentSsvcSettings: null
		});
		expect(screen.getByTestId('ssvc-current-summary')).toHaveTextContent('недоступны');
	});

	it('показывает расхождение расчётного открытия с текущим SSVC и не предлагает сбросить все', () => {
		// Все вводимые поля уже совпадают с SSVC, но модель считает другое
		// открытие — расхождение видно, а сбрасывать нечего.
		const profile = createDefaultProfile();
		profile.ssvcSettings.valve_bw = [6500, 11500, 6800];
		profile.ssvcSettings.heads[1] = 90;
		profile.ssvcSettings.late_heads[1] = 45;
		profile.ssvcSettings.hearts[1] = 10;
		profile.ssvcSettings.tails[1] = 2;
		profile.ssvcSettings.tank_mmhg = 3;
		profile.stabilizationMin = 10;
		renderEquipment(profile, {
			showCurrentSsvc: true,
			currentSsvcSettings: currentSettings()
		});

		const summary = screen.getByTestId('ssvc-current-summary');
		expect(summary).toHaveTextContent('открытие ≠');
		expect(summary.querySelector('button')).toBeNull();
		const openingDiff = screen.getByTestId('ssvc-opening-diff-period-heads');
		expect(openingDiff).toHaveTextContent('≠');
		expect(openingDiff).toHaveAttribute('title', expect.stringContaining('1,2 с'));

		// Поля совпадают с SSVC — сброс периода не предлагается.
		expect(screen.getByTestId('ssvc-current-period-heads').querySelector('button')).toBeNull();
	});
});

describe('CalculatorStepEquipment: задержка старта', () => {
	it('задержка старта показывается в формате мин:сек', () => {
		const profile = createDefaultProfile();
		profile.stabilizationMin = 20;
		profile.stabilizationSec = 1230;
		renderEquipment(profile);

		expect(screen.getByTestId('start-delay-value')).toHaveTextContent('20:30');
	});
});
