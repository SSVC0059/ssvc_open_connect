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
	import SensorCard from '$lib/components/OCSettings/SensorCard.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';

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

	/** Все датчики одного типа одним списком: зона показывается в самой карточке. */
	const items = $derived.by(() => {
		if (!temperatureResponse) return [];
		const expectedType = sensorType === 'temperature' ? 'thermal' : sensorType;
		const result: Array<{ zone: string; address: string; data: SensorDetails }> = [];
		for (const [zone, sensors] of Object.entries(temperatureResponse)) {
			for (const [address, data] of Object.entries(sensors)) {
				if (data.type === expectedType) {
					result.push({ zone, address, data });
				}
			}
		}
		return result;
	});
</script>

{#snippet sensorsBody()}
	{#if isLoading}
		<div class="flex items-center gap-2 py-3">
			<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
			<p class="text-base-content/60 text-sm">Загрузка датчиков…</p>
		</div>
	{:else if error}
		<p class="text-error text-sm">Ошибка: {error}</p>
	{:else if items.length > 0}
		<!--
			Одна сетка на все датчики: `auto-fit` схлопывает пустые колонки,
			поэтому при одном-двух датчиках справа не остаётся пустого места,
			а при большем количестве карточки заполняют ширину несколькими
			колонками вместо вертикальной ленты с прокруткой.
		-->
		<div
			class="grid items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr))]"
		>
			{#each items as item (item.address)}
				<SensorCard
					sensor={{ address: item.address, data: item.data, zone: item.zone }}
					{alarmThresholdsState}
					onUpdate={reloadSensors}
					sensorsType={sensorType}
				/>
			{/each}
		</div>
	{:else}
		<p class="text-base-content/60 text-sm">Нет данных о датчиках.</p>
	{/if}
{/snippet}

<!--
	Порядок подразделов один для всех устройств: сначала параметры и список
	датчиков, затем сервисные действия (калибровка). Заголовок самого раздела
	выводит `HardwareConfigTab`, поэтому здесь только подзаголовки.
-->
<div class="flex min-w-0 flex-col gap-5">
	{#if sensorType === 'pressure'}
		<section class="border-base-content/10 flex min-w-0 flex-col gap-3 border-t pt-4">
			<SectionHeading level={3}>Датчики давления</SectionHeading>
			{@render sensorsBody()}
		</section>

		<section class="border-base-content/10 flex min-w-0 flex-col gap-3 border-t pt-4">
			<SectionHeading
				level={3}
				hint="Поставьте BMP581 и контроллер SSVC в одну среду (воздух) и нажмите кнопку: поправка считается как «BMP581 − SSVC» и применяется к давлению SSVC."
			>
				Калибровка по BMP581
			</SectionHeading>
			<SettingRow label="Текущая поправка">
				<span class="text-sm font-semibold tabular-nums">{formatOffset(pressureOffsetMmhg)}</span>
			</SettingRow>
			<div class="mt-3 flex flex-wrap items-center gap-2">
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
				<p class="text-success mt-2 text-sm" role="status">{calibrateMessage}</p>
			{/if}
			{#if calibrateError}
				<p class="text-error mt-2 text-sm" role="alert">{calibrateError}</p>
			{/if}
		</section>
	{:else}
		<section class="flex min-w-0 flex-col gap-3">
			{@render sensorsBody()}
		</section>
	{/if}
</div>
