<script lang="ts">
	/**
	 * Обвязка для тестов MinuteSecondInput: настоящая двусторонняя привязка
	 * `bind:value`, чтобы проверить, что введённое доходит до модели.
	 */
	import MinuteSecondInput from '$lib/components/MinuteSecondInput.svelte';

	let {
		initial = 0,
		step = 1,
		min = 0,
		max = 18000,
		buttonStep = 60,
		minutesDigits = 3
	} = $props<{
		initial?: number;
		step?: number;
		min?: number;
		max?: number;
		buttonStep?: number;
		minutesDigits?: number;
	}>();

	let value = $state(initial);
</script>

<MinuteSecondInput bind:value {step} {min} {max} {buttonStep} {minutesDigits} />
<output data-testid="bound">{value}</output>
