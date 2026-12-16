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

	import FormSection from '$lib/components/ui/FormSection.svelte';
	import { SPEED_PERIOD } from '$lib/utils/apiLimits';
	import { formatPercent, formatRuFixed } from '$lib/utils/formatters';

	import NumberField from './NumberField.svelte';
	import type { EditableProfile } from './calculatorDraft';
	import {
		ACTION_LABELS,
		CALCULATOR_SECTION_LABELS,
		ISSUE_LABELS,
		fieldHint,
		fieldLabel,
		fieldUnit
	} from './calculatorLabels';

	type StageKey = 'heads' | 'late_heads' | 'hearts' | 'tails';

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
	}

	let { draft, issues, startDelay, ssvcSettings, feasible, onShowIssues }: Props = $props();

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

<div class="grid gap-3">
	<FormSection
		title={CALCULATOR_SECTION_LABELS.equipmentValves}
		contentClass="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]"
	>
		<NumberField
			label={fieldLabel('ssvcSettings.valve_bw[0]')}
			dataField="ssvcSettings.valve_bw[0]"
			unit={fieldUnit('ssvcSettings.valve_bw[0]')}
			hint={fieldHint('ssvcSettings.valve_bw[0]')}
			step={100}
			error={errorFor('ssvcSettings.valve_bw[0]')}
			bind:value={draft.ssvcSettings.valve_bw[0]}
		/>
		<NumberField
			label={fieldLabel('ssvcSettings.valve_bw[1]')}
			dataField="ssvcSettings.valve_bw[1]"
			unit={fieldUnit('ssvcSettings.valve_bw[1]')}
			hint={fieldHint('ssvcSettings.valve_bw[1]')}
			step={100}
			error={errorFor('ssvcSettings.valve_bw[1]')}
			bind:value={draft.ssvcSettings.valve_bw[1]}
		/>
		<NumberField
			label={fieldLabel('ssvcSettings.valve_bw[2]')}
			dataField="ssvcSettings.valve_bw[2]"
			unit={fieldUnit('ssvcSettings.valve_bw[2]')}
			hint={fieldHint('ssvcSettings.valve_bw[2]')}
			step={100}
			error={errorFor('ssvcSettings.valve_bw[2]')}
			bind:value={draft.ssvcSettings.valve_bw[2]}
		/>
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
		<NumberField
			label={fieldLabel('ssvcSettings.tank_mmhg')}
			dataField="ssvcSettings.tank_mmhg"
			unit={fieldUnit('ssvcSettings.tank_mmhg')}
			hint={fieldHint('ssvcSettings.tank_mmhg')}
			step={1}
			error={errorFor('ssvcSettings.tank_mmhg')}
			bind:value={draft.ssvcSettings.tank_mmhg}
		/>
		<NumberField
			label={fieldLabel('ssvcSettings.start_delay')}
			dataField="ssvcSettings.start_delay"
			unit={fieldUnit('ssvcSettings.start_delay')}
			hint={fieldHint('ssvcSettings.start_delay')}
			value={startDelay}
			readonly
		/>
	</FormSection>
</div>
