<script lang="ts">
	/**
	 * Сводка защиты от стопа: пороги по текущей Т отбора и предупреждения о
	 * несовместимых сочетаниях «предекремент + гистерезис» и «Авто 92+ без
	 * предекремента».
	 *
	 * Метрики — не карточки-виджеты, а простые плитки в сетке: тот же приём,
	 * что в просмотре профиля (заголовок капсом, значение крупнее подписи).
	 */
	import {
		FORMULA_END_TEMP,
		formulaStartTempForMode,
		minHysteresisFor,
		predecState,
		protectionThresholds
	} from '$lib/actions/rectificationRules';
	import type { SsvcSettings } from '$lib/types/ssvc';

	const {
		settings,
		onSave,
		tp1Target = null,
		predecAvailable = true,
		readOnly = false
	} = $props<{
		settings: SsvcSettings;
		onSave: (field: string, value: unknown) => void;
		/** Текущая целевая ТД1 из телеметрии; null/undefined — данных нет. */
		tp1Target?: number | null;
		/** Подтверждена ли поддержка предекремента прошивкой (и API 1.9). */
		predecAvailable?: boolean;
		/** Режим только чтения: быстрые исправления скрыты. */
		readOnly?: boolean;
	}>();

	/** 0.12 → «0,12»; 92 → «92»; 78.65 → «78,65». */
	function formatNumber(value: number): string {
		return value
			.toFixed(2)
			.replace(/\.?0+$/, '')
			.replace('.', ',');
	}

	function formatTemp(value: number): string {
		return `${formatNumber(value)} °C`;
	}

	const state = $derived(predecState(settings.predec, settings.hyst));
	const minHyst = $derived(minHysteresisFor(settings.predec));
	const thresholds = $derived(protectionThresholds(tp1Target, settings.hyst, settings.predec));
	const formulaStart = $derived(
		formulaStartTempForMode(settings.formula, settings.formula_start_temp)
	);
	const auto92WithoutPredec = $derived(settings.formula === 2 && settings.predec === 0);

	const stopValue = $derived(
		thresholds ? formatTemp(thresholds.stopAt) : `Т + ${formatNumber(settings.hyst)} °C`
	);
	const stopHint = $derived(
		thresholds ? 'Т отбора + гистерезис' : 'точная Т отбора появится в телеметрии'
	);

	const predecValue = $derived.by(() => {
		if (settings.predec === 0) return 'Выкл';
		if (state === 'hysteresis-too-small') return 'Не сработает';
		if (thresholds?.predecAt != null) return formatTemp(thresholds.predecAt);
		return `стоп − ${formatNumber(settings.predec / 100)} °C`;
	});

	const predecHint = $derived.by(() => {
		if (settings.predec === 0) return 'скорость заранее не снижается';
		if (state === 'hysteresis-too-small') {
			return `нужен гистерезис ≥ ${formatNumber(minHyst ?? 0)} °C`;
		}
		return `за ${formatNumber(settings.predec / 100)} °C до остановки`;
	});

	const formulaValue = $derived(
		settings.formula === 0 ? 'Выкл' : `${formatNumber(formulaStart)} → ${FORMULA_END_TEMP} °C`
	);

	const formulaHint = $derived.by(() => {
		if (settings.formula === 2) return 'полная скорость до первого предекремента';
		if (settings.formula === 1) return 'снижение с начала формулы';
		return 'снижение по ТД2 выключено';
	});

	const metrics = $derived([
		{ label: 'Остановка отбора', value: stopValue, hint: stopHint },
		{ label: 'Предекремент', value: predecValue, hint: predecHint },
		{ label: 'Формула', value: formulaValue, hint: formulaHint }
	]);

	// Правки — только по явному нажатию и только одного поля: пара predec + hyst
	// одним запросом не отправляется, чтобы не получить частичное применение.
	function raiseHysteresis() {
		if (minHyst !== null) onSave('hyst', minHyst);
	}

	function enablePredec() {
		onSave('predec', 7);
	}
</script>

<div class="flex min-w-0 flex-col gap-3">
	<div class="grid gap-2 sm:grid-cols-3">
		{#each metrics as metric (metric.label)}
			<div
				class="border-base-content/10 bg-base-200/40 min-w-0 rounded-lg border p-3"
				data-metric={metric.label}
			>
				<span class="text-base-content/60 block text-xs leading-snug">{metric.label}</span>
				<span class="mt-0.5 block text-base font-semibold break-words">{metric.value}</span>
				<span class="text-base-content/60 mt-0.5 block text-xs leading-snug">{metric.hint}</span>
			</div>
		{/each}
	</div>

	<a
		class="link link-hover text-base-content/70 w-fit text-xs"
		href="https://smartmodule.ru/portfolio/ssvc0059_v2/auto92/"
		target="_blank"
		rel="noopener"
	>
		Как это работает
	</a>

	{#if state === 'hysteresis-too-small' && minHyst !== null}
		<div class="alert alert-warning alert-soft alert-horizontal items-start" role="alert">
			<div class="flex flex-col items-start gap-2">
				<p class="text-sm leading-snug">
					Предекремент не сработает: гистерезис {formatTemp(settings.hyst)} меньше минимального
					{formatTemp(minHyst)} — контроллер отключит предекремент.
				</p>
				{#if predecAvailable && !readOnly}
					<button type="button" class="btn btn-warning btn-xs" onclick={raiseHysteresis}>
						Поднять гистерезис до {formatTemp(minHyst)}
					</button>
				{/if}
			</div>
		</div>
	{/if}

	{#if auto92WithoutPredec}
		<div class="alert alert-warning alert-soft alert-horizontal items-start" role="alert">
			<div class="flex flex-col items-start gap-2">
				<p class="text-sm leading-snug">
					Авто 92+ без предекремента: скорость не снижается заранее — первая ступенька
					сработает в момент остановки и будет резкой.
				</p>
				{#if predecAvailable && !readOnly}
					<button type="button" class="btn btn-warning btn-xs" onclick={enablePredec}>
						Включить предекремент 0,07
					</button>
				{/if}
			</div>
		</div>
	{/if}
</div>
