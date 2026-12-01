<script lang="ts">
	/**
	 * Оболочка числового поля: «−», контрол по центру, «+».
	 *
	 * Один каркас на `NumberInput` и `TimeInput`: раньше каждый нёс свою копию
	 * этих стилей, и они разошлись — у поля времени внутренний отступ был 8 px
	 * против 2 px у числового, из-за чего поля в одной колонке имели разную
	 * ширину текста.
	 *
	 * `repeatable` включает автоповтор при удержании: таймер шагов на телефоне
	 * иначе приходится нажимать десятки раз (06:15:00 при шаге 300 с — это 75
	 * нажатий «−»).
	 */
	import type { Snippet } from 'svelte';

	interface Props {
		onDecrement: () => void;
		onIncrement: () => void;
		disabled?: boolean;
		/** Повторять действие, пока кнопка удерживается. */
		repeatable?: boolean;
		children: Snippet;
	}

	let { onDecrement, onIncrement, disabled = false, repeatable = false, children }: Props = $props();

	/** Задержка до первого повтора и интервал последующих. */
	const REPEAT_DELAY_MS = 450;
	const REPEAT_INTERVAL_MS = 80;

	let repeatDelay: ReturnType<typeof setTimeout> | null = null;
	let repeatInterval: ReturnType<typeof setInterval> | null = null;
	/**
	 * Шаг уже сделан на `pointerdown`. Завершающий `click` того же нажатия
	 * не должен добавить второй, поэтому он гасится здесь.
	 */
	let pointerHandled = false;

	function stopRepeat(): void {
		if (repeatDelay !== null) {
			clearTimeout(repeatDelay);
			repeatDelay = null;
		}
		if (repeatInterval !== null) {
			clearInterval(repeatInterval);
			repeatInterval = null;
		}
	}

	/** Нажатие указателем: один шаг сразу, дальше — автоповтор. */
	function press(action: () => void): void {
		if (disabled) return;
		pointerHandled = true;
		action();
		if (!repeatable) return;

		stopRepeat();
		repeatDelay = setTimeout(() => {
			repeatDelay = null;
			repeatInterval = setInterval(action, REPEAT_INTERVAL_MS);
		}, REPEAT_DELAY_MS);
	}

	/** Клик без указателя (Enter/Space на кнопке) — обычный одиночный шаг. */
	function handleClick(action: () => void): void {
		if (pointerHandled) {
			pointerHandled = false;
			return;
		}
		if (!disabled) action();
	}

	// Уход со страницы или потеря указателя не должны оставить таймер жить.
	$effect(() => () => stopRepeat());
</script>

<div class="number-input-wrapper">
	<button
		class="control-button"
		type="button"
		onclick={() => handleClick(onDecrement)}
		onpointerdown={() => press(onDecrement)}
		onpointerup={stopRepeat}
		onpointerleave={stopRepeat}
		onpointercancel={stopRepeat}
		{disabled}
		aria-label="Уменьшить"
	>
		−
	</button>
	<div class="input-unit-container">
		{@render children()}
	</div>
	<button
		class="control-button"
		type="button"
		onclick={() => handleClick(onIncrement)}
		onpointerdown={() => press(onIncrement)}
		onpointerup={stopRepeat}
		onpointerleave={stopRepeat}
		onpointercancel={stopRepeat}
		{disabled}
		aria-label="Увеличить"
	>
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
		/* Удержание кнопки не должно выделять текст и тянуть скролл страницы. */
		touch-action: none;
		user-select: none;
	}

	.control-button:hover:not(:disabled) {
		background-color: var(--hover-bg);
	}
</style>
