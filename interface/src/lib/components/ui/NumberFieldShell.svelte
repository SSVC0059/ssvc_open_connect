<script lang="ts">
	/**
	 * Оболочка числового поля: «−», контрол по центру, «+».
	 *
	 * Один каркас на `NumberInput` и `TimeInput`: раньше каждый нёс свою копию
	 * этих стилей, и они разошлись — у поля времени внутренний отступ был 8 px
	 * против 2 px у числового, из-за чего поля в одной колонке имели разную
	 * ширину текста.
	 */
	import type { Snippet } from 'svelte';

	interface Props {
		onDecrement: () => void;
		onIncrement: () => void;
		disabled?: boolean;
		children: Snippet;
	}

	let { onDecrement, onIncrement, disabled = false, children }: Props = $props();
</script>

<div class="number-input-wrapper">
	<button class="control-button" type="button" onclick={onDecrement} {disabled} aria-label="Уменьшить">
		−
	</button>
	<div class="input-unit-container">
		{@render children()}
	</div>
	<button class="control-button" type="button" onclick={onIncrement} {disabled} aria-label="Увеличить">
		+
	</button>
</div>

<style>
	/*
	 * Ширина одна на все контролы мастера: `select` рядом с числовым полем
	 * был на 20 px уже, и правый край строк не совпадал.
	 */
	.number-input-wrapper {
		display: flex;
		align-items: center;
		gap: 4px;
		width: 11rem;
		max-width: 100%;
		margin: 0;
	}

	.input-unit-container {
		display: flex;
		align-items: center;
		flex-grow: 1;
		min-width: 0;
		border: 1px solid var(--border-color);
		border-radius: 4px;
		background-color: var(--input-bg);
		height: 36px;
		overflow: hidden;
	}

	.input-unit-container :global(.input-field) {
		flex-grow: 1;
		min-width: 0;
		width: 100%;
		height: 100%;
		box-sizing: border-box;
		border: none;
		background: transparent;
		color: var(--text-color);
		text-align: center;
		padding: 0 8px;
		font-size: 16px;
	}

	.control-button {
		width: 36px;
		height: 36px;
		border: 1px solid var(--border-color);
		background-color: var(--secondary-bg);
		border-radius: 4px;
		font-size: 20px;
		font-weight: bold;
		color: var(--text-color);
		cursor: pointer;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		line-height: 1;
	}

	.control-button:hover:not(:disabled) {
		background-color: var(--hover-bg);
	}
</style>
