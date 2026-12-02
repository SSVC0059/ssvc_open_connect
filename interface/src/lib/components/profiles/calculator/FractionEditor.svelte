<script lang="ts">
	/**
	 * Инлайн-редактор фракции (шаг 3).
	 *
	 * Показывает только поля выбранной стадии; режимы выведены из значений
	 * профиля так же, как их понимает модель (`targetFlowMlh = 0` — циклы/авто,
	 * `hearts_finish_temp > 0` — завершение по Т). Переключение режима меняет
	 * только поле-сигнал, а прежнее значение запоминается в `remembered` и
	 * возвращается при обратном переключении — очистки «молча» нет.
	 *
	 * Валидация — только из `analytics.issues`; исключение — предупреждение о
	 * недостаточном гистерезисе, которого модель пока не отдаёт: оно считается
	 * общим правилом `rectificationRules`.
	 */

	import {
		FIRST_PREDEC_TD2_DEFAULT,
		FORMULA_START_TEMP_DEFAULT,
		HEARTS_TARGET_REFLUX_DEFAULT,
		LATE_HEADS_TARGET_REFLUX_DEFAULT,
		TAILS_STRENGTH_DEFAULT,
		type CalcIssue,
		type RectificationAnalytics,
		type RectificationSsvcSettings
	} from '@ssvc/rectification';

	import {
		minHysteresisFor,
		predecLabel,
		predecState,
		predecWillWork
	} from '$lib/actions/rectificationRules';
	import { formatDuration, formatFlow, formatVolume } from '$lib/utils/formatters';

	import NumberField from './NumberField.svelte';
	import SegmentedChoice from './SegmentedChoice.svelte';
	import type { EditableProfile } from './calculatorDraft';
	import {
		FORMULA_OPTIONS,
		FRACTION_LABELS,
		MODE_LABELS,
		PREDEC_OPTIONS,
		STAGE_LABELS,
		fieldHint,
		fieldLabel,
		fieldUnit
	} from './calculatorLabels';

	type StageKey = 'heads' | 'late_heads' | 'hearts' | 'tails';

	interface Props {
		stage: StageKey;
		draft: EditableProfile;
		analytics: RectificationAnalytics;
		/** Вычисленные моделью пары `[открытие, период]` для read-only колонок. */
		ssvcSettings: RectificationSsvcSettings;
		issues: readonly CalcIssue[];
		/**
		 * Запомненные значения скрытых полей. Живёт в `FractionTabs`, чтобы
		 * значение не терялось при переключении вкладок.
		 */
		remembered: Record<string, number>;
		onClose?: () => void;
		/** Редактор внутри вкладок: без собственного заголовка и кнопки «Свернуть». */
		embedded?: boolean;
	}

	let {
		stage,
		draft,
		analytics,
		ssvcSettings,
		issues,
		remembered,
		onClose,
		embedded = false
	}: Props = $props();

	// Модель выводит режимы из значений; в UI это производные, а не поля профиля.
	const headsMode = $derived(draft.heads.targetFlowMlh > 0 ? 'flow' : 'cycles');
	const lateMode = $derived(draft.late_heads.targetFlowMlh > 0 ? 'manual' : 'auto');
	const tailsMode = $derived(draft.tails.targetFlowMlh > 0 ? 'manual' : 'auto');
	const heartsFinish = $derived(draft.ssvcSettings.hearts_finish_temp > 0 ? 'temp' : 'percent');
	const heartsSpeed = $derived(draft.hearts.targetFlowMlh > 0 ? 'manual' : 'auto');
	const formula = $derived(draft.ssvcSettings.formula);
	const extendedHeads = $derived(draft.ssvcSettings.extended_heads === 1);
	const valve3 = $derived(
		draft.late_heads.enabled ? 'late_heads' : draft.tails.enabled ? 'tails' : ''
	);

	const headsModeOptions = [
		{ value: 'cycles', label: MODE_LABELS.heads.cycles },
		{ value: 'flow', label: MODE_LABELS.heads.flow }
	];
	const lateModeOptions = [
		{ value: 'manual', label: MODE_LABELS.lateHeads.manual },
		{ value: 'auto', label: MODE_LABELS.lateHeads.auto }
	];
	const tailsModeOptions = [
		{ value: 'manual', label: MODE_LABELS.tailsSpeed.manual },
		{ value: 'auto', label: MODE_LABELS.tailsSpeed.auto }
	];
	const heartsFinishOptions = [
		{ value: 'temp', label: MODE_LABELS.heartsFinish.temp },
		{ value: 'percent', label: MODE_LABELS.heartsFinish.percent }
	];
	const heartsSpeedOptions = [
		{ value: 'auto', label: MODE_LABELS.heartsSpeed.auto },
		{ value: 'manual', label: MODE_LABELS.heartsSpeed.manual }
	];
	const valve3Options = [
		{ value: 'late_heads', label: MODE_LABELS.valve3.late_heads },
		{ value: 'tails', label: MODE_LABELS.valve3.tails }
	];
	const formulaOptions = FORMULA_OPTIONS.map((option) => ({
		value: option.value,
		label: option.label,
		title: option.hint
	}));
	const predecOptions = PREDEC_OPTIONS.map((option) => ({
		value: option.value,
		label: option.label
	}));

	/** Модель трактует пустое/нулевое `targetCycles` как 2 (`targetCycles || 2`). */
	const HEADS_CYCLES_FALLBACK = 2;
	/** Стартовое значение при переходе тела на завершение по Т; поле редактируемое. */
	const HEARTS_FINISH_TEMP_START = 92;

	// Необязательные в контракте поля: показываем дефолт модели, но не пишем его в
	// профиль до первого изменения. Сеттеры дают живое обновление через `bind:value`.
	const headsCycles = {
		get value(): number {
			return draft.heads.targetCycles ?? HEADS_CYCLES_FALLBACK;
		},
		set value(next: number) {
			draft.heads.targetCycles = next;
		}
	};
	const heartsTargetR = {
		get value(): number {
			return draft.hearts.targetRefluxRatio ?? HEARTS_TARGET_REFLUX_DEFAULT;
		},
		set value(next: number) {
			draft.hearts.targetRefluxRatio = next;
		}
	};
	const lateHeadsTargetR = {
		get value(): number {
			return draft.late_heads.targetRefluxRatio ?? LATE_HEADS_TARGET_REFLUX_DEFAULT;
		},
		set value(next: number) {
			draft.late_heads.targetRefluxRatio = next;
		}
	};
	const tailsStrength = {
		get value(): number {
			return draft.tails.strengthPct ?? TAILS_STRENGTH_DEFAULT;
		},
		set value(next: number) {
			draft.tails.strengthPct = next;
		}
	};
	const tailsTemp = {
		get value(): number {
			return draft.ssvcSettings.tails_temp ?? 0;
		},
		set value(next: number) {
			draft.ssvcSettings.tails_temp = next;
		}
	};
	const firstPredec = {
		get value(): number {
			return draft.planning?.firstPredecTd2 ?? FIRST_PREDEC_TD2_DEFAULT;
		},
		set value(next: number) {
			(draft.planning ??= {}).firstPredecTd2 = next;
		}
	};

	const predecWarning = $derived(
		predecState(draft.ssvcSettings.predec, draft.ssvcSettings.hyst) === 'hysteresis-too-small'
	);
	const predecWorks = $derived(predecWillWork(draft.ssvcSettings.predec, draft.ssvcSettings.hyst));
	const autoFormulaWarning = $derived(formula === 2 && !predecWorks);

	/** Минимальный гистерезис для выбранного предекремента; `null` — он выключен. */
	const predecMinHyst = $derived(minHysteresisFor(draft.ssvcSettings.predec));

	/** 0.12 → «0,12»: подписи кнопок быстрого исправления в русской записи. */
	function formatHyst(value: number): string {
		return value.toFixed(2).replace('.', ',');
	}

	/** Быстрое исправление: поднять гистерезис до минимального рабочего. */
	function fixHysteresis(): void {
		const min = predecMinHyst;
		if (min !== null && !(draft.ssvcSettings.hyst >= min)) {
			draft.ssvcSettings.hyst = min;
		}
	}

	/**
	 * Быстрое исправление «Авто 92+» без предекремента: включаем 0,07 °C и
	 * сразу поднимаем гистерезис, иначе предекремент всё равно не сработает.
	 */
	function fixAuto92Predec(): void {
		draft.ssvcSettings.predec = 7;
		const min = minHysteresisFor(7);
		if (min !== null && !(draft.ssvcSettings.hyst >= min)) {
			draft.ssvcSettings.hyst = min;
		}
	}

	const fractionVolumeKey = {
		heads: 'headsMl',
		late_heads: 'lateHeadsMl',
		hearts: 'heartsMl',
		tails: 'tailsMl'
	} as const;

	const readout = $derived.by(() => {
		const volume = analytics.fractions[fractionVolumeKey[stage]];
		const flow = analytics.flows[stage];
		const seconds =
			stage === 'heads'
				? Math.max(0, analytics.timers.heads - analytics.stabilizationSec)
				: analytics.timers[stage];
		const opening = ssvcSettings[stage][0];
		const kpn = analytics.kpn[stage];
		return { volume, flow, seconds, opening, kpn };
	});

	function errorFor(path: string): string | undefined {
		return issues.find((issue) => issue.field === path && issue.severity === 'error')?.message;
	}

	function warningFor(path: string): string | undefined {
		return issues.find((issue) => issue.field === path && issue.severity === 'warning')?.message;
	}

	function formatSecondsValue(value: number): string {
		if (!Number.isFinite(value)) {
			return '—';
		}
		return `${value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ${
			FRACTION_LABELS.editor.readouts.openUnit
		}`;
	}

	function formatRatio(value: number): string {
		if (!Number.isFinite(value)) {
			return '—';
		}
		return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
	}

	/** «По циклам» ↔ «По скорости»: скорость запоминается, чтобы вернуться к ней. */
	function setHeadsMode(next: string | number): void {
		if (next === 'cycles') {
			if (draft.heads.targetFlowMlh > 0) {
				remembered.headsFlow = draft.heads.targetFlowMlh;
			}
			draft.heads.targetFlowMlh = 0;
			return;
		}
		if (!(draft.heads.targetFlowMlh > 0)) {
			draft.heads.targetFlowMlh =
				remembered.headsFlow ?? Math.max(1, Math.round(analytics.flows.heads));
		}
	}

	/** «Вручную» ↔ «Авто» для подголовников: 0 — авто (мощность ÷ (R + 1)). */
	function setLateMode(next: string | number): void {
		if (next === 'auto') {
			if (draft.late_heads.targetFlowMlh > 0) {
				remembered.lateFlow = draft.late_heads.targetFlowMlh;
			}
			draft.late_heads.targetFlowMlh = 0;
			if (!(draft.late_heads.targetRefluxRatio && draft.late_heads.targetRefluxRatio > 0)) {
				draft.late_heads.targetRefluxRatio = LATE_HEADS_TARGET_REFLUX_DEFAULT;
			}
			return;
		}
		if (!(draft.late_heads.targetFlowMlh > 0)) {
			// Стартовое значение — расчётная авто-скорость модели, а не
			// произвольная доля клапана: при смене мощности план не «врал».
			draft.late_heads.targetFlowMlh =
				remembered.lateFlow ?? Math.max(1, Math.round(analytics.flows.late_heads));
		}
	}

	/** «Вручную» ↔ «Авто» для хвостов: 0 — авто (весь клапан 3). */
	function setTailsMode(next: string | number): void {
		if (next === 'auto') {
			if (draft.tails.targetFlowMlh > 0) {
				remembered.tailsFlow = draft.tails.targetFlowMlh;
			}
			draft.tails.targetFlowMlh = 0;
			return;
		}
		if (!(draft.tails.targetFlowMlh > 0)) {
			draft.tails.targetFlowMlh =
				remembered.tailsFlow ?? Math.max(1, Math.round(draft.ssvcSettings.valve_bw[2]));
		}
	}

	/**
	 * «По Т» ↔ «По %»: температура запоминается, процент всё время остаётся в
	 * профиле, поэтому смена критерия не очищает ни одно из значений.
	 */
	function setHeartsFinish(next: string | number): void {
		if (next === 'temp') {
			if (!(draft.ssvcSettings.hearts_finish_temp > 0)) {
				draft.ssvcSettings.hearts_finish_temp =
					remembered.heartsFinishTemp ?? HEARTS_FINISH_TEMP_START;
			}
			return;
		}
		if (draft.ssvcSettings.hearts_finish_temp > 0) {
			remembered.heartsFinishTemp = draft.ssvcSettings.hearts_finish_temp;
		}
		draft.ssvcSettings.hearts_finish_temp = 0;
	}

	/** «Авто (R)» ↔ «Вручную»: ручная скорость запоминается, R не чистится. */
	function setHeartsSpeed(next: string | number): void {
		if (next === 'auto') {
			if (draft.hearts.targetFlowMlh > 0) {
				remembered.heartsFlow = draft.hearts.targetFlowMlh;
			}
			draft.hearts.targetFlowMlh = 0;
			if (!(draft.hearts.targetRefluxRatio && draft.hearts.targetRefluxRatio > 0)) {
				draft.hearts.targetRefluxRatio = HEARTS_TARGET_REFLUX_DEFAULT;
			}
			return;
		}
		if (!(draft.hearts.targetFlowMlh > 0)) {
			draft.hearts.targetFlowMlh =
				remembered.heartsFlow ?? Math.max(1, Math.round(analytics.flows.hearts));
		}
	}

	/** Выбор формулы; начало формулы нужно только режиму 1 и не сбрасывается. */
	function setFormulaMode(next: string | number): void {
		draft.ssvcSettings.formula = Number(next);
		if (draft.ssvcSettings.formula === 1 && !(draft.ssvcSettings.formula_start_temp > 0)) {
			draft.ssvcSettings.formula_start_temp = FORMULA_START_TEMP_DEFAULT;
		}
	}

	function setExtendedHeads(checked: boolean): void {
		draft.ssvcSettings.extended_heads = checked ? 1 : 0;
	}

	/** Клапан 3: выбор одной поздней фракции выключает вторую, значения целы. */
	function setValve3(next: string | number): void {
		if (next !== 'late_heads' && next !== 'tails') {
			return;
		}
		draft.late_heads.enabled = next === 'late_heads';
		draft.tails.enabled = next === 'tails';
	}
</script>

{#snippet fieldWarning(path: string)}
	{#if warningFor(path)}
		<p class="field-warning" role="status">{warningFor(path)}</p>
	{/if}
{/snippet}

<div
	class="fraction-editor"
	id={`fraction-editor-${stage}`}
	data-testid={`fraction-editor-${stage}`}
	role="group"
	aria-labelledby={embedded ? undefined : `fraction-editor-title-${stage}`}
	aria-label={embedded ? STAGE_LABELS[stage] : undefined}
	tabindex="-1"
>
	{#if !embedded}
		<header class="editor-head">
			<h3 class="editor-title" id={`fraction-editor-title-${stage}`}>
				{STAGE_LABELS[stage]}
			</h3>
			<button type="button" class="btn-small" onclick={onClose}>
				{FRACTION_LABELS.collapse}
			</button>
		</header>
	{/if}

	<div class="editor-grid">
		<div class="editor-fields">
			{#if stage === 'heads'}
				<div class="heads-layout">
				<fieldset class="mini">
					<legend>{FRACTION_LABELS.editor.heads.modeLegend}</legend>

					<div class="field-grid">
						<NumberField
							label={fieldLabel('heads.percent')}
							dataField="heads.percent"
							unit={fieldUnit('heads.percent')}
							hint={fieldHint('heads.percent')}
							step={0.1}
							error={errorFor('heads.percent')}
							bind:value={draft.heads.percent}
						/>
					</div>

					<SegmentedChoice
						label={FRACTION_LABELS.editor.heads.modeLegend}
						options={headsModeOptions}
						value={headsMode}
						onchange={setHeadsMode}
					/>

					{#if headsMode === 'cycles'}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('heads.targetCycles')}
								dataField="heads.targetCycles"
								unit={fieldUnit('heads.targetCycles')}
								hint={fieldHint('heads.targetCycles')}
								step={0.1}
								error={errorFor('heads.targetCycles')}
								bind:value={headsCycles.value}
							/>
						</div>
					{:else}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('heads.targetFlowMlh')}
								dataField="heads.targetFlowMlh"
								unit={fieldUnit('heads.targetFlowMlh')}
								hint={fieldHint('heads.targetFlowMlh')}
								step={1}
								error={errorFor('heads.targetFlowMlh')}
								bind:value={draft.heads.targetFlowMlh}
							/>
						</div>
					{/if}
				</fieldset>

				<details class="advanced">
					<summary>{FRACTION_LABELS.editor.heads.advanced}</summary>
					<div class="advanced-body">
						<label class="check" data-field="ssvcSettings.extended_heads">
							<input
								type="checkbox"
								checked={extendedHeads}
								onchange={(event) => setExtendedHeads(event.currentTarget.checked)}
							/>
							<span>{FRACTION_LABELS.editor.heads.extendedToggle}</span>
						</label>
						<p class="hint">{FRACTION_LABELS.editor.heads.extendedHint}</p>
						{@render fieldWarning('ssvcSettings.extended_heads')}

						<div class="field-grid advanced-grid">
							<NumberField
								label={fieldLabel('ssvcSettings.release_timer')}
								dataField="ssvcSettings.release_timer"
								unit={fieldUnit('ssvcSettings.release_timer')}
								hint={fieldHint('ssvcSettings.release_timer')}
								step={1}
								disabled={!extendedHeads}
								error={errorFor('ssvcSettings.release_timer')}
								bind:value={draft.ssvcSettings.release_timer}
							/>
							<NumberField
								label={fieldLabel('ssvcSettings.release_speed')}
								dataField="ssvcSettings.release_speed"
								unit={fieldUnit('ssvcSettings.release_speed')}
								hint={fieldHint('ssvcSettings.release_speed')}
								step={0.1}
								disabled={!extendedHeads}
								error={errorFor('ssvcSettings.release_speed')}
								bind:value={draft.ssvcSettings.release_speed}
							/>
							<NumberField
								label={fieldLabel('ssvcSettings.heads_final')}
								dataField="ssvcSettings.heads_final"
								unit={fieldUnit('ssvcSettings.heads_final')}
								hint={fieldHint('ssvcSettings.heads_final')}
								step={0.1}
								disabled={!extendedHeads}
								error={errorFor('ssvcSettings.heads_final')}
								bind:value={draft.ssvcSettings.heads_final}
							/>
						</div>
						{@render fieldWarning('ssvcSettings.release_timer')}
						{@render fieldWarning('ssvcSettings.release_speed')}
						{@render fieldWarning('ssvcSettings.heads_final')}
					</div>
				</details>
				</div>
			{:else if stage === 'late_heads'}
				<fieldset class="mini">
					<legend>{FRACTION_LABELS.editor.lateHeads.modeLegend}</legend>

					<div class="field-grid">
						<NumberField
							label={fieldLabel('late_heads.percent')}
							dataField="late_heads.percent"
							unit={fieldUnit('late_heads.percent')}
							hint={fieldHint('late_heads.percent')}
							step={0.1}
							error={errorFor('late_heads.percent')}
							bind:value={draft.late_heads.percent}
						/>
					</div>

					<SegmentedChoice
						label={FRACTION_LABELS.editor.lateHeads.modeLegend}
						options={lateModeOptions}
						value={lateMode}
						onchange={setLateMode}
					/>

					{#if lateMode === 'manual'}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('late_heads.targetFlowMlh')}
								dataField="late_heads.targetFlowMlh"
								unit={fieldUnit('late_heads.targetFlowMlh')}
								hint={fieldHint('late_heads.targetFlowMlh')}
								step={1}
								error={errorFor('late_heads.targetFlowMlh')}
								bind:value={draft.late_heads.targetFlowMlh}
							/>
						</div>
					{:else}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('late_heads.targetRefluxRatio')}
								dataField="late_heads.targetRefluxRatio"
								hint={fieldHint('late_heads.targetRefluxRatio')}
								step={0.5}
								error={errorFor('late_heads.targetRefluxRatio')}
								bind:value={lateHeadsTargetR.value}
							/>
						</div>
						<p class="hint">{FRACTION_LABELS.editor.lateHeads.autoHint}</p>
						<!-- Справочник свёрнут: формула видна всегда, таблица по запросу. -->
						<details class="reference" data-testid="auto-reference">
							<summary>{FRACTION_LABELS.editor.lateHeads.autoReferenceTitle}</summary>
							<table class="reference-table">
								<thead>
									<tr>
										<th scope="col">Колонна</th>
										<th scope="col">Мощность</th>
										<th scope="col">Отбор</th>
									</tr>
								</thead>
								<tbody>
									{#each FRACTION_LABELS.editor.lateHeads.autoReferenceRows as row (row.column)}
										<tr>
											<th scope="row">{row.column}</th>
											<td>{row.power}</td>
											<td>{row.flow}</td>
										</tr>
									{/each}
								</tbody>
							</table>
							<p class="hint">{FRACTION_LABELS.editor.lateHeads.autoReferenceNote}</p>
						</details>
					{/if}
				</fieldset>

				<fieldset class="mini">
					<legend>{FRACTION_LABELS.editor.lateHeads.valveLegend}</legend>
					<SegmentedChoice
						label={FRACTION_LABELS.editor.lateHeads.valveLegend}
						options={valve3Options}
						value={valve3}
						hint={FRACTION_LABELS.editor.lateHeads.valveHint}
						onchange={setValve3}
					/>
				</fieldset>
			{:else if stage === 'hearts'}
				<fieldset class="mini">
					<legend>{FRACTION_LABELS.editor.hearts.finishLegend}</legend>
					<SegmentedChoice
						label={FRACTION_LABELS.editor.hearts.finishLegend}
						options={heartsFinishOptions}
						value={heartsFinish}
						onchange={setHeartsFinish}
					/>

					{#if heartsFinish === 'temp'}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('ssvcSettings.hearts_finish_temp')}
								dataField="ssvcSettings.hearts_finish_temp"
								unit={fieldUnit('ssvcSettings.hearts_finish_temp')}
								hint={fieldHint('ssvcSettings.hearts_finish_temp')}
								step={0.1}
								error={errorFor('ssvcSettings.hearts_finish_temp')}
								bind:value={draft.ssvcSettings.hearts_finish_temp}
							/>
						</div>
					{:else}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('hearts.percent')}
								dataField="hearts.percent"
								unit={fieldUnit('hearts.percent')}
								hint={fieldHint('hearts.percent')}
								step={0.1}
								error={errorFor('hearts.percent')}
								bind:value={draft.hearts.percent}
							/>
						</div>
					{/if}
				</fieldset>

				<fieldset class="mini">
					<legend>{FRACTION_LABELS.editor.hearts.speedLegend}</legend>
					<SegmentedChoice
						label={FRACTION_LABELS.editor.hearts.speedLegend}
						options={heartsSpeedOptions}
						value={heartsSpeed}
						onchange={setHeartsSpeed}
					/>

					{#if heartsSpeed === 'auto'}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('hearts.targetRefluxRatio')}
								dataField="hearts.targetRefluxRatio"
								hint={fieldHint('hearts.targetRefluxRatio')}
								step={0.1}
								error={errorFor('hearts.targetRefluxRatio')}
								bind:value={heartsTargetR.value}
							/>
						</div>
						<p class="hint">{FRACTION_LABELS.editor.hearts.autoHint}</p>
					{:else}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('hearts.targetFlowMlh')}
								dataField="hearts.targetFlowMlh"
								unit={fieldUnit('hearts.targetFlowMlh')}
								hint={fieldHint('hearts.targetFlowMlh')}
								step={1}
								error={errorFor('hearts.targetFlowMlh')}
								bind:value={draft.hearts.targetFlowMlh}
							/>
						</div>
					{/if}
				</fieldset>

				<fieldset class="mini mini--wide">
					<legend>{FRACTION_LABELS.editor.hearts.formulaLegend}</legend>
					<SegmentedChoice
						label={FRACTION_LABELS.editor.hearts.formulaLegend}
						dataField="ssvcSettings.formula"
						options={formulaOptions}
						value={formula}
						onchange={setFormulaMode}
					/>

					<div class="field-grid">
						{#if formula === 2}
							<NumberField
								label={fieldLabel('ssvcSettings.formula_start_temp')}
								dataField="ssvcSettings.formula_start_temp"
								unit={fieldUnit('ssvcSettings.formula_start_temp')}
								hint={FRACTION_LABELS.editor.hearts.formulaStartLocked}
								step={0.1}
								value={FORMULA_START_TEMP_DEFAULT}
								readonly
								disabled
							/>
						{:else}
							<NumberField
								label={fieldLabel('ssvcSettings.formula_start_temp')}
								dataField="ssvcSettings.formula_start_temp"
								unit={fieldUnit('ssvcSettings.formula_start_temp')}
								hint={fieldHint('ssvcSettings.formula_start_temp')}
								step={0.1}
								disabled={formula === 0}
								error={errorFor('ssvcSettings.formula_start_temp')}
								bind:value={draft.ssvcSettings.formula_start_temp}
							/>
						{/if}

						<NumberField
							label={fieldLabel('ssvcSettings.hyst')}
							dataField="ssvcSettings.hyst"
							unit={fieldUnit('ssvcSettings.hyst')}
							hint={fieldHint('ssvcSettings.hyst')}
							step={0.01}
							error={errorFor('ssvcSettings.hyst')}
							bind:value={draft.ssvcSettings.hyst}
						/>
						<NumberField
							label={fieldLabel('ssvcSettings.decrement')}
							dataField="ssvcSettings.decrement"
							unit={fieldUnit('ssvcSettings.decrement')}
							hint={fieldHint('ssvcSettings.decrement')}
							step={1}
							error={errorFor('ssvcSettings.decrement')}
							bind:value={draft.ssvcSettings.decrement}
						/>
					</div>

					<SegmentedChoice
						label={fieldLabel('ssvcSettings.predec')}
						dataField="ssvcSettings.predec"
						options={predecOptions}
						value={draft.ssvcSettings.predec ?? 0}
						hint={fieldHint('ssvcSettings.predec')}
						onchange={(next) => (draft.ssvcSettings.predec = Number(next))}
					/>

					{#if predecWarning}
						<div class="field-warning" role="status">
							<p>{FRACTION_LABELS.editor.warnings.predecWillNotWork}</p>
							{#if predecMinHyst !== null}
								<button
									type="button"
									class="btn btn-xs btn-outline mt-1"
									data-testid="fix-hysteresis"
									onclick={fixHysteresis}
								>
									{FRACTION_LABELS.editor.warnings.fixHyst(formatHyst(predecMinHyst))}
								</button>
							{/if}
						</div>
					{/if}

					{#if formula === 2}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('planning.firstPredecTd2')}
								dataField="planning.firstPredecTd2"
								unit={fieldUnit('planning.firstPredecTd2')}
								hint={fieldHint('planning.firstPredecTd2')}
								step={0.1}
								error={errorFor('planning.firstPredecTd2')}
								bind:value={firstPredec.value}
							/>
						</div>
					{/if}

					{#if autoFormulaWarning || warningFor('ssvcSettings.formula')}
						<div class="formula-warning" role="status">
							{#if autoFormulaWarning}
								<strong>{FRACTION_LABELS.editor.warnings.autoWithoutPredec}</strong>
								<div class="flex flex-wrap gap-1 pt-1">
									{#if (draft.ssvcSettings.predec ?? 0) === 0}
										<button
											type="button"
											class="btn btn-xs"
											data-testid="fix-auto92-predec"
											onclick={fixAuto92Predec}
										>
											{FRACTION_LABELS.editor.warnings.fixPredec(predecLabel(7))}
										</button>
									{:else if predecMinHyst !== null}
										<button
											type="button"
											class="btn btn-xs"
											data-testid="fix-hysteresis"
											onclick={fixHysteresis}
										>
											{FRACTION_LABELS.editor.warnings.fixHyst(formatHyst(predecMinHyst))}
										</button>
									{/if}
								</div>
							{/if}
							{#if warningFor('ssvcSettings.formula')}
								<p>{warningFor('ssvcSettings.formula')}</p>
							{/if}
						</div>
					{/if}

					{@render fieldWarning('ssvcSettings.formula_start_temp')}
				</fieldset>
			{:else}
				<fieldset class="mini">
					<legend>{FRACTION_LABELS.editor.tails.modeLegend}</legend>

					<div class="field-grid">
						<NumberField
							label={fieldLabel('tails.percent')}
							dataField="tails.percent"
							unit={fieldUnit('tails.percent')}
							hint={fieldHint('tails.percent')}
							step={0.1}
							error={errorFor('tails.percent')}
							bind:value={draft.tails.percent}
						/>
						<NumberField
							label={fieldLabel('tails.strengthPct')}
							dataField="tails.strengthPct"
							unit={fieldUnit('tails.strengthPct')}
							hint={fieldHint('tails.strengthPct')}
							step={1}
							error={errorFor('tails.strengthPct')}
							bind:value={tailsStrength.value}
						/>
						<NumberField
							label={fieldLabel('ssvcSettings.tails_temp')}
							dataField="ssvcSettings.tails_temp"
							unit={fieldUnit('ssvcSettings.tails_temp')}
							hint={fieldHint('ssvcSettings.tails_temp')}
							step={0.1}
							error={errorFor('ssvcSettings.tails_temp')}
							bind:value={tailsTemp.value}
						/>
					</div>

					<SegmentedChoice
						label={FRACTION_LABELS.editor.tails.modeLegend}
						options={tailsModeOptions}
						value={tailsMode}
						onchange={setTailsMode}
					/>

					{#if tailsMode === 'manual'}
						<div class="field-grid">
							<NumberField
								label={fieldLabel('tails.targetFlowMlh')}
								dataField="tails.targetFlowMlh"
								unit={fieldUnit('tails.targetFlowMlh')}
								hint={fieldHint('tails.targetFlowMlh')}
								step={1}
								error={errorFor('tails.targetFlowMlh')}
								bind:value={draft.tails.targetFlowMlh}
							/>
						</div>
					{/if}
				</fieldset>

				<fieldset class="mini">
					<legend>{FRACTION_LABELS.editor.tails.valveLegend}</legend>
					<SegmentedChoice
						label={FRACTION_LABELS.editor.tails.valveLegend}
						options={valve3Options}
						value={valve3}
						hint={FRACTION_LABELS.editor.tails.valveHint}
						onchange={setValve3}
					/>
				</fieldset>

				{@render fieldWarning('tails.strengthPct')}
				{@render fieldWarning('ssvcSettings.tails_temp')}
				<p class="hint">{FRACTION_LABELS.editor.tails.strengthDefaultHint}</p>
			{/if}
		</div>

		<aside class="editor-readout" data-testid={`fraction-readout-${stage}`}>
			<h4 class="sr-only">{FRACTION_LABELS.editor.readoutsTitle}</h4>
			<dl class="readout-list">
				<div class="readout-row">
					<dt>{FRACTION_LABELS.editor.readouts.volume}</dt>
					<dd data-testid={`fraction-readout-volume-${stage}`}>
						{formatVolume(readout.volume)}
					</dd>
				</div>
				<div class="readout-row">
					<dt>{FRACTION_LABELS.editor.readouts.flow}</dt>
					<dd data-testid={`fraction-readout-flow-${stage}`}>
						{formatFlow(readout.flow)}
					</dd>
				</div>
				<div class="readout-row">
					<dt>{FRACTION_LABELS.editor.readouts.time}</dt>
					<dd data-testid={`fraction-readout-time-${stage}`}>
						{formatDuration(readout.seconds)}
					</dd>
				</div>
				<div class="readout-row">
					<dt>{FRACTION_LABELS.editor.readouts.open}</dt>
					<dd data-testid={`fraction-readout-open-${stage}`}>
						{formatSecondsValue(readout.opening)}
					</dd>
				</div>
				<div class="readout-row">
					<dt>{FRACTION_LABELS.editor.readouts.kpn}</dt>
					<dd data-testid={`fraction-readout-kpn-${stage}`}>
						{formatRatio(readout.kpn)}
					</dd>
				</div>
			</dl>

			{#if errorFor(`ssvcSettings.${stage}[0]`)}
				<p class="field-error" role="alert">
					{errorFor(`ssvcSettings.${stage}[0]`)}
				</p>
			{:else if warningFor(`ssvcSettings.${stage}[0]`)}
				<p class="field-warning" role="status">
					{warningFor(`ssvcSettings.${stage}[0]`)}
				</p>
			{/if}

			{#if errorFor(`ssvcSettings.${stage}_timer`)}
				<p class="field-error" role="alert">
					{errorFor(`ssvcSettings.${stage}_timer`)}
				</p>
			{/if}
		</aside>
	</div>
</div>

<style>
	.fraction-editor {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 0.75rem;
	}

	.fraction-editor:focus-visible {
		outline: 2px solid var(--primary-500);
		outline-offset: -2px;
	}

	.editor-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.editor-title {
		margin: 0;
		font-size: 1rem;
		font-weight: 700;
	}

	.btn-small {
		min-height: 36px;
		padding: 0.25rem 0.7rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 30%, transparent);
		border-radius: var(--border-radius);
		background-color: var(--color-base-200);
		color: inherit;
		font: inherit;
		font-size: 0.8rem;
		cursor: pointer;
	}

	.btn-small:hover {
		background-color: var(--color-base-300);
	}

	.btn-small:focus-visible {
		outline: 2px solid var(--primary-500);
		outline-offset: 1px;
	}

	/* Поля и расчёт — в одну колонку: расчёт снизу компактной полосой,
	   чтобы шаг помещался на FullHD без прокрутки. */
	.editor-grid {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		align-items: stretch;
	}

	.editor-fields {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		min-width: 0;
	}

	/**
	 * «Режим отбора голов» и «Дополнительно: сброс и снижение» стоят рядом,
	 * когда ширина шага это позволяет: иначе справа остаётся пустое место,
	 * а раскрытый блок уходит вниз и удлиняет страницу.
	 */
	.heads-layout {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 0.6rem;
		align-items: start;
		min-width: 0;
	}

	/**
	 * На широкой панели (FullHD) небольшие группы полей стоят в две колонки:
	 * иначе «Тело» собирается в один длинный столбец и не влезает в экран.
	 * Широкая группа (формула) занимает обе колонки.
	 */
	@container (min-width: 760px) {
		.editor-fields {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
			gap: 0.5rem;
		}

		.editor-fields > .mini--wide,
		.editor-fields > .heads-layout,
		.editor-fields > .hint,
		.editor-fields > .field-warning {
			grid-column: 1 / -1;
		}
	}

	.mini {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
		margin: 0;
		padding: 0.6rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 15%, transparent);
		border-radius: var(--border-radius);
	}

	.mini legend {
		padding: 0 0.35rem;
		font-size: 0.85rem;
		font-weight: 700;
	}

	.field-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		gap: 0.5rem;
	}

	.advanced {
		padding: 0.55rem 0.75rem;
		border: 1px dashed color-mix(in oklab, var(--color-base-content) 25%, transparent);
		border-radius: var(--border-radius);
	}

	.advanced summary {
		min-height: 36px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	.advanced summary:focus-visible {
		outline: 2px solid var(--primary-500);
		outline-offset: 2px;
	}

	.advanced-body {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding-top: 0.5rem;
	}

	.advanced-grid {
		padding-top: 0.25rem;
	}

	/* Справочник ориентиров: в свёрнутом виде — одна строка, как обычная
	   подсказка; таблица не растягивает блок «Авто» постоянно. */
	.reference {
		font-size: 0.75rem;
		line-height: 1.35;
	}

	.reference summary {
		min-height: 28px;
		padding: 0.25rem 0;
		color: var(--color-base-content);
		opacity: 0.8;
		font-weight: 600;
		cursor: pointer;
	}

	.reference summary:focus-visible {
		outline: 2px solid var(--primary-500);
		outline-offset: 2px;
	}

	.reference-table {
		width: 100%;
		margin-top: 0.35rem;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	.reference-table th,
	.reference-table td {
		padding: 0.2rem 0.4rem;
		border-bottom: 1px solid color-mix(in oklab, var(--color-base-content) 12%, transparent);
		text-align: left;
		font-weight: 400;
		white-space: nowrap;
	}

	.reference-table thead th {
		font-size: 0.68rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.02em;
		opacity: 0.65;
	}

	.reference-table tbody th {
		font-weight: 600;
	}

	.reference-table tr:last-child th,
	.reference-table tr:last-child td {
		border-bottom: 0;
	}

	.reference .hint {
		margin-top: 0.35rem;
	}

	.check {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 36px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	.check input {
		width: 18px;
		height: 18px;
	}

	.hint {
		margin: 0;
		font-size: 0.75rem;
		line-height: 1.35;
		opacity: 0.75;
	}

	.field-warning {
		margin: 0;
		padding: 0.4rem 0.55rem;
		border-left: 3px solid var(--color-warning);
		border-radius: var(--border-radius);
		background-color: color-mix(in oklab, var(--color-warning) 15%, transparent);
		font-size: 0.8rem;
		line-height: 1.35;
	}

	.field-error {
		margin: 0;
		padding: 0.4rem 0.55rem;
		border-left: 3px solid var(--color-error);
		border-radius: var(--border-radius);
		background-color: color-mix(in oklab, var(--color-error) 15%, transparent);
		color: var(--color-error);
		font-size: 0.8rem;
		line-height: 1.35;
	}

	.formula-warning {
		padding: 0.45rem 0.6rem;
		border-left: 3px solid var(--color-warning);
		border-radius: var(--border-radius);
		background-color: color-mix(in oklab, var(--color-warning) 15%, transparent);
		font-size: 0.8rem;
		line-height: 1.35;
	}

	.formula-warning p {
		margin: 0.2rem 0 0;
	}

	/* Расчёт по модели — одна строка под полями: блок из шести строк съедал
	   высоту на FullHD. Заголовок остался для скринридеров. */
	.editor-readout {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.15rem 1rem;
		padding: 0.4rem 0.6rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 15%, transparent);
		border-radius: var(--border-radius);
		background-color: color-mix(in oklab, var(--color-base-100) 60%, transparent);
	}

	.readout-list {
		display: contents;
	}

	.readout-row {
		display: inline-flex;
		align-items: baseline;
		gap: 0.3rem;
		min-width: 0;
	}

	.readout-row dt {
		font-size: 0.68rem;
		opacity: 0.7;
	}

	.readout-row dd {
		margin: 0;
		font-size: 0.78rem;
		font-weight: 600;
	}

	@container (max-width: 640px) {
		.editor-grid {
			grid-template-columns: minmax(0, 1fr);
		}

		.heads-layout {
			grid-template-columns: minmax(0, 1fr);
		}

		.field-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
