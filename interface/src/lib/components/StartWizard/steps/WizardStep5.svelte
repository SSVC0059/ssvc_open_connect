<script lang="ts">
	/**
	 * Шаг «Тело»: гистерезис, декремент, пауза стабилизации Т1, стоп по ТД2
	 * и клапан отбора тела.
	 *
	 * Клапан — строки «подпись — значение»: расчётная скорость справочная,
	 * показываем текстом, а не полем только для чтения (layout-guide §4.4).
	 */
	import { VALVE_INDEX } from '@ssvc/rectification';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { getSamplingRate } from '$lib/components/StartWizard/wizardLogic';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { formatFlow } from '$lib/utils/formatters';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';

	let { settings = $bindable() } = $props<{
		settings: SsvcSettings;
	}>();
</script>

<div class="flex min-w-0 flex-col gap-5">
	<SectionHeading level={3}>Настройка отбора тела</SectionHeading>

	<div class="flex flex-col">
		<SettingRow label="Гистерезис, °С" field="hyst">
			<NumberInput
				bind:value={settings.hyst}
				min={API_LIMITS.hyst.min}
				max={API_LIMITS.hyst.max}
				step={API_LIMITS.hyst.step}
				title="API 1.10: гистерезис 0…50 °C"
			/>
		</SettingRow>

		<SettingRow label="Декремент" field="decrement">
			<div id="decrement">
				<NumberInput
					bind:value={settings.decrement}
					min={API_LIMITS.decrement.min}
					max={API_LIMITS.decrement.max}
					step={API_LIMITS.decrement.step}
					unit="%"
				/>
			</div>
		</SettingRow>

		<!--
			Пауза стабилизации Т1 (hearts_pause) задаётся только на самом
			контроллере: в UART API нет SET для этого поля, поэтому здесь оно
			справочное. Раньше показывалось в шаге «Основные».
		-->
		<SettingRow
			label="Пауза стабилизации Т1"
			field="hearts_pause"
			hint="Задаётся на контроллере (в API нет SET): отбор встаёт на паузу, пока T1 не вернётся к целевой"
		>
			<span class="text-sm font-semibold" id="heartsPause" aria-label="Пауза стабилизации Т1">
				{Boolean(settings.hearts_pause) ? 'Включено' : 'Выключено'}
			</span>
		</SettingRow>

		<SettingRow label="Стоп по Т куба (датчик ТД2), °С" field="hearts_finish_temp">
			<div id="hearts_finish_temp">
				<NumberInput
					bind:value={settings.hearts_finish_temp}
					min={API_LIMITS.hearts_finish_temp.min}
					max={API_LIMITS.hearts_finish_temp.max}
					step={API_LIMITS.hearts_finish_temp.step}
					unit="°С"
				/>
			</div>
		</SettingRow>
	</div>

	<div class="flex flex-col gap-1">
		<h4 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
			Настройки клапана тела
		</h4>
		<div class="flex flex-col">
			<SettingRow label="Открытие">
				<NumberInput
					step={SPEED_OPEN.step}
					min={SPEED_OPEN.min}
					max={SPEED_OPEN.max}
					bind:value={settings.hearts[0]}
					unit="сек"
				/>
			</SettingRow>

			<SettingRow label="Период">
				<NumberInput
					bind:value={settings.hearts[1]}
					step={SPEED_PERIOD.step}
					min={SPEED_PERIOD.min}
					max={SPEED_PERIOD.max}
					unit="сек"
				/>
			</SettingRow>

			<!-- Скорость рассчитывается из открытия и периода — только показываем. -->
			<SettingRow label="Скорость">
				<span class="text-sm font-semibold tabular-nums" aria-label="Скорость отбора тела">
					{getSamplingRate(
						settings.hearts[0],
						settings.hearts[1],
						settings,
						VALVE_INDEX.body
					)
						.toFixed(1)
						.replace('.', ',')} мл/ч
				</span>
			</SettingRow>
		</div>
		<p class="text-base-content/60 text-xs leading-snug">
			Пропускная способность клапана: {formatFlow(settings.valve_bw?.[1] ?? 0)}
		</p>
	</div>
</div>
