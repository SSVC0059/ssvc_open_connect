<script lang="ts">
	/**
	 * Вкладка «Параметры отбора»: время открытия клапана и период ШИМ по этапам.
	 *
	 * Каждый этап — отдельное поле API (`heads`, `late_heads`, `hearts`, `tails`)
	 * со своей парой `[время открытия, период]`, поэтому у каждого этапа своя
	 * кнопка правки: это четыре независимых `PUT /rest/settings`, и одна общая
	 * модалка отправила бы лишние три поля.
	 *
	 * Разметка как в остальных переведённых вкладках: заголовок этапа, строки
	 * `SettingRow` — подпись слева, значение справа.
	 */
	import EditNumbersModal from '$lib/components/SsvcSettings/EditNumbersModal.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import type { SsvcSettings, SsvcTuple } from '$lib/types/ssvc';
	import Pencil from '~icons/tabler/pencil';
	import { formatRuNumber } from '$lib/utils/formatters';
	import { SPEED_OPEN, SPEED_PERIOD, validateSsvcSettings } from '$lib/utils/apiLimits';
	import {
		isTailsMode,
		lateHeadsStageAvailable,
		tailsStageAvailable
	} from '$lib/utils/firmwareMode';

	const {
		settings,
		onSave,
		firmwareMode = undefined,
		readOnly = false
	} = $props<{
		settings: SsvcSettings;
		onSave: (field: string, value: any) => void;
		/** Ветка прошивки: 2.3.* — подголовники, 2.2.* — хвосты. */
		firmwareMode?: string;
		readOnly?: boolean;
	}>();

	type StageField = 'heads' | 'late_heads' | 'hearts' | 'tails';

</script>

{#snippet stage(field: StageField, title: string, tuple: SsvcTuple)}
	<section class="flex min-w-0 flex-col" data-setting={field}>
		<header class="border-base-content/10 flex items-center justify-between gap-3 border-b pb-2">
			<h3 class="text-base font-semibold">{title}</h3>
			<EditNumbersModal
				showValue={false}
				disabled={readOnly}
				formatValue={formatRuNumber}
				onSave={(newValues) => onSave(field, [newValues[0].value, newValues[1].value])}
				validate={(values) => {
					if (values[0].value > values[1].value) return false;
					// release_speed/heads_final есть только у ветки 2.3.*: на 2.2.*
					// (хвосты) период голов не должен упираться в чужие поля профиля.
					if (field === 'heads' && !isTailsMode(firmwareMode)) {
						const settingsWithHeads = {
							...settings,
							heads: [values[0].value, values[1].value],
							release_speed: settings.release_speed,
							heads_final: settings.heads_final
						};
						const errors = validateSsvcSettings(settingsWithHeads, [
							'release_speed',
							'heads_final'
						]);
						return errors.length === 0;
					}
					return true;
				}}
				validationMessage="Время открытия не может превышать период; период голов должен быть больше release_speed и heads_final"
				values={[
					{
						name: 'Время открытия клапана',
						value: tuple[0],
						unit: 'сек',
						step: SPEED_OPEN.step,
						precision: 1,
						min: SPEED_OPEN.min,
						max: SPEED_OPEN.max
					},
					{
						name: 'Периодичность',
						value: tuple[1],
						unit: 'сек',
						step: SPEED_PERIOD.step,
						min: SPEED_PERIOD.min,
						max: SPEED_PERIOD.max,
						integer: true
					}
				]}
			>
				<Pencil class="size-4" />
			</EditNumbersModal>
		</header>

		<SettingRow label="Время открытия клапана">
			<span class="text-sm font-semibold tabular-nums">{formatRuNumber(tuple[0])} сек</span>
		</SettingRow>
		<SettingRow label="Периодичность">
			<span class="text-sm font-semibold tabular-nums">{formatRuNumber(tuple[1])} сек</span>
		</SettingRow>
	</section>
{/snippet}

{#if settings}
	<div class="flex min-w-0 flex-col gap-5">
		<p class="text-base-content/60 text-sm">
			Клапан работает циклами: открыт «время открытия», затем пауза до конца периода. Чем меньше
			период, тем ровнее поток.
		</p>

		{@render stage('heads', 'Параметры отбора голов', settings.heads)}

		<!--
			Этап берётся из ветки прошивки, а не из наличия поля: профиль может
			принести поля обеих веток, и на 2.3.* показывалась карточка
			«Параметры отбора хвостов», которую `PUT` молча отбрасывал.
		-->
		{#if lateHeadsStageAvailable(settings, firmwareMode)}
			{@render stage('late_heads', 'Параметры отбора подголовников', settings.late_heads)}
		{/if}

		{@render stage('hearts', 'Параметры отбора тела', settings.hearts)}

		{#if tailsStageAvailable(settings, firmwareMode)}
			{@render stage('tails', 'Параметры отбора хвостов', settings.tails)}
		{/if}
	</div>
{/if}
