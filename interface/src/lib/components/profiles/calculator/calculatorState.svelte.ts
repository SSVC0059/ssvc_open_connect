/**
 * Состояние мастера калькулятора: черновик профиля, результат модели, шаг,
 * проблемы по шагам и действия навигации.
 *
 * Вся валидация — из модели: `calculateProcess(draft).analytics.issues`.
 * Здесь нет собственных проверок полей; раскладка проблем по шагам и правила
 * блокировки перехода живут в `calculatorSchema.ts`.
 *
 * Runes (`$state`/`$derived`) не требуют DOM, поэтому состояние тестируется
 * обычным юнит-тестом (Task 10).
 */

import {
	DistillationCycleModel,
	createDefaultProfile,
	type CalcIssue,
	type RectificationAnalytics,
	type RectificationProfile
} from '@ssvc/rectification';

import { withEditableDefaults } from './calculatorDraft';
import { CALCULATOR_STEP_COUNT, type CalculatorStepId } from './calculatorLabels';
import {
	canAdvanceFrom,
	canSave,
	firstBlockingIssue,
	groupIssuesByStep,
	stepForIssue
} from './calculatorSchema';

export interface CalculatorStateOptions {
	/** Исходный профиль; копируется, чтобы вызывающий код не мутировал. */
	initialProfile?: RectificationProfile;
	/** Модель расчёта; подменяется только в тестах. */
	model?: DistillationCycleModel;
}

const defaultModel = new DistillationCycleModel();

/** Глубокая копия профиля без прокси Svelte. */
function cloneProfile<T>(profile: T): T {
	return JSON.parse(JSON.stringify(profile)) as T;
}

/**
 * Создаёт состояние мастера.
 *
 * Возвращаемый объект намеренно состоит из геттеров: чтение в шаблоне
 * подписывается на runes, а запись идёт только через действия (`next`, `back`,
 * `reset`, `goTo`) и мутацию `draft` — так значения не теряются при переходах.
 */
export function createCalculatorState(options: CalculatorStateOptions = {}) {
	// `withEditableDefaults` — до первого рендера: без него шаг «Оборудование»
	// падает на `bind:value` необязательных виртуальных полей.
	const initialProfile = withEditableDefaults(
		cloneProfile(options.initialProfile ?? createDefaultProfile())
	);
	const model = options.model ?? defaultModel;

	let draft = $state<RectificationProfile>(cloneProfile(initialProfile));
	let step = $state<CalculatorStepId>(1);

	const calculated = $derived(model.calculateProcess(draft));
	const analytics = $derived(calculated.analytics);
	const issues = $derived(analytics.issues);
	const issuesByStep = $derived(groupIssuesByStep(issues));

	const currentIssues = $derived(issuesByStep[step]);
	const currentErrors = $derived(currentIssues.filter((issue) => issue.severity === 'error'));
	const currentWarnings = $derived(currentIssues.filter((issue) => issue.severity === 'warning'));
	const errors = $derived(issues.filter((issue) => issue.severity === 'error'));
	const warnings = $derived(issues.filter((issue) => issue.severity === 'warning'));
	const nextBlockingIssue = $derived(firstBlockingIssue(issues, step));
	/** Ошибки текущего и предыдущих шагов — ровно то, что блокирует «Далее». */
	const blockingIssues = $derived(
		issues.filter((issue) => issue.severity === 'error' && stepForIssue(issue) <= step)
	);

	const canGoNext = $derived(step < CALCULATOR_STEP_COUNT && canAdvanceFrom(issues, step));
	const canGoBack = $derived(step > 1);
	const canSaveProfile = $derived(canSave(issues));

	/** Переход на следующий шаг. `false`, если шаг блокируют ошибки. */
	function next(): boolean {
		if (!canGoNext) {
			return false;
		}
		step = (step + 1) as CalculatorStepId;
		return true;
	}

	/** Возврат на предыдущий шаг. Значения черновика сохраняются. */
	function back(): boolean {
		if (!canGoBack) {
			return false;
		}
		step = (step - 1) as CalculatorStepId;
		return true;
	}

	/**
	 * Прямой переход по навигации шагов.
	 *
	 * Разрешён на любой шаг: шаг «Проверка» должен быть доступен, даже если
	 * модель нашла ошибки, иначе их негде показать. Блокирует только «Далее»
	 * (`next`), то есть commit-сценарий.
	 */
	function goTo(target: number): boolean {
		if (!Number.isInteger(target) || target < 1 || target > CALCULATOR_STEP_COUNT) {
			return false;
		}
		step = target as CalculatorStepId;
		return true;
	}

	/** Сброс к исходному профилю (или `createDefaultProfile()`). */
	function reset(): void {
		draft = cloneProfile(initialProfile);
		step = 1;
	}

	/** Замена черновика (например, после загрузки профиля в редакторе). */
	function replaceDraft(profile: RectificationProfile): void {
		// Копия до нормализации: вызывающий код не должен получить мутацию.
		draft = withEditableDefaults(cloneProfile(profile));
		step = 1;
	}

	return {
		get draft(): RectificationProfile {
			return draft;
		},
		get step(): CalculatorStepId {
			return step;
		},
		get calculated() {
			return calculated;
		},
		get analytics(): RectificationAnalytics {
			return analytics;
		},
		get issues(): CalcIssue[] {
			return issues;
		},
		get issuesByStep(): Record<CalculatorStepId, CalcIssue[]> {
			return issuesByStep;
		},
		get currentIssues(): CalcIssue[] {
			return currentIssues;
		},
		get currentErrors(): CalcIssue[] {
			return currentErrors;
		},
		get currentWarnings(): CalcIssue[] {
			return currentWarnings;
		},
		get errors(): CalcIssue[] {
			return errors;
		},
		get warnings(): CalcIssue[] {
			return warnings;
		},
		get nextBlockingIssue(): CalcIssue | null {
			return nextBlockingIssue;
		},
		get blockingIssues(): CalcIssue[] {
			return blockingIssues;
		},
		get canGoNext(): boolean {
			return canGoNext;
		},
		get canGoBack(): boolean {
			return canGoBack;
		},
		get canSaveProfile(): boolean {
			return canSaveProfile;
		},
		get feasible(): boolean {
			return analytics.feasible;
		},
		next,
		back,
		goTo,
		reset,
		replaceDraft
	};
}

export type CalculatorState = ReturnType<typeof createCalculatorState>;
