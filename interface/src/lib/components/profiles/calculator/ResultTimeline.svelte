<script lang="ts">
	/**
	 * Таймлайн шага «Проверка»: горизонтальные сегменты стабилизации и стадий.
	 *
	 * Ширина сегмента — его доля от `timers.total_process`; расчёт сегментов
	 * живёт в `timelineSegments.ts` (чистая функция, покрыта тестом на сумму).
	 * Компонент только рисует и отдаёт клик наружу: переход по шагам — дело
	 * `CalculatorStepReview`, а не таймлайна.
	 */

	import type { RectificationAnalytics } from '@ssvc/rectification';

	import { formatDuration } from '$lib/utils/formatters';

	import { REVIEW_LABELS } from './calculatorLabels';
	import { timelineSegments, type TimelineSegment } from './timelineSegments';

	interface Props {
		analytics: RectificationAnalytics;
		/** Клик по сегменту; без обработчика таймлайн только показывает план. */
		onSelect?: (segment: TimelineSegment) => void;
	}

	let { analytics, onSelect }: Props = $props();

	const segments = $derived(timelineSegments(analytics));
</script>

<section class="timeline" aria-label={REVIEW_LABELS.timelineTitle} data-testid="result-timeline">
	<ol class="timeline-track">
		{#each segments as segment (segment.key)}
			<li
				class="timeline-item"
				style:flex-grow={segment.share > 0 ? segment.share : 0.02}
				data-segment={segment.key}
				data-seconds={segment.seconds}
			>
				<button
					type="button"
					class="segment"
					data-testid={`timeline-segment-${segment.key}`}
					title={REVIEW_LABELS.timelineSegment(segment.label, formatDuration(segment.seconds))}
					aria-label={REVIEW_LABELS.timelineSegment(segment.label, formatDuration(segment.seconds))}
					onclick={() => onSelect?.(segment)}
				>
					<span class="segment-label">{segment.label}</span>
					<span class="segment-time">{formatDuration(segment.seconds)}</span>
				</button>
			</li>
		{/each}
	</ol>

	<p class="timeline-hint">{REVIEW_LABELS.timelineHint}</p>
	<p class="sr-only">{REVIEW_LABELS.timelineCaption}</p>
</section>

<style>
	.timeline {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		min-width: 0;
	}

	.timeline-track {
		display: flex;
		gap: 2px;
		margin: 0;
		padding: 0 0 2px;
		list-style: none;
		/* ����� �������� (������������) ����� ��������� �� ���� ��������:
		   ������ ����������� ������ � ��� ����� �������������� ���������. */
		overflow-x: auto;
	}

	.timeline-item {
		flex-basis: 0;
		flex-shrink: 1;
		min-width: 4.5rem;
	}

	.segment {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.1rem;
		width: 100%;
		min-height: 44px;
		padding: 0.35rem 0.5rem;
		overflow: hidden;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 25%, transparent);
		border-radius: var(--border-radius);
		background-color: var(--color-base-200);
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.segment:hover:not(:disabled) {
		background-color: var(--color-base-300);
	}

	.segment:focus-visible {
		outline: 2px solid var(--primary-500);
		outline-offset: 1px;
	}

	.segment-label {
		font-size: 0.75rem;
		font-weight: 700;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.segment-time {
		font-size: 0.72rem;
		white-space: nowrap;
		opacity: 0.8;
	}

	.timeline-hint {
		margin: 0;
		font-size: 0.75rem;
		line-height: 1.35;
		opacity: 0.75;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
