<script lang="ts">
	/**
	 * Датчики температуры и давления — строки «наименование слева, значение справа».
	 *
	 * Каждый датчик занимает одну строку: иконка зоны и подпись слева, показание
	 * справа. Раньше это были чипы в потоке: длинная подпись («Трубка связи с
	 * атмосферой») не помещалась рядом с показанием и переносила его на новую
	 * строку — строки «рвались» и разъезжались по высоте.
	 *
	 * Подпись обрезается с многоточием только если места действительно нет
	 * (полный текст — в `title`), показание не переносится и не сжимается.
	 * Поэтому на широком экране всё в одну строку, на узком подпись усечена,
	 * а значение по-прежнему справа.
	 */
	import type {
		AlarmThresholdsState,
		SensorReading,
		TemperatureResponse,
		ThresholdSettings
	} from '$lib/types/Sensors';
	import {
		getZoneComponent,
		getZoneDescription
	} from '$lib/components/OCSettings/OSSettingsHelper';

	const { temperatureResponse, alarmThresholds } = $props<{
		temperatureResponse: TemperatureResponse | null;
		alarmThresholds?: AlarmThresholdsState | null;
	}>();

	type ZoneEntries = Array<[string, SensorReading[]]>;

	function getZoneEntries(response: TemperatureResponse | null): ZoneEntries {
		if (!response) return [];

		// Object.entries(response) дает нам [имя_зоны, SensorMap]
		return Object.entries(response).map(([zoneName, sensorMap]) => {
			// Преобразуем карту адресов в массив объектов SensorReading
			const sensorsArray: SensorReading[] = Object.entries(sensorMap).map(([address, details]) => ({
				address: address,
				data: {
					v: details.v,
					u: details.u,
					type: details.type
				}
			}));

			return [zoneName, sensorsArray];
		});
	}

	/**
	 * Подпись зоны.
	 *
	 * `getZoneDescription` для незнакомого ключа отдаёт «не известная» — это не
	 * название, а признак того, что зона в UI не описана. Сам ключ полезнее: по
	 * нему видно, что пришло от прошивки (например, `deflegmator`).
	 */
	function zoneLabel(zone: string): string {
		const description = getZoneDescription(zone);
		return description === 'не известная' ? zone : description;
	}

	const zoneEntries = $derived(getZoneEntries(temperatureResponse));

	const sensorThresholdsMap = $derived((): Map<string, ThresholdSettings> => {
		if (!alarmThresholds) return new Map<string, ThresholdSettings>();
		return new Map(Object.entries(alarmThresholds.thresholds));
	});

	/**
	 * Состояние датчика по порогам: класс темы и метка для экранного диктора.
	 *
	 * Возвращает объект, а не строку класса, — так подпись («критично») и цвет
	 * задаются в одном месте, и состояние не теряется без цвета.
	 */
	function getTempState(
		temp: number,
		thresholds: ThresholdSettings | undefined
	): { className: string; label: string } {
		if (!thresholds || !thresholds.enabled) return { className: '', label: '' };
		if (temp >= thresholds.critical) return { className: 'text-error', label: 'критично' };
		if (temp >= thresholds.dangerous) return { className: 'text-warning', label: 'выше нормы' };
		if (temp <= thresholds.min) return { className: 'text-info', label: 'ниже нормы' };
		return { className: '', label: '' };
	}

	/** 28.5 → «28,5»: в интерфейсе русская десятичная запись. */
	function formatValue(value: number, digits: number): string {
		return value.toFixed(digits).replace('.', ',');
	}

	/** Подсказка строки: полный адрес, пороги или пояснение для датчика уровня. */
	function rowHint(sensor: SensorReading, thresholds: ThresholdSettings | undefined): string {
		if (sensor.data.type === 'level') {
			return `${sensor.address}\nдатчик уровня: 1 — жидкость есть, 0 — сухо`;
		}
		if (thresholds?.enabled) {
			const u = sensor.data.u;
			return `${sensor.address}\nмин ${thresholds.min}${u} · опас ${thresholds.dangerous}${u} · крит ${thresholds.critical}${u}`;
		}
		return sensor.address;
	}
</script>

{#if temperatureResponse}
	<dl class="m-0 flex min-w-0 flex-col">
		{#each zoneEntries as [zone, sensors] (zone)}
			{#each sensors as sensor, index (sensor.address)}
				{@const thresholds = sensorThresholdsMap().get(sensor.address)}
				{@const state = getTempState(sensor.data.v, thresholds)}
				<!--
					Датчик уровня (XKC-25) отдаёт 0/1, а не температуру: подпись
					«1,0» без пояснения читается как показание температуры.
				-->
				{@const isLevel = sensor.data.type === 'level'}
				{@const label = zone === 'unknown' ? 'Без зоны' : zoneLabel(zone)}
				<div
					class="border-base-content/10 flex min-w-0 items-baseline gap-2 border-b py-1.5 last:border-b-0"
					title={rowHint(sensor, thresholds)}
				>
					<!-- Иконка зоны слева от подписи. -->
					{#if getZoneComponent(zone)}
						{@const ZoneComp = getZoneComponent(zone)}
						<ZoneComp class="text-base-content/40 size-3.5 shrink-0 self-center" />
					{:else}
						<span class="size-3.5 shrink-0" aria-hidden="true"></span>
					{/if}

					<!--
						Подпись слева: у каждой строки своё название. У зоны с
						несколькими датчиками к названию добавляется хвост адреса,
						иначе строки неразличимы. Хвост не сжимается (`shrink-0`),
						сжимается и обрезается только текст названия.
					-->
					<span
						class="text-base-content/70 flex min-w-0 flex-1 items-baseline gap-1.5 text-sm leading-snug"
					>
						<span class="min-w-0 truncate">
							{label}{#if sensors.length > 1 && index > 0}
								{index + 1}{/if}
						</span>
						{#if sensors.length > 1}
							<span class="text-base-content/40 shrink-0 font-mono text-[0.65rem]">
								…{sensor.address.slice(-4)}
							</span>
						{/if}
					</span>

					<span class="shrink-0 text-sm font-semibold tabular-nums">
						{#if isLevel}
							<span class={Number(sensor.data.v) >= 1 ? 'text-error' : 'text-base-content/50'}>
								{Number(sensor.data.v) >= 1 ? 'заполнено' : 'пусто'}
							</span>
						{:else}
							<span class={state.className}>
								{formatValue(sensor.data.v, 1)}{sensor.data.u}
							</span>
						{/if}
					</span>

					{#if state.label}
						<span class="sr-only">{state.label}</span>
					{/if}
				</div>
			{/each}
		{/each}
	</dl>
{:else}
	<p class="text-base-content/60 text-sm">Нет данных датчиков.</p>
{/if}
