<script lang="ts">
	/**
	 * Карточка-секция формы: заголовок, пояснение и содержимое.
	 *
	 * Все шаги мастера собираются из таких секций, поэтому границы, отступы и
	 * типографика заголовков заданы в одном месте, а не в каждом компоненте.
	 */
	import type { Snippet } from 'svelte';

	interface Props {
		title?: string;
		description?: string;
		/** Дополнительные классы сетки содержимого. */
		contentClass?: string;
		children: Snippet;
	}

	let { title, description, contentClass = '', children }: Props = $props();
</script>

<section class="bg-base-100 border-base-content/10 rounded-xl border p-3 shadow-xs sm:p-4">
	{#if title}
		<header class="mb-3 space-y-0.5">
			<h3 class="text-sm leading-tight font-semibold">{title}</h3>
			{#if description}
				<p class="text-base-content/60 text-sm">{description}</p>
			{/if}
		</header>
	{/if}
	<div class={contentClass}>
		{@render children()}
	</div>
</section>
