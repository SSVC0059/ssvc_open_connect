<script lang="ts">
	/**
	 * Вкладка «Параллельный отбор»: дополнительный клапан, работающий параллельно
	 * основному.
	 *
	 * Состав зависит от прошивки:
	 * - `parallel_v1` — клапан №1 парой `[открытие, период]` (SSVC 2.2.*);
	 * - `parallel_v3` — клапан №3 таблицей точек по температуре (SSVC 2.2.*);
	 * - `parallel` — клапан №3 парой `[открытие, период]` (SSVC 2.3.*).
	 *
	 * Поля независимы и каждое уходит своим `PUT /rest/settings`, поэтому у
	 * каждого свой блок с кнопкой правки. Разметка — как в остальных переведённых
	 * вкладках: заголовок, строки `SettingRow`, у точек — таблица.
	 */
	import EditNumbersModal from '$lib/components/SsvcSettings/EditNumbersModal.svelte';
	import EditParallelV3 from '$lib/components/SsvcSettings/EditParallelV3.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import type { SsvcSettings, SsvcTuple } from '$lib/types/ssvc';
	import { formatRuNumber, formatTemp } from '$lib/utils/formatters';
	import { API_LIMITS, SPEED_OPEN, SPEED_PERIOD } from '$lib/utils/apiLimits';
	import { isTailsMode } from '$lib/utils/firmwareMode';
	import Pencil from '~icons/tabler/pencil';

	const {
		settings,
		onSave,
		firmwareMode = undefined,
		readOnly = false
	} = $props<{
		settings: SsvcSettings;
		onSave: (field: string, value: any) => void;
		/** Ветка прошивки: 2.3.* — `parallel`, 2.2.* — `parallel_v1`/`parallel_v3`. */
		firmwareMode?: string;
		readOnly?: boolean;
	}>();

	/**
	 * Поля чужой ветки не показываются и не правятся: `SET` такого поля
	 * контроллер не принимает, а интерфейс показывал бы успех. Ветка
	 * неизвестна — ориентируемся на фактически пришедшие поля.
	 */
	const tailsMode = $derived(isTailsMode(firmwareMode));
	const parallelV1Visible = $derived(
		(tailsMode || firmwareMode === undefined) &&
			Array.isArray(settings.parallel_v1) &&
			settings.parallel_v1.length >= 2
	);
	const parallelV3Visible = $derived(
		(tailsMode || firmwareMode === undefined) &&
			Array.isArray(settings.parallel_v3) &&
			settings.parallel_v3.length > 0
	);
	const parallelVisible = $derived(
		!tailsMode && Array.isArray(settings.parallel) && settings.parallel.length >= 2
	);
</script>

{#snippet stage(field: string, title: string, hint: string, tuple: SsvcTuple, ariaLabel: string)}
	<section class="flex min-w-0 flex-col" data-setting={field}>
		<header class="border-base-content/10 flex items-center justify-between gap-3 border-b pb-2">
			<div class="min-w-0">
				<h3 class="text-base font-semibold">{title}</h3>
				<p class="text-base-content/60 text-xs">{hint}</p>
			</div>
			<EditNumbersModal
				showValue={false}
				disabled={readOnly}
				formatValue={formatRuNumber}
				onSave={(newValues) => onSave(field, [newValues[0].value, newValues[1].value])}
				validate={(values) => values[0].value <= values[1].value}
				validationMessage="Время открытия клапана не может превышать период"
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
				<span class="sr-only">{ariaLabel}</span>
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
			Параллельный отбор открывает дополнительный клапан по тем же правилам, что основной: время
			открытия внутри периода.
		</p>

		{#if parallelV1Visible}
			{@render stage(
				'parallel_v1',
				'Клапан №1',
				'Пара «время открытия — период», прошивка 2.2.*',
				settings.parallel_v1,
				'Изменить параметры клапана №1'
			)}
		{/if}

		{#if parallelV3Visible}
			<section class="flex min-w-0 flex-col" data-setting="parallel_v3">
				<header
					class="border-base-content/10 flex items-center justify-between gap-3 border-b pb-2"
				>
					<div class="min-w-0">
						<h3 class="text-base font-semibold">Клапан №3 по температуре</h3>
						<p class="text-base-content/60 text-xs">
							Таблица точек: температура куба и параметры клапана на этом участке (прошивка 2.2.*)
						</p>
					</div>
					<EditParallelV3
						points={settings.parallel_v3}
						disabled={readOnly}
						onSave={(newPoints) => onSave('parallel_v3', newPoints)}
					/>
				</header>

				<!-- Таблица точек: на узком экране — карточки, на широком — сетка -->
				<div class="mt-2 overflow-x-auto">
					<table class="table table-sm w-full">
						<thead>
							<tr>
								<th scope="col" class="text-base-content/60 font-medium">Температура</th>
								<th scope="col" class="text-base-content/60 font-medium">Открытие, сек</th>
								<th scope="col" class="text-base-content/60 font-medium">Период, сек</th>
							</tr>
						</thead>
						<tbody>
							{#each settings.parallel_v3 as point, index (index)}
								<tr>
									<td class="tabular-nums">{formatTemp(point[0])}</td>
									<td class="tabular-nums">{formatRuNumber(point[1])}</td>
									<td class="tabular-nums">{formatRuNumber(point[2])}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}

		{#if parallelVisible}
			{@render stage(
				'parallel',
				'Клапан №3',
				'Пара «время открытия — период», прошивка 2.3.*',
				settings.parallel,
				'Изменить параметры клапана №3'
			)}
		{/if}
	</div>
{/if}
