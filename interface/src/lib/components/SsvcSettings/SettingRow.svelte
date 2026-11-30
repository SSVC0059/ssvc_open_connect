<script lang="ts">
	/**
	 * Строка настройки: подпись слева, значение или контрол справа.
	 *
	 * Одна типографика на всю вкладку «Общие»: подпись `text-sm`, значение
	 * приглушённое не бывает — его задаёт контрол, разделитель строки —
	 * `border-base-content/10`. Подсказка идёт второй строкой на всю ширину,
	 * чтобы длинный текст не сжимал значение.
	 */
	import type { Snippet } from 'svelte';

	interface Props {
		label: string;
		/** Пояснение под строкой: ограничения API, поведение прошивки. */
		hint?: string;
		/** Имя поля `PUT /rest/settings`: по нему строку находят тесты и e2e. */
		field?: string;
		children: Snippet;
	}

	let { label, hint, field, children }: Props = $props();
</script>

<div
	class="border-base-content/10 flex flex-col justify-center gap-1 border-b py-2 last:border-b-0"
	data-setting={field}
>
	<div class="flex min-h-8 items-center justify-between gap-3">
		<span class="min-w-0 text-sm leading-snug">{label}</span>
		<div class="flex shrink-0 items-center gap-1">
			{@render children()}
		</div>
	</div>
	{#if hint}
		<p class="text-base-content/60 text-xs leading-snug">{hint}</p>
	{/if}
</div>
