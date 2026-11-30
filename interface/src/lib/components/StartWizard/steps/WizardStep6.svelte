<script lang="ts">
	/**
	 * Шаг «Отбор»: параллельный отбор клапанами №1 и №3.
	 *
	 * Доступен с API 1.6 — блок закрыт `requireVersion`, как и раньше: при
	 * старой прошивке контроллер не примет эти поля. Параметры клапана — строки
	 * «подпись — значение»; прежняя таблица с четырьмя колонками на телефоне
	 * не влезала в модалку и уходила в горизонтальный скролл.
	 */
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { getSamplingRate } from '$lib/components/StartWizard/wizardLogic';
	import ApiVersionGuard from '$lib/components/ApiVersionGuard.svelte';
	import { requireVersion } from '$lib/actions/versioning';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { formatFlow } from '$lib/utils/formatters';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';

	let { settings = $bindable() } = $props<{
		settings: SsvcSettings;
	}>();
</script>

<ApiVersionGuard
	requiredVersion={1.6}
	message="Функционал настройки параллельного отбора доступен в текущей версии API"
></ApiVersionGuard>

<div class="flex min-w-0 flex-col gap-5" use:requireVersion={1.6}>
	<div class="flex flex-col gap-2">
		<SectionHeading level={3}>Параллельный отбор клапаном №1</SectionHeading>
		<div class="flex flex-col">
			<SettingRow label="Открытие">
				<NumberInput
					step={SPEED_OPEN.step}
					min={SPEED_OPEN.min}
					max={SPEED_OPEN.max}
					bind:value={settings.parallel_v1[0]}
					unit="сек"
				/>
			</SettingRow>

			<SettingRow label="Период">
				<NumberInput
					step={SPEED_PERIOD.step}
					min={SPEED_PERIOD.min}
					max={SPEED_PERIOD.max}
					bind:value={settings.parallel_v1[1]}
					unit="сек"
				/>
			</SettingRow>

			<!-- Расчётная скорость — справочная: приходит из периода и открытия. -->
			<SettingRow label="Скорость">
				<span class="text-sm font-semibold tabular-nums">
					{getSamplingRate(settings.parallel_v1[0], settings.parallel_v1[1], settings)
						.toFixed(1)
						.replace('.', ',')} мл/ч
				</span>
			</SettingRow>
		</div>
		<p class="text-base-content/60 text-xs leading-snug">
			Пропускная способность клапана №1: {formatFlow(settings.valve_bw?.[0] ?? 0)}
		</p>
	</div>

	<div class="flex flex-col gap-2">
		<SectionHeading level={3}>Параллельный отбор клапаном №3</SectionHeading>
		{#if settings.parallel_v3?.length}
			<div class="flex flex-col">
				{#each settings.parallel_v3 as [temp, openTime, period], i}
					{#if i > 0}
						<!-- Разрыв между точками отбора: иначе строки соседних точек
						     сливаются в один список повторяющихся подписей. -->
						<div class="h-2" aria-hidden="true"></div>
					{/if}

					<SettingRow label="Температура">
						<NumberInput
							step={API_LIMITS.parallel_temp.step}
							min={API_LIMITS.parallel_temp.min}
							max={API_LIMITS.parallel_temp.max}
							bind:value={settings.parallel_v3[i][0]}
							unit="°С"
						/>
					</SettingRow>

					<SettingRow label="Открытие">
						<NumberInput
							step={SPEED_OPEN.step}
							min={SPEED_OPEN.min}
							max={SPEED_OPEN.max}
							bind:value={settings.parallel_v3[i][1]}
							unit="сек"
						/>
					</SettingRow>

					<SettingRow label="Период">
						<NumberInput
							step={SPEED_PERIOD.step}
							min={SPEED_PERIOD.min}
							max={SPEED_PERIOD.max}
							bind:value={settings.parallel_v3[i][2]}
							unit="сек"
						/>
					</SettingRow>

					<SettingRow label="Скорость">
						<span class="text-sm font-semibold tabular-nums">
							{getSamplingRate(openTime, period, settings).toFixed(1).replace('.', ',')} мл/ч
						</span>
					</SettingRow>
				{/each}
			</div>

			<p class="text-base-content/60 text-xs leading-snug">
				Пропускная способность клапана №3: {formatFlow(settings.valve_bw?.[2] ?? 0)}
			</p>
		{/if}
	</div>
</div>
