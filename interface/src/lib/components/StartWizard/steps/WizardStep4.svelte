<script lang="ts">
	/**
	 * Шаг «Подголовники»: клапан подголовников, время их отбора и расчёт
	 * ожидаемого объёма.
	 *
	 * Шаг показывается только для прошивки с подголовниками (условие в
	 * StartWizard), поэтому отдельной проверки здесь нет.
	 */
	import { VALVE_INDEX } from '@ssvc/rectification';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { getSamplingRate } from '$lib/components/StartWizard/wizardLogic';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import TimeInput from '$lib/components/TimeInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { formatFlow, formatVolume } from '$lib/utils/formatters';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';

	let { settings = $bindable() } = $props<{
		settings: SsvcSettings;
	}>();

	/** Ожидаемая скорость подголовников: клапан 3 (`valve_bw[2]`). */
	const samplingRate = $derived(
		getSamplingRate(
			settings.late_heads[0],
			settings.late_heads[1],
			settings,
			VALVE_INDEX.third
		)
	);

	/**
	 * Ожидаемый объём за время отбора: скорость × таймер.
	 *
	 * Справочная величина для проверки перед запуском — фактический объём
	 * контроллер не сообщает, его считают по уровню или взвешиванием.
	 */
	const expectedVolumeMl = $derived((samplingRate * settings.late_heads_timer) / 3600);
</script>

<div class="flex min-w-0 flex-col gap-5">
	<SectionHeading level={3}>Настройка отбора подголовников</SectionHeading>

	<div class="flex flex-col gap-1">
		<h4 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
			Настройки клапана подголовников
		</h4>
		<div class="flex flex-col">
			<SettingRow label="Открытие">
				<NumberInput
					step={SPEED_OPEN.step}
					min={SPEED_OPEN.min}
					max={SPEED_OPEN.max}
					bind:value={settings.late_heads[0]}
					unit="сек"
				/>
			</SettingRow>

			<SettingRow label="Период">
				<NumberInput
					step={SPEED_PERIOD.step}
					min={SPEED_PERIOD.min}
					max={SPEED_PERIOD.max}
					bind:value={settings.late_heads[1]}
					unit="сек"
				/>
			</SettingRow>

			<!-- Скорость рассчитывается из открытия и периода — только показываем. -->
			<SettingRow label="Скорость">
				<span class="text-sm font-semibold tabular-nums" aria-label="Скорость отбора подголовников">
					{formatFlow(samplingRate)}
				</span>
			</SettingRow>
		</div>
		<p class="text-base-content/60 text-xs leading-snug">
			Пропускная способность клапана: {formatFlow(settings.valve_bw?.[2] ?? 0)}
		</p>
	</div>

	<div class="flex flex-col">
		<SettingRow label="Время отбора подголовников" field="late_heads_timer">
			<div id="late_heads_timer">
				<TimeInput
					bind:value={settings.late_heads_timer}
					step={API_LIMITS.late_heads_timer.step}
					min={API_LIMITS.late_heads_timer.min}
					max={API_LIMITS.late_heads_timer.max}
				/>
			</div>
		</SettingRow>

		<!--
			Объём считается из скорости и таймера: контроллер фактический объём
			этапа не сообщает, поэтому это расчётная оценка перед запуском.
		-->
		<SettingRow label="Ожидаемый объём отбора">
			<span
				class="text-sm font-semibold tabular-nums"
				aria-label="Ожидаемый объём отбора подголовников"
			>
				{formatVolume(expectedVolumeMl)}
			</span>
		</SettingRow>
	</div>
</div>
