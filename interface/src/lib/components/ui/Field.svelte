<script lang="ts">
	/**
	 * Анатомия поля формы: подпись над контролом, подсказка и ошибка под ним.
	 *
	 * Один компонент на все элементы ввода, чтобы у полей была общая
	 * типографика и отступы: подпись `text-sm font-medium`, подсказка
	 * `text-xs` приглушённым цветом, ошибка — `text-xs text-error`.
	 *
	 * Контрол приходит сниппетом и получает `describedBy`: его нужно повесить
	 * на `aria-describedby`, чтобы скринридер читал подсказку и ошибку.
	 */
	import type { Snippet } from 'svelte';

	interface Props {
		/** `id` контрола: label, подсказка и ошибка привязаны к нему. */
		id: string;
		label: string;
		hint?: string;
		error?: string;
		required?: boolean;
		/** Путь поля профиля для навигации «Перейти» (атрибут `data-field`). */
		dataField?: string;
		children: Snippet<[{ describedBy: string | undefined }]>;
	}

	let { id, label, hint, error, required = false, dataField, children }: Props = $props();

	const hintId = `${id}-hint`;
	const errorId = `${id}-error`;
	const describedBy = $derived(
		[hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined
	);
</script>

<div class="grid min-w-0 gap-1.5" data-field={dataField}>
	<label class="text-sm leading-none font-medium" for={id}>
		{label}{#if required}<span class="text-error" aria-hidden="true"> *</span>{/if}
	</label>

	{@render children({ describedBy })}

	{#if hint}
		<p id={hintId} class="text-base-content/60 text-xs leading-snug">{hint}</p>
	{/if}
	{#if error}
		<p id={errorId} class="text-error text-xs leading-snug font-medium" role="alert">
			{error}
		</p>
	{/if}
</div>
