<script lang="ts">
	import { focusTrap } from '$lib/actions/focusTrap';
	import { fly } from 'svelte/transition';
	import Portal from 'svelte-portal';

	let {
		show,
		currentValue,
		onSave,
		onClose
	}: {
		show: boolean;
		currentValue: number;
		onSave: (thresholds: { min: number; dangerous: number; critical: number }) => void;
		onClose: () => void;
	} = $props();

	let dangerousOffset = $state(0);
	let criticalOffset = $state(0);
	let offsetUnit = $state('Pa');

	const units = {
		Pa: 1,
		kPa: 1000,
		hPa: 100,
		bar: 100000,
		mbar: 100,
		atm: 101325,
		mmhg: 133.322
	};

	function convertToPa(value: number, unit: keyof typeof units): number {
		return value * units[unit];
	}

	let thresholds = $derived.by(() => {
		const dangerousPa = convertToPa(dangerousOffset, offsetUnit as keyof typeof units);
		const criticalPa = convertToPa(criticalOffset, offsetUnit as keyof typeof units);

		const min = currentValue;
		const dangerous = min + dangerousPa / units.mmhg; // Конвертируем обратно в ммРс
		const critical = min + criticalPa / units.mmhg;

		return { min, dangerous, critical };
	});

	function handleSave() {
		onSave({
			min: parseFloat(thresholds.min.toFixed(2)),
			dangerous: parseFloat(thresholds.dangerous.toFixed(2)),
			critical: parseFloat(thresholds.critical.toFixed(2))
		});
	}

	$effect(() => {
		if (!show) return;

		const handleKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				onClose();
			}
		};

		window.addEventListener('keydown', handleKeydown);

		return () => {
			window.removeEventListener('keydown', handleKeydown);
		};
	});
</script>

{#if show}
	<Portal>
		<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
			<button
				type="button"
				class="absolute inset-0 bg-black/40 backdrop-blur-sm"
				aria-label="Закрыть авторасчёт порогов"
				onclick={onClose}
			></button>

			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="threshold-calculator-title"
				class="border-base-content/10 bg-base-100 relative z-10 flex w-full max-w-md flex-col gap-3 rounded-2xl border p-4 shadow-2xl"
				transition:fly={{ y: 50, duration: 200 }}
				use:focusTrap
			>
				<h2 id="threshold-calculator-title" class="text-lg font-semibold">Авторасчёт порогов</h2>
				<p class="text-base-content/60 text-sm">
					Текущее значение
					<strong class="text-base-content">{currentValue.toFixed(2)} ммРс</strong> будет установлено
					как минимальный порог.
				</p>

				<div class="grid gap-3">
					<label class="grid gap-1">
						<span class="text-sm font-medium">Отклонение «Предупреждение»</span>
						<input
							id="dangerous-offset"
							type="number"
							bind:value={dangerousOffset}
							class="input input-bordered input-sm w-full"
						/>
					</label>

					<label class="grid gap-1">
						<span class="text-sm font-medium">Отклонение «Критический»</span>
						<input
							id="critical-offset"
							type="number"
							bind:value={criticalOffset}
							class="input input-bordered input-sm w-full"
						/>
					</label>

					<label class="grid gap-1">
						<span class="text-sm font-medium">Единица измерения</span>
						<select
							id="offset-unit"
							bind:value={offsetUnit}
							class="select select-bordered select-sm w-full"
						>
							{#each Object.keys(units) as unit}
								<option value={unit}>{unit}</option>
							{/each}
						</select>
					</label>
				</div>

				<div class="border-base-content/10 grid gap-1 border-t pt-3 text-sm">
					<p>Предупреждение: <strong>{thresholds.dangerous.toFixed(2)} ммРс</strong></p>
					<p>Критический: <strong>{thresholds.critical.toFixed(2)} ммРс</strong></p>
				</div>

				<div class="flex justify-end gap-2">
					<button class="btn btn-ghost btn-sm" onclick={onClose}>Отмена</button>
					<button class="btn btn-primary btn-sm" onclick={handleSave}>Сохранить</button>
				</div>
			</div>
		</div>
	</Portal>
{/if}
