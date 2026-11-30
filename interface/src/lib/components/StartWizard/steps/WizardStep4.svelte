<script lang="ts">
	/**
	 * Шаг «Подголовники»: клапан подголовников и время их отбора.
	 *
	 * Шаг показывается только для прошивки с подголовниками (условие в
	 * StartWizard), поэтому отдельной проверки здесь нет.
	 */
	import type { SsvcSettings } from '$lib/types/ssvc';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import TimeInput from '$lib/components/TimeInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';

	let { settings = $bindable() } = $props<{
		settings: SsvcSettings;
	}>();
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
		</div>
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
	</div>
</div>
