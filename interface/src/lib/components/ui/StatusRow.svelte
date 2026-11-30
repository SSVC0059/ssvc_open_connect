<script lang="ts">
	/**
	 * Строка «подпись — значение» для плоских списков.
	 *
	 * Параметр процесса, показание датчика, свойство системы: иконка и подпись
	 * слева, значение справа плотное и табличное. `justify-between` растягивает
	 * пару по ширине контейнера, поэтому там, где колонка шире содержимого,
	 * контейнеру нужен `w-fit` (layout-guide §5.1).
	 */
	import type { Component, Snippet } from 'svelte';

	interface Props {
		label: string;
		/** Иконка перед подписью; размер и цвет задаёт сама строка. */
		icon?: Component;
		/** Единица или уточнение значения, приглушённым цветом. */
		unit?: string;
		/** Подсказка под строкой на всю ширину: ограничения, поведение прошивки. */
		hint?: string;
		/** Якорь для тестов и e2e (`data-setting`). */
		field?: string;
		/** Значение или контрол справа; без него строка показывает `value`. */
		value?: string | number | null;
		/** Вложенный контрол вместо текстового значения. */
		children?: Snippet;
	}

	let { label, icon: Icon, unit, hint, field, value, children }: Props = $props();

	/** Пустое значение не создаёт строку (layout-guide §5.4). */
	const hasValue = $derived(value !== null && value !== undefined && String(value) !== '');
</script>

{#if hasValue || children || hint}
	<div
		class="border-base-content/10 flex flex-col gap-1 border-b py-2 last:border-b-0"
		data-setting={field}
	>
		<div class="flex min-h-8 items-baseline justify-between gap-3">
			<span class="flex min-w-0 items-baseline gap-2">
				{#if Icon}
					<Icon class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
				{/if}
				<span class="text-base-content/60 min-w-0 text-sm leading-snug">{label}</span>
			</span>
			<span class="flex shrink-0 items-baseline gap-1">
				{#if children}
					{@render children()}
				{:else}
					<span class="min-w-0 truncate text-sm font-semibold tabular-nums">{value}</span>
				{/if}
				{#if unit}
					<span class="text-base-content/60 text-xs">{unit}</span>
				{/if}
			</span>
		</div>
		{#if hint}
			<p class="text-base-content/60 text-xs leading-snug">{hint}</p>
		{/if}
	</div>
{/if}
