<script lang="ts">
	import Pencil from '~icons/tabler/pencil';
	import { focusTrap } from '$lib/actions/focusTrap';
	import { fly } from 'svelte/transition';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';

	import Portal from 'svelte-portal';

	type ParallelPoint = [number, number, number];

	let {
		points: initialPoints,
		onSave,
		disabled = false,
		children
	} = $props<{
		points: Array<[number, number, number]>; // [temperature, valveTime, periodicity]
		onSave: (points: ParallelPoint[]) => void;
		/** Режим только чтения: кнопка правки недоступна, окно не открывается. */
		disabled?: boolean;
		children?: any;
	}>();

	let isEditing = $state(false);
	let draftPoints = $state<Array<[number, number, number]>>([]);

	// Режим «Только чтение» могли включить при открытом окне: закрываем его.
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

	function openModal() {
		if (disabled) return;
		isEditing = true;
		// Сортируем точки по температуре при открытии
		draftPoints = [...initialPoints].sort((a, b) => a[0] - b[0]);
	}

	// Обработчик сохранения
	function handleSave() {
		onSave([...draftPoints].sort((a, b) => a[0] - b[0]));
		isEditing = false;
	}

	// Обработчик отмены
	function handleCancel() {
		draftPoints = [...initialPoints];
		isEditing = false;
	}

	// Обработчик изменения значений
	function handlePointChange(pointIndex: number, fieldIndex: number, event: Event) {
		const target = event.target as HTMLInputElement;
		const newValue = parseFloat(target.value);

		if (!isNaN(newValue)) {
			const newPoints = [...draftPoints];
			const newPoint = [...newPoints[pointIndex]] as [number, number, number];
			newPoint[fieldIndex] = newValue;
			newPoints[pointIndex] = newPoint;
			draftPoints = newPoints;
		}
	}

	// Единицы и подписи полей: подсказка в ячейке и aria-label ввода.
	const fieldUnits = ['°C', 'сек', 'сек'];
	const fieldLabels = ['температура', 'открытие', 'период'];

	// Шаги для полей
	const fieldSteps = [1, 0.1, 1]; // Температура, Время клапана, Периодичность
</script>

{#if isEditing}
	<Portal>
		<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
			<button
				type="button"
				class="absolute inset-0 bg-black/40 backdrop-blur-sm"
				aria-label="Закрыть окно изменения точек"
				onclick={handleCancel}
			></button>

			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="edit-parallel-title"
				class="border-base-content/10 bg-base-100 relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col gap-3 overflow-y-auto rounded-2xl border p-4 shadow-2xl"
				transition:fly={{ y: 50, duration: 200 }}
				use:focusTrap
			>
				<div class="min-w-0">
					<h2 id="edit-parallel-title" class="text-lg font-semibold">Точки параллельного отбора</h2>
					<p class="text-base-content/60 text-sm">
						Каждая строка — участок по температуре куба: чем выше температура, тем меньше период.
					</p>
				</div>

				<div class="overflow-x-auto">
					<table class="table table-sm w-full">
						<thead>
							<tr>
								<th scope="col" class="text-base-content/60 font-medium">Температура</th>
								<th scope="col" class="text-base-content/60 font-medium">Открытие, сек</th>
								<th scope="col" class="text-base-content/60 font-medium">Период, сек</th>
							</tr>
						</thead>
						<tbody>
							{#each draftPoints as point, pointIndex (pointIndex)}
								<tr>
									{#each [0, 1, 2] as fieldIndex}
										<td>
											<label class="input input-sm w-full" class:input-error={false}>
												<input
													type="number"
													max="1000"
													value={point[fieldIndex]}
													oninput={(e) => handlePointChange(pointIndex, fieldIndex, e)}
													step={fieldSteps[fieldIndex]}
													aria-label="Точка {pointIndex + 1}, {fieldLabels[fieldIndex]}"
												/>
												<span class="label">{fieldUnits[fieldIndex]}</span>
											</label>
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<div class="border-base-content/10 flex justify-end gap-2 border-t pt-3">
					<button class="btn btn-primary btn-sm" onclick={handleSave}>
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

<div class="flex items-center gap-2">
	{#if children}
		<button
			class="edit-button"
			onclick={openModal}
			disabled={disabled}
			title={disabled ? 'Режим только чтения' : undefined}
			aria-label="Изменить точки параллельного отбора"
		>
			{@render children()}
		</button>
	{:else}
		<button
			class="edit-button"
			onclick={openModal}
			disabled={disabled}
			title={disabled ? 'Режим только чтения' : undefined}
			aria-label="Изменить точки параллельного отбора"
		>
			<Pencil class="size-4" />
		</button>
	{/if}
</div>
