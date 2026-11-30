<script lang="ts">
	/**
	 * Заголовок раздела на плоской странице: капс, приглушённый цвет, действие справа.
	 *
	 * С `expanded` + `onToggle` весь заголовок становится кнопкой раскрытия
	 * секции. Так действия соседних колонок на двухколоночных экранах стоят
	 * на одной линии, хотя сами колонки остаются разной высоты: кнопка внизу
	 * колонки разъезжалась по высоте с соседней.
	 */
	import type { Snippet } from 'svelte';
	import ChevronDown from '~icons/tabler/chevron-down';

	interface Props {
		/** `h2` по умолчанию, `h3` — для вложенных разделов. */
		level?: 2 | 3;
		hint?: string;
		/** Действие справа: кнопка, счётчик, бейдж. */
		actions?: Snippet;
		/** Раскрытие секции; вместе с `onToggle` включает режим переключателя. */
		expanded?: boolean;
		expandLabel?: string;
		collapseLabel?: string;
		onToggle?: () => void;
		children: Snippet;
	}

	let {
		level = 2,
		hint,
		actions,
		expanded,
		expandLabel = 'Показать настройки',
		collapseLabel = 'Скрыть настройки',
		onToggle,
		children
	}: Props = $props();

	const toggleable = $derived(expanded !== undefined && !!onToggle);
	const titleClass = 'text-base-content/50 text-xs font-semibold tracking-wide uppercase';
	const contentClass = 'flex min-w-0 flex-col gap-0.5';
</script>

<!--
	`flex-nowrap`: действие в одной строке с заголовком. При `flex-wrap` кнопка
	на узком экране уезжала вниз и между заголовком и действием появлялась полоса.
-->
<div class="border-base-content/10 flex items-start justify-between gap-x-4">
	{#snippet title()}
		<span class={contentClass}>
			{#if level === 3}
				<h3 class={titleClass}>{@render children()}</h3>
			{:else}
				<h2 class={titleClass}>{@render children()}</h2>
			{/if}
			{#if hint}
				<p class="text-base-content/60 text-xs leading-snug">{hint}</p>
			{/if}
		</span>
	{/snippet}

	{#if toggleable}
		<button
			type="button"
			class="flex min-w-0 items-start gap-1.5 text-left"
			aria-expanded={expanded}
			onclick={onToggle}
		>
			<ChevronDown
				class="text-base-content/40 mt-0.5 size-3.5 shrink-0 transition-transform duration-200 {expanded
					? 'rotate-180'
					: ''}"
				aria-hidden="true"
			/>
			{@render title()}
		</button>
		<span class="text-base-content/60 shrink-0 self-start text-xs">
			{expanded ? collapseLabel : expandLabel}
		</span>
	{:else}
		{@render title()}
	{/if}

	{#if actions}
		<div class="shrink-0 self-start">{@render actions()}</div>
	{/if}
</div>
