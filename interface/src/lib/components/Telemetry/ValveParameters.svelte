<script lang="ts">
	/**
	 * Строка этапа отбора: название, состояние и отобранный объём.
	 *
	 * Плоская разметка вместо карточки: этапы идут списком с разделителями,
	 * активный выделен цветом, завершённый показывает «Этап завершён».
	 */
	interface Props {
		n: string;
		vo?: number;
		o?: number;
		p?: number;
		s?: number;
		f?: number;
		active?: boolean;
	}

	let { n, vo = 0, o = 0, p = 0, s = 0, f = 0, active = false }: Props = $props();

	const state = $derived(active ? 'active' : f > 0 ? 'done' : 'not-started');

	const tooltipText = $derived(
		`Параметры клапана\nВремя открытия: ${o} сек\nПериодичность: ${p} сек\nСкорость отбора: ${s} мл/ч\nПропускная способность: ${vo / 100}%`
	);
</script>

{#if state !== 'not-started'}
	<div
		class="border-base-content/10 flex min-w-0 flex-col gap-1 border-b py-2 last:border-b-0"
		class:text-base-content={state === 'active'}
	>
		<div class="flex items-baseline justify-between gap-2">
			<span class="min-w-0 truncate text-sm font-medium {state === 'active' ? '' : 'opacity-70'}">
				{n}
			</span>

			{#if state === 'active'}
				<span class="tooltip tooltip-left shrink-0 whitespace-pre-line" data-tip={tooltipText}>
					<!--
						Раньше здесь стояло «1,50 / 3» без единиц — это читалось
						как «1,5 из 3 литров», хотя речь о времени открытия и
						периоде клапана. Подписываем словом и единицами.
					-->
					<span class="badge badge-primary badge-sm cursor-help tabular-nums">
						{#if o}
							клапан {o.toFixed(2).replace('.', ',')}/{p} с
						{:else}
							клапан закрыт
						{/if}
					</span>
				</span>
			{:else if f > 0}
				<span class="text-success shrink-0 text-xs font-medium">завершён</span>
			{:else}
				<span class="text-base-content/50 shrink-0 text-xs font-medium">не начат</span>
			{/if}
		</div>

		<div class="text-base-content/60 flex items-baseline justify-between gap-2 text-xs">
			<span>Отобрано</span>
			<span class="font-semibold tabular-nums">{f ? f : '—'} мл</span>
		</div>
	</div>
{/if}
