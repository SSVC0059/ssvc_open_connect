<svelte:options runes />

<script lang="ts">
	import {
		calibrateSsvcPressure,
		fetchAlarmThresholds,
		fetchHardwareConfig,
		fetchSensorsTemperatureByZone
	} from '$lib/api/ssvcApi';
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

	/**
	 * Калибровка барометра SSVC по BMP581 — только для датчиков давления.
	 *
	 * Смещение считается на контроллере: он читает оба прибора и сохраняет
	 * поправку в конфиг оборудования. Здесь показываем поправку и результат,
	 * чтобы было видно, что именно изменилось.
	 */
	let pressureOffsetMmhg: number | null = $state(null);
	let isCalibrating: boolean = $state(false);
	let calibrateMessage: string | null = $state(null);
	let calibrateError: string | null = $state(null);

	const reloadPressureOffset = async () => {
		if (sensorType !== 'pressure') return;
		const cfg = await fetchHardwareConfig();
		pressureOffsetMmhg = cfg?.pressureOffsetMmhg ?? 0;
	};

	const runPressureCalibration = async () => {
		isCalibrating = true;
		calibrateMessage = null;
		calibrateError = null;
		try {
			const result = await calibrateSsvcPressure();
			if (result.status === 'ok') {
				pressureOffsetMmhg = result.pressureOffsetMmhg ?? null;
				const bmp = result.bmp581?.toFixed(3).replace('.', ',') ?? '—';
				const ssvc = result.ssvc?.toFixed(2).replace('.', ',') ?? '—';
				const offset = result.pressureOffsetMmhg?.toFixed(3).replace('.', ',') ?? '—';
				calibrateMessage = `BMP581 ${bmp}, SSVC ${ssvc} → поправка ${offset} мм рт. ст.`;
			} else {
				calibrateError = result.message ?? 'Калибровка не удалась';
			}
		} catch (err) {
			calibrateError = err instanceof Error ? err.message : 'Ошибка калибровки';
		} finally {
			isCalibrating = false;
		}
	};

	/** 0,912 → «0,912 мм рт. ст.»; 0 → «0 (поправка не требуется)»; null → «не задана». */
	const formatOffset = (value: number | null): string => {
		if (value === null) return 'не задана';
		// Ноль — законная калибровка («приборы совпадают»), а не отсутствие значения.
		if (value === 0) return '0 (поправка не требуется)';
		return `${value.toFixed(3).replace('.', ',')} мм рт. ст.`;
	};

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
		reloadPressureOffset();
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

	<!--
		Калибровка барометра SSVC по BMP581. Имеет смысл только для давления и
		только когда оба прибора стоят в одной среде: тогда разница между ними —
		это смещение самого барометра SSVC, а не разные условия.
	-->
	{#if sensorType === 'pressure'}
		<section class="border-base-content/10 flex flex-col gap-2 rounded-xl border p-3">
			<h3 class="text-sm font-semibold">Калибровка по BMP581</h3>
			<p class="text-base-content/60 text-sm">
				Поставьте BMP581 и контроллер SSVC в одну среду (воздух) и нажмите кнопку:
				поправка считается как «BMP581 − SSVC» и применяется к давлению SSVC.
			</p>
			<p class="text-sm">
				Текущая поправка: <span class="font-semibold tabular-nums">{formatOffset(pressureOffsetMmhg)}</span>
			</p>
			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					class="btn btn-sm btn-primary"
					disabled={isCalibrating}
					onclick={runPressureCalibration}
				>
					{#if isCalibrating}
						<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
						Калибровка…
					{:else}
						Калибровать по BMP581
					{/if}
				</button>
			</div>
			{#if calibrateMessage}
				<p class="text-success text-sm" role="status">{calibrateMessage}</p>
			{/if}
			{#if calibrateError}
				<p class="text-error text-sm" role="alert">{calibrateError}</p>
			{/if}
		</section>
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
