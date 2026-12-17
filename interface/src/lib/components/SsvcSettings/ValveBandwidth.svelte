<script lang="ts">
	/**
	 * Вкладка «Клапаны»: пропускная способность клапанов по фракциям.
	 *
	 * Раскладка как в остальных переведённых вкладках: заголовок раздела,
	 * затем строки `SettingRow` — подпись слева, значение справа. Одна модалка
	 * правит всю тройку `valve_bw`: контроллер принимает её одним запросом
	 * (`PUT /rest/settings` с телом `valve_bw: [головы, тело, подголовники|хвосты]`),
	 * поэтому отдельные карандаши у строк означали бы три разных запроса.
	 */
	import EditNumbersModal from '$lib/components/SsvcSettings/EditNumbersModal.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { formatFlow, formatRuNumber } from '$lib/utils/formatters';
	import { API_LIMITS } from '$lib/utils/apiLimits';
	import Pencil from '~icons/tabler/pencil';

	const { settings, onSave, readOnly = false } = $props<{
		settings: SsvcSettings;
		onSave: (field: string, value: any) => void;
		readOnly?: boolean;
	}>();

</script>

{#if settings}
	<div class="flex min-w-0 flex-col gap-4" data-setting="valve_bw">
		<header
			class="border-base-content/10 flex flex-wrap items-center justify-between gap-3 border-b pb-3"
		>
			<div class="min-w-0 flex-1">
				<h3 class="text-lg font-semibold">Настройки пропускной способности клапанов</h3>
				<p class="text-base-content/60 text-sm">
					Сколько миллилитров в час отбирает клапан при полном открытии
				</p>
			</div>
			<!-- Один карандаш на тройку: `valve_bw` уходит в PUT одним запросом. -->
			<div class="shrink-0">
				<EditNumbersModal
					showValue={false}
					disabled={readOnly}
					formatValue={formatRuNumber}
					onSave={(newValues) =>
						onSave('valve_bw', [newValues[0].value, newValues[1].value, newValues[2].value])}
					values={[
						{
							name: 'Головы',
							value: settings.valve_bw[0],
							unit: 'мл/ч',
							step: API_LIMITS.valve_bw.step,
							min: API_LIMITS.valve_bw.min,
							max: API_LIMITS.valve_bw.max,
							integer: true
						},
						{
							name: 'Тело',
							value: settings.valve_bw[1],
							unit: 'мл/ч',
							step: API_LIMITS.valve_bw.step,
							min: API_LIMITS.valve_bw.min,
							max: API_LIMITS.valve_bw.max,
							integer: true
						},
						{
							name: 'Подголовники | Хвосты',
							value: settings.valve_bw[2],
							unit: 'мл/ч',
							step: API_LIMITS.valve_bw.step,
							min: API_LIMITS.valve_bw.min,
							max: API_LIMITS.valve_bw.max,
							integer: true
						}
					]}
				>
					<Pencil class="size-4" />
					<span class="text-sm">Изменить</span>
				</EditNumbersModal>
			</div>
		</header>

		<div class="flex flex-col">
			<SettingRow label="Головы">
				<span class="text-sm font-semibold tabular-nums">
					{formatFlow(settings.valve_bw[0])}
				</span>
			</SettingRow>

			{#if settings.late_heads}
				<SettingRow label="Подголовники">
					<span class="text-sm font-semibold tabular-nums">
						{formatFlow(settings.valve_bw[2])}
					</span>
				</SettingRow>
			{/if}

			<SettingRow label="Тело">
				<span class="text-sm font-semibold tabular-nums">
					{formatFlow(settings.valve_bw[1])}
				</span>
			</SettingRow>

			{#if settings.tails}
				<SettingRow label="Хвосты">
					<span class="text-sm font-semibold tabular-nums">
						{formatFlow(settings.valve_bw[2])}
					</span>
				</SettingRow>
			{/if}
		</div>
	</div>
{/if}
