/**
 * Состояние мастера калькулятора (Task 10) без DOM.
 *
 * Проверяем главное: шаги, блокировку перехода ошибками модели, неблокирующие
 * предупреждения и сохранение значений при возврате назад. Никаких собственных
 * правил поля здесь нет — все проблемы приходят из `calculateProcess`.
 */

import { describe, expect, it } from 'vitest';

import { createDefaultProfile, type CalcIssue } from '@ssvc/rectification';

import {
	createCalculatorState,
	type CalculatorState
} from '$lib/components/profiles/calculator/calculatorState.svelte.js';
import {
	CALCULATOR_STEPS,
	CALCULATOR_STEP_COUNT
} from '$lib/components/profiles/calculator/calculatorLabels';
import {
	canAdvanceFrom,
	canSave,
	countIssues,
	firstBlockingIssue,
	groupIssuesByStep,
	issueNavigationTarget,
	issuesForStep,
	stepForField,
	stepForIssue
} from '$lib/components/profiles/calculator/calculatorSchema';

function makeIssue(
	field: string | undefined,
	severity: CalcIssue['severity'] = 'error'
): CalcIssue {
	return { code: 'TEST', severity, field, message: `Проблема ${field ?? 'без поля'}` };
}

function issueCodes(state: CalculatorState): string[] {
	return state.issues.map((issue) => issue.code);
}

describe('createCalculatorState: шаги', () => {
	it('стартует с дефолтным профилем на шаге 1 и пустыми issues', () => {
		const state = createCalculatorState();

		expect(CALCULATOR_STEP_COUNT).toBe(4);
		expect(CALCULATOR_STEPS.map((step) => step.title)).toEqual([
			'Сырьё',
			'Оборудование',
			'Фракции',
			'Проверка'
		]);
		expect(state.step).toBe(1);
		expect(state.canGoBack).toBe(false);
		expect(state.canGoNext).toBe(true);
		expect(state.issues).toEqual([]);
		expect(state.feasible).toBe(true);
		expect(state.analytics.totalAS).toBeGreaterThan(0);
	});

	it('«Далее» и «Назад» двигают шаг, а «Сбросить» возвращает к началу', () => {
		const state = createCalculatorState();

		expect(state.next()).toBe(true);
		expect(state.step).toBe(2);
		expect(state.next()).toBe(true);
		expect(state.step).toBe(3);
		expect(state.canGoBack).toBe(true);
		expect(state.back()).toBe(true);
		expect(state.step).toBe(2);

		state.reset();
		expect(state.step).toBe(1);
	});

	it('goTo принимает только номера существующих шагов', () => {
		const state = createCalculatorState();

		expect(state.goTo(4)).toBe(true);
		expect(state.step).toBe(4);
		expect(state.goTo(0)).toBe(false);
		expect(state.goTo(5)).toBe(false);
		expect(state.goTo(2.5)).toBe(false);
		expect(state.step).toBe(4);
	});
});

describe('createCalculatorState: issues модели', () => {
	it('error модели блокирует «Далее», значения не теряются', () => {
		const state = createCalculatorState();

		state.draft.volumeL = 0;
		expect(issueCodes(state)).toContain('VOLUME_INVALID');
		expect(issuesForStep(state.issues, 1, 'error')).toHaveLength(1);
		expect(state.canGoNext).toBe(false);
		expect(state.next()).toBe(false);
		expect(state.step).toBe(1);
		expect(state.draft.volumeL).toBe(0);

		state.draft.volumeL = 18;
		expect(state.issues).toEqual([]);
		expect(state.canGoNext).toBe(true);
		expect(state.next()).toBe(true);
		expect(state.step).toBe(2);
	});

	it('warning модели не блокирует переход и сохранение', () => {
		const state = createCalculatorState();

		// release_timer при extended_heads=0 даёт предупреждение
		// EXTENDED_HEADS_DISABLED (поле шага 3), а не ошибку.
		state.draft.ssvcSettings.release_timer = 10;
		expect(issueCodes(state)).toContain('EXTENDED_HEADS_DISABLED');
		expect(state.warnings.length).toBeGreaterThan(0);
		expect(state.errors).toHaveLength(0);
		expect(state.canGoNext).toBe(true);
		expect(state.canSaveProfile).toBe(true);
		expect(state.next()).toBe(true);
	});

	it('error на будущем шаге не блокирует текущий, но блокирует свой', () => {
		const state = createCalculatorState();

		state.draft.ssvcSettings.valve_bw[0] = 0;
		expect(issuesForStep(state.issues, 2, 'error')).toHaveLength(1);
		expect(state.step).toBe(1);
		expect(state.canGoNext).toBe(true);
		expect(state.next()).toBe(true);
		expect(state.step).toBe(2);
		expect(state.canGoNext).toBe(false);
		expect(state.next()).toBe(false);
		expect(state.step).toBe(2);
	});

	it('сумма фракций больше 100 % — error шага 3 и блокировка', () => {
		const state = createCalculatorState();

		state.draft.tails.enabled = true;
		state.draft.tails.percent = 33; // 3 + 7 + 75 + 33 = 118 %
		state.goTo(3);

		expect(issueCodes(state)).toContain('FRACTION_SUM_EXCEEDS_100');
		expect(issuesForStep(state.issues, 3, 'error').length).toBeGreaterThan(0);
		expect(state.canGoNext).toBe(false);
		expect(state.canSaveProfile).toBe(false);
	});

	it('раскладывает проблемы по шагам через поля модели', () => {
		const state = createCalculatorState();
		state.draft.volumeL = 0; // шаг 1
		state.draft.ssvcSettings.valve_bw[1] = 0; // шаг 2 (error)
		state.draft.ssvcSettings.release_timer = 10; // шаг 3 (warning)
		state.draft.ssvcSettings.formula = 1;
		state.draft.ssvcSettings.formula_start_temp = 0; // шаг 3 (warning)

		const grouped = groupIssuesByStep(state.issues);
		expect(grouped[1].some((issue) => issue.code === 'VOLUME_INVALID')).toBe(true);
		expect(grouped[2].some((issue) => issue.code === 'VALVE_BW_INVALID')).toBe(true);
		expect(grouped[3].some((issue) => issue.code === 'EXTENDED_HEADS_DISABLED')).toBe(true);
	});
});

describe('createCalculatorState: сохранение значений', () => {
	it('значения сохраняются при переходе вперёд и назад', () => {
		const state = createCalculatorState();

		state.draft.volumeL = 20;
		state.draft.strengthVol = 35;
		expect(state.next()).toBe(true);

		state.draft.ssvcSettings.valve_bw[1] = 9000;
		state.draft.ssvcSettings.hearts[1] = 20;
		expect(state.back()).toBe(true);

		expect(state.step).toBe(1);
		expect(state.draft.volumeL).toBe(20);
		expect(state.draft.strengthVol).toBe(35);
		expect(state.draft.ssvcSettings.valve_bw[1]).toBe(9000);
		expect(state.draft.ssvcSettings.hearts[1]).toBe(20);
	});

	it('reset восстанавливает исходный профиль и первый шаг', () => {
		const state = createCalculatorState();

		state.draft.volumeL = 10;
		state.goTo(3);
		state.reset();

		expect(state.step).toBe(1);
		expect(state.draft.volumeL).toBe(18);
		expect(state.draft.strengthVol).toBe(40);
	});

	it('initialProfile копируется и не мутирует объект вызывающего', () => {
		const profile = createDefaultProfile();
		profile.volumeL = 12;

		const state = createCalculatorState({ initialProfile: profile });
		expect(state.draft.volumeL).toBe(12);

		profile.volumeL = 99;
		expect(state.draft.volumeL).toBe(12);

		state.draft.volumeL = 14;
		state.reset();
		expect(state.draft.volumeL).toBe(12);
	});

	it('replaceDraft заменяет черновик и возвращает на шаг 1', () => {
		const state = createCalculatorState();
		const profile = createDefaultProfile();
		profile.volumeL = 8;

		state.goTo(2);
		state.replaceDraft(profile);

		expect(state.step).toBe(1);
		expect(state.draft.volumeL).toBe(8);
	});
});

describe('calculatorSchema: привязка полей и блокировка', () => {
	it('относит поля к шагам, включая вычисляемые', () => {
		expect(stepForField('volumeL')).toBe(1);
		expect(stepForField('stabilizationMin')).toBe(1);
		expect(stepForField('ssvcSettings.valve_bw[0]')).toBe(2);
		expect(stepForField('ssvcSettings.heads[1]')).toBe(2);
		expect(stepForField('ssvcSettings.heads[0]')).toBe(3);
		expect(stepForField('ssvcSettings.heads_timer')).toBe(3);
		expect(stepForField('hearts.targetRefluxRatio')).toBe(3);
		expect(stepForField('analytics.residualFortress')).toBe(4);
		expect(stepForField(undefined)).toBe(4);
		expect(stepForField('unknown.field')).toBe(4);

		expect(stepForIssue({ field: 'volumeL' })).toBe(1);
		expect(stepForIssue({})).toBe(4);
	});

	it('проблему пары ведёт на период шага 2, а не на read-only открытие', () => {
		// Открытие вычисляется; ошибка `OPEN_EXCEEDS_LIMIT` адресована `[0]`,
		// но исправляется периодом — иначе «Перейти» открывал шаг 3 без ввода.
		expect(issueNavigationTarget({ field: 'ssvcSettings.heads[0]' })).toEqual({
			step: 2,
			field: 'ssvcSettings.heads[1]'
		});
		expect(issueNavigationTarget({ field: 'ssvcSettings.tails[0]' })).toEqual({
			step: 2,
			field: 'ssvcSettings.tails[1]'
		});
		// Обычные поля остаются на своих шагах.
		expect(issueNavigationTarget({ field: 'ssvcSettings.valve_bw[0]' })).toEqual({
			step: 2,
			field: 'ssvcSettings.valve_bw[0]'
		});
		expect(issueNavigationTarget({ field: 'ssvcSettings.heads_timer' })).toEqual({
			step: 3,
			field: 'ssvcSettings.heads_timer'
		});
		expect(issueNavigationTarget({})).toEqual({ step: 4, field: undefined });
	});

	it('error блокирует переход с текущего и всех следующих шагов', () => {
		const errorAtStep2 = makeIssue('ssvcSettings.valve_bw[0]');

		expect(canAdvanceFrom([errorAtStep2], 1)).toBe(true);
		expect(canAdvanceFrom([errorAtStep2], 2)).toBe(false);
		expect(canAdvanceFrom([errorAtStep2], 3)).toBe(false);
		expect(canAdvanceFrom([errorAtStep2], 4)).toBe(false);
		expect(firstBlockingIssue([errorAtStep2], 1)).toBeNull();
		expect(firstBlockingIssue([errorAtStep2], 2)).toBe(errorAtStep2);
	});

	it('warning не блокирует ни переход, ни сохранение', () => {
		const warning = makeIssue('fractions', 'warning');

		expect(canAdvanceFrom([warning], 3)).toBe(true);
		expect(canSave([warning])).toBe(true);
		expect(canSave([makeIssue('volumeL')])).toBe(false);
	});

	it('issuesForStep фильтрует по шагу и severity', () => {
		const issues = [
			makeIssue('volumeL'),
			makeIssue('ssvcSettings.valve_bw[0]', 'warning'),
			makeIssue('ssvcSettings.valve_bw[1]'),
			makeIssue('analytics.residualFortress')
		];

		expect(issuesForStep(issues, 1)).toHaveLength(1);
		expect(issuesForStep(issues, 2)).toHaveLength(2);
		expect(issuesForStep(issues, 2, 'warning')).toHaveLength(1);
		expect(issuesForStep(issues, 4)).toHaveLength(1);
		expect(countIssues(issues)).toEqual({ errors: 3, warnings: 1 });
	});
});
