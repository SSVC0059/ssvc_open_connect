<script lang="ts">
	/**
	 * Шаг 4 «Проверка»: таймлайн, итоговые карточки, допущения и проблемы модели.
	 *
	 * Компонент не считает физику: все значения — из `analytics` модели, подписи
	 * — из `calculatorLabels`, форматирование — из `$lib/utils/formatters`.
	 *
	 * «Перейти» и клик по сегменту сначала меняют шаг мастера
	 * (`calculator.goTo`), затем ставят фокус в поле по `data-field`
	 * (`focusCalculatorField`). Если поле на новом шаге не отрисовано (редактор
	 * свёрнут, режим скрыл поле), остаётся только переход.
	 *
	 * «Сохранить профиль» отдаёт событие наверх (`onSave`): payload собирает
	 * редактор, а здесь обязательна только недоступность при
	 * `feasible === false`.
	 */

	import type { CalcIssue } from '@ssvc/rectification';
	import { tick } from 'svelte';

	import { formatDuration, formatPercent, formatRatio, formatVolume } from '$lib/utils/formatters';

	import IssueList from './IssueList.svelte';
	import ResultTimeline from './ResultTimeline.svelte';
	import { focusCalculatorField } from './calculatorFocus';
	import { ACTION_LABELS, REVIEW_LABELS } from './calculatorLabels';
	import { issueNavigationTarget, stepForField } from './calculatorSchema';
	import {
		reviewFractionRows,
		reviewKpnRows,
		type ReviewCalculatorState
	} from './reviewModel';
	import type { TimelineSegment } from './timelineSegments';

	interface Props {
		/** Состояние мастера: навигация, черновик и результат модели. */
		calculator: ReviewCalculatorState;
		/** Сохранение профиля: редактор собирает и отправляет payload. */
		onSave?: () => void;
	}

	let { calculator, onSave }: Props = $props();

	const fractionRows = $derived(reviewFractionRows(calculator.analytics, calculator.draft));
	const kpnRows = $derived(reviewKpnRows(calculator.analytics, calculator.draft));
	// Недоступность — из модели: `feasible === false` означает, что рассчитанные
	// пары отдавать устройству нельзя. Проверяем и состояние, и сам analytics,
	// чтобы шаг не зависел от того, какой из двух источников передал мок.
	const canSave = $derived(
		calculator.feasible !== false && calculator.analytics.feasible !== false
	);

	/**
	 * Переход на шаг и фокус в поле проблемы/сегмента.
	 *
	 * `tick()` ждёт перерисовки шага: до неё поля нового шага в DOM ещё нет.
	 */
	async function goToField(step: number, field: string | undefined): Promise<void> {
		if (!calculator.goTo(step) || !field) {
			return;
		}
		await tick();
		focusCalculatorField(field);
	}

	/** «Перейти» у проблемы: шаг — по `issue.field`, фокус — в это же поле. */
	async function navigateToIssue(issue: CalcIssue): Promise<void> {
		const target = issueNavigationTarget(issue);
		await goToField(target.step, target.field);
	}

	/**
	 * Клик по сегменту таймлайна: шаг определяется полем сегмента
	 * (стабилизация живёт на шаге 1, стадии — на шаге 3).
	 */
	async function navigateToSegment(segment: TimelineSegment): Promise<void> {
		await goToField(stepForField(segment.field), segment.field);
	}
</script>

<section class="review-step" data-testid="review-step">
	<ResultTimeline analytics={calculator.analytics} onSelect={navigateToSegment} />

	<div class="review-cards">
		<section class="card" aria-labelledby="review-fractions-title" data-testid="review-fractions">
			<h3 class="card-title" id="review-fractions-title">{REVIEW_LABELS.fractionsTitle}</h3>
			<dl class="card-list">
				{#each fractionRows as row (row.key)}
					<div class="card-row" data-stage={row.key}>
						<dt>{row.label}</dt>
						<dd>{row.ml === null ? REVIEW_LABELS.kpnOff : formatVolume(row.ml)}</dd>
					</div>
				{/each}
			</dl>
			<p class="card-note">{REVIEW_LABELS.fractionsNote}</p>
		</section>

		<section class="card" aria-labelledby="review-residue-title" data-testid="review-residue">
			<h3 class="card-title" id="review-residue-title">{REVIEW_LABELS.residueTitle}</h3>
			<dl class="card-list">
				<div class="card-row">
					<dt>{REVIEW_LABELS.residueTitle}</dt>
					<dd data-testid="review-residue-ml">{formatVolume(calculator.analytics.residueMl)}</dd>
				</div>
				<div class="card-row">
					<dt>{REVIEW_LABELS.residualTitle}</dt>
					<dd data-testid="review-residual-fortress">
						{formatPercent(calculator.analytics.residualFortress)}
					</dd>
				</div>
			</dl>
		</section>

		<section class="card" aria-labelledby="review-time-title" data-testid="review-total-time">
			<h3 class="card-title" id="review-time-title">{REVIEW_LABELS.totalTimeTitle}</h3>
			<p class="card-value">{formatDuration(calculator.analytics.timers.total_process)}</p>
			<p class="card-note">{REVIEW_LABELS.totalTimeNote}</p>
		</section>

		<section class="card" aria-labelledby="review-kpn-title" data-testid="review-kpn">
			<h3 class="card-title" id="review-kpn-title">{REVIEW_LABELS.kpnTitle}</h3>
			<dl class="card-list">
				{#each kpnRows as row (row.key)}
					<div class="card-row" data-stage={row.key}>
						<dt>{row.label}</dt>
						<dd>{row.value === null ? REVIEW_LABELS.kpnOff : formatRatio(row.value)}</dd>
					</div>
				{/each}
			</dl>
			<p class="card-note">{REVIEW_LABELS.kpnNote}</p>
		</section>
	</div>

	<section
		class="assumptions"
		aria-labelledby="review-assumptions-title"
		data-testid="review-assumptions"
	>
		<h3 class="assumptions-title" id="review-assumptions-title">
			{REVIEW_LABELS.assumptionsTitle}
		</h3>
		<ul class="assumptions-list">
			{#each REVIEW_LABELS.assumptions as assumption, index (index)}
				<li>{assumption}</li>
			{/each}
		</ul>
	</section>

	<IssueList issues={calculator.issues} onNavigate={navigateToIssue} />

	<footer class="review-actions">
		<button
			type="button"
			class="btn btn-primary btn-sm"
			data-testid="review-save"
			disabled={!canSave}
			title={canSave ? REVIEW_LABELS.savePending : REVIEW_LABELS.saveBlocked}
			onclick={() => onSave?.()}
		>
			{ACTION_LABELS.save}
		</button>
		<p class="save-note" role="status">
			{canSave ? REVIEW_LABELS.savePending : REVIEW_LABELS.saveBlocked}
		</p>
	</footer>
</section>

<style>
	.review-step {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
		min-width: 0;
	}

	.review-cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 0.5rem;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		min-width: 0;
		padding: 0.6rem 0.7rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 20%, transparent);
		border-radius: var(--border-radius);
		background-color: var(--color-base-100);
	}

	.card-title {
		margin: 0;
		font-size: 0.72rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.02em;
		opacity: 0.75;
	}

	.card-value {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 700;
	}

	.card-list {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0;
	}

	.card-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.6rem;
		font-size: 0.85rem;
	}

	.card-row dt {
		opacity: 0.8;
	}

	.card-row dd {
		margin: 0;
		font-weight: 600;
		white-space: nowrap;
	}

	.card-note {
		margin: 0;
		font-size: 0.72rem;
		line-height: 1.3;
		opacity: 0.7;
	}

	.assumptions {
		padding: 0.6rem 0.7rem;
		border-left: 3px solid var(--primary-500);
		border-radius: var(--border-radius);
		background-color: var(--color-base-200);
	}

	.assumptions-title {
		margin: 0 0 0.35rem;
		font-size: 0.9rem;
		font-weight: 700;
	}

	.assumptions-list {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0;
		padding-left: 1.1rem;
		font-size: 0.8rem;
		line-height: 1.4;
	}

	.review-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem;
		padding-top: 0.6rem;
		border-top: 1px solid color-mix(in oklab, var(--color-base-content) 15%, transparent);
	}

	.save-note {
		flex: 1 1 12rem;
		margin: 0;
		font-size: 0.75rem;
		line-height: 1.35;
		opacity: 0.75;
	}

	@container (max-width: 640px) {
		.review-cards {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
