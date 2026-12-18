<script lang="ts">
	/**
	 * Шаг 2 «Оборудование»: клапаны, периоды ШИМ, давление и задержка старта.
	 *
	 * В секции периодов вводится только период: открытие клапана модель
	 * рассчитывает из скорости отбора и пропускной способности
	 * (`open = flow / valve_bw × period`), поэтому под каждым полем показан
	 * результат и доля открытия. Без этого период выглядел как поле без
	 * последствий, а ошибка пары (`OPEN_EXCEEDS_LIMIT`) висела на шаге 3.
	 *
	 * Задержка старта read-only: её выводит модель из стабилизации
	 * (`calculated.ssvcSettings.start_delay`), UI не пересчитывает. Виртуальные
	 * пропускные способности — устаревший путь для профилей без клапана 3,
	 * поэтому они спрятаны в «Дополнительно».
	 *
	 * Валидация — только из `analytics.issues`: ошибка показывается у поля,
	 * warning не делает поле невалидным. Проблемы пары относятся к
	 * `ssvcSettings.<stage>[0]`, но исправляются здесь (период/клапан), поэтому
	 * показываются у поля периода.
	 */

	import type { CalcIssue, RectificationSsvcSettings } from '@ssvc/rectification';
	import type { SsvcSettings } from '$lib/types/ssvc';

	import FormSection from '$lib/components/ui/FormSection.svelte';
	import { SPEED_PERIOD } from '$lib/utils/apiLimits';
	import {
		formatFlow,
		formatMinutesSeconds,
		formatPercent,
		formatRuFixed,
		formatRuNumber
	} from '$lib/utils/formatters';

	import NumberField from './NumberField.svelte';
	import type { EditableProfile } from './calculatorDraft';
	import {
		currentStagePair,
		currentStartDelay,
		currentTankMmhg,
		currentValveBw,
		valuesDiffer,
		type EquipmentStage,
		type StagePair
	} from './currentSsvc';
	import {
		ACTION_LABELS,
		CALCULATOR_SECTION_LABELS,
		ISSUE_LABELS,
		fieldHint,
		fieldLabel,
		fieldUnit
	} from './calculatorLabels';

	type StageKey = EquipmentStage;

	/** Порядок полей секции периодов. */
	const PERIOD_STAGES = [
		'heads',
		'late_heads',
		'hearts',
		'tails'
	] as const satisfies readonly StageKey[];

	interface Props {
		draft: EditableProfile;
		/**
		 * Проблемы шага 2 **и** пары `[открытие, период]`: ошибки пары модель
		 * адресует полю `ssvcSettings.<stage>[0]` (шаг 3), но правится она
		 * периодом и клапаном здесь.
		 */
		issues: readonly CalcIssue[];
		/** Вычисленная моделью задержка старта, с. */
		startDelay: number;
		/** Вычисленные моделью пары `[открытие, период]`; при `feasible=false` — входные. */
		ssvcSettings: RectificationSsvcSettings;
		/** Пока план невыполним, вычисленные пары отброшены моделью. */
		feasible: boolean;
		/**
		 * Показать полные тексты проблем в окне.
		 *
		 * Сообщения пары `[открытие, период]` длинные (несколько строк), а
		 * колонка поля узкая: инлайн-текст обрезался. В поле остаётся короткая
		 * метка, полный разбор открывается модальным окном.
		 */
		onShowIssues?: (issues: readonly CalcIssue[], title: string) => void;
		/** Показать фактические настройки контроллера и сброс на них (режим чтения). */
		showCurrentSsvc?: boolean;
		/** Текущие настройки SSVC из `/rest/settings`; null — ещё не загружены. */
		currentSsvcSettings?: SsvcSettings | null;
		/** Идёт загрузка текущих настроек SSVC. */
		currentSsvcLoading?: boolean;
	}

	let {
		draft,
		issues,
		startDelay,
		ssvcSettings,
		feasible,
		onShowIssues,
		showCurrentSsvc = false,
		currentSsvcSettings = null,
		currentSsvcLoading = false
	}: Props = $props();

	/** Текущие значения SSVC по полям шага (null — значения нет или оно невалидно). */
	const currentValves = $derived(
		[0, 1, 2].map((index) => currentValveBw(currentSsvcSettings, index))
	);
	const currentPairs = $derived.by(
		(): Record<StageKey, StagePair | null> => ({
			heads: currentStagePair(currentSsvcSettings, 'heads'),
			late_heads: currentStagePair(currentSsvcSettings, 'late_heads'),
			hearts: currentStagePair(currentSsvcSettings, 'hearts'),
			tails: currentStagePair(currentSsvcSettings, 'tails')
		})
	);
	const currentTank = $derived(currentTankMmhg(currentSsvcSettings));
	const currentDelay = $derived(currentStartDelay(currentSsvcSettings));

	/** Какие поля профиля отличаются от текущих настроек SSVC. */
	const differences = $derived.by(() => {
		const valves = [0, 1, 2].map((index) =>
			valuesDiffer(draft.ssvcSettings.valve_bw[index], currentValves[index])
		);
		const periods: Record<StageKey, boolean> = {
			heads: valuesDiffer(draft.ssvcSettings.heads[1], currentPairs.heads?.[1]),
			late_heads: valuesDiffer(draft.ssvcSettings.late_heads[1], currentPairs.late_heads?.[1]),
			hearts: valuesDiffer(draft.ssvcSettings.hearts[1], currentPairs.hearts?.[1]),
			tails: valuesDiffer(draft.ssvcSettings.tails[1], currentPairs.tails?.[1])
		};
		// Открытие — не ввод, его считает модель, поэтому сбросить на текущее
		// значение нельзя. Но расхождение с SSVC важно видеть: иначе профиль
		// выглядел бы совпавшим, хотя на устройство уйдёт другое открытие.
		const openings: Record<StageKey, boolean> = {
			heads: openingDiffers('heads'),
			late_heads: openingDiffers('late_heads'),
			hearts: openingDiffers('hearts'),
			tails: openingDiffers('tails')
		};
		return {
			valves,
			periods,
			openings,
			tank: valuesDiffer(draft.ssvcSettings.tank_mmhg, currentTank),
			startDelay: valuesDiffer(startDelay, currentDelay)
		};
	});

	/** Отличаются ли вводимые поля шага от текущих настроек SSVC. */
	const fieldDifference = $derived(
		differences.valves.some(Boolean) ||
			PERIOD_STAGES.some((stage) => differences.periods[stage]) ||
			differences.tank ||
			differences.startDelay
	);

	const openingDifference = $derived(PERIOD_STAGES.some((stage) => differences.openings[stage]));

	/** Есть ли в настройках контроллера хотя бы одно пригодное значение шага. */
	const hasCurrentValues = $derived(
		currentValves.some((value) => value !== null) ||
			PERIOD_STAGES.some((stage) => currentPairs[stage] !== null) ||
			currentTank !== null ||
			currentDelay !== null
	);

	function openingDiffers(stage: StageKey): boolean {
		if (!feasible || !draft[stage].enabled) return false;
		const currentOpen = currentPairs[stage]?.[0];
		const calculated = ssvcSettings[stage];
		if (currentOpen === undefined || !Array.isArray(calculated)) return false;
		return valuesDiffer(calculated[0], currentOpen);
	}

	function resetValve(index: number): void {
		const value = currentValves[index];
		if (value !== null) {
			draft.ssvcSettings.valve_bw[index] = value;
		}
	}

	function resetPeriod(stage: StageKey): void {
		const pair = currentPairs[stage];
		if (pair !== null) {
			draft.ssvcSettings[stage][0] = pair[0];
			draft.ssvcSettings[stage][1] = pair[1];
		}
	}

	function resetTank(): void {
		if (currentTank !== null) {
			draft.ssvcSettings.tank_mmhg = currentTank;
		}
	}

	function resetStartDelay(): void {
		if (currentDelay !== null) {
			// Канонические секунды — в `stabilizationSec`, минуты синхронно для
			// старых потребителей и модели (fallback).
			draft.stabilizationSec = currentDelay;
			draft.stabilizationMin = currentDelay / 60;
		}
	}

	/** Сбросить все поля шага «Оборудование» на текущие настройки SSVC. */
	function resetAll(): void {
		for (let index = 0; index < 3; index += 1) {
			resetValve(index);
		}
		for (const stage of PERIOD_STAGES) {
			resetPeriod(stage);
		}
		resetTank();
		resetStartDelay();
	}

	function valveText(value: number): string {
		return `SSVC: ${formatFlow(value)}`;
	}

	function pairText(pair: StagePair): string {
		return `SSVC: ${formatRuNumber(pair[0])} / ${formatRuNumber(pair[1])} с`;
	}

	/** Текст ошибки модели для поля (warning не делает поле невалидным). */
	function errorFor(path: string): string | undefined {
		return issues.find((issue) => issue.field === path && issue.severity === 'error')?.message;
	}

	/** Все проблемы стадии — для окна с полным описанием. */
	function pairIssuesFor(stage: StageKey): CalcIssue[] {
		return issues.filter((issue) => issue.field?.startsWith(`ssvcSettings.${stage}[`));
	}

	/**
	 * Что модель посчитала из текущего периода.
	 *
	 * `feasible=false` означает, что вычисленные пары отброшены и в
	 * `ssvcSettings` лежат входные значения: показывать их как расчёт нельзя.
	 */
	function openingText(stage: StageKey, enabled: boolean): string {
		if (!enabled) {
			return CALCULATOR_SECTION_LABELS.periodStageOff;
		}
		if (!feasible) {
			return CALCULATOR_SECTION_LABELS.periodOpeningUnavailable;
		}
		const pair = ssvcSettings[stage];
		const open = Array.isArray(pair) ? pair[0] : NaN;
		const period = Array.isArray(pair) ? pair[1] : NaN;
		if (!Number.isFinite(open) || !Number.isFinite(period) || period <= 0) {
			return CALCULATOR_SECTION_LABELS.periodOpeningUnavailable;
		}
		return CALCULATOR_SECTION_LABELS.periodOpeningReadout(
			`${formatRuFixed(open, 1)}`,
			`${formatRuFixed(period, 0)}`,
			formatPercent((open / period) * 100, 0)
		);
	}
</script>

{#snippet currentSsvcLine(
	field: string,
	text: string,
	different: boolean,
	onReset: () => void,
	resetLabel: string,
	openingDiffNote?: string
)}
	<div
		class="flex min-w-0 items-center gap-1.5 text-[0.68rem] leading-none"
		data-testid={`ssvc-current-${field}`}
	>
		{#if openingDiffNote}
			<span
				class="text-warning shrink-0 font-semibold"
				role="img"
				aria-label={openingDiffNote}
				title={openingDiffNote}
				data-testid={`ssvc-opening-diff-${field}`}
			>
				≠
			</span>
		{/if}
		<span class="text-base-content/60 truncate" title={text}>{text}</span>
		{#if different}
			<button
				type="button"
				class="link link-primary shrink-0 text-[0.68rem]"
				onclick={onReset}
				title={resetLabel}
				aria-label={resetLabel}
			>
				сбросить
			</button>
		{/if}
	</div>
{/snippet}

<div class="grid gap-3">
	{#if showCurrentSsvc}
		<div
			class="text-base-content/60 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
			data-testid="ssvc-current-summary"
		>
			{#if currentSsvcLoading}
				<span>Загрузка текущих настроек SSVC…</span>
			{:else if !currentSsvcSettings || !hasCurrentValues}
				<span>Текущие настройки SSVC недоступны</span>
			{:else}
				<span>Текущие настройки SSVC</span>
				{#if fieldDifference}
					<span class="badge badge-warning badge-xs">отличия</span>
					<button
						type="button"
						class="link link-primary"
						title="Сбросить все поля шага на текущие настройки SSVC"
						onclick={resetAll}
					>
						сбросить все
					</button>
				{:else if openingDifference}
					<span
						class="badge badge-warning badge-xs"
						title="Расчётное открытие клапана отличается от текущего SSVC"
					>
						открытие ≠
					</span>
				{:else}
					<span class="badge badge-success badge-xs">совпадают</span>
				{/if}
			{/if}
		</div>
	{/if}

	<FormSection
		title={CALCULATOR_SECTION_LABELS.equipmentValves}
		contentClass="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]"
	>
		{#each [0, 1, 2] as index (index)}
			{@const path = `ssvcSettings.valve_bw[${index}]`}
			{@const current = currentValves[index]}
			<div class="flex min-w-0 flex-col gap-1">
				<NumberField
					label={fieldLabel(path)}
					dataField={path}
					unit={fieldUnit(path)}
					hint={fieldHint(path)}
					step={100}
					error={errorFor(path)}
					bind:value={draft.ssvcSettings.valve_bw[index]}
				/>
				{#if showCurrentSsvc && current !== null}
					{@render currentSsvcLine(
						`valve_bw-${index}`,
						valveText(current),
						differences.valves[index],
						() => resetValve(index),
						`Сбросить «${fieldLabel(path)}» на текущее значение SSVC`
					)}
				{/if}
			</div>
		{/each}
	</FormSection>

	<FormSection
		title={CALCULATOR_SECTION_LABELS.equipmentPeriods}
		description={CALCULATOR_SECTION_LABELS.equipmentPeriodsNote}
		contentClass="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]"
	>
		{#each PERIOD_STAGES as stage (stage)}
			{@const path = `ssvcSettings.${stage}[1]`}
			{@const enabled = draft[stage].enabled}
			{@const stageIssues = pairIssuesFor(stage)}
			{@const currentPair = currentPairs[stage]}
			<div class="flex min-w-0 flex-col gap-1" data-period-stage={stage}>
				<NumberField
					label={fieldLabel(path)}
					dataField={path}
					unit={fieldUnit(path)}
					step={SPEED_PERIOD.step}
					min={SPEED_PERIOD.min}
					max={SPEED_PERIOD.max}
					bind:value={draft.ssvcSettings[stage][1]}
				/>
				<p
					class="text-base-content/70 text-xs leading-snug"
					data-testid={`period-opening-${stage}`}
					class:opacity-60={!enabled}
				>
					{openingText(stage, enabled)}
				</p>
				{#if showCurrentSsvc && currentPair !== null}
					{@render currentSsvcLine(
						`period-${stage}`,
						pairText(currentPair),
						differences.periods[stage],
						() => resetPeriod(stage),
						`Сбросить «${fieldLabel(path)}» на текущее значение SSVC`,
						differences.openings[stage]
							? `Расчётное открытие отличается от текущего SSVC (${formatRuNumber(currentPair[0])} с)`
							: undefined
					)}
				{/if}
				{#if stageIssues.length > 0}
					<!-- Текст пары многострочный: в узкой колонке поля он обрезался,
					     поэтому инлайн — только короткая метка, полный разбор — в окне. -->
					<button
						type="button"
						class="self-start text-left text-xs font-medium underline decoration-dotted underline-offset-2 {stageIssues.some(
							(issue) => issue.severity === 'error'
						)
							? 'text-error'
							: 'text-warning'}"
						aria-haspopup="dialog"
						data-testid={`period-issues-${stage}`}
						onclick={() =>
							onShowIssues?.(
								stageIssues,
								`${CALCULATOR_SECTION_LABELS.periodIssueTitle}: ${fieldLabel(path)}`
							)}
					>
						{stageIssues.some((issue) => issue.severity === 'error')
							? ISSUE_LABELS.error
							: ISSUE_LABELS.warning}
						· {ACTION_LABELS.details}
					</button>
				{/if}
			</div>
		{/each}
	</FormSection>

	<FormSection
		title={CALCULATOR_SECTION_LABELS.equipmentPressure}
		contentClass="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]"
	>
		<div class="flex min-w-0 flex-col gap-1">
			<NumberField
				label={fieldLabel('ssvcSettings.tank_mmhg')}
				dataField="ssvcSettings.tank_mmhg"
				unit={fieldUnit('ssvcSettings.tank_mmhg')}
				hint={fieldHint('ssvcSettings.tank_mmhg')}
				step={1}
				error={errorFor('ssvcSettings.tank_mmhg')}
				bind:value={draft.ssvcSettings.tank_mmhg}
			/>
			{#if showCurrentSsvc && currentTank !== null}
				{@render currentSsvcLine(
					'tank_mmhg',
					`SSVC: ${formatRuNumber(currentTank)} мм рт. ст.`,
					differences.tank,
					resetTank,
					`Сбросить «${fieldLabel('ssvcSettings.tank_mmhg')}» на текущее значение SSVC`
				)}
			{/if}
		</div>
		<div class="flex min-w-0 flex-col gap-1">
			<div class="grid min-w-0 gap-1.5" data-field="ssvcSettings.start_delay">
				<span class="text-sm leading-none font-medium">
					{fieldLabel('ssvcSettings.start_delay')}
				</span>
				<output
					class="input bg-base-200 w-full cursor-not-allowed"
					aria-label={fieldLabel('ssvcSettings.start_delay')}
					data-testid="start-delay-value"
				>
					{formatMinutesSeconds(startDelay)}
				</output>
				{#if fieldHint('ssvcSettings.start_delay')}
					<p class="text-base-content/60 text-xs leading-snug">
						{fieldHint('ssvcSettings.start_delay')}
					</p>
				{/if}
			</div>
			{#if showCurrentSsvc && currentDelay !== null}
				{@render currentSsvcLine(
					'start_delay',
					`SSVC: ${formatMinutesSeconds(currentDelay)}`,
					differences.startDelay,
					resetStartDelay,
					`Сбросить «${fieldLabel('ssvcSettings.start_delay')}» на текущее значение SSVC`
				)}
			{/if}
		</div>
	</FormSection>
</div>
