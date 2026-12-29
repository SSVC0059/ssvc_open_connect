// ======================== Сообщения SSVC ======================== //

export type SsvcOpenConnectMessage = {
	telemetry: SsvcTelemetryMessage;
	waterInputTemp?: number;
	waterOutputTemp?: number;
	manufacturer?: string;
	model?: string;
	version?: string;
	request?: string;
	result?: string;
	hysteresis?: number;
	tp1_sap?: number;
	tp2_sap?: number;
	rectificationStart?: string;
	rectificationEnd?: string;
	settings?: SsvcSettings;
	status?: RectStatus;
};

export type SsvcOpenConnectInfo = {
	ssvc: ssvc_info;
	/** Раздел `oc` ответа /rest/oc/info: версия прошивки и реестр возможностей API. */
	oc: os_info;
};

export type ssvc_info = {
	version: string;
	/** Версия UART API устройства строкой: "1.7", "1.10" (числом нельзя — 1.10 === 1.1). */
	api: string;
	/** Целочисленный код версии API: major * 100 + minor ("1.7" → 107, "1.10" → 110). */
	api_code: number;
	/**
	 * Ветка прошивки контроллера: 2.3.* заканчивается подголовниками,
	 * 2.2.* — хвостами. Определяет, какие этапы и поля доступны.
	 */
	mode: 'late_heads' | 'tails';
};

/** Возможность UART API и её доступность на подключённом устройстве. */
export type OcApiFeature = {
	name: string;
	min_api: string;
	available: boolean;
};

export type os_info = {
	version: string;
	is_support_api: boolean;
	/** Текущий режим «Только чтение» (`/rest/oc/info` и `GET /rest/oc/general-settings`). */
	read_only?: boolean;
	/**
	 * Признак ветки прошивки SSVC: «Сброс и снижение» (release_timer,
	 * release_speed, heads_final) есть только у прошивки с подголовниками
	 * (late_heads), у прошивки с хвостами (tails) — нет.
	 * Поле новое: на старой прошивке openConnect приходит undefined.
	 */
	is_support_release?: boolean;
	/** Минимальная версия API, с которой работает прошивка. */
	api_min?: string;
	/** Версия API, которую реализует прошивка. */
	api_target?: string;
	/** unknown — версия ещё не получена, too_old — ниже минимальной, supported — ок. */
	api_compatibility?: 'unknown' | 'too_old' | 'supported';
	/** Реестр возможностей: чем можно пользоваться на этом устройстве. */
	api_features?: OcApiFeature[];
	/**
	 * Внутренний реестр редактируемости настроек SSVC: какие поля принимает
	 * SET, а какие только возвращаются GET_SETTINGS. Необязателен для старых
	 * прошивок openConnect.
	 */
	settings?: {
		writable?: string[];
		readonly?: string[];
	};
};

// ======================== Статус ректификации ======================== //

export type RectStatus = {
	stage: string;
	status: string;
	startTime: string;
	endTime: string;
	stages: Stages;
	/** Ошибка связи по UART (SSVC выключен или отключён) */
	uartConnectionError?: boolean;
};

// Этапы ректификации
type Stages = {
	[key: string]: string; // или другой тип данных
};

// ======================== Телеметрия SSVC ======================== //

export type SsvcTelemetryMessage = {
	type: string;
	pid?: number;
	start_time?: string;
	end_time?: string;
	tank_mmhg: number;
	tp1_target?: number;
	tp2_target?: number;
	countdown?: string;
	release?: string;
	time?: string;
	open?: number;
	period?: number;
	hysteresis?: number;
	valveOpen?: number;
	volumeSpeed?: number;
	v1?: number;
	v2?: number;
	v3?: number;
	stop: boolean;
	stops: number;
	common: commonType;
	volume?: valveFlowVolumeType;
	alc?: number;
	event?: string;
	info?: string;
	decrement?: number; // Декремент
	preempt_cnt?: number; // Количество упреждающих снижений скорости
};

export type commonType = {
	mmhg: string;
	tp1: number;
	tp2: number;
	relay: boolean;
	signal: boolean;
	overclockingOn: boolean;
	heatingOn: boolean;
	hysteresis?: number;
	cfg_chgd?: boolean;
	tts?: number;
	/**
	 * Избыточное давление в кубе, мм рт. ст.: давление в кубе − атмосферное
	 * (SSVC + поправка). Присутствует только когда давление измерено — есть
	 * валидный датчик давления в зоне куба.
	 */
	relative_pressure?: number;
	/** Последнее значение, отправленное в SSVC как `tank_mmhg_act` (диагностика). */
	tank_mmhg_act?: number;
};

export type SsvcLogStatus = {
	status: 'idle' | 'list' | 'receiving' | 'completed' | 'error';
	files?: string[];
	total: number;
	received: number;
	error?: string;
};

export type valveFlowVolumeType = {
	[key: string]: number; // или другой тип данных
};

// ======================== Настройки SSVC  ======================== //

/**
 * Настройки фракций для SSVC в формате [openTime, period].
 * openTime: время открытия клапана в мс.
 * period: период ШИМ в мс.
 */
export type SsvcTuple = [number, number];

export type SsvcSettings = {
	heads: SsvcTuple; // Параметры для Голов: [openTime, period]
	late_heads: SsvcTuple; // Параметры для подголовников: [openTime, period]
	hearts: SsvcTuple; // Параметры для Тела: [openTime, period]
	tails: SsvcTuple; // Параметры для Хвостов: [openTime, period]
	hyst: number; // Гистерезис
	decrement: number; // Декремент
	sound: number; // Звук (0 или 1)
	pressure: number; // Давление
	relay_inverted: number; // Инвертировано ли реле (0 или 1)
	relay_autostart: number; // Автозапуск реле (0 или 1)
	autoresume: number; // Автоматическое возобновление (0 или 1)
	auto_mode: number; // Автоматический режим (0 или 1)
	heads_timer: number; // Таймер отбора голов, с; БЕЗ стабилизации (она — в start_delay)
	late_heads_timer: number; // Время отбора подголовников, с. Актуально в firmware 2.3.*
	hearts_timer: number; // Таймер для Hearts (в секундах)
	tails_temp: number; // Температура хвостов (Tail)
	start_delay: number; // Задержка старта, с = stabilizationSec (0…18000 гарантирует STABILIZATION_RANGE), D3
	hearts_finish_temp: number; // Температура куба (датчик ТД2), °C: завершение отбора тела
	parallel_v3: [number, number, number][]; // Параметры Parallel V3, массив массивов из трех значений
	parallel_v1: SsvcTuple; // Параметры Parallel V1
	parallel: SsvcTuple; // Параметры Parallel V3 - подголовники
	hearts_temp_shift: boolean; // Смещение температуры для Hearts
	hearts_pause: boolean; // Пауза для Hearts
	/** Формула: 0 — выкл, 1 — линейное снижение до 99 °C, 2 — «Авто 92+». */
	formula: number;
	/** Начальная температура формулы, °C: 84…100; 92 — дефолт новых профилей. */
	formula_start_temp: number;
	tank_mmhg: number;
	/** Предекремент: 0 — выкл, 7 — 0,07 °C, 13 — 0,13 °C (нужен гистерезис 0,12/0,18). */
	predec: number;
	extended_heads: number; // Сброс и снижение (0=выкл, 1=вкл)
	tp2_shift: number; // Смещение TP2
	tp_filter: boolean; // Температурный фильтр
	signal_tp1_control: number; // Контроль сигнала TP1 (0 или 1)
	signal_inverted: number; // Инвертирован сигнал (0 или 1)
	tp1_control_temp: number; // Контроль температуры TP1
	tp1_control_start: number; // Старт контроля TP1 (0 или 1)
	stab_limit_time: number; // Ограничение времени стабилизации (в секундах)
	stab_limit_finish: number; // Завершение стабилизации (0 или 1)
	backlight: string; // Подсветка ("off", "on" или другие возможные значения)
	valve_bw: [number, number, number]; // Подсветка ("off", "on" или другие возможные значения)
	release_speed: number;
	release_timer: number;
	heads_final: number;
};

// ======================== Настройки Telegram ======================== //

export type TelegramConfig = {
	/** Token никогда не приходит с контроллера; при сохранении — только новый. */
	token?: string;
	/** Признак того, что токен уже сохранён на контроллере. */
	token_set?: boolean;
	chat_id: string;
};

export type VkConfig = {
	access_token: string;
	api_version: string;
	group_id: string;
	peer_id: string;
	live_enabled: boolean;
	alerts_enabled: boolean;
	summary_enabled: boolean;
	wall_post_enabled: boolean;
	/** Legacy fields from older firmware / saved profiles */
	live_peer_id?: string;
	alerts_peer_id?: string;
	summary_peer_id?: string;
	enable?: boolean;
	subsystem_name?: string;
	status?: string;
};

export type VkConversationPeer = {
	peer_id: number;
	type?: string;
	title?: string;
};

export type VkPeersResponse = {
	ok: boolean;
	peers?: VkConversationPeer[];
	error?: string;
};

// ==================== Настройки подсистем OpenConnect  ===================== //

export type SubsystemsState = {
	telegram_bot: boolean;
	vk_bot: boolean;
	thermal: boolean;
	i2c_bus: boolean;
	atm_sensor: boolean;
	settings: boolean;
};

/** Общие настройки Open Connect (`GET/PUT /rest/oc/general-settings`). */
export type OcGeneralSettings = {
	/** Запрещает отправку SET в SSVC из любого канала (UI, профили, MQTT, боты, ректификация). */
	readOnly: boolean;
};

/** Ответ GET/PUT /rest/oc/hardware-config */
export type OcHardwareCapabilities = {
	pinoutUseGpio: boolean;
	relayOptionsAvailable: boolean;
};

/** Режим проверки перед стартом при некалиброванных датчиках XKC-25. */
export type Xkc25StartGuardMode = 0 | 1 | 2;

/**
 * Реакция на срабатывание датчика уровня — взаимоисключающий выбор:
 * 0 — только уведомление, 1 — пауза отбора, 2 — прерывание ректификации.
 */
export type Xkc25TriggerAction = 0 | 1 | 2;

/**
 * Настройки одного датчика XKC-25-NPN (бесконтактный ёмкостный датчик уровня).
 *
 * Датчик крепится на внешнюю стенку неметаллической ёмкости, поэтому состояний
 * «сухой/погружённый» нет: фиксируются сырые уровни пина в двух состояниях жидкости.
 */
export type Xkc25SensorConfig = {
	enabled: boolean;
	/**
	 * Источник сигнала: 0 — нативный GPIO (`gpio`), 1 — бит входного расширителя
	 * PCF8574 (`pcfAddress`/`pcfBit`). На KC868-A6 входные сухие контакты — на 0x22.
	 */
	pinSource?: 0 | 1;
	/** GPIO-пин выхода OUT (жёлтый провод) при `pinSource === 0`. */
	gpio: number;
	/** 7-битный адрес входного расширителя PCF8574 при `pinSource === 1`. */
	pcfAddress?: number;
	/** Бит 0..7 входного расширителя PCF8574 при `pinSource === 1`. */
	pcfBit?: number;
	/** true → «жидкость обнаружена» соответствует LOW на пине; результат калибровки. */
	activeLow: boolean;
	/** 0..2 → приёмная ёмкость 1/2/3. */
	zoneIndex: number;
	/**
	 * Один датчик используется на всех ёмкостях: пользователь переставляет его
	 * по фракциям. Зону такому датчику задаёт `xkc25SharedTankIndex`.
	 */
	sharedAcrossTanks?: boolean;
	/** Калибровка выполняется мастером: по PUT эти поля только для чтения. */
	calibrated?: boolean;
	levelWithoutLiquid?: number;
	levelWithLiquid?: number;
	calibratedAt?: number;
};

export type OcHardwareConfigResponse = {
	schemaVersion: number;
	pressureSensorEnabled: boolean;
	bmp581I2cAddress: number;
	/** I²C probe at `bmp581I2cAddress` when `pressureSensorEnabled` (from GET/PUT). */
	bmp581ProbeOk?: boolean;
	/**
	 * Калибровочная поправка барометра SSVC, мм рт. ст.:
	 * `BMP581 − SSVC` на момент калибровки. 0 — поправка не задана.
	 */
	pressureOffsetMmhg?: number;
	userRelayPcfEnabled: boolean;
	/** Ordered I²C addresses (7-bit); index = chip order (first = alarm outputs). */
	relayPcf8574Addresses: number[];
	/** Present when firmware probes expanders on GET (PCF8574 builds). */
	relayPcf8574ProbeOk?: boolean[];
	relayHardwareOk?: boolean;
	pendingReboot: boolean;
	/** DS3231 real-time clock (I²C, optional). */
	rtcEnabled: boolean;
	/** 7-bit I²C address, default 0x68 (104). */
	ds3231I2cAddress: number;
	/** I²C probe at `ds3231I2cAddress` when `rtcEnabled` (from GET/PUT). */
	ds3231ProbeOk?: boolean;
	/** LCD1602 (HD44780 with PCF8574 backpack) over I²C, optional. */
	lcd1602Enabled?: boolean;
	/** 7-bit I²C address, typical 0x27 (39). */
	lcd1602I2cAddress?: number;
	/** I²C probe at `lcd1602I2cAddress` when `lcd1602Enabled` (from GET/PUT). */
	lcd1602ProbeOk?: boolean;
	/** Резерв (OLED и т.д.). */
	oledEnabled?: boolean;
	/** XKC-25-NPN: от 0 до 3 датчиков уровня, каждый на своём GPIO. */
	xkc25Sensors?: Xkc25SensorConfig[];
	/** Реакция на срабатывание: только уведомление / пауза отбора / прерывание. */
	xkc25TriggerAction?: Xkc25TriggerAction;
	/** На какой приёмной ёмкости сейчас стоит переносной датчик (0..2). */
	xkc25SharedTankIndex?: number;
	/** Проверка перед стартом при некалиброванных датчиках: off / warn / block. */
	xkc25StartGuardMode?: Xkc25StartGuardMode;
	capabilities: OcHardwareCapabilities;
	needsReboot: boolean;
};

/** Коды аппаратных сбоев; совпадают с HardwareFaultCode в прошивке. */
export type OcHardwareFaultCode =
	| 'none'
	| 'i2c_nack'
	| 'i2c_bus_down'
	| 'device_not_present'
	| 'uart_link_lost'
	| 'unknown';

/** Один активный аппаратный сбой. */
export type OcHardwareFault = {
	code: OcHardwareFaultCode;
	/** Подпись кода для интерфейса (формируется прошивкой). */
	codeLabel: string;
	/** 7-битный адрес I²C; 0 — сбой не привязан к конкретному устройству. */
	address: number;
	/** Роль устройства: `lcd1602`, `ds3231`, `pcf8574_relay`, `bmp581`, `i2c_bus`. */
	role: string;
};

/** Ответ GET /rest/oc/hardware-faults. */
export type OcHardwareFaultsResponse = {
	faults: OcHardwareFault[];
	count: number;
	i2cBusActive: boolean;
	/** Адреса, ответившие на опрос шины в момент запроса (для диагностики). */
	i2cScan?: number[];
};

/** Живое состояние одного датчика XKC-25 (GET /rest/oc/xkc25/status). */
export type Xkc25SensorStatus = {
	index: number;
	enabled: boolean;
	/** Источник сигнала: 0 — GPIO, 1 — бит входного расширителя PCF8574. */
	pinSource: number;
	gpio: number;
	/** Адрес входного расширителя PCF8574 (актуален при `pinSource === 1`). */
	pcfAddress: number;
	/** Бит входного расширителя PCF8574 (актуален при `pinSource === 1`). */
	pcfBit: number;
	/** Человекочитаемая подпись источника: «GPIO 4» / «PCF8574 0x22 · P3». */
	pinLabel: string;
	zoneIndex: number;
	/** Ключ зоны: receiver_tank_1/2/3. */
	zone: string;
	zoneLabel: string;
	/** Датчик переносной: зона — та ёмкость, на которой он стоит сейчас. */
	sharedAcrossTanks?: boolean;
	activeLow: boolean;
	calibrated: boolean;
	calibratedAt: number;
	levelWithoutLiquid: number;
	levelWithLiquid: number;
	/** false — датчик выключен или подсистема не поднята (нужна перезагрузка). */
	live: boolean;
	/** Сырое чтение пина без инверсии; -1 — чтение не выполнялось. */
	rawLevel: number;
	/** Жидкость напротив датчика есть. */
	filled: boolean;
};

/** Ответ GET /rest/oc/xkc25/status. */
export type Xkc25StatusResponse = {
	sensors: Xkc25SensorStatus[];
	/** Действующий режим реакции на срабатывание (0/1/2). */
	triggerAction?: Xkc25TriggerAction;
	/** Ёмкость, на которой сейчас стоит переносной датчик (0..2). */
	sharedTankIndex?: number;
	/** Действующий режим проверки перед стартом (off / warn / block). */
	startGuardMode: number;
	/** true — в режиме block старт будет отклонён. */
	blockStart: boolean;
	blockReasons: string[];
	warnings: string[];
};

/** Шаг мастера калибровки XKC-25. */
export type Xkc25CalibrationStep = 'without_liquid' | 'with_liquid' | 'verify_return';

/** Ответ POST /rest/oc/xkc25/calibrate. */
export type Xkc25CalibrationResponse = {
	ok: boolean;
	/** Калибровка целиком завершена (уровни различаются). */
	completed: boolean;
	/** Машинный код итога: ok, unstable_signal, not_reacted, verify_failed и т.д. */
	code: string;
	rawLevel: number;
	message: string;
	/** Текст ошибки запроса, когда шаг отклонён без пояснения (например, 400 «Missing index»). */
	error?: string;
	/** Чек-лист подключения при отклонённой калибровке. */
	checklist: string[];
	/** Состояние датчика после шага. */
	sensor?: Xkc25SensorStatus;
};

/** Ответ GET /rest/oc/xkc25/verify-status (асинхронный шаг verify_return). */
export type Xkc25VerifyStatusResponse = {
	/** none — проверку не запускали, pending — идёт, done — результат готов. */
	status: 'none' | 'pending' | 'done';
	index?: number;
	ok?: boolean;
	completed?: boolean;
	code?: string;
	rawLevel?: number;
	message?: string;
};

/** Ответ POST /rest/commands (200): команда принята в очередь. */
export type CommandAcceptedResponse = {
	status: 'accepted';
	command: string;
	/** id записи журнала попыток для GET /rest/commands/{id}; 0 — новой записи нет. */
	commandId: number;
	/** Неблокирующие предупреждения XKC-25 (только для start). */
	warnings?: string[];
};

export type SendCommandResponse = {
	success: boolean;
	message: string;
};

// ==================== Профили ректификации  ===================== //

/** Правила для пользовательских линий PCF8574 (см. прошивку RelayRuleEngine). */
export type RelayCondition =
	| { type: 'sensor_alarm'; levels?: number[]; sensorNameContains?: string }
	| { type: 'hardware_fault'; code?: number; roleContains?: string }
	| { type: 'rectification'; stageEquals: string }
	| {
			type: 'ssvc_setting';
			key: string;
			boolEquals?: boolean;
			intEquals?: number;
			floatEquals?: number;
	  };

export type OpenConnectRelayRuleRow = {
	enabled?: boolean;
	targetBit: number;
	actionEnergize?: boolean;
	priority?: number;
	condition: RelayCondition;
};

export type OpenConnectRelayRules = {
	schemaVersion?: number;
	rules: OpenConnectRelayRuleRow[];
};

export type RelayDescriptor = {
	index: number;
	label: string;
	editable: boolean;
	reason?: string;
	targetBit: number;
};

export type FaultCodeDescriptor = {
	value: number;
	key: string;
	label: string;
};

export type RectificationStageDescriptor = {
	value: string;
	label: string;
};

export type SsvcFieldDescriptor = {
	key: string;
	label: string;
	valueType: 'bool' | 'int' | 'float';
	/** Формат отображения целого поля (например, `mm:ss` для `start_delay`). */
	display?: string;
};

export type RelayRuleMetadata = {
	supported: boolean;
	relays: RelayDescriptor[];
	/** Mirror of hardware: number of PCF8574 relay expanders. */
	relayChipCount?: number;
	/** Total user + system lines (chips × 8). */
	relayLineCount?: number;
	sensorNames: string[];
	hardwareFaultCodes: FaultCodeDescriptor[];
	hardwareRoles: string[];
	rectificationStages: RectificationStageDescriptor[];
	ssvcFields: SsvcFieldDescriptor[];
};

interface FractionSettings {
	percent: number; // % от АС
	enabled: boolean; // Включен ли отбор
	targetFlowMlh: number; // Желаемая скорость отбора (мл/ч)
	targetCycles?: number; // Целевое число циклов полного испарения АС (только для голов)
	/**
	 * Целевое ФЧ тела для режима «Авто» (targetFlowMlh = 0), по умолчанию 3.5.
	 * Используется только у `hearts`; R=0 («весь пар») больше не подставляется.
	 */
	targetRefluxRatio?: number;
	/** Крепость продукта фракции, % об. (хвосты; Task 6/D4). */
	strengthPct?: number;
}

/** Проблема расчёта модели (`analytics.issues` в @ssvc/rectification). */
export type CalcIssue = {
	/** Стабильный код: VOLUME_INVALID, STRENGTH_RANGE, … */
	code: string;
	/** error блокирует план, warning только предупреждает. */
	severity: 'error' | 'warning';
	/** Путь к полю профиля/результата, если известен. */
	field?: string;
	/** Человекочитаемое описание. */
	message: string;
};

export type Profile = {
	id: string;
	name: string;
	createdAt: string;
	isApplied?: boolean;
	/**
	 * Активный профиль сохранён, но его настройки SSVC не применены к
	 * контроллеру (например, сохранение при включённом режиме «Только чтение»).
	 */
	pendingApply?: boolean;

	// --- Параметры сырца ---
	/** Реальная мощность колонны */
	powerKw: number;
	/** Объем спирта-сырца в кубе (литры, точность 0.1) */
	volumeL: number;
	/** Спиртуозность сырца по показаниям ареометра (%) */
	strengthVol: number;

	/** Стабилизация, мин: 0…300. Совместимое представление для старых потребителей. */
	stabilizationMin: number;
	/** Стабилизация, с: 0…18000. Канонический источник секунд для `start_delay`. */
	stabilizationSec?: number;

	heads: FractionSettings;
	late_heads: FractionSettings;
	hearts: FractionSettings;
	tails: FractionSettings;

	/** Настройки SSVC **/
	ssvcSettings: SsvcSettings;

	/** Пользовательская логика реле расширителя (только PCF8574 / PINOUT_USE_GPIO=0). */
	openConnectRelayRules?: OpenConnectRelayRules;

	/**
	 * Параметры планирования калькулятора: не настройки контроллера и не
	 * сохраняются в `ssvcSettings`. Нужны только для оценки «Авто 92+».
	 */
	planning?: {
		/** Ожидаемая ТД2 первого предекремента, °C (по руководству 92…94). */
		firstPredecTd2?: number;
	};

	analytics: Analytics;
};

export type Analytics = {
	/** Проблемы расчёта модели; у профилей без пересчёта может отсутствовать. */
	issues?: CalcIssue[];
	/** true — рассчитанные пары можно отдавать устройству. */
	feasible?: boolean;
	/** Длительность стабилизации, с. Отдельный этап: входит в отображаемый timers.heads, но не в heads_timer. */
	stabilizationSec?: number;
	totalAS: number;
	boilingTemp: number;
	oneCycleTime: number;
	/** D6: alias `oneCycleTime` — время полного испарения АС, с (оба всегда равны). */
	fullEvaporationTime?: number;
	flows: {
		heads: number;
		heads_release: number;
		heads_final: number;
		late_heads: number;
		hearts: number;
		hearts_avg?: number;
		hearts_final?: number;
		tails: number;
	};
	fractions: {
		releaseMl: number;
		headsMl: number;
		lateHeadsMl: number;
		heartsMl: number;
		tailsMl: number;
	};
	timers: {
		heads: number;
		late_heads: number;
		hearts: number;
		tails: number;
		total_process: number;
	};
	refluxRatio: {
		heads: number;
		late_heads: number;
		hearts: number;
		tails: number;
	};
	/** КПН — то же значение, что `refluxRatio` (A2/T2). */
	kpn: {
		heads: number;
		late_heads: number;
		hearts: number;
		tails: number;
	};
	residueMl: number;
	residualFortress: number;
	/**
	 * Оценка работы формулы/авто 92+. `assumption: 'linear'` — явно
	 * зафиксированное приближение: точная кривая контроллера неизвестна.
	 * Для `formula = 0` поля нет.
	 */
	formula?: {
		start: number;
		end: number;
		firstPredec: number | null;
		/** Начальное снижение скорости в точке первого предекремента, %. */
		initialDropPct: number;
		/** Средняя скорость тела относительно начальной, 0…1. */
		avgFactor: number;
		assumption: 'linear';
	};
};
export type Profiles = Profile[];

// === Типы для работы с калькулятором ректификации (редактор профилей)  === //

export type FractionCalcResult = {
	/** Рассчитанный объем фракции в миллилитрах */
	ml: number;
	/** Рассчитанная длительность этапа в минутах */
	durationMin: number;
};

// ==================== Файлы  ===================== //
export type FSItemType = 'directory' | 'file';

export interface BaseFSItem {
	name: string;
	type: FSItemType;
}

export interface FileItem extends BaseFSItem {
	type: 'file';
	size: number;
}

export interface DirectoryItem extends BaseFSItem {
	type: 'directory';
	children: FSItem[]; // Рекурсия: массив может содержать файлы или папки
}

// Итоговый тип элемента
export type FSItem = FileItem | DirectoryItem;

// Тип для корня (массив элементов)
export type FileSystemTree = FSItem[];
