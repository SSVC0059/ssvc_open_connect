<script lang="ts">
	/**
	 * Поле времени `ЧЧ:ММ:СС` со степперами. Значение — секунды.
	 *
	 * Границы берутся из `$lib/utils/apiLimits`: для `heads_timer` /
	 * `late_heads_timer` это 0…86400 с шагом 300, для `start_delay` — 0…18000.
	 */
	import NumberFieldShell from '$lib/components/ui/NumberFieldShell.svelte';

	let {
		value = $bindable(),
		step = 1,
		min = 0,
		max = 86400
	} = $props<{
		/** Значение в секундах. */
		value: number;
		step?: number;
		min?: number;
		max?: number;
	}>();

	function formatTime(totalSeconds: number): string {
		const hours = Math.floor(totalSeconds / 3600).toString().padStart(2, '0');
		const minutes = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, '0');
		const seconds = (totalSeconds % 60).toString().padStart(2, '0');
		return `${hours}:${minutes}:${seconds}`;
	}

	let formattedTime = $derived(formatTime(value));

	function parseTime(timeStr: string): number {
		const parts = timeStr.split(':').map(Number);
		if (parts.length === 3 && parts.every((part) => !isNaN(part))) {
			return parts[0] * 3600 + parts[1] * 60 + parts[2];
		}
		return value;
	}

	function handleInput(event: Event) {
		const target = event.target as HTMLInputElement;
		const parsed = parseTime(target.value);
		if (parsed >= min && parsed <= max) {
			value = parsed;
		} else {
			// Возврат к последнему допустимому значению, а не к «пусто».
			target.value = formattedTime;
		}
	}

	function increment() {
		const next = value + step;
		if (next <= max) value = next;
	}

	function decrement() {
		const next = value - step;
		if (next >= min) value = next;
	}
</script>

<NumberFieldShell onIncrement={increment} onDecrement={decrement}>
	<input
		type="text"
		bind:value={formattedTime}
		onchange={handleInput}
		class="input-field"
		placeholder="ЧЧ:ММ:СС"
		inputmode="numeric"
	/>
</NumberFieldShell>

<style>
	/* Моноширинный шрифт держит разряды времени на месте при инкременте. */
	.input-field {
		font-family: monospace;
		font-variant-numeric: tabular-nums;
	}
</style>
