<script lang="ts">
	import { updateAlarmThresholds, updateSensorZone } from '$lib/api/ssvcApi';
	import { availableZones, getZoneDescription } from '$lib/components/OCSettings/OSSettingsHelper';
	import type { AlarmThresholdsState, ThresholdSettings, SensorReading } from '$lib/types/Sensors';
	import ThresholdCalculatorModal from './ThresholdCalculatorModal.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';

	let {
		sensor,
		onUpdate,
		alarmThresholdsState,
		sensorsType
	}: {
		sensor: SensorReading;
		onUpdate: () => void;
		alarmThresholdsState: AlarmThresholdsState | null;
		sensorsType: string;
	} = $props();

	let error: string | null = $state(null);
	let movingSensor: string | null = $state(null);
	let savingThresholds: boolean = $state(false);

	// --- Состояние для редактирования порогов ---
	let editingSensor: string | null = $state(null);
	let monitoringEnabled: boolean = $state(true);
	let minThreshold: number = $state(0);
	let dangerousThreshold: number = $state(0);
	let criticalThreshold: number = $state(0);
	let showCalculator = $state(false);

	let currentThresholds = $derived<ThresholdSettings | undefined>(
		alarmThresholdsState ? alarmThresholdsState.thresholds[sensor.address] : undefined
	);

	function calculateTempPercentage(temp: number): number {
		const maxTemp = 100;
		return Math.min(Math.max((temp / maxTemp) * 100, 0), 100);
	}

	function calculatePressurePercentage(value: number): number {
		const min = 730;
		const max = 790;
		return Math.min(Math.max(((value - min) / (max - min)) * 100, 0), 100);
	}

	let selectedZoneForSensor: Record<string, string> = $state({});

	function getSelectedZone(address: string): string {
		return selectedZoneForSensor[address] || sensor.zone || '';
	}

	async function moveSensor(address: string) {
		const newZone = selectedZoneForSensor[address];
		if (!newZone) {
			error = 'Сначала выберите зону.';
			return;
		}

		movingSensor = address;
		error = null;
		try {
			const success = await updateSensorZone(address, newZone);
			if (success) {
				await new Promise((resolve) => setTimeout(resolve, 1000));
				onUpdate?.();
				delete selectedZoneForSensor[address];
			} else {
				error = 'Ошибка при перемещении зоны (API).';
			}
		} catch (err) {
			console.error('Move sensor error:', err);
			error = 'Произошла ошибка сети/сервера при перемещении.';
		} finally {
			movingSensor = null;
		}
	}

	function startEditing(sensor: SensorReading) {
		editingSensor = sensor.address;
		error = null;
		const settings: ThresholdSettings | undefined = currentThresholds;
		if (settings) {
			monitoringEnabled = settings.enabled;
			minThreshold = settings.min;
			dangerousThreshold = settings.dangerous;
			criticalThreshold = settings.critical;
		} else {
			monitoringEnabled = true;
			minThreshold = 0.0;
			dangerousThreshold = 0.0;
			criticalThreshold = 0.0;
		}
	}

	async function saveThresholds(address: string) {
		if (dangerousThreshold >= criticalThreshold) {
			error = 'Порог предупреждения должен быть меньше критического порога.';
			return;
		}

		savingThresholds = true;
		error = null;

		try {
			const updatedSettings: ThresholdSettings = {
				enabled: monitoringEnabled,
				min: minThreshold,
				dangerous: dangerousThreshold,
				critical: criticalThreshold
			};
			const newState: AlarmThresholdsState = {
				thresholds: {
					...(alarmThresholdsState?.thresholds || {}),
					[address]: updatedSettings
				}
			};
			const success = await updateAlarmThresholds(newState);

			if (success) {
				editingSensor = null;
				onUpdate?.();
			} else {
				error = 'Ошибка сохранения порогов (API).';
			}
		} catch (err) {
			console.error('Save thresholds error:', err);
			error = 'Произошла ошибка сети/сервера.';
		} finally {
			savingThresholds = false;
		}
	}

	function handleZoneChange(address: string, event: Event) {
		const select = event.target as HTMLSelectElement;
		if (select) {
			selectedZoneForSensor[address] = select.value;
		}
	}

	function handleThresholdsCalculated(thresholds: {
		min: number;
		dangerous: number;
		critical: number;
	}) {
		minThreshold = thresholds.min;
		dangerousThreshold = thresholds.dangerous;
		criticalThreshold = thresholds.critical;
		showCalculator = false;
	}

	const isTemperature = $derived(sensor.data.type === 'thermal');
	const isPressure = $derived(sensor.data.type?.toLowerCase() === 'pressure');
	const unit = $derived(sensor.data?.u ?? '');
	const valuePercent = $derived(
		isTemperature
			? calculateTempPercentage(sensor.data?.v ?? 0)
			: isPressure
				? calculatePressurePercentage(sensor.data?.v ?? 0)
				: 0
	);
</script>

{#if sensor}
	<article class="border-base-content/10 flex min-w-0 flex-col gap-3 rounded-xl border p-3">
		{#if error}
			<p class="text-error text-xs" role="alert">{error}</p>
		{/if}

		<div class="flex flex-wrap items-start justify-between gap-2">
			<div class="min-w-0">
				<p class="text-base-content/60 text-xs">Зона · адрес</p>
				<p class="truncate font-mono text-xs" title={sensor.address}>
					<span class="font-sans">{getZoneDescription(sensor.zone ?? 'unknown')}</span> · {sensor.address}
				</p>
			</div>
			<div class="text-right">
				<p class="text-base-content/60 text-xs">
					{isTemperature ? 'Температура' : isPressure ? 'Давление' : 'Значение'}
				</p>
				<p class="text-lg leading-tight font-semibold tabular-nums">
					{sensor.data?.v?.toFixed(2) ?? '--'}
					<span class="text-sm font-medium">{unit}</span>
				</p>
			</div>
		</div>

		{#if isTemperature || isPressure}
			<div class="space-y-1">
				<div class="bg-base-content/10 relative h-2 overflow-hidden rounded-full">
					{#if currentThresholds?.dangerous}
						<div
							class="bg-warning absolute inset-y-0 z-10 w-0.5"
							style={`left: ${isTemperature ? calculateTempPercentage(currentThresholds.dangerous) : calculatePressurePercentage(currentThresholds.dangerous)}%`}
							title={`Предупреждение: ${currentThresholds.dangerous} ${unit}`}
						></div>
					{/if}
					{#if currentThresholds?.critical}
						<div
							class="bg-error absolute inset-y-0 z-10 w-0.5"
							style={`left: ${isTemperature ? calculateTempPercentage(currentThresholds.critical) : calculatePressurePercentage(currentThresholds.critical)}%`}
							title={`Критично: ${currentThresholds.critical} ${unit}`}
						></div>
					{/if}
					<div
						class="bg-primary h-full rounded-full transition-[width]"
						style={`width: ${valuePercent}%`}
					></div>
				</div>

				<div class="text-base-content/50 flex justify-between text-[0.65rem]">
					{#if isTemperature}
						<span>0°C</span>
						<span>25°C</span>
						<span>50°C</span>
						<span>75°C</span>
						<span>100°C</span>
					{:else}
						<span>730 mmHg</span>
						<span>760 mmHg</span>
						<span>790 mmHg</span>
					{/if}
				</div>
			</div>
		{/if}

		{#if editingSensor === sensor.address}
			<div class="border-base-content/10 flex flex-col gap-3 border-t pt-3">
				<div class="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,7rem),1fr))]">
					<label class="grid gap-1">
						<span class="text-base-content/60 text-xs font-medium">Минимум, {unit}</span>
						<input
							type="number"
							bind:value={minThreshold}
							class="input input-bordered input-sm w-full"
							min="0"
							step="0.01"
							max="1000"
						/>
					</label>
					<label class="grid gap-1">
						<span class="text-base-content/60 text-xs font-medium">Предупреждение, {unit}</span>
						<input
							type="number"
							bind:value={dangerousThreshold}
							class="input input-bordered input-sm w-full"
							min="0"
							step="0.01"
							max="1000"
						/>
					</label>
					<label class="grid gap-1">
						<span class="text-base-content/60 text-xs font-medium">Критический, {unit}</span>
						<input
							type="number"
							bind:value={criticalThreshold}
							class="input input-bordered input-sm w-full"
							min="0"
							step="0.01"
							max="1000"
						/>
					</label>
				</div>
				<div class="flex flex-wrap gap-2">
					<button
						onclick={() => saveThresholds(sensor.address)}
						class="btn btn-primary btn-sm"
						disabled={savingThresholds}
					>
						{#if savingThresholds}
							<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
						{:else}
							Сохранить
						{/if}
					</button>
					<button
						onclick={() => (editingSensor = null)}
						class="btn btn-ghost btn-sm"
						disabled={savingThresholds}
					>
						Свернуть
					</button>
					{#if isPressure}
						<button
							onclick={() => (showCalculator = true)}
							class="btn btn-warning btn-sm"
							disabled={savingThresholds}
						>
							Авторасчёт
						</button>
					{/if}
				</div>
			</div>
		{:else}
			<div class="border-base-content/10 flex min-w-0 flex-col border-t">
				<SettingRow label="Пороги">
					<button onclick={() => startEditing(sensor)} class="btn btn-primary btn-sm">
						Настроить
					</button>
				</SettingRow>
				<SettingRow label="Зона" labelFor={`sensor-zone-${sensor.address}`}>
					<div class="flex min-w-0 items-center gap-1.5">
						<select
							id={`sensor-zone-${sensor.address}`}
							class="select select-bordered select-sm w-48 max-w-full"
							value={getSelectedZone(sensor.address)}
							onchange={(e) => handleZoneChange(sensor.address, e)}
							disabled={movingSensor === sensor.address}
							aria-label="Зона датчика {sensor.address}"
						>
							<option value="">Зона...</option>
							{#each availableZones as zoneOption}
								<option
									value={zoneOption.value}
									disabled={sensor.zone ? zoneOption.value === sensor.zone : false}
								>
									{zoneOption.label}
								</option>
							{/each}
						</select>
						<button
							onclick={() => moveSensor(sensor.address)}
							class="btn btn-sm"
							disabled={movingSensor === sensor.address || !getSelectedZone(sensor.address)}
						>
							{#if movingSensor === sensor.address}
								<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
							{:else}
								Переместить
							{/if}
						</button>
					</div>
				</SettingRow>
			</div>
		{/if}
	</article>

	{#if isPressure}
		<ThresholdCalculatorModal
			show={showCalculator}
			currentValue={sensor.data?.v ?? 0}
			onSave={handleThresholdsCalculated}
			onClose={() => (showCalculator = false)}
		/>
	{/if}
{/if}
