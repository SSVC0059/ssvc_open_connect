<script lang="ts">
	/**
	 * Числовое поле со степперами. Границы и шаг передаются вызывающим:
	 * их значения берутся из `$lib/utils/apiLimits` (спецификация SET 1.10).
	 */
	import NumberFieldShell from '$lib/components/ui/NumberFieldShell.svelte';

	let {
		value = $bindable(),
		step = 1,
		min = -Infinity,
		max = Infinity,
		unit = '',
		placeholder = '',
		disabled = false,
		title = ''
	} = $props<{
		value: number;
		step?: number;
		min?: number;
		max?: number;
		unit?: string;
		placeholder?: string;
		disabled?: boolean;
		title?: string;
	}>();

	function increment() {
		const next = Number((value + step).toPrecision(15));
		if (next <= max) value = next;
	}

	function decrement() {
		const next = Number((value - step).toPrecision(15));
		if (next >= min) value = next;
	}
</script>

<NumberFieldShell onIncrement={increment} onDecrement={decrement} {disabled}>
	<input
		bind:value
		type="number"
		{min}
		{max}
		{step}
		{placeholder}
		{disabled}
		title={title || undefined}
		class="input-field"
	/>
	{#if unit}
		<span class="unit-label">{unit}</span>
	{/if}
</NumberFieldShell>

<style>
	/* Стрелки браузера дублируют кнопки «−»/«+» и выглядят по-разному в темах. */
	.input-field::-webkit-outer-spin-button,
	.input-field::-webkit-inner-spin-button {
		-webkit-appearance: none;
		margin: 0;
	}

	.input-field[type='number'] {
		-moz-appearance: textfield;
		appearance: textfield;
	}

	.unit-label {
		padding-right: 10px;
		color: var(--gray-500);
		font-size: 14px;
		white-space: nowrap;
	}
</style>
