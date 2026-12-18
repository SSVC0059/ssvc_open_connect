<script lang="ts">
	/**
	 * Шаг 1 «Сырьё»: объём, крепость, мощность и стабилизация.
	 *
	 * Валидации здесь нет: поля показывают текст ошибки из `analytics.issues`
	 * модели по своему пути. Подписи, единицы и подсказки — из
	 * `calculatorLabels`, поэтому docs и редактор не разъезжаются (Task 11).
	 *
	 * Read-only значения — только из `analytics`: UI не считает физику сам.
	 * Секции собраны из `FormSection`, поля — из `NumberField` (DaisyUI-контрол
	 * с подписью, единицей и состоянием ошибки).
	 */

	import type { CalcIssue, RectificationAnalytics } from '@ssvc/rectification';

	import { formatDuration, formatTemp, formatVolume } from '$lib/utils/formatters';
	import FormSection from '$lib/components/ui/FormSection.svelte';
	import MinuteSecondInput from '$lib/components/MinuteSecondInput.svelte';

	import NumberField from './NumberField.svelte';
	import type { EditableProfile } from './calculatorDraft';
	import {
		CALCULATOR_SECTION_LABELS,
		READOUT_NOTES,
		RESULT_LABELS,
		fieldHint,
		fieldLabel,
		fieldUnit
	} from './calculatorLabels';

	interface Props {
		/** Черновик профиля мастера: поля пишут прямо в него. */
		draft: EditableProfile;
		/** Результат модели для read-only значений шага. */
		analytics: RectificationAnalytics;
		/** Проблемы модели, относящиеся к шагу 1. */
		issues: readonly CalcIssue[];
	}

	let { draft, analytics, issues }: Props = $props();

	/** Текст ошибки модели для поля (warning не делает поле невалидным). */
	function errorFor(path: string): string | undefined {
		return issues.find((issue) => issue.field === path && issue.severity === 'error')?.message;
	}
</script>

<div class="grid gap-3">
	<FormSection
		title={CALCULATOR_SECTION_LABELS.sourceFields}
		contentClass="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]"
	>
		<NumberField
			label={fieldLabel('volumeL')}
			dataField="volumeL"
			unit={fieldUnit('volumeL')}
			hint={fieldHint('volumeL')}
			step={0.1}
			error={errorFor('volumeL')}
			bind:value={draft.volumeL}
		/>
		<NumberField
			label={fieldLabel('strengthVol')}
			dataField="strengthVol"
			unit={fieldUnit('strengthVol')}
			hint={fieldHint('strengthVol')}
			step={0.1}
			error={errorFor('strengthVol')}
			bind:value={draft.strengthVol}
		/>
		<NumberField
			label={fieldLabel('powerKw')}
			dataField="powerKw"
			unit={fieldUnit('powerKw')}
			hint={fieldHint('powerKw')}
			step={0.1}
			error={errorFor('powerKw')}
			bind:value={draft.powerKw}
		/>
		<div class="grid min-w-0 gap-1.5" data-field="stabilizationSec">
			<label class="text-sm leading-none font-medium" for="calc-stabilization-min">
				{fieldLabel('stabilizationMin')}
			</label>
			<div id="calc-stabilization">
				<MinuteSecondInput
					bind:value={draft.stabilizationSec}
					min={0}
					max={18000}
					buttonStep={60}
					minutesId="calc-stabilization-min"
				/>
			</div>
			{#if fieldHint('stabilizationMin')}
				<p class="text-base-content/60 text-xs leading-snug">
					{fieldHint('stabilizationMin')}
				</p>
			{/if}
			{#if errorFor('stabilizationSec') ?? errorFor('stabilizationMin')}
				<p class="text-error text-xs leading-snug font-medium" role="alert">
					{errorFor('stabilizationSec') ?? errorFor('stabilizationMin')}
				</p>
			{/if}
		</div>
	</FormSection>

	<FormSection
		title={CALCULATOR_SECTION_LABELS.sourceReadouts}
		contentClass="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(9rem,1fr))]"
	>
		<div class="flex min-w-0 flex-col gap-0.5">
			<span class="text-base-content/60 text-xs">{RESULT_LABELS.totalAS}</span>
			<strong class="text-base leading-tight font-semibold" data-testid="readout-total-as">
				{formatVolume(analytics.totalAS, { unit: 'ml' })}
			</strong>
			<span class="text-base-content/60 text-xs leading-snug">{READOUT_NOTES.totalAS}</span>
		</div>
		<div class="flex min-w-0 flex-col gap-0.5">
			<span class="text-base-content/60 text-xs">{RESULT_LABELS.boilingTemp}</span>
			<strong class="text-base leading-tight font-semibold" data-testid="readout-boiling-temp">
				{formatTemp(analytics.boilingTemp)}
			</strong>
			<span class="text-base-content/60 text-xs leading-snug">
				{READOUT_NOTES.boilingTemp}
			</span>
		</div>
		<div class="flex min-w-0 flex-col gap-0.5">
			<span class="text-base-content/60 text-xs">{RESULT_LABELS.heating}</span>
			<strong class="text-base leading-tight font-semibold" data-testid="readout-heating">
				{formatDuration(analytics.oneCycleTime)}
			</strong>
			<span class="text-base-content/60 text-xs leading-snug">{READOUT_NOTES.heating}</span>
		</div>
	</FormSection>
</div>
