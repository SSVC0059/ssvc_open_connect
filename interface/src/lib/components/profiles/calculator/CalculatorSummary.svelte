<script lang="ts">
	/**
	 * Постоянная сводка мастера: АС, время этапов, остаток и счётчики проблем.
	 *
	 * Без бизнес-логики и без чтения модели: получает готовую `analytics`.
	 * Форматирование — из общих `$lib/utils/formatters`, подписи — из
	 * `calculatorLabels`.
	 */

	import type { RectificationAnalytics } from '@ssvc/rectification';

	import { formatDuration, formatPercent, formatVolume } from '$lib/utils/formatters';

	import { SUMMARY_LABELS } from './calculatorLabels';

	interface Props {
		analytics: RectificationAnalytics;
	}

	let { analytics }: Props = $props();

	const errors = $derived(analytics.issues.filter((issue) => issue.severity === 'error').length);
	const warnings = $derived(
		analytics.issues.filter((issue) => issue.severity === 'warning').length
	);
</script>

<aside
	class="bg-base-100 border-base-content/10 sticky top-2 flex flex-col gap-2 self-start rounded-xl border p-3 shadow-xs"
	aria-label={SUMMARY_LABELS.title}
	data-testid="calculator-summary"
	data-feasible={analytics.feasible}
>
	<header class="space-y-1">
		<h2 class="text-base font-semibold">{SUMMARY_LABELS.title}</h2>
		<p class="text-xs leading-snug {analytics.feasible ? 'text-success' : 'text-error'}">
			{analytics.feasible ? SUMMARY_LABELS.feasible : SUMMARY_LABELS.infeasible}
		</p>
	</header>

	<dl class="flex flex-col gap-2">
		<div class="flex flex-col gap-0.5">
			<dt class="text-base-content/60 text-xs">{SUMMARY_LABELS.totalAS}</dt>
			<dd class="m-0 text-sm font-semibold">
				{formatVolume(analytics.totalAS, { unit: 'ml' })}
			</dd>
		</div>
		<div class="flex flex-col gap-0.5">
			<dt class="text-base-content/60 text-xs">{SUMMARY_LABELS.totalTime}</dt>
			<dd class="m-0 text-sm font-semibold">{formatDuration(analytics.timers.total_process)}</dd>
		</div>
		<div class="flex flex-col gap-0.5">
			<dt class="text-base-content/60 text-xs">{SUMMARY_LABELS.residue}</dt>
			<dd class="m-0 text-sm font-semibold">
				{formatVolume(analytics.residueMl)}
				<span class="text-base-content/60 text-xs font-normal">
					{formatPercent(analytics.residualFortress)}
				</span>
			</dd>
		</div>
	</dl>

	<dl class="border-base-content/10 grid grid-cols-2 gap-2 border-t pt-3">
		<div class="flex flex-col gap-0.5">
			<dt class="text-base-content/60 text-xs">{SUMMARY_LABELS.warnings}</dt>
			<dd
				class="text-warning m-0 text-lg leading-none font-semibold"
				class:opacity-40={warnings === 0}
				data-count="warnings"
			>
				{warnings}
			</dd>
		</div>
		<div class="flex flex-col gap-0.5">
			<dt class="text-base-content/60 text-xs">{SUMMARY_LABELS.errors}</dt>
			<dd
				class="text-error m-0 text-lg leading-none font-semibold"
				class:opacity-40={errors === 0}
				data-count="errors"
			>
				{errors}
			</dd>
		</div>
	</dl>
</aside>
