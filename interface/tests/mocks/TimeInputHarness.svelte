<script lang="ts">
	/**
	 * Обвязка для тестов TimeInput: настоящая двусторонняя привязка
	 * `bind:value`, чтобы проверить, что введённое доходит до модели.
	 */
	import TimeInput from '$lib/components/TimeInput.svelte';

	let {
		initial = 0,
		step = 300,
		min = 0,
		max = 86400
	} = $props<{ initial?: number; step?: number; min?: number; max?: number }>();

	let value = $state(initial);
</script>

<TimeInput bind:value {step} {min} {max} />
<output data-testid="bound">{value}</output>
