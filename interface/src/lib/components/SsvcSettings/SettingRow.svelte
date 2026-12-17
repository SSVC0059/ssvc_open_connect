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
		/**
		 * `id` контрола в строке: тогда подпись рендерится `<label for>` и
		 * клик по ней фокусирует/переключает контрол, а у контрола есть
		 * доступное имя. Без `labelFor` подпись остаётся `<span>` (строки с
		 * кнопками/значениями, а не полями ввода).
		 */
		labelFor?: string;
		/** Пояснение под строкой: ограничения API, поведение прошивки. */
		hint?: string;
		/** Имя поля `PUT /rest/settings`: по нему строку находят тесты и e2e. */
		field?: string;
		children: Snippet;
	}

	let { label, labelFor, hint, field, children }: Props = $props();
</script>

<div
	class="border-base-content/10 flex min-w-0 flex-col justify-center gap-1 border-b py-2 last:border-b-0"
	data-setting={field}
>
	<!--
		`flex-wrap` + `ml-auto`: на широком экране подпись слева, контрол справа;
		на узком, когда места не хватает, контрол переносится на следующую
		строку и остаётся прижат вправо, а не вылезает за карточку.
	-->
	<div class="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
		{#if labelFor}
			<label for={labelFor} class="min-w-0 flex-1 basis-40 cursor-pointer text-sm leading-snug">
				{label}
			</label>
		{:else}
			<span class="min-w-0 flex-1 basis-40 text-sm leading-snug">{label}</span>
		{/if}
		<div class="ml-auto flex shrink-0 items-center gap-1">
			{@render children()}
		</div>
	</div>
	{#if hint}
		<p class="text-base-content/60 text-xs leading-snug">{hint}</p>
	{/if}
</div>
