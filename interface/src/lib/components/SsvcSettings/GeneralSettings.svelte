<script lang="ts">
	/**
	 * Вкладка «Общие»: те же поля SSVC, что и раньше, но разложенные по разделам.
	 *
	 * Раскладка повторяет уже переведённые экраны («Профили», «Оборудование»):
	 * на широком экране слева список разделов, справа поля выбранного; на узком
	 * навигацию по разделам уже даёт страница (`SettingsMobileScroll`), поэтому
	 * разделы идут друг под другом без вложенного списка.
	 *
	 * Правки отправляются тем же `onSave(field, value)` → `PUT /rest/settings`;
	 * справочные значения (реле, SIGNAL, фильтр) только показываются — как и в
	 * прежней вёрстке, они приходят из контроллера и здесь не редактируются.
	 */
	import { onMount } from 'svelte';
	import EditNumbersModal from '$lib/components/SsvcSettings/EditNumbersModal.svelte';
	import EditTimeModal from '$lib/components/SsvcSettings/EditTimeModal.svelte';
	import ProcessProtectionPanel from '$lib/components/SsvcSettings/ProcessProtectionPanel.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import { MOBILE_MQ } from '$lib/breakpoints';
	import {
		PREDEC_VALUES,
		formulaModeHint,
		formulaModeLabel,
		formulaStartTempForMode,
		predecLabel
	} from '$lib/actions/rectificationRules';
	import { formatDuration, formatMinutesSeconds, formatRuNumber, formatTemp } from '$lib/utils/formatters';
	import { API_LIMITS, releaseOpeningWithinLimits } from '$lib/utils/apiLimits';
	import {
		isLateHeadsMode,
		isTailsMode,
		releaseFieldsAvailable
	} from '$lib/utils/firmwareMode';

	import type { OcApiFeature, SsvcSettings } from '$lib/types/ssvc';

	const {
		settings,
		onSave,
		apiFeatures = [],
		isSupportRelease,
		tp1Target = null,
		firmwareMode = undefined,
		readOnly = false
	} = $props<{
		settings: SsvcSettings;
		onSave: (field: string, value: unknown) => void;
		apiFeatures?: OcApiFeature[];
		/**
		 * Признак ветки прошивки: «Сброс и снижение» доступно только у прошивки
		 * с подголовниками. undefined — старая прошивка openConnect, поле не отдаёт.
		 */
		isSupportRelease?: boolean;
		/** Текущая целевая ТД1 из телеметрии: панель защиты показывает реальные пороги. */
		tp1Target?: number | null;
		/** Ветка прошивки: `late_heads` (2.3.*) или `tails` (2.2.*). */
		firmwareMode?: string;
		/** Режим «Только чтение»: поля недоступны для изменения. */
		readOnly?: boolean;
	}>();

	/** 2.3.*: полей хвостов у контроллера нет, редактировать их бессмысленно. */
	const lateHeadsMode = $derived(isLateHeadsMode(firmwareMode));

	// Секция «Сброс и снижение» есть только у ветки 2.3.* (подголовники).
	// У 2.2.* (хвосты) её нет: поля не принимаются контроллером, поэтому
	// секция не показывается даже неактивной. При неизвестной ветке —
	// флаг openConnect, а без него прежний фолбэк по release_timer.
	const releaseSectionVisible = $derived.by(() => {
		if (isTailsMode(firmwareMode)) return false;
		if (isLateHeadsMode(firmwareMode)) return true;
		return isSupportRelease === undefined ? Boolean(settings.release_timer) : true;
	});
	const releaseSectionEnabled = $derived(releaseFieldsAvailable(firmwareMode, isSupportRelease));

	//
	// Отсутствие метаданных трактуется как «возможности нет»: включать режим 1.9
	// по умолчанию нельзя, иначе на контроллере 1.7/1.8 поле молча отбросит
	// очередь, а интерфейс покажет успех.
	const formulaAuto92Available = $derived(
		apiFeatures.find((feature: OcApiFeature) => feature.name === 'formula_auto92')?.available ??
			false
	);
	const formulaStartTempAvailable = $derived(
		apiFeatures.find((feature: OcApiFeature) => feature.name === 'formula')?.available ?? true
	);
	const predecAvailable = $derived(
		apiFeatures.find((feature: OcApiFeature) => feature.name === 'predec')?.available ?? false
	);

	type SectionId = 'protection' | 'process' | 'relay' | 'system' | 'temperature' | 'release';

	interface Section {
		id: SectionId;
		title: string;
		summary: string;
	}

	// Выбранный раздел, а не вкладка страницы: переключение не меняет URL —
	// адрес `?tab=general` остаётся точкой входа во всю группу настроек.
	let selectedSection = $state<SectionId>('protection');

	const sections = $derived.by((): Section[] => {
		const list: Section[] = [
			{
				id: 'protection',
				title: 'Защита от стопа',
				summary: 'Пороги остановки, предекремента и формулы'
			},
			{
				id: 'process',
				title: 'Гистерезис и таймеры',
				summary: 'Гистерезис, декремент и таймеры этапов'
			},
			{ id: 'relay', title: 'Реле и SIGNAL', summary: 'Инверсия реле и контроль ТД1' },
			{
				id: 'system',
				title: 'Системные настройки',
				summary: 'Звук, давление и поправки датчиков'
			},
			{
				id: 'temperature',
				title: 'Температурные настройки',
				summary: 'ТД2, формула снижения и стабилизация'
			}
		];
		if (releaseSectionVisible) {
			list.push({
				id: 'release',
				title: 'Сброс и снижение',
				summary: 'Сброс и скорость к окончанию голов'
			});
		}
		return list;
	});

	const activeSection = $derived(
		sections.find((section) => section.id === selectedSection) ?? sections[0]
	);

	/**
	 * Узкий экран: разделы идут подряд, своей навигации нет.
	 *
	 * До `onMount` считаем широким: SSR и jsdom не знают реальную ширину, а
	 * разметка широкого экрана — основная.
	 */
	let isNarrowLayout = $state(false);

	onMount(() => {
		let mediaQuery: MediaQueryList;
		try {
			mediaQuery = window.matchMedia(MOBILE_MQ);
		} catch {
			return;
		}
		const syncLayout = () => (isNarrowLayout = mediaQuery.matches);
		syncLayout();
		mediaQuery.addEventListener('change', syncLayout);
		return () => mediaQuery.removeEventListener('change', syncLayout);
	});

	// Ветка прошивки определяется асинхронно: выбранный раздел может исчезнуть
	// после ответа `/rest/oc/info`.
	$effect(() => {
		if (!sections.some((section) => section.id === selectedSection) && sections[0]) {
			selectedSection = sections[0].id;
		}
	});
</script>

{#snippet sectionBody(id: SectionId)}
	{#if id === 'protection'}
		<ProcessProtectionPanel {settings} {onSave} {tp1Target} {predecAvailable} {readOnly} />
	{:else if id === 'process'}
		<div class="flex flex-col">
			<SettingRow label="Гистерезис при отборе тела" field="hyst">
				<EditNumbersModal
					disabled={readOnly}
					formatValue={formatRuNumber}
					onSave={(newValues) => {
						onSave('hyst', newValues[0].value);
					}}
					values={[
						{
							name: 'Гистерезис',
							value: settings.hyst,
							unit: '°C',
							step: API_LIMITS.hyst.step,
							precision: 2,
							min: API_LIMITS.hyst.min,
							max: API_LIMITS.hyst.max
						}
					]}
				/>
			</SettingRow>

			<SettingRow
				label="Предекремент"
				field="predec"
				hint={predecAvailable ? undefined : 'Требуется API 1.9'}
			>
				<select
					class="select select-sm w-32"
					aria-label="Предекремент"
					disabled={readOnly || !predecAvailable}
					value={settings.predec}
					onchange={(e) => onSave('predec', Number(e.currentTarget.value))}
				>
					{#each PREDEC_VALUES as value}
						<option {value}>{predecLabel(value)}</option>
					{/each}
				</select>
			</SettingRow>

			<SettingRow label="Декремент при отборе тела" field="decrement">
				<EditNumbersModal
					disabled={readOnly}
					formatValue={formatRuNumber}
					onSave={(newValues) => {
						onSave('decrement', newValues[0].value);
					}}
					values={[
						{
							name: 'Декремент при отборе тела',
							value: settings.decrement,
							unit: '%',
							step: API_LIMITS.decrement.step,
							min: API_LIMITS.decrement.min,
							max: API_LIMITS.decrement.max,
							integer: true
						}
					]}
				/>
			</SettingRow>

			<SettingRow label="Время отбора голов" field="heads_timer">
				<EditTimeModal
					disabled={readOnly}
					max={API_LIMITS.heads_timer.max}
					onSave={(v) => onSave('heads_timer', v)}
					seconds={settings.heads_timer}
					step={API_LIMITS.heads_timer.step}
				/>
			</SettingRow>

			<!--
				GET_SETTINGS отдаёт hearts_timer в секундах, а SET принимает
				минуты. Каноническое значение OpenConnect — секунды, шаг 60 с
				гарантирует, что в SET уйдут целые минуты.
			-->
			<SettingRow label="Таймер фиксации температуры отбора тела" field="hearts_timer">
				<EditTimeModal
					disabled={readOnly}
					max={API_LIMITS.hearts_timer.max}
					onSave={(v) => onSave('hearts_timer', v)}
					seconds={settings.hearts_timer}
					step={API_LIMITS.hearts_timer.step}
				/>
			</SettingRow>
		</div>
	{:else if id === 'relay'}
		<div class="flex flex-col">
			<SettingRow label="Реле инвертировано">
				<span class="text-sm font-semibold" aria-label="Реле инвертировано">
					{Boolean(settings.relay_inverted) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow label="Автовключение реле">
				<span class="text-sm font-semibold" aria-label="Автовключение реле">
					{Boolean(settings.relay_autostart) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow label="Контроль ТД1 для выхода SIGNAL">
				<span class="text-sm font-semibold" aria-label="Контроль ТД1 для выхода SIGNAL">
					{Boolean(settings.signal_tp1_control) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow label="Инвертировать SIGNAL">
				<span class="text-sm font-semibold" aria-label="Инвертировать SIGNAL">
					{Boolean(settings.signal_inverted) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow label="Целевая температура на ТД1 при контроле ТД1 для выхода SIGNAL">
				<span class="text-sm font-semibold tabular-nums">
					{formatTemp(settings.tp1_control_temp)}
				</span>
			</SettingRow>

			<SettingRow label="Старт по ТД1 при контроле ТД1 для выхода SIGNAL">
				<span
					class="text-sm font-semibold"
					aria-label="Старт по ТД1 при контроле ТД1 для выхода SIGNAL"
				>
					{Boolean(settings.tp1_control_start) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>
		</div>
	{:else if id === 'system'}
		<div class="flex flex-col">
			<SettingRow label="Звук">
				<span class="text-sm font-semibold" aria-label="Звук">
					{Boolean(settings.sound) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow label="Барометр">
				<span class="text-sm font-semibold" aria-label="Барометр">
					{Boolean(settings.pressure) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow
				label="Отложенный пуск"
				field="start_delay"
				hint="Задаётся стабилизацией в профиле; формат мин:сек, в API — секунды"
			>
				<span class="text-sm font-semibold tabular-nums" data-testid="start-delay-value">
					{formatMinutesSeconds(settings.start_delay)}
				</span>
			</SettingRow>

			<SettingRow
				label="Давление в кубе"
				field="tank_mmhg"
				hint="На сколько давление в кубе выше атмосферного: гидравлическое сопротивление колонны. SSVC прибавляет это значение к показаниям барометра. OpenConnect перекрывает его измерением BMP581, пока идёт процесс"
			>
				<EditNumbersModal
					disabled={readOnly}
					formatValue={formatRuNumber}
					onSave={(newValues) => {
						onSave('tank_mmhg', newValues[0].value);
					}}
					values={[
						{
							name: 'Давление в кубе',
							value: settings.tank_mmhg,
							unit: 'мм рт. ст.',
							step: API_LIMITS.tank_mmhg.step,
							min: API_LIMITS.tank_mmhg.min,
							max: API_LIMITS.tank_mmhg.max,
							integer: true
						}
					]}
				/>
			</SettingRow>

			<SettingRow label="Поправка ТД2">
				<span class="text-sm font-semibold tabular-nums">{formatTemp(settings.tp2_shift)}</span>
			</SettingRow>

			<SettingRow label="Фильтр ТД">
				<span class="text-sm font-semibold" aria-label="Фильтр ТД">
					{Boolean(settings.tp_filter) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>
		</div>
	{:else if id === 'temperature'}
		<div class="flex flex-col">
			<!--
				Хвосты есть только у ветки 2.2.*: на 2.3.* `SET tails_temp`
				контроллер не принимает, поле было бы «мёртвым».
			-->
			{#if !lateHeadsMode}
				<SettingRow label="Температура ТД2 завершения отбора хвостов" field="tails_temp">
					<EditNumbersModal
						disabled={readOnly}
						values={[
							{
								name: 'Температура ТД2 завершения отбора хвостов',
								value: settings.tails_temp ?? 0,
								unit: '°C',
								min: API_LIMITS.tails_temp.min,
								max: API_LIMITS.tails_temp.max,
								step: API_LIMITS.tails_temp.step
							}
						]}
						formatValue={formatRuNumber}
						onSave={(newValues) => {
							onSave('tails_temp', newValues[0].value);
						}}
					/>
				</SettingRow>
			{/if}

			<SettingRow label="Температура ТД2 (куба) завершения отбора тела" field="hearts_finish_temp">
				<EditNumbersModal
					disabled={readOnly}
					values={[
						{
							name: 'Температура ТД2 (куба) завершения отбора тела',
							value: settings.hearts_finish_temp,
							unit: '°C',
							min: API_LIMITS.hearts_finish_temp.min,
							max: API_LIMITS.hearts_finish_temp.max,
							step: API_LIMITS.hearts_finish_temp.step
						}
					]}
					formatValue={formatRuNumber}
					onSave={(newValues) => {
						onSave('hearts_finish_temp', newValues[0].value);
					}}
				/>
			</SettingRow>

			<SettingRow label="Сдвиг температуры отбора тела на 0,07 °C">
				<span class="text-sm font-semibold" aria-label="Сдвиг температуры отбора тела на 0,07 °C">
					{Boolean(settings.hearts_temp_shift) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow label="Пауза «на себя»">
				<span class="text-sm font-semibold" aria-label="Пауза «на себя»">
					{Boolean(settings.hearts_pause) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>

			<SettingRow label="Формула" field="formula" hint={formulaModeHint(settings.formula)}>
				<select
					class="select select-sm w-36"
					aria-label="Формула"
					disabled={readOnly}
					value={settings.formula}
					onchange={(e) => onSave('formula', Number(e.currentTarget.value))}
				>
					{#each [0, 1, 2] as mode}
						<option
							value={mode}
							disabled={mode === 2 && !formulaAuto92Available}
							title={mode === 2 && !formulaAuto92Available ? 'Требуется API 1.9' : ''}
						>
							{formulaModeLabel(mode)}
						</option>
					{/each}
				</select>
			</SettingRow>

			{#if !formulaStartTempAvailable}
				<SettingRow label="Температура начала формулы" hint="Требуется API 1.9">
					<span class="text-base-content/50 text-sm font-semibold tabular-nums">
						{formatTemp(settings.formula_start_temp)}
					</span>
				</SettingRow>
			{:else if settings.formula === 2}
				<SettingRow label="Температура начала формулы" hint="В «Авто 92+» начало формулы — 92 °C">
					<span class="text-base-content/50 text-sm font-semibold tabular-nums">
						{formatTemp(formulaStartTempForMode(2, settings.formula_start_temp))}
					</span>
				</SettingRow>
			{:else}
				<SettingRow
					label="Температура начала формулы"
					field="formula_start_temp"
					hint={settings.formula === 1 && !(Number(settings.formula_start_temp) > 0)
						? '0 заменён на 84 °C прошивкой'
						: undefined}
				>
					<EditNumbersModal
						disabled={readOnly}
						formatValue={formatRuNumber}
						onSave={(newValues) => {
							onSave('formula_start_temp', newValues[0].value);
						}}
						values={[
							{
								name: 'Температура начала формулы',
								// 0 — незаданное поле: прошивка клампит 0 к 84 °C,
								// поэтому показываем эффективное значение, а не «0».
								value: formulaStartTempForMode(settings.formula, settings.formula_start_temp),
								unit: '°C',
								min: API_LIMITS.formula_start_temp.min,
								max: API_LIMITS.formula_start_temp.max,
								step: API_LIMITS.formula_start_temp.step
							}
						]}
					/>
				</SettingRow>
			{/if}

			<SettingRow label="Лимит стабилизации" hint="0 — лимит отключён">
				<span class="text-sm font-semibold tabular-nums">
					{formatDuration(settings.stab_limit_time)}
				</span>
			</SettingRow>

			<SettingRow label="Завершить этап при превышении лимита стабилизации">
				<span
					class="text-sm font-semibold"
					aria-label="Завершить этап при превышении лимита стабилизации"
				>
					{Boolean(settings.stab_limit_finish) ? 'Включено' : 'Выключено'}
				</span>
			</SettingRow>
		</div>
	{:else if id === 'release'}
		<div class="flex flex-col">
			{#if !releaseSectionEnabled}
				<p class="alert alert-warning alert-soft mb-3 text-sm" role="status">
					Доступно только для прошивки с подголовниками (late_heads).
				</p>
			{/if}

			<SettingRow label="Время сброса" field="release_timer">
				{#if releaseSectionEnabled}
					<EditNumbersModal
						disabled={readOnly}
						formatValue={formatRuNumber}
						onSave={(newValues) => {
							onSave('release_timer', newValues[0].value);
						}}
						values={[
							{
								name: 'Время сброса.',
								value: Math.max(0, settings.release_timer),
								unit: 'сек',
								step: API_LIMITS.release_timer.step,
								min: API_LIMITS.release_timer.min,
								max: API_LIMITS.release_timer.max,
								integer: true
							}
						]}
					/>
				{:else}
					<span class="text-base-content/50 text-sm font-semibold tabular-nums">
						{settings.release_timer} сек
					</span>
				{/if}
			</SettingRow>

			<SettingRow label="Скорость сброса" field="release_speed">
				{#if releaseSectionEnabled}
					<EditNumbersModal
						disabled={readOnly}
						formatValue={formatRuNumber}
						onSave={(newValues) => {
							onSave('release_speed', newValues[0].value);
						}}
						validate={(values) => releaseOpeningWithinLimits(values[0].value, settings.heads[1])}
						validationMessage="Значение должно быть меньше периода этапа отбора голов ({settings.heads[1]} с)"
						values={[
							{
								name: 'Скорость сброса (время открытого клапана)',
								value: Math.max(0, settings.release_speed),
								unit: 'сек',
								step: API_LIMITS.release_speed.step,
								min: API_LIMITS.release_speed.min,
								max: API_LIMITS.release_speed.max
							}
						]}
					/>
				{:else}
					<span class="text-base-content/50 text-sm font-semibold tabular-nums">
						{settings.release_speed} сек
					</span>
				{/if}
			</SettingRow>

			<SettingRow label="Скорость отбора к окончанию голов" field="heads_final">
				{#if releaseSectionEnabled}
					<EditNumbersModal
						disabled={readOnly}
						formatValue={formatRuNumber}
						onSave={(newValues) => {
							onSave('heads_final', newValues[0].value);
						}}
						validate={(values) => releaseOpeningWithinLimits(values[0].value, settings.heads[1])}
						validationMessage="Значение должно быть меньше периода этапа отбора голов ({settings.heads[1]} с)"
						values={[
							{
								name: 'Скорость отбора к окончанию голов',
								value: Math.max(0, settings.heads_final),
								unit: 'сек',
								min: API_LIMITS.heads_final.min,
								max: API_LIMITS.heads_final.max,
								step: API_LIMITS.heads_final.step
							}
						]}
					/>
				{:else}
					<span class="text-base-content/50 text-sm font-semibold tabular-nums">
						{settings.heads_final} сек
					</span>
				{/if}
			</SettingRow>
		</div>
	{/if}
{/snippet}

{#if settings}
	{#if isNarrowLayout}
		<!-- Узкий экран: разделы подряд, навигация уже есть на уровне страницы. -->
		<div class="flex min-w-0 flex-col gap-5">
			{#each sections as section (section.id)}
				<section
					class="border-base-content/10 flex min-w-0 flex-col gap-2 border-b pb-4 last:border-b-0"
				>
					<h3 class="text-base font-semibold">{section.title}</h3>
					{@render sectionBody(section.id)}
				</section>
			{/each}
		</div>
	{:else}
		<div class="grid min-w-0 items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
			<!-- Разделы: вертикальный список, как в «Профилях» и «Оборудовании». -->
			<div class="min-w-0">
				<ul class="m-0 flex list-none flex-col gap-0.5 p-0" aria-label="Разделы настроек SSVC">
					{#each sections as section (section.id)}
						<li class="min-w-0">
							<button
								type="button"
								class="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-normal transition {selectedSection ===
								section.id
									? 'bg-base-content/10 font-medium'
									: 'hover:bg-base-content/5'}"
								aria-current={selectedSection === section.id ? 'true' : undefined}
								onclick={() => (selectedSection = section.id)}
							>
								<span class="flex min-w-0 flex-col gap-0.5">
									<span class="leading-snug">{section.title}</span>
									<span class="text-base-content/60 truncate text-xs">{section.summary}</span>
								</span>
							</button>
						</li>
					{/each}
				</ul>
			</div>

			<!-- Поля выбранного раздела: без карточки, отделены линией -->
			<div class="border-base-content/10 min-w-0 lg:min-h-[26rem] lg:border-l lg:pl-5">
				<header class="border-base-content/10 mb-4 border-b pb-3">
					<h3 class="text-lg font-semibold">{activeSection?.title}</h3>
					<p class="text-base-content/60 text-sm">{activeSection?.summary}</p>
				</header>

				{@render sectionBody(selectedSection)}
			</div>
		</div>
	{/if}
{/if}
