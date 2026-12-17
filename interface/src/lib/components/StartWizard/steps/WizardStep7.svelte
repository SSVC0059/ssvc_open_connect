<script lang="ts">
	/**
	 * Шаг «Хвосты»: клапан хвостов и температура их завершения.
	 *
	 * Клапан — строки «подпись — значение», расчётная скорость справочная.
	 */
	import { VALVE_INDEX } from '@ssvc/rectification';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { getSamplingRate } from '$lib/components/StartWizard/wizardLogic';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';

	let { settings = $bindable() } = $props<{
		settings: SsvcSettings;
	}>();
</script>

<div class="flex min-w-0 flex-col gap-5">
	<SectionHeading level={3}>Настройка отбора хвостов</SectionHeading>

	<div class="flex flex-col gap-1">
		<h4 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
			Настройки клапана (время открытия / период)
		</h4>
		<div class="flex flex-col">
			<SettingRow label="Открытие">
				<NumberInput
					step={SPEED_OPEN.step}
					min={SPEED_OPEN.min}
					max={SPEED_OPEN.max}
					bind:value={settings.tails[0]}
					unit="сек"
				/>
			</SettingRow>

			<SettingRow label="Период">
				<NumberInput
					step={SPEED_PERIOD.step}
					min={SPEED_PERIOD.min}
					max={SPEED_PERIOD.max}
					bind:value={settings.tails[1]}
					unit="сек"
				/>
			</SettingRow>

			<!-- Скорость рассчитывается из открытия и периода — только показываем. -->
			<SettingRow label="Скорость">
				<span class="text-sm font-semibold tabular-nums" aria-label="Скорость отбора хвостов">
					{getSamplingRate(
						settings.tails[0],
						settings.tails[1],
						settings,
						VALVE_INDEX.third
					)
						.toFixed(1)
						.replace('.', ',')} мл/ч
				</span>
			</SettingRow>
		</div>
	</div>

	<div class="flex flex-col">
		<SettingRow label="Стоп при температуре, °С" field="tails_temp">
			<div id="tails_temp">
				<NumberInput
					bind:value={settings.tails_temp}
					min={API_LIMITS.tails_temp.min}
					max={API_LIMITS.tails_temp.max}
					step={API_LIMITS.tails_temp.step}
					unit="°С"
					title="API 1.10: температура завершения хвостов 0…110 °C"
				/>
			</div>
		</SettingRow>
	</div>
</div>
