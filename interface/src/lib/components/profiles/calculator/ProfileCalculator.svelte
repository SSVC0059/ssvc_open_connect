<script lang="ts">
	/**
	 * Мастер калькулятора профиля: 4 шага, навигация и постоянная сводка.
	 *
	 * Task 11 реализует шаги 1–2 (сырьё и оборудование), Task 12 — шаг 3
	 * (фракции), Task 13 — шаг 4 (таймлайн и итоги). Валидация и подписи —
	 * из модели и `calculatorLabels`, здесь только раскладка и навигация.
	 *
	 * `onDraftChange` отдаёт черновик наружу: `ProfileEditor` сохраняет профиль
	 * из того же состояния, поэтому значения мастера не теряются при сохранении.
	 */

	import type { RectificationProfile, CalcIssue } from '@ssvc/rectification';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { tick } from 'svelte';

	import CalculatorProgress from './CalculatorProgress.svelte';
	import CalculatorStepEquipment from './CalculatorStepEquipment.svelte';
	import CalculatorStepFractions from './CalculatorStepFractions.svelte';
	import CalculatorStepReview from './CalculatorStepReview.svelte';
	import CalculatorStepSource from './CalculatorStepSource.svelte';
	import CalculatorSummary from './CalculatorSummary.svelte';
	import IssueDialog from './IssueDialog.svelte';
	import { asEditableProfile } from './calculatorDraft';
	import { focusCalculatorField } from './calculatorFocus';
	import { issueNavigationTarget } from './calculatorSchema';
	import { createCalculatorState } from './calculatorState.svelte.js';
	import {
		ACTION_LABELS,
		CALCULATOR_SECTION_LABELS,
		CALCULATOR_STEPS,
		CALCULATOR_STEP_COUNT,
		NAV_HINTS
	} from './calculatorLabels';

	interface Props {
		/** Профиль для редактирования; без него — `createDefaultProfile()`. */
		initialProfile?: RectificationProfile;
		/** Черновик после любого изменения: редактор сохраняет его же. */
		onDraftChange?: (draft: RectificationProfile) => void;
		/** Сохранение из нижней панели и с шага «Проверка». */
		onSave?: (draft: RectificationProfile) => void;
		/** Отмена редактирования: кнопка живёт в общей нижней панели. */
		onCancel?: () => void;
		/** Режим «Только чтение»: показывать текущие настройки SSVC на шаге «Оборудование». */
		showCurrentSsvc?: boolean;
		/** Текущие настройки SSVC из `/rest/settings`. */
		currentSsvcSettings?: SsvcSettings | null;
		/** Идёт загрузка текущих настроек SSVC. */
		currentSsvcLoading?: boolean;
	}

	let {
		initialProfile,
		onDraftChange,
		onSave,
		onCancel,
		showCurrentSsvc = false,
		currentSsvcSettings = null,
		currentSsvcLoading = false
	}: Props = $props();

	const calculator = createCalculatorState({ initialProfile });

	/** Черновик в типах, пригодных для двусторонних полей формы. */
	const draft = $derived(asEditableProfile(calculator.draft));
	/** Задержку старта выводит модель, UI её только показывает. */
	const startDelay = $derived(calculator.calculated.ssvcSettings.start_delay ?? 0);

	const currentMeta = $derived(CALCULATOR_STEPS[calculator.step - 1]);
	const navHint = $derived(
		calculator.step === CALCULATOR_STEP_COUNT
			? NAV_HINTS.lastStep
			: calculator.canGoNext
				? ''
				: NAV_HINTS.blocked(calculator.blockingIssues.length)
	);

	// Отдаём снимок черновика без proxy: родитель не должен мутировать
	// состояние мастера из своего `$derived`.
	$effect(() => {
		const snapshot = $state.snapshot(draft) as unknown as RectificationProfile;
		onDraftChange?.(snapshot);
	});

	let headingElement = $state<HTMLHeadingElement>();
	let hasMounted = false;

	// §5.5: при смене шага фокус переходит на заголовок. Первый рендер не
	// перехватывает фокус, иначе встроенный калькулятор «украдёт» его у диалога.
	$effect(() => {
		const current = calculator.step;
		if (!hasMounted) {
			hasMounted = true;
			return;
		}
		void tick().then(() => {
			if (calculator.step === current) {
				headingElement?.focus();
			}
		});
	});

	/**
	 * Сохранение с шага «Проверка».
	 *
	 * Отдаём снимок черновика: редактор сам пересчитает `ssvcSettings` моделью
	 * и соберёт payload, поэтому мастер не дублирует физику и не зависит от
	 * того, успел ли `onDraftChange` обновить состояние родителя.
	 */
	function handleSaveRequest(): void {
		const snapshot = $state.snapshot(calculator.draft) as unknown as RectificationProfile;
		onSave?.(snapshot);
	}

	/**
	 * Переход к проблеме из сводки: смена шага, затем фокус в поле.
	 *
	 * Проблемы пары ведут на шаг «Оборудование» к полю периода
	 * (`issueNavigationTarget`), остальные — как в списке на шаге «Проверка».
	 */
	async function navigateToIssue(issue: CalcIssue): Promise<void> {
		const target = issueNavigationTarget(issue);
		if (!calculator.goTo(target.step) || !target.field) {
			return;
		}
		await tick();
		focusCalculatorField(target.field);
	}

	/**
	 * Окно с полным описанием проблем из сводки.
	 *
	 * Сводка — узкая колонка: сообщения модели в ней обрезаются, поэтому
	 * полный текст показывается модальным окном, а не панелью внутри сводки.
	 */
	let issuesDialog = $state<{ title: string; issues: readonly CalcIssue[] } | null>(null);

	/** «Перейти» из окна: закрыть окно и увести к полю. */
	function navigateFromDialog(issue: CalcIssue): void {
		issuesDialog = null;
		void navigateToIssue(issue);
	}
</script>

<section class="profile-calculator" aria-label={CALCULATOR_SECTION_LABELS.title}>
	<div class="calculator-layout">
		<CalculatorProgress step={calculator.step} onSelect={(target) => calculator.goTo(target)} />

		<section class="step-panel" aria-labelledby="calculator-step-title">
			<header class="flex flex-col gap-0.5">
				<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
					<h2
						id="calculator-step-title"
						class="text-lg leading-tight font-semibold"
						tabindex="-1"
						data-testid="step-heading"
						bind:this={headingElement}
					>
						{currentMeta.title}
					</h2>
					<span class="text-base-content/50 text-xs" data-testid="step-indicator">
						{NAV_HINTS.stepIndicator(calculator.step, CALCULATOR_STEP_COUNT)}
					</span>
				</div>
				<p class="text-base-content/60 text-xs leading-snug">{currentMeta.description}</p>
			</header>

			<div class="step-content">
				{#if calculator.step === 1}
					<CalculatorStepSource
						{draft}
						analytics={calculator.analytics}
						issues={calculator.currentIssues}
					/>
				{:else if calculator.step === 2}
					<CalculatorStepEquipment
						{draft}
						issues={calculator.issues}
						ssvcSettings={calculator.calculated.ssvcSettings}
						feasible={calculator.feasible}
						{startDelay}
						{showCurrentSsvc}
						{currentSsvcSettings}
						{currentSsvcLoading}
						onShowIssues={(issues, title) => (issuesDialog = { issues, title })}
					/>
				{:else if calculator.step === 3}
					<CalculatorStepFractions
						{draft}
						analytics={calculator.analytics}
						issues={calculator.currentIssues}
						ssvcSettings={calculator.calculated.ssvcSettings}
					/>
				{:else}
					<CalculatorStepReview {calculator} onSave={handleSaveRequest} />
				{/if}
			</div>
		</section>

		<div class="summary-slot">
			<CalculatorSummary
				analytics={calculator.analytics}
				onShowIssues={(issues, title) => (issuesDialog = { issues, title })}
			/>
		</div>
	</div>

	{#if issuesDialog}
		<IssueDialog
			title={issuesDialog.title}
			issues={issuesDialog.issues}
			onClose={() => (issuesDialog = null)}
			onNavigate={navigateFromDialog}
		/>
	{/if}

	<footer class="border-base-content/10 flex flex-wrap items-center gap-2 border-t pt-3 pb-1">
		<button
			type="button"
			class="btn btn-sm"
			disabled={!calculator.canGoBack}
			onclick={() => calculator.back()}
		>
			{ACTION_LABELS.back}
		</button>
		<button type="button" class="btn btn-ghost btn-sm" onclick={() => calculator.reset()}>
			{ACTION_LABELS.reset}
		</button>

		<p
			class="min-w-0 flex-1 truncate text-sm leading-snug {calculator.step === CALCULATOR_STEP_COUNT
				? 'text-base-content/60'
				: calculator.canGoNext
					? 'text-base-content/60'
					: 'text-error'}"
			role="status"
		>
			{navHint}
		</p>

		<button
			type="button"
			class="btn btn-ghost btn-sm"
			data-testid="calculator-cancel"
			onclick={() => onCancel?.()}
		>
			{ACTION_LABELS.cancel}
		</button>

		{#if calculator.step < CALCULATOR_STEP_COUNT}
			<button
				type="button"
				class="btn btn-success btn-sm"
				disabled={!calculator.canSaveProfile}
				data-testid="calculator-save"
				onclick={handleSaveRequest}
			>
				{ACTION_LABELS.saveShort}
			</button>
			<button
				type="button"
				class="btn btn-primary btn-sm"
				disabled={!calculator.canGoNext}
				title={navHint || undefined}
				onclick={() => calculator.next()}
			>
				{ACTION_LABELS.next}
			</button>
		{/if}
	</footer>
</section>

<style>
	.profile-calculator {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		/**
		 * Раскладка зависит от ширины панели редактора, а не окна: в карточке
		 * профиля (≈850 px при окне 1280) три колонки оставляли шагу ~280 px,
		 * и поля/таймлайн сжимались в столбик. Контейнерные запросы ниже
		 * убирают сводку под панель, когда места мало.
		 */
		container-type: inline-size;
	}

	.calculator-layout {
		display: grid;
		grid-template-columns: 200px minmax(0, 1fr) 240px;
		gap: 0.75rem;
		align-items: start;
	}

	/* Панель шага — без своей карточки: секции шага сами собраны в карточки. */
	.step-panel {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
	}

	.step-content {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
		/* Вложенный контейнер: таблица фракций и карточки проверки меряют
		   ширину колонки шага, а не всего мастера. */
		container-type: inline-size;
	}

	.summary-slot {
		min-width: 0;
	}

	@media (max-width: 1100px) {
		.calculator-layout {
			grid-template-columns: 200px minmax(0, 1fr);
		}

		.summary-slot {
			grid-column: 1 / -1;
		}
	}

	@media (max-width: 768px) {
		.calculator-layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	/* То же по ширине панели: карточка редактора уже, чем окно. */
	@container (max-width: 1100px) {
		.calculator-layout {
			grid-template-columns: 200px minmax(0, 1fr);
		}

		.summary-slot {
			grid-column: 1 / -1;
		}
	}

	@container (max-width: 700px) {
		.calculator-layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
