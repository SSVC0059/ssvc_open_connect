<script module lang="ts">
	// Счётчик для id без `$props.id()`: компонент может использоваться несколько
	// раз на странице, а `<label for>` обязан быть уникальным.
	let fieldCounter = 0;
</script>

<script lang="ts">
	/**
	 * Числовое поле калькулятора: подпись, единица, подсказка и ошибка.
	 *
	 * Без бизнес-логики: не проверяет диапазоны и не знает про модель. Текст
	 * ошибки и подсказки передаёт вызывающий шаг, подписи берутся из
	 * `calculatorLabels`.
	 *
	 * Контрол — компонент DaisyUI (`.input`): у поля всегда есть рамка и фон,
	 * единица живёт внутри правого края поля, состояние ошибки — `input-error`.
	 */
	import Field from '$lib/components/ui/Field.svelte';

	interface Props {
		label: string;
		value?: number;
		id?: string;
		unit?: string;
		hint?: string;
		error?: string;
		min?: number;
		max?: number;
		step?: number | 'any';
		disabled?: boolean;
		required?: boolean;
		readonly?: boolean;
		placeholder?: string;
		name?: string;
		/**
		 * Путь поля профиля для навигации «Перейти» (Task 13).
		 *
		 * Атрибут `data-field` на корне поля позволяет шагу «Проверка» найти
		 * поле после смены шага, не зная структуру компонента.
		 */
		dataField?: string;
	}

	let {
		label,
		value = $bindable(0),
		id,
		unit,
		hint,
		error,
		min,
		max,
		step = 'any',
		disabled = false,
		required = false,
		readonly = false,
		placeholder,
		name,
		dataField
	}: Props = $props();

	const inputId = id ?? `calc-field-${++fieldCounter}`;

	/**
	 * Запись значения без «пустого» null.
	 *
	 * `bind:value` на `<input type="number">` пишет в модель `null`, когда поле
	 * очищено. Модель и режимы шага «Фракции» читают число (`targetFlowMlh > 0`),
	 * поэтому очистка поля переключала режим и уничтожала поле, в которое
	 * печатают. Пустое поле считаем промежуточным состоянием ввода и оставляем
	 * в модели последнее число; цифры пишем как обычно.
	 */
	function handleInput(event: Event & { currentTarget: HTMLInputElement }): void {
		if (event.currentTarget.value === '') {
			return;
		}
		const next = event.currentTarget.valueAsNumber;
		if (Number.isFinite(next)) {
			value = next;
		}
	}
</script>

<Field id={inputId} {label} {hint} {error} {required} {dataField}>
	{#snippet children({ describedBy })}
		<label
			class="input w-full"
			class:input-error={!!error}
			class:bg-base-200={readonly}
			class:cursor-not-allowed={readonly}
		>
			<input
				id={inputId}
				type="number"
				{name}
				{min}
				{max}
				{step}
				{disabled}
				{required}
				{readonly}
				{placeholder}
				{value}
				oninput={handleInput}
				aria-invalid={error ? 'true' : undefined}
				aria-describedby={describedBy}
			/>
			{#if unit}
				<span class="label">{unit}</span>
			{/if}
		</label>
	{/snippet}
</Field>
