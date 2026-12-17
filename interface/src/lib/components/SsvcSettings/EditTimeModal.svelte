<script lang="ts">
	import Pencil from '~icons/tabler/pencil';
	import { focusTrap } from '$lib/actions/focusTrap';
	import { fly } from 'svelte/transition';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';

	import Portal from 'svelte-portal';

	let {
		seconds,
		onSave,
		max,
		step = 1,
		disabled = false
	} = $props<{
		seconds: number;
		onSave: (seconds: number) => void;
		max?: number;
		step?: number;
		/** Режим только чтения: кнопка правки недоступна, окно не открывается. */
		disabled?: boolean;
	}>();

	let isEditing = $state(false);
	let draftTime = $state({ h: 0, m: 0, s: 0 });
	let showSeconds = $state(true);
	let hourStep = $state(1);
	let minuteStep = $state(1);

	// Режим «Только чтение» могли включить при открытом окне: закрываем его.
	$effect(() => {
		if (disabled) {
			isEditing = false;
		}
	});

	$effect(() => {
		// Обновляем вычисляемые свойства при изменении step
		showSeconds = step < 60 || step % 60 !== 0;
		hourStep = Math.floor(step / 3600) || 1;
		minuteStep = Math.floor((step % 3600) / 60) || (step >= 60 ? 1 : 0);
	});

	const parseTime = (totalSeconds: number) => {
		let value = Math.max(0, Math.floor(totalSeconds));
		// Секунды скрыты при шаге ≥ 60 с: значение не должно молча теряться
		// (например, 30 с при шаге 60 показывались как 00:00:00).
		if (!showSeconds && step > 0) {
			value = Math.round(value / step) * step;
		}
		return {
			h: Math.floor(value / 3600),
			m: Math.floor((value % 3600) / 60),
			s: showSeconds ? value % 60 : 0
		};
	};

	const isInvalid = $derived({
		h: draftTime.h < 0,
		m: draftTime.m < 0 || draftTime.m > 59,
		s: draftTime.s < 0 || draftTime.s > 59
	});

	const formatTime = (value: number) => value.toString().padStart(2, '0');

	const validateTime = (time: { h: number; m: number; s: number }) => {
		const totalSeconds = time.h * 3600 + time.m * 60 + time.s;
		return {
			exceedsMax: max !== undefined && totalSeconds > max,
			notMultiple: totalSeconds % step !== 0
		};
	};

	const validation = $derived(validateTime(draftTime));
	const hasErrors = $derived(
		isInvalid.h || isInvalid.m || isInvalid.s || validation.exceedsMax || validation.notMultiple
	);

	function handleTimeChange(field: 'h' | 'm' | 's', value: number) {
		draftTime[field] = value;
		const total = draftTime.h * 3600 + draftTime.m * 60 + draftTime.s;
		if (step && total % step !== 0) {
			// Корректируем до ближайшего кратного значения
			const adjusted = Math.round(total / step) * step;
			draftTime = parseTime(adjusted);
		}
	}

	const formatStepMessage = () => {
		if (step >= 3600) {
			const hours = Math.floor(step / 3600);
			const minutes = Math.floor((step % 3600) / 60);
			return `${step} секундам (${hours}ч ${minutes}м)`;
		} else if (step >= 60) {
			return `${step} секундам (${Math.floor(step / 60)}м)`;
		}
		return `${step} секундам`;
	};

	let bodyOverflow = '';
	$effect(() => {
		if (isEditing) {
			bodyOverflow = document.body.style.overflow;
			document.body.style.overflow = 'hidden';
		} else {
			document.body.style.overflow = bodyOverflow;
		}
	});
</script>

{#if isEditing}
	<Portal>
		<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
			<button
				type="button"
				class="absolute inset-0 bg-black/40 backdrop-blur-sm"
				aria-label="Закрыть окно изменения времени"
				onclick={() => (isEditing = false)}
			></button>

			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="edit-time-title"
				class="border-base-content/10 bg-base-100 relative z-10 flex w-full max-w-md flex-col gap-3 rounded-2xl border p-4 shadow-2xl"
				transition:fly={{ y: 50, duration: 200 }}
				use:focusTrap
			>
				<h2 id="edit-time-title" class="text-lg font-semibold">Изменение времени</h2>

				<div class="flex items-end justify-center gap-2">
					<label class="grid gap-1 text-center">
						<span class="text-xs font-medium">Часы</span>
						<input
							type="number"
							bind:value={draftTime.h}
							step={hourStep}
							min="0"
							class="input input-bordered input-sm w-20 text-center"
							class:input-error={isInvalid.h || validation.exceedsMax}
						/>
					</label>
					<label class="grid gap-1 text-center">
						<span class="text-xs font-medium">Минуты</span>
						<input
							type="number"
							bind:value={draftTime.m}
							step={minuteStep}
							min="0"
							max="59"
							class="input input-bordered input-sm w-20 text-center"
							class:input-error={isInvalid.m || validation.exceedsMax}
						/>
					</label>
					<label class="grid gap-1 text-center">
						<span class="text-xs font-medium">Секунды</span>
						<input
							type="number"
							bind:value={draftTime.s}
							{step}
							min="0"
							max="59"
							class="input input-bordered input-sm w-20 text-center"
							class:input-error={isInvalid.s}
						/>
					</label>
				</div>

				<p class="text-xs {validation.notMultiple ? 'text-error' : 'text-base-content/60'}">
					Значение должно быть кратно {formatStepMessage()}
				</p>

				<div class="border-base-content/10 flex justify-end gap-2 border-t pt-3">
					<button
						class="btn btn-primary btn-sm"
						onclick={() => {
							if (!hasErrors) {
								onSave(draftTime.h * 3600 + draftTime.m * 60 + draftTime.s);
								isEditing = false;
							}
						}}
						disabled={hasErrors}
					>
						<Check class="size-4" />
						<span>Сохранить</span>
					</button>
					<button
						class="btn btn-ghost btn-sm"
						onclick={() => {
							isEditing = false;
						}}
					>
						<Cancel class="size-4" />
						<span>Отменить</span>
					</button>
				</div>
			</div>
		</div>
	</Portal>
{/if}

<div class="values-container">
	<span class="value-text">
		{formatTime(parseTime(seconds).h)}:
		{formatTime(parseTime(seconds).m)}:
		{formatTime(parseTime(seconds).s)}
	</span>
	<button
		class="edit-button"
		aria-label="Изменить время"
		disabled={disabled}
		title={disabled ? 'Режим только чтения' : undefined}
		onclick={() => {
			if (disabled) return;
			draftTime = parseTime(seconds);
			isEditing = true;
		}}
	>
		<Pencil class="size-4" />
	</button>
</div>
