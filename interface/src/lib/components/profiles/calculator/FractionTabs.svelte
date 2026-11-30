<script lang="ts">
	/**
	 * Фракции шага 3: вкладки по стадиям и редактор выбранной.
	 *
	 * Раньше это была таблица с разворачивающимися строками: при раскрытии
	 * редактор уезжал вниз и страница прокручивалась. Вкладки держат высоту
	 * неизменной — переключение стадии не двигает страницу.
	 *
	 * Первые две стадии обязательные, поздние делят клапан 3: включать их можно
	 * только по одной. Значения при переключении не очищаются.
	 */

	import type {
		CalcIssue,
		RectificationAnalytics,
		RectificationSsvcSettings
	} from '@ssvc/rectification';

	import { formatPercent } from '$lib/utils/formatters';

	import FractionEditor from './FractionEditor.svelte';
	import type { EditableProfile } from './calculatorDraft';
	import { FRACTION_LABELS, STAGE_LABELS } from './calculatorLabels';

	type StageKey = 'heads' | 'late_heads' | 'hearts' | 'tails';

	interface Props {
		draft: EditableProfile;
		analytics: RectificationAnalytics;
		ssvcSettings: RectificationSsvcSettings;
		issues: readonly CalcIssue[];
	}

	let { draft, analytics, ssvcSettings, issues }: Props = $props();

	/** Запомненные значения скрытых полей: режим выводится из значений модели. */
	const remembered: Record<string, number> = {};

	const rows = [
		{ key: 'heads', toggleable: false },
		{ key: 'late_heads', toggleable: true },
		{ key: 'hearts', toggleable: false },
		{ key: 'tails', toggleable: true }
	] as const satisfies readonly { key: StageKey; toggleable: boolean }[];

	let selected = $state<StageKey>('heads');

	const selectedRow = $derived(rows.find((row) => row.key === selected) ?? rows[0]);

	function isEnabled(stage: StageKey): boolean {
		return draft[stage].enabled === true;
	}

	/** Включение поздней фракции снимает вторую: один клапан 3 на две стадии. */
	function setLateEnabled(stage: StageKey, enabled: boolean): void {
		if (!enabled) {
			draft[stage].enabled = false;
			return;
		}
		draft.late_heads.enabled = stage === 'late_heads';
		draft.tails.enabled = stage === 'tails';
	}

	/** Ошибка модели, относящаяся к стадии (для бейджа вкладки). */
	function stageHasError(stage: StageKey): boolean {
		const prefix = stage === 'late_heads' ? 'late_heads' : stage === 'tails' ? 'tails' : stage;
		return issues.some(
			(issue) =>
				issue.severity === 'error' &&
				typeof issue.field === 'string' &&
				(issue.field.startsWith(`${prefix}.`) ||
					issue.field.startsWith(`ssvcSettings.${prefix}[`) ||
					issue.field === `ssvcSettings.${prefix}_timer`)
		);
	}
</script>

<div class="grid gap-3" data-testid="fractions-tabs">
	<div
		class="tabs tabs-box w-fit flex-wrap"
		role="tablist"
		aria-label={FRACTION_LABELS.tableCaption}
	>
		{#each rows as row (row.key)}
			<button
				type="button"
				class="tab gap-1.5 {selected === row.key ? 'tab-active' : ''}"
				role="tab"
				aria-selected={selected === row.key}
				data-testid={`fraction-tab-${row.key}`}
				onclick={() => (selected = row.key)}
			>
				<span>{STAGE_LABELS[row.key]}</span>
				<span class="text-base-content/60 text-xs">{formatPercent(draft[row.key].percent, 1)}</span>
				{#if !isEnabled(row.key)}
					<span class="text-base-content/50 text-xs">{FRACTION_LABELS.enabledNo}</span>
				{/if}
				{#if stageHasError(row.key)}
					<span class="badge badge-error badge-xs" aria-hidden="true"></span>
				{/if}
			</button>
		{/each}
	</div>

	<div class="flex flex-wrap items-center justify-between gap-2">
		<h3 class="text-sm font-semibold">{STAGE_LABELS[selected]}</h3>

		{#if selectedRow.toggleable}
			<label class="label cursor-pointer gap-2">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					checked={isEnabled(selected)}
					data-testid={`fraction-enabled-${selected}`}
					onchange={(event) => setLateEnabled(selected, event.currentTarget.checked)}
				/>
				<span class="text-sm">{FRACTION_LABELS.editor.toggleLabel}</span>
			</label>
		{/if}
	</div>

	<FractionEditor
		stage={selected}
		{draft}
		{analytics}
		{ssvcSettings}
		{issues}
		{remembered}
		embedded
	/>
</div>
