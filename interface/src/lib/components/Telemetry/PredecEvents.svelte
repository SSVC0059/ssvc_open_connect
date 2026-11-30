<script lang="ts">
	/**
	 * События предекремента за текущий прогон.
	 *
	 * Показывает, при каких ТД1/ТД2 контроллер снизил скорость, и оценивает
	 * первый предекремент: норма — 92…94 °C, раньше или позже — повод проверить
	 * профиль. Для последующих событий выводится только температура: оценка
	 * относится к первому срабатыванию.
	 */
	import type { PredecEvent } from './predecEvents';
	import {
		predecVerdict,
		predecVerdictHint,
		type PredecVerdict
	} from '$lib/actions/rectificationRules';

	const { events }: { events: PredecEvent[] } = $props();

	const VERDICT_LABEL: Record<PredecVerdict, string> = {
		early: 'рано',
		normal: 'в норме 92–94 °C',
		late: 'поздно'
	};

	/** Температура с запятой и двумя знаками; пусто — прочерк. */
	function formatTemp(value?: number): string {
		if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
		return value.toFixed(2).replace('.', ',');
	}
</script>

{#if events.length > 0}
	<div class="flex flex-col">
		{#each events as event (event.index)}
			{@const verdict = event.index === 1 ? predecVerdict(event.td2) : null}
			<div class="border-base-content/10 border-b py-1.5 last:border-b-0">
				<div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
					<span class="min-w-0 text-xs leading-snug">
						Предекремент №{event.index}: ТД1 {formatTemp(event.td1)} °C, ТД2
						{formatTemp(event.td2)} °C
					</span>
					<span class="text-sm font-semibold"
						>{verdict ? VERDICT_LABEL[verdict] : event.index === 1 ? 'нет данных' : '—'}</span
					>
				</div>
				{#if event.count > 1}
					<p class="text-warning text-xs font-semibold">{event.count} срабатываний за интервал</p>
				{/if}
				{#if verdict}
					<p class="text-base-content/60 text-xs leading-snug">{predecVerdictHint(verdict)}</p>
				{/if}
			</div>
		{/each}
		{#if events.length > 1 && events.some((event) => event.index === 1)}
			<p class="text-base-content/60 mt-1 text-xs leading-snug">
				Оценка 92–94 °C относится к первому зафиксированному предекременту; для следующих показана
				только температура.
			</p>
		{/if}
	</div>
{:else}
	<p class="text-base-content/60 text-sm">Пока не было</p>
{/if}
