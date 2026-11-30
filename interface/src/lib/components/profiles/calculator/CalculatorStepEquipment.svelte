<script lang="ts">
	/**
	 * Шаг 2 «Оборудование»: клапаны, периоды ШИМ, давление и задержка старта.
	 *
	 * Задержка старта read-only: её выводит модель из стабилизации
	 * (`calculated.ssvcSettings.start_delay`), UI не пересчитывает. Виртуальные
	 * пропускные способности — устаревший путь для профилей без клапана 3,
	 * поэтому они спрятаны в «Дополнительно».
	 *
	 * Валидация — только из `analytics.issues`: ошибка показывается у поля,
	 * warning не делает поле невалидным.
	 */

	import type { CalcIssue } from '@ssvc/rectification';

	import FormSection from '$lib/components/ui/FormSection.svelte';

	import NumberField from './NumberField.svelte';
	import type { EditableProfile } from './calculatorDraft';
	import { CALCULATOR_SECTION_LABELS, fieldHint, fieldLabel, fieldUnit } from './calculatorLabels';

	interface Props {
		draft: EditableProfile;
		/** Проблемы модели, относящиеся к шагу 2. */
		issues: readonly CalcIssue[];
		/** Вычисленная моделью задержка старта, с. */
		startDelay: number;
	}

	let { draft, issues, startDelay }: Props = $props();

	/** Текст ошибки модели для поля (warning не делает поле невалидным). */
	function errorFor(path: string): string | undefined {
		return issues.find((issue) => issue.field === path && issue.severity === 'error')?.message;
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
		contentClass="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]"
	>
		<NumberField
			label={fieldLabel('ssvcSettings.heads[1]')}
			dataField="ssvcSettings.heads[1]"
			unit={fieldUnit('ssvcSettings.heads[1]')}
			hint={fieldHint('ssvcSettings.heads[1]')}
			step={1}
			error={errorFor('ssvcSettings.heads[1]')}
			bind:value={draft.ssvcSettings.heads[1]}
		/>
		<NumberField
			label={fieldLabel('ssvcSettings.late_heads[1]')}
			dataField="ssvcSettings.late_heads[1]"
			unit={fieldUnit('ssvcSettings.late_heads[1]')}
			hint={fieldHint('ssvcSettings.late_heads[1]')}
			step={1}
			error={errorFor('ssvcSettings.late_heads[1]')}
			bind:value={draft.ssvcSettings.late_heads[1]}
		/>
		<NumberField
			label={fieldLabel('ssvcSettings.hearts[1]')}
			dataField="ssvcSettings.hearts[1]"
			unit={fieldUnit('ssvcSettings.hearts[1]')}
			hint={fieldHint('ssvcSettings.hearts[1]')}
			step={1}
			error={errorFor('ssvcSettings.hearts[1]')}
			bind:value={draft.ssvcSettings.hearts[1]}
		/>
		<NumberField
			label={fieldLabel('ssvcSettings.tails[1]')}
			dataField="ssvcSettings.tails[1]"
			unit={fieldUnit('ssvcSettings.tails[1]')}
			hint={fieldHint('ssvcSettings.tails[1]')}
			step={1}
			error={errorFor('ssvcSettings.tails[1]')}
			bind:value={draft.ssvcSettings.tails[1]}
		/>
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
