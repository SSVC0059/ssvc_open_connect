<svelte:options runes />

<script lang="ts">
	import { fetchAlarmThresholds, fetchSensorsTemperatureByZone } from '$lib/api/ssvcApi';
	import type {
		AlarmThresholdsState,
		SensorDetails,
		TemperatureResponse
	} from '$lib/types/Sensors';
	import { getZoneDescription } from '$lib/components/OCSettings/OSSettingsHelper';
	import SensorCard from '$lib/components/OCSettings/SensorCard.svelte';

	const { sensorType = 'temperature' } = $props<{ sensorType: 'temperature' | 'pressure' }>();

	let temperatureResponse: TemperatureResponse | null | undefined = $state();
	let alarmThresholdsState: AlarmThresholdsState | null = $state(null);
	let isLoading: boolean = $state(true);
	let error: string | null = $state(null);

	/** Датчики и пороги читаются вместе: карточка показывает и то, и другое. */
	const reloadSensors = async () => {
		try {
			const [tempResp, thresholdsResp] = await Promise.all([
				fetchSensorsTemperatureByZone(),
				fetchAlarmThresholds()
			]);
			temperatureResponse = tempResp;
			alarmThresholdsState = thresholdsResp;
		} catch (err) {
			console.error('Ошибка загрузки данных:', err);
			error = 'Ошибка при загрузке данных о датчиках и порогах.';
		} finally {
			isLoading = false;
		}
	};

	$effect(() => {
		reloadSensors();
	});

	const zoneEntries = $derived(
		temperatureResponse
			? Object.entries(temperatureResponse).map(([zone, sensors]) => {
					const expectedType = sensorType === 'temperature' ? 'thermal' : sensorType;
					const filteredSensors = Object.entries(sensors).filter(
						([, sensorData]) => sensorData.type === expectedType
					);
					return [zone, Object.fromEntries(filteredSensors)] as [
						string,
						Record<string, SensorDetails>
					];
				})
			: ([] as [string, Record<string, SensorDetails>][])
	);
	const hasSensors = $derived(zoneEntries.some(([, sensors]) => Object.keys(sensors).length > 0));
	const description =
		sensorType === 'pressure' ? 'Настройки порогов и зон для датчиков давления.' : '';
</script>

<div class="flex min-w-0 flex-col gap-4">
	{#if description}
		<p class="text-base-content/60 text-sm">
			{description}
		</p>
	{/if}

	{#if isLoading}
		<div class="flex items-center gap-2 py-3">
			<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
			<p class="text-base-content/60 text-sm">Загрузка датчиков…</p>
		</div>
	{:else if error}
		<p class="text-error text-sm">Ошибка: {error}</p>
	{:else if hasSensors}
		<div class="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(17rem,1fr))]">
			{#each zoneEntries as [zone, sensors]}
				{#if Object.keys(sensors).length > 0}
					{@const zoneLabel = zone === 'unknown' ? 'Неизвестная зона' : getZoneDescription(zone)}
					<section class="min-w-0 space-y-2">
						<h3 class="text-sm font-semibold">{zoneLabel}</h3>
						<div class="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(17rem,1fr))]">
							{#each Object.entries(sensors) as [address, temp] (address)}
								<SensorCard
									sensor={{ address, data: temp, zone }}
									{alarmThresholdsState}
									onUpdate={reloadSensors}
									sensorsType={sensorType}
								/>
							{/each}
						</div>
					</section>
				{/if}
			{/each}
		</div>
	{:else}
		<p class="text-base-content/60 text-sm">Нет данных о датчиках.</p>
	{/if}
</div>
