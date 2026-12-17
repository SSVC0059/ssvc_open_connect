<script lang="ts">
	import Pencil from '~icons/tabler/pencil';
	import { focusTrap } from '$lib/actions/focusTrap';
	import { fly } from 'svelte/transition';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';

	import Portal from 'svelte-portal';

	type NumberSettingValue = {
		name: string;
		value: number;
		step?: number;
		unit?: string;
		precision?: number;
		min?: number;
		max?: number;
		/** Контракт API принимает только целое значение. */
		integer?: boolean;
	};

	let {
		values: initialValues,
		onSave,
		showValue = true,
		disabled = false,
		formatValue = (value: number) => String(value),
		validate,
		validationMessage = 'Значение не соответствует ограничениям API',
		children
	} = $props<{
		values: NumberSettingValue[];
		onSave: (values: NumberSettingValue[]) => void;
		showValue?: boolean;
		/** Режим только чтения: кнопка правки недоступна, окно не открывается. */
		disabled?: boolean;
		/**
		 * Как показать значение в строке настройки. По умолчанию — как есть;
		 * новые экраны передают русскую запись (`0,12` вместо `0.12`).
		 */
		formatValue?: (value: number) => string;
		/**
		 * Дополнительная проверка связи нескольких полей, например
		 * «время открытия ≤ период». Вызывается вместе с min/max.
		 */
		validate?: (values: Array<{ value: number }>) => boolean;
		/** Пояснение, если `validate` вернул false. */
		validationMessage?: string;
		children?: any;
	}>();

	let isEditing = $state(false);
	let draftValues = $state(
		initialValues.map((item: NumberSettingValue) => ({ ...item }))
	);
	// Индексы полей, которые пользователь очистил: пустое поле — промежуточное
	// состояние ввода (например, при наборе «-1»), но сохранять его нельзя.
	let emptyFields = $state(initialValues.map(() => false));

	type OutOfBounds = {
		belowMin: boolean;
		aboveMax: boolean;
	};

	// Режим «Только чтение» могли включить при открытом окне: закрываем его,
	// чтобы «Сохранить» не отправило заведомо отклоняемую правку.
	$effect(() => {
		if (disabled) {
			isEditing = false;
		}
	});

	$effect(() => {
		if (!isEditing) return;

		const originalOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';

		return () => {
			document.body.style.overflow = originalOverflow;
		};
	});

	function isValueOutOfBounds(value: number, min?: number, max?: number): OutOfBounds {
		return {
			belowMin: min !== undefined && value < min,
			aboveMax: max !== undefined && value > max
		};
	}

	function isIntegerInvalid(item: { value: number; integer?: boolean }): boolean {
		return Boolean(item.integer) && !Number.isInteger(item.value);
	}

	function isItemInvalid(item: {
		value: number;
		min?: number;
		max?: number;
		integer?: boolean;
	}): boolean {
		if (!Number.isFinite(item.value)) return true;
		const bounds = isValueOutOfBounds(item.value, item.min, item.max);
		return bounds.belowMin || bounds.aboveMax || isIntegerInvalid(item);
	}

	function validateAllFields(): boolean {
		const withinBounds = draftValues.every(
			(item: NumberSettingValue, index: number) => !emptyFields[index] && !isItemInvalid(item)
		);
		if (!withinBounds) return false;
		return validate ? validate(draftValues) : true;
	}

	function resetDraft() {
		draftValues = initialValues.map((item: NumberSettingValue) => ({ ...item }));
		emptyFields = initialValues.map(() => false);
	}

	function openModal() {
		if (disabled) return;
		isEditing = true;
		resetDraft(); // Сбрасываем значения при открытии
	}

	function handleSave() {
		if (validateAllFields()) {
			onSave(draftValues);
			isEditing = false;
		}
	}

	function handleCancel() {
		resetDraft();
		isEditing = false;
	}

	function handleInputChange(index: number, event: Event) {
		const target = event.target as HTMLInputElement;
		const raw = target.value.trim();
		if (raw === '') {
			emptyFields[index] = true;
			return;
		}
		const next = Number(raw);
		if (Number.isFinite(next)) {
			emptyFields[index] = false;
			draftValues[index].value = next;
		}
	}</script>

{#if isEditing}
	<Portal>
		<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
			<button
				type="button"
				class="absolute inset-0 bg-black/40 backdrop-blur-sm"
				aria-label="Закрыть окно изменения"
				onclick={handleCancel}
			></button>

			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="edit-numbers-title"
				class="border-base-content/10 bg-base-100 relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-2xl border p-4 shadow-2xl"
				transition:fly={{ y: 50, duration: 200 }}
				use:focusTrap
			>
				<h2 id="edit-numbers-title" class="text-lg font-semibold">
					{initialValues.length > 1 ? 'Изменение переменных' : 'Изменение переменной'}
				</h2>

				<div class="grid gap-3">
					{#each draftValues as item, i (item.name + i)}
						{@const notNumber = emptyFields[i] || !Number.isFinite(item.value)}
						{@const bounds = isValueOutOfBounds(item.value, item.min, item.max)}
						{@const integerInvalid = !notNumber && isIntegerInvalid(item)}
						{@const invalid = notNumber || bounds.belowMin || bounds.aboveMax || integerInvalid}
						<div class="grid gap-1.5">
							<label class="text-sm font-medium" for={`input-${i}`}>{item.name}</label>
							<label class="input w-full" class:input-error={invalid}>
								<input
									id={`input-${i}`}
									type="number"
									value={item.value}
									oninput={(e) => handleInputChange(i, e)}
									step={item.step ?? 1}
									min={item.min}
									max={item.max}
									aria-invalid={invalid ? 'true' : undefined}
								/>
								{#if item.unit}
									<span class="label">{item.unit}</span>
								{/if}
							</label>
							{#if item.precision !== undefined}
								<p class="text-base-content/60 text-xs">Точность: {item.precision} знак после запятой</p>
							{/if}
							{#if item.min !== undefined || item.max !== undefined}
								<p class="text-xs {invalid ? 'text-error' : 'text-base-content/60'}">
									Допустимый диапазон:
									{#if item.min !== undefined}{formatValue(item.min)}{:else}—{/if}
									до
									{#if item.max !== undefined}{formatValue(item.max)}{:else}—{/if}
									{#if bounds.belowMin}
										<span class="font-medium">(ниже минимума)</span>
									{:else if bounds.aboveMax}
										<span class="font-medium">(выше максимума)</span>
									{/if}
								</p>
							{/if}
							{#if notNumber}
								<p class="text-error text-xs">Введите число</p>
							{:else if integerInvalid}
								<p class="text-error text-xs">Требуется целое значение</p>
							{/if}
						</div>
					{/each}
				</div>

				{#if validate && !validate(draftValues)}
					<p class="text-error text-xs">{validationMessage}</p>
				{/if}

				<div class="border-base-content/10 flex justify-end gap-2 border-t pt-3">
					<button
						class="btn btn-primary btn-sm"
						onclick={handleSave}
						disabled={!validateAllFields()}
					>
						<Check class="size-4" />
						<span>Сохранить</span>
					</button>
					<button class="btn btn-ghost btn-sm" onclick={handleCancel}>
						<Cancel class="size-4" />
						<span>Отменить</span>
					</button>
				</div>
			</div>
		</div>
	</Portal>
{/if}

<div class="values-container">
	<!-- showValue={false} — значения показывает вызывающий экран строкой: тогда
	     и единицы здесь не нужны, иначе рядом с подписью висит «мл/ч мл/ч мл/ч». -->
	{#if showValue}
		{#each initialValues as { name, value, unit }}
			<div class="value-item">
				<span class="value-text">{formatValue(value)}</span>
				{#if unit}
					<span class="value-unit">{unit}</span>
				{/if}
			</div>
		{/each}
	{/if}

	{#if children}
		<button
			class="edit-button"
			onclick={openModal}
			disabled={disabled}
			title={disabled ? 'Режим только чтения' : undefined}
			aria-label="Изменить значение"
		>
			{@render children()}
		</button>
	{:else}
		<button
			class="edit-button"
			onclick={openModal}
			disabled={disabled}
			title={disabled ? 'Режим только чтения' : undefined}
			aria-label="Изменить значение"
		>
			<Pencil class="size-4" />
		</button>
	{/if}
</div>
