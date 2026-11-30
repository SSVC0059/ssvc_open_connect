<script module lang="ts">
	let segmentCounter = 0;
</script>

<script lang="ts">
	/**
	 * Сегментированный переключатель: явный выбор режима вместо двух полей,
	 * которые очищают друг друга (план §5.3).
	 *
	 * Без бизнес-логики: только radio-группа с подписью и подсказкой.
	 * Внешний вид — DaisyUI `tabs tabs-box`: у выбранного сегмента есть
	 * заливка и тень, у остальных — приглушённый текст.
	 */

	interface SegmentOption {
		readonly value: string | number;
		readonly label: string;
		readonly disabled?: boolean;
		readonly title?: string;
	}

	interface Props {
		label: string;
		options: readonly SegmentOption[];
		value?: string | number;
		name?: string;
		hint?: string;
		disabled?: boolean;
		/** Путь поля профиля для навигации «Перейти» (атрибут `data-field`). */
		dataField?: string;
		/**
		 * Вызывается после выбора варианта.
		 *
		 * Событие нужно шагу 3: режим хранится не отдельным полем, а выводится
		 * моделью из значения (`targetFlowMlh = 0` и т. п.), поэтому компонент
		 * отдаёт выбор наружу, а не только обновляет `value`.
		 */
		onchange?: (value: string | number) => void;
	}

	let {
		label,
		options,
		value = $bindable(''),
		name,
		hint,
		disabled = false,
		dataField,
		onchange
	}: Props = $props();

	const radioName = name ?? `calc-segment-${++segmentCounter}`;
	const hintId = `${radioName}-hint`;
</script>

<fieldset
	class="grid min-w-0 gap-1.5 border-0 p-0"
	{disabled}
	data-field={dataField}
	aria-describedby={hint ? hintId : undefined}
>
	<legend class="text-sm leading-none font-medium">{label}</legend>

	<div class="tabs tabs-box w-fit">
		{#each options as option (option.value)}
			<input
				class="tab"
				type="radio"
				name={radioName}
				value={option.value}
				disabled={option.disabled}
				checked={value === option.value}
				aria-label={option.label}
				title={option.title}
				onchange={() => {
					value = option.value;
					onchange?.(option.value);
				}}
			/>
		{/each}
	</div>

	{#if hint}
		<p class="text-base-content/60 text-xs leading-snug" id={hintId}>{hint}</p>
	{/if}
</fieldset>
