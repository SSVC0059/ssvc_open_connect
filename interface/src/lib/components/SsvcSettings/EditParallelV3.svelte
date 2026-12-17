<script lang="ts">
	import Pencil from '~icons/tabler/pencil';
	import { focusTrap } from '$lib/actions/focusTrap';
	import { fly } from 'svelte/transition';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';

	import Portal from 'svelte-portal';
	import {
		API_LIMITS,
		PARALLEL_V3_RANGES,
		SPEED_OPEN,
		SPEED_PERIOD
	} from '$lib/utils/apiLimits';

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
		// Контракт SSVC 2.2.*: SET parallel_v3 задаёт ровно 4 диапазона.
		// Первый диапазон всегда начинается с 0.0 — его температура
		// игнорируется контроллером. Недостающие диапазоны дополняем закрытым
		// клапаном (открытие 0), лишние отбрасываем.
		const sorted = [...initialPoints]
			.map((point): ParallelPoint => [Number(point[0]), Number(point[1]), Number(point[2])]);
		if (sorted.length > 0) {
			sorted[0] = [0, sorted[0][1], sorted[0][2]];
			const tail = sorted.slice(1).sort((a, b) => a[0] - b[0]);
			sorted.splice(1, sorted.length - 1, ...tail);
		}
		while (sorted.length < PARALLEL_V3_RANGES) {
			const lastTemp = sorted.length > 0 ? sorted[sorted.length - 1][0] : 0;
			sorted.push([Math.min(Math.max(lastTemp, 0), API_LIMITS.parallel_temp.max), 0, 10]);
		}
		if (sorted.length > PARALLEL_V3_RANGES) {
			sorted.length = PARALLEL_V3_RANGES;
		}
		draftPoints = sorted;
	}

	/** Границы колонок: [температура, открытие, период]. */
	const fieldLimits = [
		{ min: API_LIMITS.parallel_temp.min, max: API_LIMITS.parallel_temp.max, step: API_LIMITS.parallel_temp.step },
		{ min: SPEED_OPEN.min, max: SPEED_OPEN.max, step: SPEED_OPEN.step },
		{ min: SPEED_PERIOD.min, max: SPEED_PERIOD.max, step: SPEED_PERIOD.step }
	] as const;

	function withinLimits(value: number, index: number): boolean {
		const limit = fieldLimits[index];
		return value >= limit.min && value <= limit.max;
	}

	function isPointValid(point: ParallelPoint, index: number): boolean {
		return (
			// Температура первого диапазона игнорируется (он всегда 0 °C).
			(index === 0 || withinLimits(point[0], 0)) &&
			withinLimits(point[1], 1) &&
			withinLimits(point[2], 2) &&
			Number.isInteger(point[2]) &&
			// Для parallel_v3 контракт строгий: открытие < периода.
			Math.round(point[1] * 10) / 10 < point[2]
		);
	}

	const hasInvalidPoints = $derived(
		draftPoints.length !== PARALLEL_V3_RANGES ||
			draftPoints.some((point, index) => !isPointValid(point, index))
	);

	// Обработчик сохранения
	function handleSave() {
		if (hasInvalidPoints) return;
		const sorted = [...draftPoints];
		if (sorted.length > 0) {
			sorted[0] = [0, sorted[0][1], sorted[0][2]];
			const tail = sorted.slice(1).sort((a, b) => a[0] - b[0]);
			sorted.splice(1, sorted.length - 1, ...tail);
		}
		onSave(sorted);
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
								{@const pointInvalid = !isPointValid(point, pointIndex)}
								<tr>
									{#each [0, 1, 2] as fieldIndex}
										<td>
											<label class="input input-sm w-full" class:input-error={pointInvalid}>
												<input
													type="number"
													min={fieldLimits[fieldIndex].min}
													max={fieldLimits[fieldIndex].max}
													step={fieldLimits[fieldIndex].step}
													value={point[fieldIndex]}
													disabled={pointIndex === 0 && fieldIndex === 0}
													title={pointIndex === 0 && fieldIndex === 0
														? 'Первый диапазон всегда начинается с 0 °C'
														: undefined}
													oninput={(e) => handlePointChange(pointIndex, fieldIndex, e)}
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

				{#if hasInvalidPoints}
					<p class="text-error text-xs">
						Задаются 4 диапазона: температура до 99,9 °C, открытие до 99,9 с, период
						до 999 с; открытие должно быть меньше периода. Первый диапазон
						начинается с 0 °C.
					</p>
				{/if}

				<div class="border-base-content/10 flex justify-end gap-2 border-t pt-3">
					<button class="btn btn-primary btn-sm" onclick={handleSave} disabled={hasInvalidPoints}>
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
