<script lang="ts">
	/**
	 * Шаг «Отбор»: параллельный отбор дополнительным клапаном.
	 *
	 * Состав зависит от ветки прошивки:
	 * - 2.3.* — `parallel`, клапан №3 парой «открытие — период»;
	 * - 2.2.* — `parallel_v1` (клапан №1) и `parallel_v3` (клапан №3 таблицей
	 *   точек по температуре).
	 *
	 * Раньше шаг всегда правил `parallel_v1`/`parallel_v3` и показывался только
	 * при наличии `parallel_v3`: на 2.3.* он не появлялся вовсе, хотя `parallel`
	 * у контроллера есть. Параметры клапана — строки «подпись — значение»;
	 * прежняя таблица с четырьмя колонками на телефоне не влезала в модалку
	 * и уходила в горизонтальный скролл.
	 */
	import { VALVE_INDEX } from '@ssvc/rectification';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { getSamplingRate } from '$lib/components/StartWizard/wizardLogic';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { formatFlow } from '$lib/utils/formatters';
	import { isTailsMode } from '$lib/utils/firmwareMode';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';

	let {
		settings = $bindable(),
		/** Ветка прошивки: `late_heads` (2.3.*) или `tails` (2.2.*). */
		firmwareMode = undefined
	} = $props<{
		settings: SsvcSettings;
		firmwareMode?: string;
	}>();

	/** Прошивка 2.2.*: клапан №1 и таблица точек клапана №3 по температуре. */
	const tailsMode = $derived(isTailsMode(firmwareMode));
	/**
	 * Ветка неизвестна (старая прошивка без `mode`) — показываем только то,
	 * что реально пришло в настройках: пустые блоки хуже отсутствующих.
	 */
	const showParallel = $derived(!tailsMode);
	const showParallelV1 = $derived(tailsMode || Boolean(settings?.parallel_v1?.length));
	const showParallelV3 = $derived(tailsMode || Boolean(settings?.parallel_v3?.length));
</script>

<div class="flex min-w-0 flex-col gap-5">
	{#if showParallel}
		<div class="flex flex-col gap-2">
			<SectionHeading level={3}>Параллельный отбор клапаном №3</SectionHeading>
			<div class="flex flex-col">
				<SettingRow label="Открытие">
					<NumberInput
						step={SPEED_OPEN.step}
						min={SPEED_OPEN.min}
						max={SPEED_OPEN.max}
						bind:value={settings.parallel[0]}
						unit="сек"
					/>
				</SettingRow>

				<SettingRow label="Период">
					<NumberInput
						step={SPEED_PERIOD.step}
						min={SPEED_PERIOD.min}
						max={SPEED_PERIOD.max}
						bind:value={settings.parallel[1]}
						unit="сек"
					/>
				</SettingRow>

				<!-- Расчётная скорость — справочная: приходит из периода и открытия. -->
				<SettingRow label="Скорость">
					<span class="text-sm font-semibold tabular-nums">
						{getSamplingRate(
							settings.parallel[0],
							settings.parallel[1],
							settings,
							VALVE_INDEX.third
						)
							.toFixed(1)
							.replace('.', ',')} мл/ч
					</span>
				</SettingRow>
			</div>
			<p class="text-base-content/60 text-xs leading-snug">
				Пропускная способность клапана №3: {formatFlow(settings.valve_bw?.[2] ?? 0)}
			</p>
		</div>
	{/if}

	{#if showParallelV1}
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

				<SettingRow label="Скорость">
					<span class="text-sm font-semibold tabular-nums">
						{getSamplingRate(
							settings.parallel_v1[0],
							settings.parallel_v1[1],
							settings,
							VALVE_INDEX.heads
						)
							.toFixed(1)
							.replace('.', ',')} мл/ч
					</span>
				</SettingRow>
			</div>
			<p class="text-base-content/60 text-xs leading-snug">
				Пропускная способность клапана №1: {formatFlow(settings.valve_bw?.[0] ?? 0)}
			</p>
		</div>
	{/if}

	{#if showParallelV3 && settings.parallel_v3?.length}
		<div class="flex flex-col gap-2">
			<SectionHeading level={3}>Параллельный отбор клапаном №3</SectionHeading>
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
							{getSamplingRate(openTime, period, settings, VALVE_INDEX.third)
								.toFixed(1)
								.replace('.', ',')} мл/ч
						</span>
					</SettingRow>
				{/each}
			</div>

			<p class="text-base-content/60 text-xs leading-snug">
				Пропускная способность клапана №3: {formatFlow(settings.valve_bw?.[2] ?? 0)}
			</p>
		</div>
	{/if}
</div>
