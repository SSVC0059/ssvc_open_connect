<script lang="ts">
	/**
	 * Титульная страница — телеметрия процесса.
	 *
	 * Раскладка как в остальных переведённых экранах: без стеклянных карточек,
	 * секции разделены заголовками капсом и тонкими линиями. Сверху — строка
	 * состояния (этап, T1, T2, давление), дальше три колонки:
	 * слева управление и датчики, в центре схема, справа этапы и параметры.
	 *
	 * На узком экране колонки идут друг под другом, схема остаётся самой крупной.
	 */
	import RectImg from '$lib/components/Telemetry/RectImg.svelte';
	import type { SsvcOpenConnectMessage, Xkc25StatusResponse } from '$lib/types/ssvc.ts';
	import {
		fetchAlarmThresholds,
		fetchHardwareConfig,
		fetchSensorsTemperatureByZone,
		fetchTelemetry,
		fetchXkc25Status
	} from '$lib/api/ssvcApi';
	import Control from '$lib/components/Telemetry/Control.svelte';
	import PredecEvents from '$lib/components/Telemetry/PredecEvents.svelte';
	import { appendPredecEvents, type PredecEvent } from '$lib/components/Telemetry/predecEvents';
	import { predecEventDelta } from '$lib/actions/rectificationRules';
	import ValveParameters from '$lib/components/Telemetry/ValveParameters.svelte';
	import { getStageDescription } from '$lib/utils/ssvcHelper';
	import ThermalSensors from '$lib/components/Telemetry/ThermalSensors.svelte';
	import type { AlarmThresholdsState, TemperatureResponse } from '$lib/types/Sensors';
	import ApiVersionGuard from '$lib/components/ApiVersionGuard.svelte';

	let data = $state<SsvcOpenConnectMessage | null>();

	/**
	 * События предекремента: `preempt_cnt` опрашивается раз в 2 с, поэтому
	 * фиксируем только прирост между опросами. Сбрасываем при смене прогона —
	 * это новый этап со своим счётчиком.
	 */
	let prevPreemptCnt = $state<number | null>(null);
	let predecEvents = $state<PredecEvent[]>([]);
	let predecEventIndex = $state(0);
	let predecRunKey = $state<string | null>(null);
	// Опрос телеметрии не должен выполняться параллельно сам с собой.
	let telemetryInFlight = false;
	let temperatureResponse = $state<TemperatureResponse | null>();
	let alarmThresholds = $state<AlarmThresholdsState | null>();
	let xkc25Status = $state<Xkc25StatusResponse | null>(null);
	/**
	 * Калибровочная поправка барометра SSVC, мм рт. ст. Приходит только из
	 * конфига оборудования: в телеметрии SSVC этой величины нет.
	 */
	let cfgPressureOffset = $state<number | null>(null);

	let telemetry = $derived(data?.telemetry);
	let status = $derived(data?.status);

	/**
	 * Число из ответа SSVC: часть полей `common` приходит строками
	 * (`"78.6"`), поэтому `.toFixed()` на них падал и статус-бар с
	 * датчиками не обновлялся. Приводим один раз и форматируем безопасно.
	 */
	function toNumber(value: unknown): number | null {
		const numeric = typeof value === 'number' ? value : Number(value);
		return Number.isFinite(numeric) ? numeric : null;
	}

	/** 78.6 → «78,60»: в интерфейсе русская десятичная запись. */
	function formatTempValue(value: number | null): string {
		return value === null ? '—' : value.toFixed(2).replace('.', ',');
	}

	const columnTemp = $derived(toNumber(telemetry?.common?.tp1));
	const tankTemp = $derived(toNumber(telemetry?.common?.tp2));

	/**
	 * Атмосферное давление по барометру SSVC (`common.mmhg`) с калибровочной
	 * поправкой из настроек оборудования.
	 *
	 * `common.mmhg` — это НЕ давление в кубе, а показание барометра на плате
	 * SSVC0059, по которому SSVC пересчитывает `tp1_sap`/`tp2_sap` к нормальному
	 * атмосферному давлению. Давление в кубе — отдельная величина
	 * (`relative_pressure` / `tank_mmhg_act`): избыток над атмосферным.
	 *
	 * Приходит строкой, поэтому приводим к числу и не показываем, если значение
	 * не разобралось.
	 */
	const ssvcPressureRaw = $derived.by((): number | null => {
		const raw = telemetry?.common?.mmhg;
		const value = typeof raw === 'number' ? raw : Number(raw);
		return Number.isFinite(value) && value > 0 ? value : null;
	});

	const pressureOffset = $derived(cfgPressureOffset ?? 0);

	/** Атмосферное давление SSVC, приведённое к BMP581 калибровкой. */
	const ssvcPressure = $derived(
		ssvcPressureRaw === null ? null : ssvcPressureRaw + pressureOffset
	);

	/**
	 * Избыточное давление в кубе (`common.relative_pressure`), которое
	 * OpenConnect сам измеряет через BMP581 и отправляет в SSVC как
	 * `tank_mmhg_act`.
	 *
	 * В API 1.10 такого поля нет: SSVC его не присылает. Значение считается
	 * прошивкой как «давление в кубе − атмосферное (SSVC + поправка)» и
	 * появляется здесь только когда давление реально измерено.
	 */
	const tankGauge = $derived.by((): number | null => {
		const value = toNumber(telemetry?.common?.relative_pressure);
		return value === null ? null : value;
	});

	/** Что именно прошивка отправила в SSVC как `tank_mmhg_act` (диагностика). */
	const tankMmhgActSent = $derived.by((): number | null => {
		const value = toNumber(telemetry?.common?.tank_mmhg_act);
		return value === null ? null : value;
	});

	// Датчик давления (BMP581) из /rest/sensor. По зоне он закреплён за кубом,
	// поэтому в интерфейсе подписан как давление в кубе, а не как атмосферное:
	// «атмосферное» на этом экране — показание барометра самого SSVC.
	const pressureSensor = $derived.by(() => {
		if (!temperatureResponse) return null;
		for (const sensorMap of Object.values(temperatureResponse)) {
			for (const [address, reading] of Object.entries(sensorMap)) {
				if (reading?.type === 'pressure') {
					return { address, ...reading };
				}
			}
		}
		return null;
	});

	/**
	 * Таймер ещё не идёт и показывает нули: «0:00:00», «00:00:00», «0:00».
	 *
	 * Такие строки в «Параметрах работы» ничего не сообщают, но занимают место
	 * и мешают понять, что процесс ещё не запущен.
	 */
	function isZeroDuration(value: string): boolean {
		return /^0+:0{2}(:0{2})?$/.test(value.trim());
	}

	const stageTitle = $derived(getStageDescription(telemetry ? telemetry.type : ''));

	/**
	 * Этапы отбора в порядке процесса: головы → подголовники → тело → хвосты.
	 *
	 * `telemetry.volume` приходит объектом, и `Object.entries` отдавал этапы в
	 * порядке вставки в JSON — на экране «Тело» оказывалось между «Головами» и
	 * «Подголовниками». Порядок задан явно.
	 *
	 * Список этапов зависит от ветки прошивки SSVC: `late_heads` — подголовники
	 * вместо хвостов, `tails` — хвосты вместо подголовников. Признак берём из
	 * самого ответа: `fillSettings`/телеметрия пропускают отсутствующий этап.
	 */
	const stageRows = $derived.by(() => {
		const volume = telemetry?.volume;
		if (!volume) return [];

		const rows = [
			{ key: 'heads', label: 'Головы' },
			{ key: 'late_heads', label: 'Подголовники' },
			{ key: 'hearts', label: 'Тело' },
			{ key: 'tails', label: 'Хвосты' }
		]
			.filter((stage) => volume[stage.key] !== undefined)
			.map((stage) => ({
				...stage,
				volume: volume[stage.key] ?? 0,
				active: telemetry?.type === stage.key
			}));

		// Пока отбор не начался, все значения нулевые — блок не показываем:
		// иначе он занимает место пустыми строками и поджимает схему.
		return rows.some((row) => row.volume > 0 || row.active) ? rows : [];
	});

	/**
	 * «Параметры работы» — только строки с содержательным значением.
	 *
	 * Пустые строки (`undefined`, нулевые таймеры «0:00:00», `alc = 0`, счётчик
	 * стопов `0`) не показываются вовсе: при первом запуске блок оставался
	 * почти пустым и сдвигал компоновку. Если содержательных строк не осталось,
	 * блок скрывается целиком.
	 */
	const paramRows = $derived.by(() => {
		const t = telemetry;
		if (!t) return [];

		const rows: Array<{ key: string; label: string; value: string }> = [];
		const add = (key: string, label: string, value: string | number | undefined | null) => {
			if (value === undefined || value === null) return;
			const text = String(value).trim();
			// Пустая строка и нулевая длительность — не данные, а заглушка.
			if (!text || isZeroDuration(text)) return;
			rows.push({ key, label, value: text });
		};

		// Счётчик стопов: ноль означает «стопов не было» — отдельная строка об
		// этом ничего не добавляет.
		if (t.stops > 0) add('stops', 'Количество стопов', t.stops);
		add('start_time', 'Время старта', t.start_time);
		// Время окончания приходит только после завершения процесса; раньше его
		// вообще не показывали, и по окончании оставалась одна дата старта.
		add('end_time', 'Время окончания', t.end_time);
		add('countdown', 'До завершения этапа', t.countdown);
		add('time', 'Общее время', t.time);
		if (t.alc) add('alc', 'Спирта в кубе', `${t.alc}%`);
		if (t.type === 'hearts' && t.preempt_cnt !== undefined) {
			add('preempt_cnt', 'Упреждающие снижения', t.preempt_cnt);
		}
		if (t.common.cfg_chgd) add('tts', 'Сохранение настроек через', `${t.common.tts ?? 0} с`);
		// Диагностика передачи давления: что именно ушло в SSVC как
		// `tank_mmhg_act`. Без этой строки проверить отправку было нельзя.
		if (tankMmhgActSent !== null) {
			add(
				'tank_mmhg_act',
				'Отправлено в SSVC',
				`${tankMmhgActSent.toFixed(1).replace('.', ',')} мм рт. ст.`
			);
		}

		return rows;
	});

	// параметры опроса
	const TELEMETRY_INTERVAL = 2000;
	const STATUS_INTERVAL = 3000;
	const BASE_INTERVAL = 1000; // Базовый интервал
	let TEMPERATURE_REQUEST_INTERVAL = 3000;

	let telemetryCounter = 0;
	let statusCounter = 0;

	const loadAlarmThresholds = async () => {
		try {
			alarmThresholds = await fetchAlarmThresholds();
		} catch (err) {
			if (err instanceof Error) {
			}
		}
	};

	// Функция для перезагрузки данных
	const reloadSensors = async () => {
		try {
			temperatureResponse = await fetchSensorsTemperatureByZone();
		} catch (err) {
			if (err instanceof Error) {
			}
		}
	};

	/**
	 * Поправка барометра меняется только калибровкой в настройках, но читается
	 * вместе с датчиками: страница открывается в другой вкладке и должна видеть
	 * актуальное значение без перезагрузки.
	 */
	const reloadPressureOffset = async () => {
		try {
			const cfg = await fetchHardwareConfig();
			cfgPressureOffset = cfg?.pressureOffsetMmhg ?? 0;
		} catch (err) {
			if (err instanceof Error) {
			}
		}
	};

	// Статус XKC-25 нужен индикаторам заполнения: он несёт признак калибровки датчиков.
	const reloadXkc25Status = async () => {
		try {
			const next = await fetchXkc25Status();
			if (next) {
				xkc25Status = next;
			}
		} catch (err) {
			if (err instanceof Error) {
			}
		}
	};

	async function loadTelemetry(): Promise<void> {
		// Не запускаем новый опрос, пока не вернулся предыдущий: поздний ответ
		// откатил бы baseline preempt_cnt и продублировал событие.
		if (telemetryInFlight) return;
		telemetryInFlight = true;

		try {
			const shouldGetTelemetry = telemetryCounter % (TELEMETRY_INTERVAL / BASE_INTERVAL) === 0;
			const shouldGetStatus = statusCounter % (STATUS_INTERVAL / BASE_INTERVAL) === 0;

			let _data;
			if (shouldGetTelemetry && shouldGetStatus) {
				// Если совпали оба интервала - делаем оба запроса
				_data = await fetchTelemetry();
			} else if (shouldGetTelemetry) {
				_data = await fetchTelemetry();
			}

			if (_data) {
				// Собираем новый объект: берём предыдущие поля (если есть), затем накладываем _data.
				// Это позволяет сохранять status, если _data не содержит status.
				const base = { ...(data ?? {}) };
				const merged = {
					...base,
					..._data,
					telemetry: {
						...(_data.telemetry ?? base.telemetry ?? {})
					}
				};

				// Если в ответе нет status — сохраняем старый статус (если был)
				if (_data.status === undefined && base.status !== undefined) {
					merged.status = base.status;
				}

				// Новый прогон: счётчик preempt_cnt мог сброситься — начинаем заново,
				// чтобы сам сброс не выглядел как событие предекремента. `pid`
				// различает прогоны с одинаковым этапом.
				const nextTelemetry = merged.telemetry;
				const runKey = `${nextTelemetry.type ?? ''}:${nextTelemetry.pid ?? ''}`;
				if (predecRunKey !== runKey) {
					predecRunKey = runKey;
					prevPreemptCnt = null;
					predecEvents = [];
					predecEventIndex = 0;
				}

				const nextPreemptCnt = nextTelemetry.preempt_cnt;
				if (typeof nextPreemptCnt === 'number') {
					const delta = predecEventDelta(prevPreemptCnt, nextPreemptCnt);
					if (delta > 0) {
						predecEventIndex += 1;
						predecEvents = appendPredecEvents(predecEvents, {
							index: predecEventIndex,
							count: delta,
							td1: nextTelemetry.common?.tp1,
							td2: nextTelemetry.common?.tp2
						});
					}
					prevPreemptCnt = nextPreemptCnt;
				}

				data = merged;
			}

			telemetryCounter++;
			statusCounter++;
		} catch (err: any) {
		} finally {
			telemetryInFlight = false;
		}
	}

	$effect(() => {
		loadTelemetry();
		reloadSensors();
		reloadPressureOffset();
		loadAlarmThresholds();
		reloadXkc25Status();

		const telemetryInt = setInterval(() => loadTelemetry(), BASE_INTERVAL);
		const thermal_sensors = setInterval(() => {
			reloadSensors();
			reloadXkc25Status();
		}, TEMPERATURE_REQUEST_INTERVAL);
		// Поправку читаем реже датчиков: она меняется только калибровкой.
		const pressureOffsetInt = setInterval(() => reloadPressureOffset(), 30000);

		return () => {
			clearInterval(telemetryInt);
			clearInterval(thermal_sensors);
			clearInterval(pressureOffsetInt);
		};
	});
</script>

{#snippet param(label: string, value: string)}
	<!-- Строка «подпись — значение»: длинные значения (дата старта) не ломают
	     сетку и не отрывают подписи от значений. -->
	<div class="border-base-content/10 flex items-baseline justify-between gap-3 border-b py-1.5 last:border-b-0">
		<dt class="text-base-content/60 min-w-0 text-sm leading-snug">{label}</dt>
		<dd class="shrink-0 text-sm font-semibold tabular-nums">{value}</dd>
	</div>
{/snippet}

<div class="flex min-w-0 flex-col gap-4">
	{#if status?.uartConnectionError}
		<div class="alert alert-warning alert-soft" role="alert">
			<span class="text-sm">
				Нет связи с SSVC. Проверьте подключение по UART и включено ли устройство.
			</span>
		</div>
	{/if}

	<!-- Строка состояния: этап и ключевые температуры одной линией -->
	<div
		class="border-base-content/10 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b pb-3"
	>
		<div class="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
			<span class="text-base-content/60 text-xs uppercase">Этап</span>
			<span class="text-lg font-semibold">{stageTitle}</span>
		</div>
		<dl
			class="m-0 flex flex-wrap items-baseline gap-x-5 gap-y-1"
			aria-label="Показания датчиков SSVC"
		>
			<div class="flex items-baseline gap-1.5">
				<dt class="text-base-content/60 text-xs uppercase">T1</dt>
				<dd class="text-sm font-semibold tabular-nums">{formatTempValue(columnTemp)} °C</dd>
			</div>
			<div class="flex items-baseline gap-1.5">
				<dt class="text-base-content/60 text-xs uppercase">T2</dt>
				<dd class="text-sm font-semibold tabular-nums">{formatTempValue(tankTemp)} °C</dd>
			</div>
			{#if ssvcPressure !== null}
				<!--
					`common.mmhg` — показание барометра на плате SSVC0059, то есть
					атмосферное давление, а не давление в кубе. SSVC использует его
					для пересчёта `tp1_sap`/`tp2_sap`. Значение показано уже с
					калибровочной поправкой по BMP581.
				-->
				<div class="flex items-baseline gap-1.5">
					<dt
						class="text-base-content/60 text-xs uppercase"
						title={pressureOffset !== 0
							? `Барометр SSVC: ${ssvcPressureRaw?.toFixed(2).replace('.', ',')} + поправка ${pressureOffset.toFixed(3).replace('.', ',')} мм рт. ст.`
							: 'Показание барометра SSVC без поправки'}
					>
						Атмосфера (SSVC)
					</dt>
					<dd class="text-sm font-semibold tabular-nums">
						{ssvcPressure.toFixed(2).replace('.', ',')} мм рт. ст.
					</dd>
				</div>
			{/if}
			{#if tankGauge !== null}
				<div class="flex items-baseline gap-1.5">
					<dt class="text-base-content/60 text-xs uppercase">Давление в кубе</dt>
					<dd class="text-sm font-semibold tabular-nums">
						{tankGauge.toFixed(2).replace('.', ',')} мм рт. ст.
					</dd>
				</div>
			{/if}
			{#if pressureSensor}
				<!-- BMP581 закреплён за зоной куба: показываем его как давление в
				     кубе, а не как «атмосферу». Атмосферное давление на этом
				     экране — показание барометра SSVC. -->
				<div class="flex items-baseline gap-1.5">
					<dt class="text-base-content/60 text-xs uppercase">Куб (BMP581)</dt>
					<dd class="text-sm font-semibold tabular-nums">
						{pressureSensor.v.toFixed(3).replace('.', ',')}
						{pressureSensor.u}
					</dd>
				</div>
			{/if}
		</dl>
	</div>

	<!-- Порог не хардкодится: ApiVersionGuard берёт oc.api_min из /rest/oc/info,
	     иначе страница пропускала устройства ниже минимальной версии бэкенда. -->
	<ApiVersionGuard
		message="Версия API SSVC не поддерживается. Обновите прошивку SSVC на актуальную"
		unknownMessage="Версия API SSVC неизвестна: контроллер не ответил на запрос VERSION."
	/>

	<!--
		Рабочая область: данные слева и справа, схема в центре.

		Схема стала широкой (viewBox 1000×900, пропорция ≈1,11), поэтому
		центральная колонка забирает всю оставшуюся ширину (`minmax(0, 1fr)`),
		а боковые занимают ровно по содержимому: `auto` схлопывал центр до
		ширины содержимого, и схема не могла занять свободное место.

		Ширина боковых зависит от экрана: на 1280–1536 (ноутбук с открытым
		меню) доступно ~876 px, и по `16rem` центру оставалось 324 px — схема
		читалась мелко. До `2xl` боковые равны `12rem`, дальше — `16rem`.

		Замеры на 1560×860 показали, где терялось место:
		— боковые колонки были зажаты в 304 px (`minmax(16rem,19rem)`) при
		  доступных ~1200 px, всё остальное уходило в поля по краям;
		— под левой колонкой оставалось 368 px пустоты: её содержимое занимает
		  210 px, а высоту ряда задаёт схема;
		— полоса датчиков сверху отнимала ~106 px у схемы.

		Отсюда решение: датчики переехали в левую колонку (заполняют пустоту под
		управлением), боковые колонки фиксированы, центр получает остаток
		ширины, а высоту схема ограничивает сама.
	-->
	<div
		class="grid min-w-0 items-start gap-x-4 gap-y-5 lg:grid-cols-[15rem_minmax(0,1fr)_13rem] xl:grid-cols-[17rem_minmax(0,1fr)_14rem] 2xl:gap-x-6 2xl:grid-cols-[20rem_minmax(0,1fr)_16rem]"
	>
		<!-- Слева: управление и датчики -->
		<div class="flex min-w-0 flex-col gap-5">
			<Control {status} />

			{#if temperatureResponse}
				<section class="flex min-w-0 flex-col gap-1.5">
					<h2 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
						Датчики
					</h2>
					<ThermalSensors {temperatureResponse} {alarmThresholds} />
				</section>
			{/if}
		</div>

		<!-- Схема: на всю высоту доступной области -->
		<section class="flex min-w-0 justify-center">
			{#if telemetry && temperatureResponse}
				<RectImg {telemetry} {temperatureResponse} {alarmThresholds} {xkc25Status} />
			{:else}
				<p class="text-base-content/60 py-6 text-sm">Ожидание данных процесса…</p>
			{/if}
		</section>

		<!-- Справа: этапы и параметры работы -->
		<div class="flex min-w-0 flex-col gap-5">
			{#if stageRows.length > 0}
				<section class="flex min-w-0 flex-col gap-1.5">
					<h2 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
						Отбор по этапам
					</h2>

					<div class="flex flex-col">
						{#each stageRows as row (row.key)}
							<ValveParameters
								n={row.label}
								vo={row.active ? (telemetry?.valveOpen ?? 0) : 0}
								o={row.active ? (telemetry?.open ?? 0) : 0}
								p={row.active ? (telemetry?.period ?? 0) : 0}
								s={row.active ? (telemetry?.volumeSpeed ?? 0) : 0}
								f={row.volume}
								active={row.active}
							/>
						{/each}
					</div>
				</section>
			{/if}

			{#if paramRows.length > 0}
				<section class="flex min-w-0 flex-col gap-1.5">
					<h2 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
						Параметры работы
					</h2>

					<!--
						«Подпись слева — значение справа» вместо сетки из трёх колонок:
						длинное «Время старта» (дата и время) распирало свою колонку, а
						подписи соседних полей уезжали от значений.
					-->
					<dl class="m-0 flex w-fit flex-col">
						{#each paramRows as row (row.key)}
							{@render param(row.label, row.value)}
						{/each}
					</dl>
				</section>
			{/if}

			{#if predecEvents.length > 0}
				<section class="flex min-w-0 flex-col gap-1.5">
					<h2 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
						Предекременты
					</h2>
					<PredecEvents events={predecEvents} />
				</section>
			{/if}
		</div>
	</div>
</div>
