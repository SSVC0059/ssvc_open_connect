/**
 * Вкладки фракций шага 3.
 *
 * Проверяются правила, которые нельзя увидеть в модели: эксклюзивность
 * поздних фракций на клапане 3, сохранение значений при смене режима и
 * блокировка «Далее» только ошибкой суммы процентов.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import { createDefaultProfile, type RectificationProfile } from '@ssvc/rectification';

import CalculatorStepFractions from '$lib/components/profiles/calculator/CalculatorStepFractions.svelte';
import FractionTabs from '$lib/components/profiles/calculator/FractionTabs.svelte';
import { asEditableProfile } from '$lib/components/profiles/calculator/calculatorDraft';
import { createCalculatorState } from '$lib/components/profiles/calculator/calculatorState.svelte.js';
import { FRACTION_LABELS, MODE_LABELS } from '$lib/components/profiles/calculator/calculatorLabels';

function renderTabs(profile: RectificationProfile = createDefaultProfile()) {
	// Черновик берём из `createCalculatorState`: его `$state`-proxy делает
	// вложенные поля реактивными, как в настоящем мастере.
	const state = createCalculatorState({ initialProfile: profile });
	const draft = asEditableProfile(state.draft);
	render(FractionTabs, {
		props: {
			draft,
			analytics: state.analytics,
			ssvcSettings: state.calculated.ssvcSettings,
			issues: state.issues
		}
	});
	return { draft, state };
}

function renderStep(profile: RectificationProfile) {
	const state = createCalculatorState({ initialProfile: profile });
	const draft = asEditableProfile(state.draft);
	render(CalculatorStepFractions, {
		props: {
			draft,
			analytics: state.analytics,
			ssvcSettings: state.calculated.ssvcSettings,
			issues: state.issues
		}
	});
	return { draft, state };
}

describe('FractionTabs', () => {
	it('включает подголовники ИЛИ хвосты и не теряет значения второй фракции', async () => {
		const user = userEvent.setup();
		const { draft } = renderTabs();

		// По умолчанию включены подголовники, хвосты выключены.
		await user.click(screen.getByTestId('fraction-tab-late_heads'));
		expect(screen.getByTestId('fraction-enabled-late_heads')).toBeChecked();

		const latePercent = draft.late_heads.percent;
		const lateFlow = draft.late_heads.targetFlowMlh;
		const tailsPercent = draft.tails.percent;
		const tailsFlow = draft.tails.targetFlowMlh;

		await user.click(screen.getByTestId('fraction-tab-tails'));
		expect(screen.getByTestId('fraction-enabled-tails')).not.toBeChecked();
		await user.click(screen.getByTestId('fraction-enabled-tails'));

		expect(draft.late_heads.enabled).toBe(false);
		expect(draft.tails.enabled).toBe(true);
		// Флаги переключились, значения обеих фракций сохранились.
		expect(draft.late_heads.percent).toBe(latePercent);
		expect(draft.late_heads.targetFlowMlh).toBe(lateFlow);
		expect(draft.tails.percent).toBe(tailsPercent);
		expect(draft.tails.targetFlowMlh).toBe(tailsFlow);

		await user.click(screen.getByTestId('fraction-tab-late_heads'));
		await user.click(screen.getByTestId('fraction-enabled-late_heads'));

		expect(draft.late_heads.enabled).toBe(true);
		expect(draft.tails.enabled).toBe(false);
		expect(draft.late_heads.percent).toBe(latePercent);
		expect(draft.tails.percent).toBe(tailsPercent);
	});

	it('«Авто/Вручную» не очищает значения неактивного поля', async () => {
		const user = userEvent.setup();
		const { draft } = renderTabs();

		// Головы открыты по умолчанию: по умолчанию «по циклам», скорость
		// сохраняется при возврате.
		await user.click(screen.getByRole('radio', { name: MODE_LABELS.heads.flow }));

		const headsFlow = screen.getByLabelText(/Желаемая скорость голов/) as HTMLInputElement;
		await user.clear(headsFlow);
		await user.type(headsFlow, '500');
		expect(draft.heads.targetFlowMlh).toBe(500);

		await user.click(screen.getByRole('radio', { name: MODE_LABELS.heads.cycles }));
		expect(draft.heads.targetFlowMlh).toBe(0);

		await user.click(screen.getByRole('radio', { name: MODE_LABELS.heads.flow }));
		expect(draft.heads.targetFlowMlh).toBe(500);

		// Тело: «Авто (R)» обнуляет скорость-сигнал, но целевой КПН и ручная
		// скорость не теряются.
		await user.click(screen.getByTestId('fraction-tab-hearts'));
		expect(draft.hearts.targetFlowMlh).toBe(2500);

		await user.click(screen.getByRole('radio', { name: MODE_LABELS.heartsSpeed.auto }));
		expect(draft.hearts.targetFlowMlh).toBe(0);
		expect(draft.hearts.targetRefluxRatio).toBe(3.5);

		await user.click(screen.getByRole('radio', { name: MODE_LABELS.heartsSpeed.manual }));
		expect(draft.hearts.targetFlowMlh).toBe(2500);
		expect(draft.hearts.targetRefluxRatio).toBe(3.5);
	});

	it('подголовники «Авто»: КПН по умолчанию, ручная скорость — из расчёта модели', async () => {
		const user = userEvent.setup();
		const { draft, state } = renderTabs();

		await user.click(screen.getByTestId('fraction-tab-late_heads'));
		// Новый профиль — «Авто»: скорость не задана, КПН 15.
		expect(draft.late_heads.targetFlowMlh).toBe(0);
		expect(draft.late_heads.targetRefluxRatio).toBe(15);
		// Авто-скорость приходит из модели (2.5 кВт, R=15 → 763 мл/ч).
		const autoFlow = state.analytics.flows.late_heads;
		expect(autoFlow).toBeGreaterThan(300);

		// Вручную — стартует с расчётной авто-скорости, а не с доли клапана.
		await user.click(screen.getByRole('radio', { name: MODE_LABELS.lateHeads.manual }));
		expect(draft.late_heads.targetFlowMlh).toBe(Math.round(autoFlow));

		// Обратно в «Авто»: скорость-сигнал обнулён, КПН сохранён.
		await user.click(screen.getByRole('radio', { name: MODE_LABELS.lateHeads.auto }));
		expect(draft.late_heads.targetFlowMlh).toBe(0);
		expect(draft.late_heads.targetRefluxRatio).toBe(15);
	});

	it('«Авто»: справочник ориентиров свёрнут и содержит 2″ и 3″', async () => {
		const user = userEvent.setup();
		renderTabs();

		await user.click(screen.getByTestId('fraction-tab-late_heads'));

		// Видимая часть — только формула: таблица не растягивает блок «Авто».
		expect(screen.getByText(FRACTION_LABELS.editor.lateHeads.autoHint)).toBeInTheDocument();

		const reference = screen.getByTestId('auto-reference') as HTMLDetailsElement;
		expect(reference.open).toBe(false);
		expect(reference).toHaveTextContent(FRACTION_LABELS.editor.lateHeads.autoReferenceTitle);

		// Раскрытие показывает оба диаметра — раньше 3″ не было вообще.
		const summary = reference.querySelector('summary') as HTMLElement;
		await user.click(summary);
		expect(reference.open).toBe(true);
		for (const row of FRACTION_LABELS.editor.lateHeads.autoReferenceRows) {
			expect(reference).toHaveTextContent(row.column);
			expect(reference).toHaveTextContent(row.flow);
		}
	});
});

describe('CalculatorStepFractions', () => {
	it('показывает сумму 118 % и ошибка модели блокирует «Далее»', () => {
		const profile = createDefaultProfile();
		// 3 % голов + 40 % подголовников + 75 % тела = 118 %.
		profile.late_heads.percent = 40;

		const { state } = renderStep(profile);
		expect(
			state.issues.some((issue) => issue.field === 'fractions' && issue.severity === 'error')
		).toBe(true);

		expect(screen.getByTestId('fractions-sum')).toHaveTextContent('118');
		expect(screen.getByTestId('fractions-sum-error')).toBeVisible();

		state.goTo(3);
		expect(state.canGoNext).toBe(false);
	});

	it('не дублирует сводку: в шапке шага только сумма долей', () => {
		renderStep(createDefaultProfile());

		const step = screen.getByTestId('fractions-step');
		expect(step).toHaveTextContent('Сумма включённых долей');
		expect(step).not.toHaveTextContent('Клапан 3');
		expect(step).not.toHaveTextContent('Лимиты клапанов');
		expect(step).not.toHaveTextContent('Суммарное время этапов');
	});

	it('warning не блокирует переход, ошибок у профиля нет', () => {
		const profile = createDefaultProfile();
		// «Авто 92+» без предекремента — предупреждение модели, не ошибка.
		profile.ssvcSettings.formula = 2;
		profile.ssvcSettings.predec = 0;

		const state = createCalculatorState({ initialProfile: profile });
		state.goTo(3);

		expect(state.warnings.length).toBeGreaterThan(0);
		expect(state.canGoNext).toBe(true);
	});
});
