<script lang="ts">
	/**
	 * Поле пароля с переключателем видимости.
	 *
	 * Кнопка-глаз — настоящий `<button>`, а не SVG с `onclick` и `role="button"`:
	 * так она попадает в порядок Tab и срабатывает с клавиатуры без ручной
	 * обработки Enter/Space (layout-guide §5.7).
	 */
	import Eye from '~icons/tabler/eye';
	import EyeOff from '~icons/tabler/eye-off';

	interface Props {
		value?: string;
		id?: string;
	}

	let { value = $bindable(''), id = '' }: Props = $props();

	let show = $state(false);
	const type = $derived(show ? 'text' : 'password');
</script>

<div class="relative w-full">
	<input
		{type}
		{id}
		class="input input-bordered w-full pr-10"
		{value}
		oninput={(event) => (value = event.currentTarget.value)}
	/>

	<button
		type="button"
		class="btn btn-ghost btn-xs btn-square absolute inset-y-1 right-1"
		aria-label={show ? 'Скрыть пароль' : 'Показать пароль'}
		title={show ? 'Скрыть пароль' : 'Показать пароль'}
		aria-pressed={show}
		onclick={() => (show = !show)}
	>
		{#if show}
			<EyeOff class="size-4 shrink-0" aria-hidden="true" />
		{:else}
			<Eye class="size-4 shrink-0" aria-hidden="true" />
		{/if}
	</button>
</div>
