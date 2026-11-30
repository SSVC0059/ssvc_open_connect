<script lang="ts">
	/**
	 * Шаг «Клапана»: пропускная способность при полном открытии.
	 *
	 * Порядок тройки `valve_bw` — головы, тело, подголовники|хвосты. Значения
	 * нужны мастеру для расчёта скорости отбора, поэтому правятся здесь же,
	 * а не отправляют пользователя на страницу настроек.
	 */
	import type { SsvcSettings } from '$lib/types/ssvc';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { API_LIMITS } from '$lib/utils/apiLimits';

	let { settings = $bindable() } = $props<{
		settings: SsvcSettings;
	}>();
</script>

<div class="flex min-w-0 flex-col gap-4">
	<SectionHeading level={3}>Пропускная способность клапанов</SectionHeading>

	<div class="flex flex-col">
		<!--
			Для всех трёх строк поле одно — `valve_bw`; прежние id подписей
			(`valve_bw_*`) остаются якорями на обёртках контролов.
		-->
		<SettingRow label="Головы">
			<div id="valve_bw_head">
				<NumberInput
					bind:value={settings.valve_bw[0]}
					min={API_LIMITS.valve_bw.min}
					max={API_LIMITS.valve_bw.max}
					step={API_LIMITS.valve_bw.step}
					unit="мл/ч"
					title="API 1.10: пропускная способность до 20 000 мл/ч"
				/>
			</div>
		</SettingRow>

		<SettingRow label="Тело">
			<div id="valve_bw_hearts">
				<NumberInput
					bind:value={settings.valve_bw[1]}
					min={API_LIMITS.valve_bw.min}
					max={API_LIMITS.valve_bw.max}
					step={API_LIMITS.valve_bw.step}
					unit="мл/ч"
					title="API 1.10: пропускная способность до 20 000 мл/ч"
				/>
			</div>
		</SettingRow>

		<SettingRow label="Подголовники/Хвосты">
			<div id="valve_bw_third">
				<NumberInput
					bind:value={settings.valve_bw[2]}
					min={API_LIMITS.valve_bw.min}
					max={API_LIMITS.valve_bw.max}
					step={API_LIMITS.valve_bw.step}
					unit="мл/ч"
					title="API 1.10: пропускная способность до 20 000 мл/ч"
				/>
			</div>
		</SettingRow>
	</div>
</div>
