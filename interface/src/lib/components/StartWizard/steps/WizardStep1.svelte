<script lang="ts">
	/**
	 * Шаг «Основные»: сдвиг температуры, пауза на себя, формула и предекремент.
	 *
	 * Правки копятся в `settings`, на контроллер уходит только diff при запуске.
	 * Справочные значения (сдвиг, пауза, поправка ТД2, целевая ТД1, фильтр)
	 * показываем текстом: в мастере они не редактируются, а выключенный чекбокс
	 * читался бы как «можно включить» (layout-guide §4.4).
	 */
	import type { OcApiFeature, SsvcSettings } from '$lib/types/ssvc';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import { API_LIMITS } from '$lib/utils/apiLimits';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { formatTemp } from '$lib/utils/formatters';
	import { getInfo, infoCacheVersion } from '$lib/api/ssvcApi';
	import {
		PREDEC_VALUES,
		formulaModeHint,
		minHysteresisFor,
		predecLabel,
		predecState
	} from '$lib/actions/rectificationRules';

	let { settings = $bindable() } = $props<{
		settings: SsvcSettings;
	}>();

	// Режим «Авто 92+» появился в API 1.9. Возможность запрашиваем у контроллера:
	// при отсутствии метаданных считаем её недоступной, иначе на API 1.7/1.8 поле
	// молча отбросит очередь, а визард покажет сохранение.
	type ApiCheckState = 'checking' | 'ok' | 'failed';
	let apiFeatures = $state<OcApiFeature[]>([]);
	// Состояние проверки /rest/oc/info: отличаем «ещё проверяем» и «не удалось»
	// от подтверждённого отсутствия возможности в API.
	let apiCheckState = $state<ApiCheckState>('checking');

	$effect(() => {
		// Перечитываем при сбросе кеша /rest/oc/info (переподключение): контроллер
		// мог быть заменён или перепрошит, и набор возможностей API изменился.
		void $infoCacheVersion;
		let cancelled = false;
		// Пока ответа нет, контролы прошлого подключения не показываем.
		apiFeatures = [];
		apiCheckState = 'checking';
		void (async () => {
			try {
				const info = await getInfo();
				if (!cancelled) {
					apiFeatures = info?.oc.api_features ?? [];
					apiCheckState = 'ok';
				}
			} catch {
				if (!cancelled) {
					apiFeatures = [];
					apiCheckState = 'failed';
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	const formulaAuto92Available = $derived(
		apiFeatures.find((feature) => feature.name === 'formula_auto92')?.available ?? false
	);
	// Предекремент появился в API 1.9 (SET predec=0/7/13). При отсутствии
	// возможности не показываем рабочий контрол: на 1.7/1.8 SET predec молча
	// отбросится очередью, а мастер покажет сохранение.
	const predecAvailable = $derived(
		apiFeatures.find((feature) => feature.name === 'predec')?.available ?? false
	);

	const capabilityTitle = $derived(
		apiCheckState === 'checking'
			? 'Проверка возможностей API…'
			: apiCheckState === 'failed'
				? 'Не удалось проверить возможности API'
				: 'Требуется API 1.9'
	);

	/** 0,12 → «0,12»: подписи и предупреждения в русской десятичной записи. */
	const formatNumber = (value: number): string => value.toFixed(2).replace('.', ',');

	const predecMinHyst = $derived(minHysteresisFor(settings.predec));
	const hysteresisTooSmall = $derived(
		predecState(settings.predec, settings.hyst) === 'hysteresis-too-small'
	);
	const auto92WithoutPredec = $derived(settings.formula === 2 && settings.predec === 0);

	// Правки — только по явному нажатию и только одного поля: мастер сохранит
	// настройки при переходе дальше, молча менять параметры нельзя.
	function raiseHysteresis() {
		if (predecMinHyst !== null) settings.hyst = predecMinHyst;
	}

	function enablePredec() {
		settings.predec = 7;
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
	<SectionHeading level={3}>Основные настройки</SectionHeading>

	<div class="flex flex-col">
		<!--
			`id` оставлены на значениях: раньше они висели на чекбоксах, и на них
			могут ссылаться тесты. Справочное значение — текст, а не выключенный
			чекбокс (layout-guide §4.4).
		-->
		<SettingRow label="Сдвиг температуры отбора" field="hearts_temp_shift">
			<span
				class="text-sm font-semibold"
				id="heartsTempShift"
				aria-label="Сдвиг температуры отбора"
			>
				{Boolean(settings.hearts_temp_shift) ? 'Включено' : 'Выключено'}
			</span>
		</SettingRow>

		<SettingRow label="Пауза на себя" field="hearts_pause">
			<span class="text-sm font-semibold" id="heartsPause" aria-label="Пауза на себя">
				{Boolean(settings.hearts_pause) ? 'Включено' : 'Выключено'}
			</span>
		</SettingRow>

		<!--
			Формула, её начало и подсказка режима — один блок: всё это относится
			к выбору формулы. Поле начала рендерим только при включённой формуле:
			скрытый через opacity контрол оставался в Tab-порядке.
		-->
		<div class="border-base-content/10 flex flex-col gap-1 border-b py-2 last:border-b-0">
			<div class="flex min-h-8 items-center justify-between gap-3">
				<label class="min-w-0 text-sm font-medium" for="formulaMode">Формула</label>
				<select
					bind:value={settings.formula}
					class="select select-sm w-44 shrink-0"
					id="formulaMode"
				>
					<option value={0}>Выкл</option>
					<option value={1}>Вкл</option>
					<option
						value={2}
						disabled={!formulaAuto92Available}
						title={formulaAuto92Available ? undefined : capabilityTitle}
					>
						Авто 92+
					</option>
				</select>
			</div>

			{#if settings.formula > 0}
				<div class="flex justify-end">
					{#if settings.formula === 2}
						<NumberInput
							value={92}
							disabled
							min={84}
							max={100}
							unit="°С"
							placeholder="Начальная температура"
							title="В режиме «Авто 92+» начало формулы всегда 92 °C"
						/>
					{:else}
						<NumberInput
							bind:value={settings.formula_start_temp}
							min={API_LIMITS.formula_start_temp.min}
							max={API_LIMITS.formula_start_temp.max}
							step={API_LIMITS.formula_start_temp.step}
							unit="°С"
							placeholder="Начальная температура"
							title="API 1.10: начало формулы 84…100 °C"
						/>
					{/if}
				</div>
			{/if}

			<!-- Пояснение режима: без него «Авто 92+» выглядит как обычная формула. -->
			<p class="text-base-content/60 text-xs leading-snug">{formulaModeHint(settings.formula)}</p>
			{#if apiCheckState === 'failed'}
				<p class="text-base-content/60 text-xs leading-snug">
					Не удалось проверить возможности API — закройте и откройте мастер, чтобы повторить.
				</p>
			{/if}
		</div>

		<SettingRow label="Предекремент" field="predec">
			<select
				bind:value={settings.predec}
				class="select select-sm w-44"
				id="predecMode"
				aria-label="Предекремент"
				disabled={!predecAvailable}
				title={predecAvailable ? undefined : capabilityTitle}
			>
				{#each PREDEC_VALUES as value}
					<option {value}>{predecLabel(value)}</option>
				{/each}
			</select>
		</SettingRow>

		<!-- Предупреждения не блокируют переход: пользователь может запустить процесс
		     и осознанно, но не должен узнать о проблеме уже после запуска. -->
		{#if auto92WithoutPredec || hysteresisTooSmall}
			<div class="flex flex-col gap-2 py-2" role="status">
				{#if auto92WithoutPredec}
					<div class="alert alert-warning alert-soft alert-horizontal items-start">
						<div class="flex flex-col items-start gap-2">
							<p class="text-sm leading-snug">
								«Авто 92+» не сработает: режим включается после первого предекремента, а
								предекремент выключен. Включите предекремент ({predecLabel(7)} или
								{predecLabel(13)}) или выберите обычную формулу.
							</p>
							{#if predecAvailable}
								<button type="button" class="btn btn-warning btn-xs" onclick={enablePredec}>
									Включить предекремент {predecLabel(7)}
								</button>
							{/if}
						</div>
					</div>
				{/if}
				{#if hysteresisTooSmall && predecMinHyst !== null}
					<div class="alert alert-warning alert-soft alert-horizontal items-start">
						<div class="flex flex-col items-start gap-2">
							<p class="text-sm leading-snug">
								Предекремент {predecLabel(settings.predec)} при гистерезисе
								{formatNumber(settings.hyst)} °C не сработает — контроллер отключит его. Нужен гистерезис
								не меньше {formatNumber(predecMinHyst)} °C.
							</p>
							{#if predecAvailable}
								<button type="button" class="btn btn-warning btn-xs" onclick={raiseHysteresis}>
									Поднять гистерезис до {formatNumber(predecMinHyst)} °C
								</button>
							{/if}
						</div>
					</div>
				{/if}
			</div>
		{/if}

		<SettingRow
			label="Давление в кубе"
			field="tank_mmhg"
			hint="Настройка SSVC: на сколько давление в кубе выше атмосферного (0…50 мм рт. ст.)"
		>
			<!-- `id` от прежней подписи: NumberInput не принимает id, поэтому
			     держим его на обёртке контрола. -->
			<div id="tankPressure">
				<NumberInput
					bind:value={settings.tank_mmhg}
					min={API_LIMITS.tank_mmhg.min}
					max={API_LIMITS.tank_mmhg.max}
					step={API_LIMITS.tank_mmhg.step}
					unit="мм рт. ст."
					title="API 1.10: давление в кубе 0…50 мм рт. ст."
				/>
			</div>
		</SettingRow>

		<SettingRow label="Поправка ТД2" field="tp2_shift">
			<span class="text-sm font-semibold tabular-nums" id="tp2Correction">
				{formatTemp(settings.tp2_shift)}
			</span>
		</SettingRow>

		<SettingRow label="Целевая температура в колонне" field="tp1_control_temp">
			<span class="text-sm font-semibold tabular-nums" id="tp1_control_temp">
				{formatTemp(settings.tp1_control_temp)}
			</span>
		</SettingRow>

		<SettingRow label="Фильтр ТД2" field="tp_filter">
			<span class="text-sm font-semibold" id="tpFilter" aria-label="Фильтр ТД2">
				{Boolean(settings.tp_filter) ? 'Включено' : 'Выключено'}
			</span>
		</SettingRow>
	</div>
</div>
