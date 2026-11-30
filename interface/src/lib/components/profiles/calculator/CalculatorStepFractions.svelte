<script lang="ts">
	/**
	 * Шаг 3 «Фракции»: сумма долей, вкладки и инлайн-редактор.
	 *
	 * Здесь нет собственной валидации. Сумма процентов — отображение входа,
	 * а блокирует переход только `error` из `analytics.issues` (например,
	 * `FRACTION_SUM_EXCEEDS_100`). Warning показывается, но «Далее» не блокирует.
	 *
	 * Остальные числа шага (время, остаток, АС) уже есть в постоянной сводке,
	 * поэтому в шапке шага не дублируются.
	 */

	import type {
		CalcIssue,
		RectificationAnalytics,
		RectificationSsvcSettings
	} from '@ssvc/rectification';

	import { formatPercent } from '$lib/utils/formatters';

	import FractionTabs from './FractionTabs.svelte';
	import type { EditableProfile } from './calculatorDraft';
	import { FRACTION_LABELS } from './calculatorLabels';

	interface Props {
		draft: EditableProfile;
		analytics: RectificationAnalytics;
		ssvcSettings: RectificationSsvcSettings;
		/** Проблемы модели шага 3. */
		issues: readonly CalcIssue[];
	}

	let { draft, analytics, ssvcSettings, issues }: Props = $props();

	/** Сумма процентов включённых фракций — ровно то, что проверяет модель. */
	const enabledPercentSum = $derived(
		[draft.heads, draft.late_heads, draft.hearts, draft.tails].reduce(
			(sum, fraction) =>
				fraction.enabled && Number.isFinite(fraction.percent) ? sum + fraction.percent : sum,
			0
		)
	);

	const sumIssue = $derived(
		issues.find((issue) => issue.field === 'fractions' && issue.severity === 'error')
	);

	const sumText = $derived(formatPercent(enabledPercentSum, 1));
</script>

<section class="flex min-w-0 flex-col gap-2" data-testid="fractions-step">
	<p class="text-base-content/60 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-xs">
		<span data-testid="fractions-sum">
			{FRACTION_LABELS.overview.sumTitle}:
			<strong class="text-base-content text-sm">{sumText}</strong>
			{#if enabledPercentSum <= 100}
				<span
					title={FRACTION_LABELS.overview.sumRest(
						formatPercent(Math.max(0, 100 - enabledPercentSum), 0)
					)}
				>
					({formatPercent(Math.max(0, 100 - enabledPercentSum), 0)} в кубе)
				</span>
			{/if}
		</span>
	</p>

	{#if sumIssue}
		<p class="alert alert-error text-sm" role="alert" data-testid="fractions-sum-error">
			{sumIssue.message}
		</p>
	{/if}

	<FractionTabs {draft} {analytics} {ssvcSettings} {issues} />
</section>
