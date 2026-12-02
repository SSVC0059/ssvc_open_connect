<script lang="ts">
	/**
	 * Постоянная сводка мастера: АС, время этапов, остаток и счётчики проблем.
	 *
	 * Без бизнес-логики и без чтения модели: получает готовую `analytics`.
	 * Форматирование — из общих `$lib/utils/formatters`, подписи — из
	 * `calculatorLabels`.
	 *
	 * Счётчики — кнопки на всю ширину колонки: полный текст проблем в 240 px не
	 * помещается (путь поля и сообщение обрезались), поэтому число открывает
	 * отдельное окно (`onShowIssues`), где описание читается целиком. Раньше
	 * строки стояли в две колонки, и «Предупреждения» с «Ошибками» наезжали
	 * друг на друга.
	 */

	import type { CalcIssue, RectificationAnalytics } from '@ssvc/rectification';

	import { formatDuration, formatPercent, formatVolume } from '$lib/utils/formatters';

	import { ISSUE_LABELS, SUMMARY_LABELS } from './calculatorLabels';

	interface Props {
		analytics: RectificationAnalytics;
		/**
		 * Открыть окно с полным описанием: `issues` уже отобраны по важности,
		 * `title` — заголовок окна (например, «Ошибки (2)»).
		 */
		onShowIssues?: (issues: readonly CalcIssue[], title: string) => void;
	}

	let { analytics, onShowIssues }: Props = $props();

	const errors = $derived(analytics.issues.filter((issue) => issue.severity === 'error'));
	const warnings = $derived(analytics.issues.filter((issue) => issue.severity === 'warning'));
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

	<div class="border-base-content/10 flex flex-col gap-1 border-t pt-3">
		<button
			type="button"
			class="-mx-1.5 flex w-[calc(100%+0.75rem)] cursor-pointer items-baseline justify-between gap-2 rounded-md px-1.5 py-1 text-left enabled:hover:bg-base-200 disabled:cursor-default"
			aria-haspopup="dialog"
			aria-label="{SUMMARY_LABELS.warnings}: {warnings.length}"
			title={warnings.length > 0 ? SUMMARY_LABELS.issuesHint : undefined}
			disabled={warnings.length === 0}
			onclick={() => onShowIssues?.(warnings, ISSUE_LABELS.warningsTitle(warnings.length))}
		>
			<span class="text-base-content/60 text-xs">{SUMMARY_LABELS.warnings}</span>
			<span
				class="text-warning text-lg leading-none font-semibold"
				class:opacity-40={warnings.length === 0}
				data-count="warnings">{warnings.length}</span
			>
		</button>

		<button
			type="button"
			class="-mx-1.5 flex w-[calc(100%+0.75rem)] cursor-pointer items-baseline justify-between gap-2 rounded-md px-1.5 py-1 text-left enabled:hover:bg-base-200 disabled:cursor-default"
			aria-haspopup="dialog"
			aria-label="{SUMMARY_LABELS.errors}: {errors.length}"
			title={errors.length > 0 ? SUMMARY_LABELS.issuesHint : undefined}
			disabled={errors.length === 0}
			onclick={() => onShowIssues?.(errors, ISSUE_LABELS.errorsTitle(errors.length))}
		>
			<span class="text-base-content/60 text-xs">{SUMMARY_LABELS.errors}</span>
			<span
				class="text-error text-lg leading-none font-semibold"
				class:opacity-40={errors.length === 0}
				data-count="errors">{errors.length}</span
			>
		</button>
	</div>
</aside>
