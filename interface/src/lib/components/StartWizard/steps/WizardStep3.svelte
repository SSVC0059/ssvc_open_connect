<script lang="ts">
	/**
	 * Шаг «Головы»: стабилизация, таймер этапа, клапан голов и сброс.
	 *
	 * Клапан описан строками «подпись — значение» вместо прежней таблицы:
	 * три колонки с NumberInput не помещаются в модалку на телефоне, а
	 * таблица при этом получала горизонтальный скролл.
	 */
	import { VALVE_INDEX } from '@ssvc/rectification';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { getSamplingRate } from '$lib/components/StartWizard/wizardLogic';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import TimeInput from '$lib/components/TimeInput.svelte';
	import MinuteSecondInput from '$lib/components/MinuteSecondInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { formatFlow } from '$lib/utils/formatters';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD, maxReleaseOpening } from '$lib/utils/apiLimits';

	let {
		settings = $bindable(),
		/**
		 * «Сброс и снижение» есть только у прошивки с подголовниками
		 * (`is_support_release` в `/rest/oc/info`). У ветки с хвостами этих
		 * полей нет — контроллер ответит ошибкой на SET.
		 */
		releaseSupported = false
	} = $props<{
		settings: SsvcSettings;
		releaseSupported?: boolean;
	}>();
</script>

<div class="flex min-w-0 flex-col gap-5">
	<SectionHeading level={3}>Настройка отбора голов</SectionHeading>

	<div class="flex flex-col">
		<!--
			Отсрочка (start_delay) — пауза перед отбором голов: колонна работает
			«на себя», пока T1 не стабилизируется. Относится к этапу голов, а не
			к телу; в 0.2.10.0 поле было ошибочно перенесено в шаг «Тело».
		-->
		<SettingRow
			label="Время отсрочки (стабилизация)"
			field="start_delay"
			hint="Формат мин:сек (до 300:00); в API уходит целое число секунд 0…18000"
		>
			<div id="start_delay">
				<MinuteSecondInput
					bind:value={settings.start_delay}
					step={API_LIMITS.start_delay.step}
					min={API_LIMITS.start_delay.min}
					max={API_LIMITS.start_delay.max}
				/>
			</div>
		</SettingRow>

		<SettingRow label="Таймер голов" field="heads_timer">
			<div id="headsTimer">
				<TimeInput
					bind:value={settings.heads_timer}
					step={API_LIMITS.heads_timer.step}
					min={API_LIMITS.heads_timer.min}
					max={API_LIMITS.heads_timer.max}
				/>
			</div>
		</SettingRow>
	</div>

	<div class="flex flex-col gap-1">
		<h4 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
			Настройки клапана голов
		</h4>
		<div class="flex flex-col">
			<SettingRow label="Открытие">
				<NumberInput
					step={SPEED_OPEN.step}
					min={SPEED_OPEN.min}
					max={SPEED_OPEN.max}
					bind:value={settings.heads[0]}
					unit="сек"
				/>
			</SettingRow>

			<SettingRow label="Период">
				<NumberInput
					step={SPEED_PERIOD.step}
					min={SPEED_PERIOD.min}
					max={SPEED_PERIOD.max}
					bind:value={settings.heads[1]}
					unit="сек"
				/>
			</SettingRow>

			<!-- Скорость рассчитывается из открытия и периода — только показываем. -->
			<SettingRow label="Скорость">
				<span class="text-sm font-semibold tabular-nums" aria-label="Скорость отбора голов">
					{getSamplingRate(
						settings.heads[0],
						settings.heads[1],
						settings,
						VALVE_INDEX.heads
					)
						.toFixed(1)
						.replace('.', ',')} мл/ч
				</span>
			</SettingRow>
		</div>
		<p class="text-base-content/60 text-xs leading-snug">
			Пропускная способность клапана: {formatFlow(settings.valve_bw?.[0] ?? 0)}
		</p>
	</div>

	{#if releaseSupported}
		<div class="flex flex-col">
			<SettingRow label="Снижение, сек" field="heads_final">
				<div id="heads_final">
					<NumberInput
						bind:value={settings.heads_final}
						min={API_LIMITS.heads_final.min}
						max={maxReleaseOpening(settings.heads[1])}
						step={API_LIMITS.heads_final.step}
						unit="сек"
						title="API 1.10: строго меньше периода этапа голов"
					/>
				</div>
			</SettingRow>
		</div>

		<div class="flex flex-col gap-1">
			<h4 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
				Сброс и снижение
			</h4>
			<div class="flex flex-col">
				<SettingRow label="Скорость сброса" field="release_speed">
					<NumberInput
						step={API_LIMITS.release_speed.step}
						min={API_LIMITS.release_speed.min}
						max={maxReleaseOpening(settings.heads[1])}
						bind:value={settings.release_speed}
						unit="сек"
						title="API 1.10: строго меньше периода этапа голов"
					/>
				</SettingRow>

				<SettingRow label="Время сброса" field="release_timer">
					<NumberInput
						step={API_LIMITS.release_timer.step}
						min={API_LIMITS.release_timer.min}
						max={API_LIMITS.release_timer.max}
						bind:value={settings.release_timer}
						unit="сек"
						title="API 1.10: время сброса до 1200 с"
					/>
				</SettingRow>
			</div>
		</div>
	{/if}
</div>
