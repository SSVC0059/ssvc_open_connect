<script lang="ts">
	import Pencil from '~icons/tabler/pencil';
	import { focusTrap } from '$lib/actions/focusTrap';
	import { fly } from 'svelte/transition';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';

	import Portal from 'svelte-portal';

	let {
		values: initialValues,
		onSave,
		showValue = true,
		disabled = false,
		formatValue = (value: number) => String(value),
		children
	} = $props<{
		values: Array<{
			name: string;
			value: number;
			step?: number;
			unit?: string;
			precision?: number;
			min?: number;
			max?: number;
		}>;
		onSave: (
			values: Array<{
				name: string;
				value: number;
				step?: number;
				unit?: string;
				precision?: number;
				min?: number;
				max?: number;
			}>
		) => void;
		showValue?: boolean;
		/** Режим только чтения: кнопка правки недоступна, окно не открывается. */
		disabled?: boolean;
		/**
		 * Как показать значение в строке настройки. По умолчанию — как есть;
		 * новые экраны передают русскую запись (`0,12` вместо `0.12`).
		 */
		formatValue?: (value: number) => string;
		children?: any;
	}>();

	let isEditing = $state(false);
	let draftValues = $state([...initialValues]);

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

	function validateAllFields(): boolean {
		return draftValues.every((item) => {
			const bounds = isValueOutOfBounds(item.value, item.min, item.max);
			return !bounds.belowMin && !bounds.aboveMax;
		});
	}

	function openModal() {
		if (disabled) return;
		isEditing = true;
		draftValues = [...initialValues]; // Сбрасываем значения при открытии
	}

	function handleSave() {
		if (validateAllFields()) {
			onSave(draftValues);
			isEditing = false;
		}
	}

	function handleCancel() {
		draftValues = [...initialValues];
		isEditing = false;
	}

	function handleInputChange(index: number, event: Event) {
		const target = event.target as HTMLInputElement;
		const newValue = parseFloat(target.value);
		if (!isNaN(newValue)) {
			draftValues[index].value = newValue;
		}
	}
</script>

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
					{#each draftValues as { name, value, step, unit, precision, min, max }, i (name + i)}
						{@const bounds = isValueOutOfBounds(value, min, max)}
						{@const invalid = bounds.belowMin || bounds.aboveMax}
						<div class="grid gap-1.5">
							<label class="text-sm font-medium" for={`input-${i}`}>{name}</label>
							<label class="input w-full" class:input-error={invalid}>
								<input
									id={`input-${i}`}
									type="number"
									{value}
									oninput={(e) => handleInputChange(i, e)}
									step={step ?? 1}
									{min}
									{max}
									aria-invalid={invalid ? 'true' : undefined}
								/>
								{#if unit}
									<span class="label">{unit}</span>
								{/if}
							</label>
							{#if precision !== undefined}
								<p class="text-base-content/60 text-xs">Точность: {precision} знак после запятой</p>
							{/if}
							{#if min !== undefined || max !== undefined}
								<p class="text-xs {invalid ? 'text-error' : 'text-base-content/60'}">
									Допустимый диапазон:
									{#if min !== undefined}{formatValue(min)}{:else}—{/if}
									до
									{#if max !== undefined}{formatValue(max)}{:else}—{/if}
									{#if bounds.belowMin}
										<span class="font-medium">(ниже минимума)</span>
									{:else if bounds.aboveMax}
										<span class="font-medium">(выше максимума)</span>
									{/if}
								</p>
							{/if}
						</div>
					{/each}
				</div>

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
