<script lang="ts">
	import type { SsvcTelemetryMessage, Xkc25SensorStatus, Xkc25StatusResponse } from '$lib/types/ssvc';
	import type {
		AlarmThresholdsState,
		SensorDetails,
		SensorMap,
		TemperatureResponse,
		ThresholdSettings
	} from '$lib/types/Sensors';
	import { getStageDescription } from '$lib/utils/ssvcHelper';

	/**
	 * Схема рисуется только при живых данных: родитель монтирует компонент внутри
	 * `{#if telemetry && temperatureResponse}` (см. routes/oc/telemetry/Ssvc.svelte),
	 * поэтому пропсы объявлены без null.
	 */
	type RectImgProps = {
		telemetry: SsvcTelemetryMessage;
		temperatureResponse: TemperatureResponse;
		alarmThresholds?: AlarmThresholdsState | null;
		xkc25Status?: Xkc25StatusResponse | null;
	};

	const { telemetry, temperatureResponse, alarmThresholds, xkc25Status = null }: RectImgProps =
		$props();

	// ======================== Полотно и раскладка ======================== //

	/**
	 * Полотно сцены. Компоновка повторяет сборку на 8М: куб стоит на полу,
	 * из его крышки растёт колонна, верх колонны — дефлегматор, приёмные
	 * ёмкости стоят в ряд перед кубом.
	 *
	 * Соотношение подобрано так, чтобы сцена занимала доступную высоту
	 * целиком: ширина ограничена колонкой сетки, поэтому высоту задаёт это
	 * отношение, а не пустое поле под рисунком.
	 */
	const VIEW = { w: 836, h: 1160 } as const;

	/**
	 * Куб: цилиндр с плоской крышкой и скруглённым дном. Пропорции по 8М —
	 * выше, чем шире; крышка плоская, её край виден эллипсом.
	 */
	const CUBE = { cx: 440, top: 842, bottom: 1058, rx: 114, ry: 30, footRy: 30 } as const;

	/**
	 * Коэффициент сплющенности эллипсов-торцов: отношение вертикальной полуоси
	 * к горизонтальной. Все вертикальные цилиндры сцены живут в одной камере,
	 * поэтому ry = rx * ISO_K. До этого у разных аппаратов было 0.13…0.50 —
	 * ТСА выглядела круглой дыркой, крышка куба — почти плоской, и предметы
	 * читались снятыми с разных точек.
	 */
	const ISO_K = 0.26;

	/** Верх рубашки дефлегматора: с него начинается видимая часть колонны. */
	const JACKET_TOP = 96;

	/**
	 * Колонна: труба 3″ при ~1,5 м.
	 *
	 * Идёт НАСКВОЗЬ рубашку дефлегматора: верх трубы выше крышки кожуха.
	 * Раньше top совпадал с низом рубашки (340) — внутри стекла была
	 * пустота, и кожух читался как отдельный сосуд на трубе.
	 *
	 * Низ — ровно на плоскости устья стакана (CUBE.top − плита 12 −
	 * стакан 46 = 784), как TSA.bottom = CAP.y в эталонном узле ТСА.
	 * Срез скрыт тёмным седлом, а не светлым лицом.
	 */
	const COLUMN = { cx: 440, top: JACKET_TOP + 6, bottom: CUBE.top - 58, halfW: 25 } as const;

	/**
	 * Узел входа колонны в куб — ТА ЖЕ конструкция, что у ТСА на дефлегматоре:
	 * плоская плита на поверхности аппарата + узкий стакан над ней.
	 *
	 * Плита лежит на крышке куба и видна вокруг стакана, поэтому стык
	 * читается как «стакан на крышке», а не как отверстие в бобышке.
	 * Срез колонны внутри стакана скрывается тёмным седлом — тем же
	 * приёмом, что tsa-base в эталонном узле ТСА.
	 */
	const COLUMN_ENTRY = {
		/** Плита на крышке: шире стакана, чтобы её борт был виден. */
		plateHalfW: 48,
		plateHeight: 12,
		/** Стакан: уже плиты, в него входит колонна. */
		collarHalfW: COLUMN.halfW + 7,
		collarHeight: 46
	} as const;

	/**
	 * Полуоси торцов. У стакана — чистый ISO_K. У плиты ограничиваем
	 * высотой стенки: иначе лицо эллипса глубже борта и плита читается
	 * линзой, а не плитой (в эталоне ТСА 8 при стенке 8).
	 */
	const ENTRY_PLATE_RY = Math.min(
		COLUMN_ENTRY.plateHalfW * ISO_K,
		COLUMN_ENTRY.plateHeight
	);
	const ENTRY_COLLAR_RY = COLUMN_ENTRY.collarHalfW * ISO_K;

	/** Верх плиты: на нём стоит стакан. */
	const ENTRY_PLATE_TOP = CUBE.top - COLUMN_ENTRY.plateHeight;
	/** Верх стакана: здесь колонна скрывается в нём. */
	const ENTRY_COLLAR_TOP = ENTRY_PLATE_TOP - COLUMN_ENTRY.collarHeight;

	/**
	 * Насколько низ трубы опускается ниже плоскости устья стакана.
	 *
	 * Дуга торца трубы выпуклая книзу, поэтому её края поднимаются на
	 * `halfW * ISO_K ≈ 6,5`. Небольшой запас гарантирует, что весь торец
	 * окажется внутри гнезда, а не повиснет над ним.
	 */
	const ENTRY_COLLAR_OVERLAP = 4;

	/**
	 * Дефлегматор — верх колонны: Ø104 при высоте 208, кожух вокруг трубы.
	 * Штуцеры воды по бокам на разной высоте: выход сверху, вход снизу.
	 */
	const JACKET = { cx: 440, top: JACKET_TOP, bottom: 340, halfW: 52, capRy: 13 } as const;
	const JACKET_OUT_Y = 144;
	const JACKET_IN_Y = 296;

	/** Крышка дефлегматора: фланец, на котором стоит ТСА. */
	const CAP = { y: 88, rx: 40 } as const;

	/** ТСА: короткий штуцер из крышки дефлегматора. */
	const TSA = { x: 440, top: 40, bottom: CAP.y, halfW: 8, capRy: 3 } as const;

	/** ТЭН в самом низу куба, у дна. */
	const HEATER = {
		upper: 1014,
		lower: 1036,
		bendX: 388,
		bendR: 11,
		flangeX: 534,
		flangeW: 16,
		stubW: 12
	} as const;

	/**
	 * Доохладитель — вертикальный цилиндр рядом с колонной, ниже узла
	 * отбора тела. Продукт входит в ВЕРХНИЙ торец, выходит снизу в ёмкость.
	 *
	 * Высоты штуцеров заданы отдельными константами: труба-перемычка должна
	 * приходить ровно в штуцер, иначе она «промахивается» мимо него.
	 */
		/*
	 * Доохладитель стоит ниже узла отбора тела: между вентилем (470) и
	 * стаканом входа (538) остаётся просвет 51 — детали не слипаются.
	 * Низ 728 оставляет продуктопроводу 206 единиц до горловины ёмкости.
	 */
	const AFTERCOOLER = { x: 620, top: 568, bottom: 730, halfW: 25, capRy: 7 } as const;

	/**
	 * Вход продукта в доохладитель — тот же узел, что вход колонны в куб:
	 * плоская плита на верхнем торце аппарата + узкий стакан над ней.
	 * Продуктопровод приходит в стакан, а не в стекло, поэтому стык
	 * читается как деталь на крышке.
	 */
	const AC_INLET = {
		/** 0.76 × halfW тела — тот же шаг, что CAP.rx / JACKET.halfW (40/52). */
		plateHalfW: 19,
		plateHeight: 9,
		collarHalfW: 10,
		collarHeight: 22
	} as const;

	const AC_PLATE_RY = Math.min(AC_INLET.plateHalfW * ISO_K, AC_INLET.plateHeight);
	const AC_COLLAR_RY = AC_INLET.collarHalfW * ISO_K;
	/*
	 * Плита стоит НА плоскости верхнего торца (AFTERCOOLER.top) — как фланец
	 * ТСА на JACKET.top. `top − capRy` — это задняя кромка эллипса, а не
	 * плоскость: привязка к ней подвешивала плиту над аппаратом.
	 *
	 * `AC_PLATE_TOP` без прибавки `AC_PLATE_RY`: иначе лицо эллипса глубже
	 * стенки, видимая высота плиты 3.3 вместо 9, и она читается линзой.
	 */
	const AC_PLATE_BOTTOM = AFTERCOOLER.top;
	const AC_PLATE_TOP = AC_PLATE_BOTTOM - AC_INLET.plateHeight;
	const AC_COLLAR_TOP = AC_PLATE_TOP - AC_INLET.collarHeight;
	const AC_LINK_Y = AFTERCOOLER.top + 10;
	const AC_IN_Y = AFTERCOOLER.bottom - 10;

	/** Приёмная ёмкость этапа: корпус-цилиндр, все стоят на одном полу. */
	type TankLayout = {
		cx: number;
		mouth: number;
		rx: number;
		height: number;
	};

	/**
	 * Общая ёмкость для второй ветки отбора.
	 *
	 * Ветки прошивки взаимоисключающие: либо подголовники, либо хвосты.
	 * На схеме они занимают ОДИН слот — одну ёмкость и один стояк, меняется
	 * только патрубок над ней. Так не появляется лишний сосуд, и группа
	 * ёмкостей стоит ближе к кубу.
	 */
		/*
	 * Ёмкости стоят на том же полу, что куб: их низ (mouth + height)
	 * совпадает с CUBE.bottom. Раньше они были на 54 единицы выше, и это
	 * читалось как две разные плоскости пола.
	 */
		const SECOND_TANK: TankLayout = { cx: 262, mouth: 934, rx: 42, height: 154 };

	/**
	 * Этапы отбора.
	 *
	 * На реальной колонне узлов ТРИ: головы и подголовники отбираются через
	 * один узел, меняется только приёмная ёмкость и режим клапана.
	 *
	 * `valveX`/`valveY` — положение клапана. Обычно он на ВЕРТИКАЛЬНОМ
	 * участке отвода; у тела — на горизонтальном, иначе вентиль попадал
	 * на доохладитель.
	 */
	type StageRow = {
		key: 'heads' | 'late_heads' | 'hearts' | 'tails';
		label: string;
		tapY: number;
		side: 'left' | 'right';
		/** Вертикальный спуск отвода: он же ось приёмной ёмкости. */
		dropX: number;
		valveX: number;
		valveY: number;
		tank: TankLayout;
		zoneIndex: number | null;
		badge: [number, number];
		/** Нужен ли отбору доохлачитель (тело проходит через него). */
		aftercooler: boolean;
		/** Какой физический узел отбора обслуживает этап. */
		takeoffGroup: 'heads' | 'hearts' | 'tails';
	};

	const STAGE_ROWS: StageRow[] = [
		{
			key: 'heads',
			label: 'Головы',
			tapY: 380,
			side: 'left',
			dropX: 92,
			valveX: 92,
			valveY: 440,
			tank: { cx: 92, mouth: 934, rx: 42, height: 154 },
			zoneIndex: 0,
			badge: [92, 1122],
			aftercooler: false,
			takeoffGroup: 'heads'
		},
		{
			key: 'late_heads',
			label: 'Подголовники',
			// Второй выход того же узла: чуть ниже по высоте.
			tapY: 420,
			side: 'left',
			dropX: SECOND_TANK.cx,
			valveX: SECOND_TANK.cx,
			valveY: 480,
			tank: SECOND_TANK,
			zoneIndex: 1,
			badge: [SECOND_TANK.cx, 1122],
			aftercooler: false,
			takeoffGroup: 'heads'
		},
		{
			key: 'hearts',
			label: 'Тело',
			tapY: 470,
			side: 'right',
			dropX: 620,
			// Клапан на ГОРИЗОНТАЛЬНОМ участке: на вертикали он закрывал
			// доохладитель, который стоит прямо под спуском.
			valveX: 600,
			valveY: 470,
			tank: { cx: 620, mouth: 934, rx: 42, height: 154 },
			zoneIndex: 2,
			badge: [620, 1122],
			aftercooler: true,
			takeoffGroup: 'hearts'
		},
		{
			key: 'tails',
			label: 'Хвосты',
			// Узел в самом низу колонны, у крышки куба. Ёмкость — та же, что
			// у подголовников: этапы взаимоисключающие.
			/*
			 * Узел внизу колонны, но ВЫШЕ бобышки (790…842): при tapY = 800
			 * стакан 785…815 на две трети сидел внутри неё и читался как
			 * второй барабан на бобышке.
			 */
			tapY: 700,
			side: 'left',
			dropX: SECOND_TANK.cx,
			valveX: SECOND_TANK.cx,
			valveY: 762,
			tank: SECOND_TANK,
			zoneIndex: null,
			badge: [SECOND_TANK.cx, 1122],
			aftercooler: false,
			takeoffGroup: 'tails'
		}
	];

	/**
	 * Просвет между концом продуктопровода и устьем приёмной ёмкости.
	 *
	 * Раньше труба заходила НИЖЕ плоскости горловины (`mouth + 18`) и
	 * скрывалась под ней — читалось так, будто патрубок уходит за ёмкость.
	 * Теперь он заканчивается над устьем: видно, что продукт льётся сверху.
	 * Величина больше половины толщины трубы (8/2 = 4), чтобы круглый торец
	 * не касался горловины.
	 */
	const PRODUCT_OUTLET_GAP = 16;

	/** Уровни «насадки» в колонне — подсказка о внутреннем устройстве. */
	const PACKING_LEVELS = [0.12, 0.24, 0.36, 0.48, 0.6, 0.72] as const;

	/** Координаты → проценты от полотна: единый источник правды для HTML-слоя. */
	function xPct(x: number): string {
		return `${(x / VIEW.w) * 100}%`;
	}

	function yPct(y: number): string {
		return `${(y / VIEW.h) * 100}%`;
	}

	/**
	 * Тело вертикального цилиндра: прямые бока и полуэллипс дна.
	 *
	 * Все аппараты на сцене — рубашки, доохладитель, приёмные ёмкости —
	 * рисуются ЭТОЙ функцией и верхним эллипсом. Раньше каждый аппарат
	 * собирался по-своему (скруглённый прямоугольник плюс отдельные эллипсы),
	 * и торцы не совпадали с боками — отсюда ощущение разных точек обзора.
	 */
	function cylinderPath(
		cx: number,
		top: number,
		bottom: number,
		halfW: number,
		footRy: number
	): string {
		const lx = cx - halfW;
		const rx = cx + halfW;
		return `M ${lx},${top} L ${lx},${bottom} A ${halfW},${footRy} 0 0 0 ${rx},${bottom} L ${rx},${top} Z`;
	}

	/**
	 * Колонна: труба уходит в стакан на крышке куба.
	 *
	 * Низ трубы — ДУГА, выпуклая книзу, а не прямая линия: только так видно,
	 * что труба вставлена в гнездо, а не срезана над ним. Полуось дуги та же,
	 * что у торцов остальных аппаратов (`halfW * ISO_K`), поэтому наклон
	 * совпадает с горизонтом сцены.
	 */
	function columnBodyPath(): string {
		const lx = COLUMN.cx - COLUMN.halfW;
		const rx = COLUMN.cx + COLUMN.halfW;
		const bottom = COLUMN.bottom + ENTRY_COLLAR_OVERLAP;
		const ry = COLUMN.halfW * ISO_K;
		return `M ${lx},${COLUMN.top} L ${lx},${bottom} A ${COLUMN.halfW},${ry} 0 0 0 ${rx},${bottom} L ${rx},${COLUMN.top} Z`;
	}

	/**
	 * Куб — цилиндр с плоской крышкой и скруглённым дном.
	 *
	 * Купол в изометрии без материала читался как случайная выпуклость,
	 * поэтому крышка плоская: её край виден эллипсом, а колонна входит
	 * через высокую бобышку по центру.
	 */
	function cubeBodyPath(): string {
		return cylinderPath(CUBE.cx, CUBE.top, CUBE.bottom, CUBE.rx, CUBE.footRy);
	}

	function jacketBodyPath(): string {
		return cylinderPath(JACKET.cx, JACKET.top, JACKET.bottom, JACKET.halfW, JACKET.capRy);
	}

	function aftercoolerBodyPath(): string {
		return cylinderPath(
			AFTERCOOLER.x,
			AFTERCOOLER.top,
			AFTERCOOLER.bottom,
			AFTERCOOLER.halfW,
			AFTERCOOLER.capRy
		);
	}

	function tankBodyPath(tank: TankLayout): string {
		return cylinderPath(tank.cx, tank.mouth, tank.mouth + tank.height, tank.rx, 11);
	}

	/** Волнистая поверхность жидкости: шире сосуда, чтобы анимация не давала шва. */
	function wavePath(x: number, y: number, width: number, amp = 4, period = 40): string {
		let d = `M ${x},${y}`;
		const steps = Math.max(1, Math.round(width / period));
		for (let step = 0; step < steps; step++) {
			d += ` q ${period / 4},${-amp} ${period / 2},0 q ${period / 4},${amp} ${period / 2},0`;
		}
		return d;
	}

	/**
	 * U-образный ТЭН: две горизонтальные ветви, соединённые полукругом.
	 * Так он и выглядит в кубе — трубка, согнутая петлёй.
	 */
	/**
	 * ТЭН — U-образная трубка у самого дна куба: две ветви и полукруглый
	 * загиб слева. Фланец с выводом — справа, через стенку.
	 */
	function heaterPath(): string {
		const { upper, lower, bendX, bendR } = HEATER;
		const startX = HEATER.flangeX - 4;
		return [
			`M ${startX},${upper}`,
			`L ${bendX},${upper}`,
			`A ${bendR},${(lower - upper) / 2} 0 0 0 ${bendX},${lower}`,
			`L ${startX},${lower}`
		].join(' ');
	}

	// ======================== Числа телеметрии ======================== //

	/**
	 * Число из телеметрии: SSVC присылает `common.tp1/tp2` строками, а схема
	 * считает градиенты и печатает значения. Приводим один раз.
	 */
	function telemetryNumber(value: unknown): number {
		const numeric = typeof value === 'number' ? value : Number(value);
		return Number.isFinite(numeric) ? numeric : 0;
	}

	/** 27.31 → «27,31»: в интерфейсе русская десятичная запись. */
	function formatNumber(value: number, digits = 2): string {
		return value.toFixed(digits).replace('.', ',');
	}

	function formatTemp(value: number | null): string {
		return value === null ? '—' : `${formatNumber(value)} °C`;
	}

	/**
	 * Доля «горячего» цвета температурной шкалы: 0 — холодно (10 °C),
	 * 100 — горячо (80 °C). Значение подставляется в `color-mix()`, поэтому
	 * смесь остаётся на токенах темы, без захардкоженных цветов.
	 */
	function hotShare(temperature: number): number {
		const clamped = Math.max(10, Math.min(80, temperature));
		return Math.round(((clamped - 10) / (80 - 10)) * 100);
	}

	/**
	 * Смещение границ температурного градиента колонны.
	 *
	 * Ниже середины «горячая» зона поднимается от дна (двигается синий стоп),
	 * выше — опускается сверху (двигается красный). Значения те же, что были
	 * в плоской схеме; ограничены 0…1, потому что SVG игнорирует offset вне
	 * отрезка, и градиент молча ломался.
	 */
	function getGradientStops(
		minimalTemperature: number,
		maximalTemperature: number,
		midTemperature: number,
		currentTemperature: number
	) {
		if (currentTemperature <= midTemperature) {
			const normalized = Math.max(
				0,
				Math.min(
					1,
					(currentTemperature - minimalTemperature) / (midTemperature - minimalTemperature)
				)
			);
			return { redOffset: 0, blueOffset: normalized };
		}
		const normalized = Math.max(
			0,
			Math.min(1, (currentTemperature - midTemperature) / (maximalTemperature - midTemperature))
		);
		return { redOffset: normalized, blueOffset: 1 };
	}

	// ======================== Температуры зон ======================== //

	const COLUMN_MIN_TEMP = 20;
	const COLUMN_MID_TEMP = 78.8;
	const COLUMN_CRITICAL_TEMP = 85;
	const TANK_CRITICAL_TEMP = 100;
	const ACT_CRITICAL_TEMP = 55;
	const WATER_OUT_CRITICAL_TEMP = 55;
	const WATER_IN_CRITICAL_TEMP = 30;

	const columnTemperature = $derived(telemetryNumber(telemetry.common.tp1));
	const tankTemperature = $derived(telemetryNumber(telemetry.common.tp2));

	const columnGradient = $derived(
		getGradientStops(COLUMN_MIN_TEMP, COLUMN_CRITICAL_TEMP, COLUMN_MID_TEMP, columnTemperature)
	);

	function hasZone(zone: string): boolean {
		return Object.keys(temperatureResponse?.[zone] ?? {}).length > 0;
	}

	function getMaxTemperatureByZone(zone: string): number {
		const sensorMap: SensorMap | undefined = temperatureResponse?.[zone];
		if (!sensorMap) return 0;

		// Датчики уровня (XKC-25) отдают 0.0/1.0 и в температурную шкалу не входят.
		const sensorEntries = Object.entries(sensorMap).filter(
			([, details]) => details.type !== 'level'
		);
		if (sensorEntries.length === 0) return 0;

		const maxTemp = Math.max(...sensorEntries.map(([, details]) => details.v));
		return Number(maxTemp.toFixed(2));
	}

	function checkCriticalTempByZone(zone: string, criticalTempByZone: number): boolean {
		if (!temperatureResponse || !temperatureResponse[zone]) return false;

		const sensorMap: SensorMap = temperatureResponse[zone];
		const sensorEntries = Object.entries(sensorMap);

		// 1. Пороги по адресам датчиков, если они заданы и включены.
		if (alarmThresholds) {
			const thresholds = alarmThresholds.thresholds;
			for (const [address, temp] of sensorEntries) {
				const threshold: ThresholdSettings | undefined = thresholds[address];
				if (threshold && threshold.enabled && temp.v >= threshold.critical) return true;
			}
		}

		// 2. Запасной общий порог зоны.
		return getMaxTemperatureByZone(zone) >= criticalTempByZone;
	}

	const hasAct = $derived(hasZone('act'));
	const hasOutlet = $derived(hasZone('outlet_water'));
	const hasInlet = $derived(hasZone('inlet_water'));

	const actTemperature = $derived(getMaxTemperatureByZone('act'));
	const outletTemperature = $derived(getMaxTemperatureByZone('outlet_water'));
	const inletTemperature = $derived(getMaxTemperatureByZone('inlet_water'));

	const isCriticalAct = $derived(checkCriticalTempByZone('act', ACT_CRITICAL_TEMP));
	const isCriticalOutlet = $derived(
		checkCriticalTempByZone('outlet_water', WATER_OUT_CRITICAL_TEMP)
	);
	const isCriticalInlet = $derived(checkCriticalTempByZone('inlet_water', WATER_IN_CRITICAL_TEMP));
	const isCriticalColumn = $derived(columnTemperature > COLUMN_CRITICAL_TEMP);
	const isCriticalTank = $derived(tankTemperature > TANK_CRITICAL_TEMP);

	/** Вода в контуре: средняя из входа и выхода красит обе рубашки. */
	const waterAverage = $derived.by(() => {
		const zones = [hasInlet, hasOutlet].filter(Boolean).length;
		if (zones === 0) return 0;
		const sum = (hasInlet ? inletTemperature : 0) + (hasOutlet ? outletTemperature : 0);
		return sum / zones;
	});

	// ======================== Нагрев и отбор ======================== //

	const heatingOn = $derived(telemetry.common.heatingOn);
	const overclockingOn = $derived(telemetry.common.overclockingOn);

	/** `open` — время открытия клапана на этапе; ноль означает «клапан закрыт». */
	const valveConfiguredOpen = $derived(telemetryNumber(telemetry.open) > 0);

	/**
	 * Этапы, которые есть в прошивке: `heads` и `hearts` есть всегда,
	 * `late_heads` и `tails` — по наличию ключа в `telemetry.volume`
	 * (ветки прошивки различаются: подголовники ИЛИ хвосты).
	 */
	const availableStages = $derived.by(() => {
		const volume = telemetry.volume ?? {};
		const hasTails = Object.prototype.hasOwnProperty.call(volume, 'tails');
		const hasLateHeads = Object.prototype.hasOwnProperty.call(volume, 'late_heads');

		return STAGE_ROWS.filter((row) => {
			if (row.key === 'heads' || row.key === 'hearts') return true;

			// Подголовники и хвосты — разные ветки прошивки, одновременно их
			// не бывает. Обе занимают один узел и одну ёмкость, поэтому на
			// схеме показываем ровно ту ветку, что есть в ответе: хвосты в
			// приоритете, иначе подголовники. Так не появляется четвёртый
			// сосуд и лишний стояк.
			if (row.key === 'tails') return hasTails;
			if (row.key === 'late_heads') return !hasTails && hasLateHeads;
			return false;
		});
	});

	/** Клапан узла открыт, только если это активный этап и отбор настроен. */
	function isStageOpen(key: StageRow['key']): boolean {
		return telemetry.type === key && valveConfiguredOpen;
	}

	/** Индекс активного этапа среди видимых — для подсветки ёмкости. */
	const activeStageIndex = $derived(
		availableStages.findIndex((row) => row.key === telemetry.type)
	);

	/**
	 * Давление на схеме куба: датчик BMP581 (тип "pressure") из /rest/sensor.
	 *
	 * Это абсолютное давление в кубе. Разрежение относительно атмосферы
	 * OpenConnect считает сам (`common.relative_pressure`) и показывает в
	 * шапке — на схеме под кубом остаётся показание самого датчика.
	 */
	const tankPressure = $derived.by((): SensorDetails | null => {
		for (const sensorMap of Object.values(temperatureResponse ?? {})) {
			for (const details of Object.values(sensorMap)) {
				if (details.type === 'pressure') return details;
			}
		}
		return null;
	});

	// ======================== Приёмные ёмкости (XKC-25) ======================== //

	let highlightedTank = $state<number | null>(null);

	/** Датчики уровня в зоне: их нельзя путать с температурными в той же карте. */
	function levelSensorEntries(zone: string): [string, SensorDetails][] {
		const sensorMap = temperatureResponse?.[zone];
		if (!sensorMap) return [];
		return Object.entries(sensorMap).filter(([, details]) => details.type === 'level');
	}

	/**
	 * «Жидкость напротив датчика» по живому чтению пина и полярности.
	 * Карта датчиков (/rest/sensor) обновляется раз в 10 с, а статус XKC-25
	 * читает пин в момент запроса — без этого индикатор запаздывал.
	 */
	function sensorFilled(sensor: Xkc25SensorStatus): boolean | undefined {
		if (!sensor.live || sensor.rawLevel < 0) return undefined;
		return sensor.activeLow ? sensor.rawLevel === 0 : sensor.rawLevel === 1;
	}

	/**
	 * Состояние ёмкости этапа. Датчик уровня привязан к физической зоне
	 * `receiver_tank_N`, поэтому у четвёртой ёмкости его может не быть —
	 * тогда честно показываем «нет датчика», а не «пусто».
	 */
	const stageTanks = $derived.by(() =>
		availableStages.map((row, index) => {
			const zone = row.zoneIndex === null ? null : `receiver_tank_${row.zoneIndex + 1}`;
			const entries = zone ? levelSensorEntries(zone) : [];
			const liveSensors = (xkc25Status?.sensors ?? []).filter(
				(sensor) => sensor.zoneIndex === row.zoneIndex && sensor.enabled
			);
			const liveFilled = liveSensors
				.map(sensorFilled)
				.filter((value): value is boolean => value !== undefined);
			const hasSensor = zone !== null && (entries.length > 0 || liveSensors.length > 0);
			const filled =
				liveFilled.length > 0
					? liveFilled.some(Boolean)
					: entries.some(([, details]) => Number(details.v) >= 1);
			return {
				...row,
				index,
				zone,
				hasSensor,
				filled,
				calibrated:
					liveSensors.length > 0 ? liveSensors.every((sensor) => sensor.calibrated) : undefined,
				shared: liveSensors.some((sensor) => sensor.sharedAcrossTanks === true),
				pins: liveSensors.map((sensor) => sensor.pinLabel ?? `GPIO ${sensor.gpio}`),
				stateText: !hasSensor ? 'нет датчика' : filled ? 'заполнено' : 'пусто'
			};
		})
	);

	function tankHint(tank: {
		label: string;
		filled: boolean;
		hasSensor: boolean;
		calibrated?: boolean;
		shared?: boolean;
		pins: string[];
	}): string {
		if (!tank.hasSensor) return `Ёмкость этапа «${tank.label}»: датчик уровня не настроен`;
		const state = tank.filled ? 'жидкость напротив датчика есть' : 'жидкости напротив датчика нет';
		const pins = tank.pins.length > 0 ? `, ${tank.pins.join(', ')}` : '';
		const calibration = tank.calibrated === false ? ', датчик не откалиброван' : '';
		const portable = tank.shared ? ', датчик переносной' : '';
		return `Ёмкость этапа «${tank.label}»: ${state}${pins}${calibration}${portable}`;
	}

	/** Доля заполнения для рисунка: датчик уровня точечный, уровень условный. */
	function tankFillFraction(tank: {
		hasSensor: boolean;
		filled: boolean;
		calibrated?: boolean;
	}): number {
		if (!tank.hasSensor) return 0.08;
		if (tank.calibrated === false) return 0.34;
		return tank.filled ? 0.72 : 0.12;
	}

	function tankLiquid(tank: TankLayout, fraction: number) {
		const innerTop = tank.mouth + 9;
		const innerBottom = tank.mouth + tank.height - 4;
		const surface = innerBottom - (innerBottom - innerTop) * fraction;
		return {
			x: tank.cx - tank.rx + 5,
			width: tank.rx * 2 - 10,
			y: surface,
			height: innerBottom - surface + 9
		};
	}

	function toggleTankHighlight(index: number) {
		highlightedTank = highlightedTank === index ? null : index;
	}

	// ======================== Подписи (HTML-слой) ======================== //

	/**
	 * Подпись на аппарате: значение стоит прямо у элемента, к которому
	 * относится, и соединяется с ним короткой выноской. `at` — центр плашки
	 * в координатах полотна, `anchor` — точка на аппарате.
	 */
	type Chip = {
		key: string;
		label: string;
		value: string;
		/** Вторая строка значения (давление в плашке куба). */
		sub?: string;
		/** Проценты «горячего» цвета для шкалы; null — шкалы нет. */
		hot: number | null;
		anchor: [number, number];
		at: [number, number];
		critical: boolean;
	};

	const sensorChips = $derived.by((): Chip[] => [
		{
			key: 'tsa',
			label: 'ТСА',
			value: formatTemp(hasAct ? actTemperature : null),
			hot: hotShare(actTemperature),
			anchor: [TSA.x + TSA.halfW, TSA.top + 10],
			at: [572, 44],
			critical: isCriticalAct
		},
		{
			key: 'column',
			label: 'Колонна',
			value: formatTemp(columnTemperature),
			hot: hotShare(columnTemperature),
			// Труба узкая (Ø56): плашка стоит рядом, на короткой выноске.
			// Слева от колонны: справа стоят доохладитель и его трубы.
			anchor: [COLUMN.cx - COLUMN.halfW, 660],
			at: [368, 660],
			critical: isCriticalColumn
		},
		{
			key: 'cube',
			label: 'Куб',
			value: formatTemp(tankTemperature),
			sub: tankPressure ? `${formatNumber(tankPressure.v, 3)} ${tankPressure.u}` : undefined,
			hot: hotShare(tankTemperature),
			// На верхней части передней стенки: ниже стоят жидкость и ТЭН,
			// и плашка перекрывала спираль нагревателя.
			// Слева и сверху от куба: не перекрывает ни жидкость, ни ТЭН,
			// ни подписи ёмкостей на полу.
			anchor: [CUBE.cx - CUBE.rx + 12, 872],
			at: [CUBE.cx - CUBE.rx - 40, 812],
			critical: isCriticalTank
		},
		{
			key: 'water-out',
			label: 'Выход воды',
			value: formatTemp(hasOutlet ? outletTemperature : null),
			hot: hotShare(outletTemperature),
			anchor: [154, JACKET_OUT_Y],
			at: [96, JACKET_OUT_Y - 40],
			critical: isCriticalOutlet
		},
		{
			key: 'water-in',
			label: 'Вход воды',
			value: formatTemp(hasInlet ? inletTemperature : null),
			hot: hotShare(inletTemperature),
			anchor: [786, AC_IN_Y],
			at: [744, AC_IN_Y + 70],
			critical: isCriticalInlet
		}
	]);

	/**
	 * Плашки ёмкостей — тот же HTML-слой, прямо под горловиной сосуда.
	 *
	 * Геометрия и уровень жидкости считаются здесь, а не в шаблоне: `{@const}`
	 * допустим только непосредственным ребёнком блока, поэтому промежуточные
	 * значения для SVG удобнее подготовить заранее.
	 */
	const tankBadges = $derived(
		stageTanks.map((tank) => {
			const fraction = tankFillFraction(tank);
			return {
				...tank,
				at: tank.badge,
				anchor: [tank.tank.cx, tank.tank.mouth + 24] as [number, number],
				fraction,
				liquid: tankLiquid(tank.tank, fraction)
			};
		})
	);

	/**
	 * Капли: над горловиной ёмкости активного этапа. `null` — отбора нет,
	 * капель тоже.
	 */
	const dropTarget = $derived.by((): { x: number; y: number } | null => {
		if (!valveConfiguredOpen) return null;
		const row = availableStages.find((stage) => stage.key === telemetry.type);
		if (!row) return null;
		return { x: row.tank.cx, y: row.tank.mouth - 46 };
	});

	/**
	 * Строки для компактного режима: номер на аппарате и та же строка в
	 * списке под сценой.
	 *
	 * Один источник для маркеров и легенды: номер в списке всегда совпадает
	 * с номером на сцене. Давление не выносится отдельной строкой — оно
	 * остаётся в значении куба, иначе пришлось бы ставить два номера в одну
	 * точку.
	 */
	const legendItems = $derived.by(() => {
		const items: Array<{
			key: string;
			label: string;
			value: string;
			critical: boolean;
			anchor: [number, number];
		}> = [];

		for (const chip of sensorChips) {
			items.push({
				key: chip.key,
				label: chip.label,
				value: chip.sub ? `${chip.value} · ${chip.sub}` : chip.value,
				critical: chip.critical,
				anchor: chip.anchor
			});
		}

		for (const tank of tankBadges) {
			items.push({
				key: tank.key,
				label: `Отбор: ${tank.label.toLowerCase()}`,
				value: tank.stateText,
				critical: false,
				anchor: tank.anchor
			});
		}

		return items;
	});

	/**
	 * Описание сцены для экранного диктора: ключевые значения одной строкой.
	 * Живёт на контейнере с `role="img"`; содержимое такого контейнера для
	 * диктора скрыто, поэтому числа не читаются дважды.
	 */
	const overviewLabel = $derived.by(() => {
		const parts = [
			`колонна ${formatTemp(columnTemperature)}`,
			`куб ${formatTemp(tankTemperature)}`,
			hasAct ? `трубка связи с атмосферой ${formatTemp(actTemperature)}` : null,
			hasInlet ? `вход воды ${formatTemp(inletTemperature)}` : null,
			hasOutlet ? `выход воды ${formatTemp(outletTemperature)}` : null
		].filter((part): part is string => part !== null);

		const tanks = tankBadges.map(
			(tank) =>
				`${tank.label} ${tank.hasSensor ? (tank.filled ? 'заполнена' : 'пуста') : 'без датчика'}`
		);

		return [
			`Схема установки: ${parts.join(', ')}`,
			getStageDescription(telemetry.type),
			heatingOn ? 'нагрев включён' : 'нагревание выключено',
			tanks.length > 0 ? `приёмные ёмкости: ${tanks.join(', ')}` : null
		]
			.filter((part): part is string => part !== null)
			.join('; ');
	});

	/** Подпись выноски: линия идёт от аппарата к центру плашки и прячется под ней. */
	function leaderEnd(anchor: [number, number], at: [number, number]): [number, number] {
		return [anchor[0] + (at[0] - anchor[0]) * 0.8, anchor[1] + (at[1] - anchor[1]) * 0.8];
	}

	// ======================== Трубы ======================== //

	/** `water` — контур охлаждения, `product` — линия отбора, `metal` — прочее. */
	type PipeRun = {
		id: string;
		d: string;
		variant: 'metal' | 'water' | 'product';
		hot: number;
		active?: boolean;
	};

	/**
	 * Контур охлаждения и линии отбора.
	 *
	 * Вода: вход в доохладитель справа снизу → вверх по доохладителю →
	 * перемычка вверх и влево → рубашка дефлегматора → выход слева сверху.
	 * Рубашки включены последовательно, как на установке.
	 */
	const staticPipes = $derived<PipeRun[]>([
		// Вход воды в доохладитель (штуцер справа снизу).
		{
			id: 'water-in',
			d: `M 790,${AC_IN_Y} L ${AFTERCOOLER.x + AFTERCOOLER.halfW},${AC_IN_Y}`,
			variant: 'water',
			hot: hotShare(inletTemperature)
		},
		// Перемычка: из доохладителя в рубашку дефлегматора.
		{
			id: 'water-link',
			d: `M ${AFTERCOOLER.x + AFTERCOOLER.halfW},${AC_LINK_Y} L ${AFTERCOOLER.x + AFTERCOOLER.halfW + 16},${AC_LINK_Y} L ${AFTERCOOLER.x + AFTERCOOLER.halfW + 16},${JACKET_IN_Y} L ${JACKET.cx + JACKET.halfW},${JACKET_IN_Y}`,
			variant: 'water',
			hot: hotShare(waterAverage)
		},
		// Выход воды из рубашки дефлегматора.
		{
			id: 'water-out',
			d: `M ${JACKET.cx - JACKET.halfW},${JACKET_OUT_Y} L 150,${JACKET_OUT_Y}`,
			variant: 'water',
			hot: hotShare(outletTemperature)
		},
		// Линии отбора: у каждого этапа свой КОРОТКИЙ отвод на своей высоте.
		...STAGE_ROWS.filter((row) => availableStages.some((stage) => stage.key === row.key)).map(
			(row): PipeRun => {
				// Отвод заканчивается НАД устьем, с просветом: патрубок читается
				// опущенным к горловине, а не уходящим за ёмкость.
				const mouthApproach = row.tank.mouth - PRODUCT_OUTLET_GAP;
				const startX =
					row.side === 'left' ? COLUMN.cx - COLUMN.halfW : COLUMN.cx + COLUMN.halfW;
				const endY = row.aftercooler ? AC_COLLAR_TOP + 4 : mouthApproach;
				return {
					id: `product-${row.key}`,
					d: `M ${startX},${row.tapY} L ${row.dropX},${row.tapY} L ${row.dropX},${endY}`,
					variant: 'product',
					hot: 0,
					active: isStageOpen(row.key)
				};
			}
		),
		// Выход тела из доохладителя в ёмкость.
		{
			id: 'product-hearts-out',
			d: `M ${AFTERCOOLER.x},${AFTERCOOLER.bottom} L ${AFTERCOOLER.x},${STAGE_ROWS[2].tank.mouth - PRODUCT_OUTLET_GAP}`,
			variant: 'product',
			hot: 0,
			active: isStageOpen('hearts')
		}
	]);
</script>

<div class="schematic">
	<div class="stage">
		<div class="scene" role="img" aria-label={overviewLabel}>
			<svg class="drawing" viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} aria-hidden="true" focusable="false">
				<defs>
					<!-- Температурный градиент колонны: тёплый низ, холодный верх. -->
					<linearGradient id="columnTemperature" x1="0" y1="1" x2="0" y2="0">
						<stop class="stop-warm" offset={columnGradient.redOffset} />
						<stop class="stop-cold" offset={columnGradient.blueOffset} />
					</linearGradient>

					<!-- Металл: свет сверху, тень снизу. -->
					<linearGradient id="metalVertical" x1="0" y1="0" x2="0" y2="1">
						<stop class="stop-metal-light" offset="0" />
						<stop class="stop-metal-mid" offset="0.45" />
						<stop class="stop-metal-dark" offset="1" />
					</linearGradient>

					<linearGradient id="metalTop" x1="0.15" y1="0" x2="0.85" y2="1">
						<stop class="stop-metal-light" offset="0" />
						<stop class="stop-metal-mid" offset="0.7" />
						<stop class="stop-metal-dark" offset="1" />
					</linearGradient>

					<!-- Стекло приёмных ёмкостей: сквозь него видна жидкость. -->
					<linearGradient id="glassBody" x1="0" y1="0" x2="1" y2="0">
						<stop class="stop-glass-edge" offset="0" />
						<stop class="stop-glass-mid" offset="0.22" />
						<stop class="stop-glass-edge" offset="0.82" />
						<stop class="stop-glass-dark" offset="1" />
					</linearGradient>

					<!--
						Светотень цилиндра: тёмный край, блик по образующей, мягкая тень.
						Нейтральный цвет тёмный в обеих темах, neutral-content — светлый,
						поэтому объём читается и в corporate, и в business.
					-->
					<linearGradient id="formShade" x1="0" y1="0" x2="1" y2="0">
						<stop class="stop-shade-strong" offset="0" />
						<stop class="stop-shade-none" offset="0.08" />
						<stop class="stop-highlight" offset="0.24" />
						<stop class="stop-shade-none" offset="0.44" />
						<stop class="stop-shade-soft" offset="0.86" />
						<stop class="stop-shade-strong" offset="1" />
					</linearGradient>

					<radialGradient id="floorShadow">
						<stop class="stop-floor-center" offset="0" />
						<stop class="stop-floor-mid" offset="0.62" />
						<stop class="stop-floor-edge" offset="1" />
					</radialGradient>

					<radialGradient id="heatGlow">
						<stop class="stop-glow-center" offset="0" />
						<stop class="stop-glow-edge" offset="1" />
					</radialGradient>

					<clipPath id="clipColumn">
						<path d={columnBodyPath()} />
					</clipPath>
					<clipPath id="clipCube">
						<path d={cubeBodyPath()} />
					</clipPath>
					<clipPath id="clipJacket">
						<path d={jacketBodyPath()} />
					</clipPath>
					<clipPath id="clipAftercooler">
						<path d={aftercoolerBodyPath()} />
					</clipPath>
					{#each STAGE_ROWS as row (row.key)}
						<clipPath id={`clip-tank-${row.key}`}>
							<path d={tankBodyPath(row.tank)} />
						</clipPath>
					{/each}
				</defs>

				<!-- Контактные тени: связывают аппараты общей плоскостью. -->
				<g class="floor">
					<ellipse cx={CUBE.cx} cy="1094" rx="160" ry="26" />
					{#each tankBadges as tank (tank.key)}
						<ellipse
							cx={tank.tank.cx}
							cy={tank.tank.mouth + tank.tank.height + 10}
							rx="70"
							ry="12"
						/>
					{/each}
				</g>

				<!-- Контур охлаждения и линии отбора. -->
				{#each staticPipes as pipe (pipe.id)}
					<g
						class="pipe"
						class:pipe-water={pipe.variant === 'water'}
						class:pipe-product={pipe.variant === 'product'}
						class:is-active={pipe.active === true}
						style:--hot={`${pipe.hot}%`}
					>
						<path class="pipe-rim" d={pipe.d} />
						<path class="pipe-body" d={pipe.d} />
						{#if pipe.variant === 'water'}
							<path class="pipe-flow" d={pipe.d} />
						{/if}
					</g>
				{/each}

				<!--
					Направление потока воды на выходе (слева сверху). У входа
					стрелку убрали: она попадала на штуцер доохладителя и читалась
					как посторонний элемент, а направление там очевидно по линии.
				-->
				<g class="flow-arrow" style:--hot={`${hotShare(outletTemperature)}%`}>
					<polygon points="250,135 236,144 250,153" />
				</g>

				<!--
					Куб-казан: обечайка с куполом. Купол даёт правильное чтение
					конструкции — колонна растёт из его вершины, а не из плоской
					крышки.
				-->
				<g class="vessel cube">
					<path class="cube-body" d={cubeBodyPath()} />
					<g clip-path="url(#clipCube)">
						<!-- Жидкость: тон окрашен температурой куба. -->
						<rect
							class="liquid temp-fill"
							x={CUBE.cx - CUBE.rx + 6}
							y="884"
							width={CUBE.rx * 2 - 12}
							height="164"
							style:--hot={`${hotShare(tankTemperature)}%`}
						/>
						<path
							class="liquid-wave wave"
							d={wavePath(CUBE.cx - CUBE.rx - 28, 884, CUBE.rx * 2 + 80, 5, 50)}
							style:--hot={`${hotShare(tankTemperature)}%`}
						/>
						<!-- Свечение ТЭНа у дна. -->
						<ellipse
							class="heater-glow"
							class:is-hot={heatingOn}
							cx={(HEATER.bendX + HEATER.flangeX) / 2}
							cy={(HEATER.upper + HEATER.lower) / 2}
							rx="96"
							ry="27"
						/>
						<!-- U-образный ТЭН: трубка, согнутая петлёй, в самом низу. -->
						<path
							class="heater"
							class:is-hot={heatingOn}
							class:is-overclocking={heatingOn && overclockingOn}
							d={heaterPath()}
						/>
						{#if heatingOn}
							<circle class="bubble" cx={HEATER.bendX + 34} cy={HEATER.upper - 12} r="3.4" />
							<circle
								class="bubble"
								cx={HEATER.bendX + 90}
								cy={HEATER.upper - 9}
								r="2.6"
								style:animation-delay="0.9s"
							/>
							<circle
								class="bubble"
								cx={HEATER.bendX + 146}
								cy={HEATER.upper - 13}
								r="3"
								style:animation-delay="1.7s"
							/>
						{/if}
					</g>
					<!-- Светотень обечайки. -->
					<path class="vessel-shade" d={cubeBodyPath()} />
					<!-- Плоская крышка: эллипс по борту, читается как верх куба. -->
					<ellipse class="cube-lid" cx={CUBE.cx} cy={CUBE.top} rx={CUBE.rx} ry={CUBE.ry} />
					<ellipse
						class="cube-lid-rim"
						cx={CUBE.cx}
						cy={CUBE.top}
						rx={CUBE.rx}
						ry={CUBE.ry}
					/>
					<!-- Фланец ТЭНа с выводом снаружи куба. -->
					<rect
						class="heater-flange"
						class:is-hot={heatingOn}
						x={HEATER.flangeX}
						y={(HEATER.upper + HEATER.lower) / 2 - 24}
						width={HEATER.flangeW}
						height="48"
						rx="4"
					/>
					<rect
						class="heater-stub"
						x={HEATER.flangeX + HEATER.flangeW}
						y={(HEATER.upper + HEATER.lower) / 2 - 6}
						width={HEATER.stubW}
						height="12"
						rx="3"
					/>
				</g>

				<!-- Колонна: непрерывная труба от куба до верхней крышки -->
				<!--
					Узел входа колонны в куб — та же последовательность, что у ТСА
					на дефлегматоре: плита → лицо плиты → стакан → устье стакана
					→ колонна → тёмное седло.

					Порядок принципиален: колонна идёт ПОСЛЕ устья стакана, иначе
					непрозрачная заливка устья срезает её раньше времени и вместо
					вставки в гнездо получается «трубка под таблеткой».
				-->
				<g class="vessel column-entry">
					<path
						class="entry-plate"
						d={cylinderPath(
							COLUMN.cx,
							ENTRY_PLATE_TOP,
							CUBE.top,
							COLUMN_ENTRY.plateHalfW,
							ENTRY_PLATE_RY
						)}
					/>
					<ellipse
						class="entry-plate-top"
						cx={COLUMN.cx}
						cy={ENTRY_PLATE_TOP}
						rx={COLUMN_ENTRY.plateHalfW}
						ry={ENTRY_PLATE_RY}
					/>
					<path
						class="entry-collar"
						d={cylinderPath(
							COLUMN.cx,
							ENTRY_COLLAR_TOP,
							ENTRY_PLATE_TOP,
							COLUMN_ENTRY.collarHalfW,
							ENTRY_COLLAR_RY
						)}
					/>
					<ellipse
						class="entry-collar-top"
						cx={COLUMN.cx}
						cy={ENTRY_COLLAR_TOP}
						rx={COLUMN_ENTRY.collarHalfW}
						ry={ENTRY_COLLAR_RY}
					/>
					<!--
						Колонна поверх стакана: труба входит в гнездо и обрывается
						на плоскости устья. Плоский срез скрывает тёмное седло —
						тот же приём, что tsa-base у эталонной ТСА.
					-->
					<path class="column-body" d={columnBodyPath()} />
					<g clip-path="url(#clipColumn)">
						<!-- Насадка: тонкие эллипсы, читаются как слои внутри колонны. -->
						{#each PACKING_LEVELS as level (level)}
							<ellipse
								class="packing"
								cx={COLUMN.cx}
								cy={JACKET.bottom + (COLUMN.bottom - JACKET.bottom) * level}
								rx={COLUMN.halfW - 6}
								ry="4.5"
							/>
						{/each}
						<!-- Светотень цилиндра поверх температурного градиента. -->
						<rect
							class="column-shade"
							x={COLUMN.cx - COLUMN.halfW}
							y={COLUMN.top}
							width={COLUMN.halfW * 2}
							height={COLUMN.bottom - COLUMN.top}
						/>
					</g>
				</g>

				<!--
					Дефлегматор — рубашка охлаждения вокруг верхней части колонны.
					Стеклянная рубашка полупрозрачна: внутри видна та же труба
					колонны, пар проходит её без разрыва.
				-->
				<g class="vessel jacket">
					<path class="jacket-body" d={jacketBodyPath()} />
					<g clip-path="url(#clipJacket)">
						<!-- Вода в рубашке: тон — температура контура. -->
						<rect
							class="jacket-water temp-fill"
							x={JACKET.cx - JACKET.halfW}
							y={JACKET.top + 6}
							width={JACKET.halfW * 2}
							height={JACKET.bottom - JACKET.top - 12}
							style:--hot={`${hotShare(waterAverage)}%`}
						/>
						<!-- Рёбра охлаждения: поперечные кольца вокруг трубы колонны. -->
						{#each [0.12, 0.28, 0.44, 0.6, 0.76] as level (level)}
							<ellipse
								class="jacket-rib"
								cx={JACKET.cx}
								cy={JACKET.top + (JACKET.bottom - JACKET.top) * level}
								rx={COLUMN.halfW + 15}
								ry="7"
							/>
						{/each}
						<!-- Поток воды вдоль рубашки. -->
						<path
							class="jacket-flow"
							d={`M ${JACKET.cx - JACKET.halfW + 13},${JACKET.bottom - 22} L ${JACKET.cx - JACKET.halfW + 13},${JACKET.top + 22}`}
						/>
						<path
							class="jacket-flow"
							d={`M ${JACKET.cx + JACKET.halfW - 13},${JACKET.bottom - 22} L ${JACKET.cx + JACKET.halfW - 13},${JACKET.top + 22}`}
						/>
					</g>
					<path class="jacket-shade" d={jacketBodyPath()} />
					<!-- Торцы цилиндра: эллипсы читаются как объём. -->
					<ellipse
						class="jacket-top"
						cx={JACKET.cx}
						cy={JACKET.top}
						rx={JACKET.halfW}
						ry={JACKET.capRy}
					/>
					<!--
						Штуцеры воды: выход — сбоку сверху, вход — сбоку снизу.
						Вода идёт противотоком: пар охлаждается входящей водой
						снизу, а нагретая уходит сверху.
					-->
					<!--
						Горизонтальный штуцер — тоже цилиндр: корпус и торец-
						эллипс на внешней грани. Без торца боковой патрубок
						читался плоской пластиной.
					-->
					<rect
						class="nozzle"
						x={JACKET.cx - JACKET.halfW - 20}
						y={JACKET_OUT_Y - 10}
						width="26"
						height="20"
					/>
					<ellipse
						class="nozzle-face"
						cx={JACKET.cx - JACKET.halfW - 20}
						cy={JACKET_OUT_Y}
						rx="3.2"
						ry="10"
					/>
					<rect
						class="nozzle"
						x={JACKET.cx + JACKET.halfW - 6}
						y={JACKET_IN_Y - 10}
						width="26"
						height="20"
					/>
					<ellipse
						class="nozzle-face"
						cx={JACKET.cx + JACKET.halfW + 20}
						cy={JACKET_IN_Y}
						rx="3.2"
						ry="10"
					/>
				</g>

				<!--
					Крышка дефлегматора и ТСА — один узел: штуцер связи с
					атмосферой выходит из крышки рубашки, а не из колонны за ней.
					Группа рисуется после рубашки, поэтому узел на переднем плане.
				-->
				<g class="vessel jacket-cap">
					<rect
						class="flange"
						x={JACKET.cx - CAP.rx}
						y={CAP.y}
						width={CAP.rx * 2}
						height={JACKET.top - CAP.y}
						rx="4"
					/>
					<ellipse
						class="flange-top"
						cx={JACKET.cx}
						cy={CAP.y}
						rx={CAP.rx}
						ry="8"
					/>
					<rect
						class="tsa-tube"
						x={TSA.x - TSA.halfW}
						y={TSA.top}
						width={TSA.halfW * 2}
						height={TSA.bottom - TSA.top}
					/>
					<ellipse class="tsa-base" cx={TSA.x} cy={TSA.bottom} rx={TSA.halfW} ry={TSA.capRy} />
					<ellipse class="tsa-mouth" cx={TSA.x} cy={TSA.top} rx={TSA.halfW} ry={TSA.capRy} />
				</g>

				<!--
					Доохладитель — вторая рубашка охлаждения на линии отбора тела.
					Та же геометрия цилиндра, что у остальных аппаратов.
				-->
				<!--
					Патрубок входа доохладителя: корпус, база на верхнем торце
					и устье сверху — тот же приём, что у ТСА. Продуктопровод
					тела приходит в устье, а не в стекло.
				-->
				<g class="vessel aftercooler">
					<path class="jacket-body" d={aftercoolerBodyPath()} />
					<g clip-path="url(#clipAftercooler)">
						<rect
							class="jacket-water temp-fill"
							x={AFTERCOOLER.x - AFTERCOOLER.halfW}
							y={AFTERCOOLER.top + 5}
							width={AFTERCOOLER.halfW * 2}
							height={AFTERCOOLER.bottom - AFTERCOOLER.top - 10}
							style:--hot={`${hotShare(waterAverage)}%`}
						/>
						<!-- Внутри доохладителя проходит трубка отбора. -->
						<line
							class="aftercooler-tube"
							x1={AFTERCOOLER.x}
							y1={AFTERCOOLER.top + 4}
							x2={AFTERCOOLER.x}
							y2={AFTERCOOLER.bottom - 4}
						/>
						{#each [0.2, 0.4, 0.6, 0.8] as level (level)}
							<ellipse
								class="jacket-rib"
								cx={AFTERCOOLER.x}
								cy={AFTERCOOLER.top + (AFTERCOOLER.bottom - AFTERCOOLER.top) * level}
								rx={AFTERCOOLER.halfW - 6}
								ry="5"
							/>
						{/each}
						<path
							class="jacket-flow"
							d={`M ${AFTERCOOLER.x - AFTERCOOLER.halfW + 9},${AFTERCOOLER.bottom - 16} L ${AFTERCOOLER.x - AFTERCOOLER.halfW + 9},${AFTERCOOLER.top + 16}`}
						/>
						<path
							class="jacket-flow"
							d={`M ${AFTERCOOLER.x + AFTERCOOLER.halfW - 9},${AFTERCOOLER.bottom - 16} L ${AFTERCOOLER.x + AFTERCOOLER.halfW - 9},${AFTERCOOLER.top + 16}`}
						/>
					</g>
					<path class="jacket-shade" d={aftercoolerBodyPath()} />
					<ellipse
						class="jacket-top"
						cx={AFTERCOOLER.x}
						cy={AFTERCOOLER.top}
						rx={AFTERCOOLER.halfW}
						ry={AFTERCOOLER.capRy}
					/>
					<!-- Штуцеры: вход справа снизу, перемычка справа сверху. -->
					<rect
						class="nozzle"
						x={AFTERCOOLER.x + AFTERCOOLER.halfW - 8}
						y={AC_IN_Y - 9}
						width="22"
						height="18"
					/>
					<ellipse
						class="nozzle-face"
						cx={AFTERCOOLER.x + AFTERCOOLER.halfW + 14}
						cy={AC_IN_Y}
						rx="2.9"
						ry="9"
					/>
					<rect
						class="nozzle"
						x={AFTERCOOLER.x + AFTERCOOLER.halfW - 8}
						y={AC_LINK_Y - 9}
						width="22"
						height="18"
					/>
					<ellipse
						class="nozzle-face"
						cx={AFTERCOOLER.x + AFTERCOOLER.halfW + 14}
						cy={AC_LINK_Y}
						rx="2.9"
						ry="9"
					/>
				</g>

				<g class="vessel ac-inlet">
					<path
						class="entry-plate"
						d={cylinderPath(
							AFTERCOOLER.x,
							AC_PLATE_TOP,
							AC_PLATE_BOTTOM,
							AC_INLET.plateHalfW,
							AC_PLATE_RY
						)}
					/>
					<ellipse
						class="entry-plate-top"
						cx={AFTERCOOLER.x}
						cy={AC_PLATE_TOP}
						rx={AC_INLET.plateHalfW}
						ry={AC_PLATE_RY}
					/>
					<path
						class="entry-collar"
						d={cylinderPath(
							AFTERCOOLER.x,
							AC_COLLAR_TOP,
							AC_PLATE_TOP,
							AC_INLET.collarHalfW,
							AC_COLLAR_RY
						)}
					/>
					<ellipse
						class="entry-collar-top"
						cx={AFTERCOOLER.x}
						cy={AC_COLLAR_TOP}
						rx={AC_INLET.collarHalfW}
						ry={AC_COLLAR_RY}
					/>
				</g>

				<!--
					Узлы отбора на колонне: сёдла-патрубки с фланцами, из которых
					выходит продукт. На реальной 8М это приварные бобышки с
					клампом; рисуем их как короткие патрубки с фланцем, иначе
					отвод «растёт» прямо из трубы без узла.
				-->
				<!--
					Узел отбора на колонне — стакан вокруг трубы, как на 8М:
					короткая обечайка шире колонны, с диоптром (смотровым окном
					для контроля флегмы) и штуцером отбора с клампом.
					Головы и подголовники идут через один узел, поэтому стакан
					рисуется один раз на пару их патрубков.
				-->
				{#each availableStages.filter((row, index, all) => all.findIndex((r) => r.takeoffGroup === row.takeoffGroup) === index) as row (row.takeoffGroup)}
					{@const groupStages = availableStages.filter((r) => r.takeoffGroup === row.takeoffGroup)}
					{@const nodeSide = row.side === 'left' ? -1 : 1}
					{@const bandHalf = COLUMN.halfW + 11}
					{@const bandTop = Math.min(...groupStages.map((r) => r.tapY)) - 15}
					{@const bandBottom = Math.max(...groupStages.map((r) => r.tapY)) + 15}
					{@const bandCx = COLUMN.cx}
					<g
						class="takeoff-unit"
						class:is-active={groupStages.some((stage) => isStageOpen(stage.key))}
					>
						<!-- Обечайка стакана: шире трубы, с торцами-эллипсами. -->
						<rect
							class="unit-band"
							x={bandCx - bandHalf}
							y={bandTop}
							width={bandHalf * 2}
							height={bandBottom - bandTop}
						/>
						<ellipse class="unit-cap" cx={bandCx} cy={bandTop} rx={bandHalf} ry="7" />
						<ellipse class="unit-cap" cx={bandCx} cy={bandBottom} rx={bandHalf} ry="7" />
						<!-- Диоптр: смотровое окно на передней стенке стакана. -->
						<rect
							class="unit-sight"
							x={bandCx - 9}
							y={bandTop + 6}
							width="18"
							height={bandBottom - bandTop - 12}
							rx="9"
						/>
						<rect
							class="unit-sight-glass"
							x={bandCx - 5}
							y={bandTop + 10}
							width="10"
							height={bandBottom - bandTop - 20}
							rx="5"
						/>
						<!-- Штуцер отбора с клампом: по одному на каждый патрубок. -->
						{#each groupStages as stage (stage.key)}
							<rect
								class="unit-stub"
								x={stage.side === 'left' ? bandCx - bandHalf - 11 : bandCx + bandHalf}
								y={stage.tapY - 6}
								width="12"
								height="12"
								rx="2"
							/>
							<rect
								class="unit-clamp"
								x={stage.side === 'left' ? bandCx - bandHalf - 17 : bandCx + bandHalf + 5}
								y={stage.tapY - 9}
								width="12"
								height="18"
								rx="3"
							/>
						{/each}
					</g>
				{/each}

				<!-- Клапаны узлов отбора: свой у каждого отвода, на своей высоте -->
				{#snippet valve(x: number, y: number, open: boolean)}
					<g class="valve" class:is-open={open}>
						<circle class="valve-body" cx={x} cy={y} r="17" />
						<circle class="valve-hub" cx={x} cy={y} r="5" />
						<line
							class="valve-handle"
							x1={x}
							y1={y}
							x2={open ? x : x + 23}
							y2={open ? y - 23 : y}
						/>
						<circle class="valve-knob" cx={open ? x : x + 23} cy={open ? y - 23 : y} r="4.4" />
					</g>
				{/snippet}

				{#each availableStages as row (row.key)}
					{@render valve(row.valveX, row.valveY, isStageOpen(row.key))}
				{/each}

				<!-- Приёмные ёмкости: по одной на каждый узел отбора -->
				{#each tankBadges as tank (tank.key)}
					<g class="vessel receiver" class:is-active-tank={activeStageIndex === tank.index}>
						<path class="tank-body" d={tankBodyPath(tank.tank)} />
						<g clip-path={`url(#clip-tank-${tank.key})`}>
							<rect
								class="tank-liquid"
								class:is-filled={tank.filled}
								class:is-unknown={!tank.hasSensor}
								x={tank.liquid.x}
								y={tank.liquid.y}
								width={tank.liquid.width}
								height={tank.liquid.height}
							/>
							<path
								class="tank-wave wave"
								class:is-filled={tank.filled}
								d={wavePath(tank.liquid.x - 24, tank.liquid.y, tank.liquid.width + 70, 3.4, 34)}
							/>
						</g>
						<!-- Деления на стекле: две риски, чтобы ёмкость читалась как мерная. -->
						<line
							class="tank-tick"
							x1={tank.tank.cx + tank.tank.rx - 14}
							y1={tank.tank.mouth + 34}
							x2={tank.tank.cx + tank.tank.rx - 4}
							y2={tank.tank.mouth + 34}
						/>
						<line
							class="tank-tick"
							x1={tank.tank.cx + tank.tank.rx - 20}
							y1={tank.tank.mouth + 66}
							x2={tank.tank.cx + tank.tank.rx - 4}
							y2={tank.tank.mouth + 66}
						/>
						<path class="tank-shade" d={tankBodyPath(tank.tank)} />
						<ellipse
							class="tank-mouth"
							cx={tank.tank.cx}
							cy={tank.tank.mouth}
							rx={tank.tank.rx}
							ry={tank.tank.rx * ISO_K}
						/>
						<!--
							Горловина рисуется последней и лежит поверх трубы:
							продуктопровод уходит под неё и читается входящим
							в центр сосуда, а не висящим за его стеклом.
						-->
						<ellipse
							class="tank-neck"
							cx={tank.tank.cx}
							cy={tank.tank.mouth}
							rx="16"
							ry="4"
						/>
						<ellipse
							class="tank-neck-inner"
							cx={tank.tank.cx}
							cy={tank.tank.mouth}
							rx="7"
							ry="2.2"
						/>
					</g>
				{/each}

				<!-- Капли: над горловиной ёмкости активного этапа. -->
				{#if dropTarget}
					{#each [0, 1, 2] as drop (drop)}
						<g class="drop-anchor" transform={`translate(${dropTarget.x},${dropTarget.y})`}>
							<path
								class="drop"
								style:animation-delay={`${drop * 0.66}s`}
								d="M 0,0 C -5.2,7.4 -7.4,11 -7.4,15.4 A 7.4,7.4 0 0 0 7.4,15.4 C 7.4,11 5.2,7.4 0,0 Z"
							/>
						</g>
					{/each}
				{/if}

				<!-- Выноски подписей: короткие, от аппарата к плашке. -->
				<g class="leaders">
					{#each sensorChips as chip (chip.key)}
						{@const end = leaderEnd(chip.anchor, chip.at)}
						{@const sameSpot =
							Math.abs(chip.anchor[0] - chip.at[0]) < 1 && Math.abs(chip.anchor[1] - chip.at[1]) < 1}
						{#if !sameSpot}
							<line
								class="leader"
								class:is-critical={chip.critical}
								x1={chip.anchor[0]}
								y1={chip.anchor[1]}
								x2={end[0]}
								y2={end[1]}
							/>
						{/if}
						<circle
							class="leader-dot"
							class:is-critical={chip.critical}
							cx={chip.anchor[0]}
							cy={chip.anchor[1]}
							r="3"
						/>
					{/each}
				</g>
			</svg>

			<!-- HTML-слой: подписи стоят на самих элементах сцены. -->
			<div class="labels">
				{#each sensorChips as chip (chip.key)}
					<div
						class="chip"
						class:is-critical={chip.critical}
						class:is-on-part={Math.abs(chip.anchor[0] - chip.at[0]) < 1 &&
							Math.abs(chip.anchor[1] - chip.at[1]) < 1}
						style:left={xPct(chip.at[0])}
						style:top={yPct(chip.at[1])}
						style:--hot={`${chip.hot ?? 0}%`}
					>
						<span class="chip-label">{chip.label}</span>
						<span class="chip-value">{chip.value}</span>
						{#if chip.sub}
							<span class="chip-sub">{chip.sub}</span>
						{/if}
						{#if chip.hot !== null}
							<span class="chip-meter"><i style:width={`${chip.hot}%`}></i></span>
						{/if}
					</div>
				{/each}

				{#each tankBadges as tank (tank.key)}
					<div
						class="chip tank-badge"
						class:is-uncalibrated={tank.calibrated === false}
						class:is-highlighted={highlightedTank === tank.index}
						style:left={xPct(tank.at[0])}
						style:top={yPct(tank.at[1])}
					>
						<span class="chip-label">
							{tank.label}{tank.shared ? ' · переносной' : ''}
						</span>
						<span
							class="chip-value tank-state"
							class:is-filled={tank.hasSensor && tank.filled}
							class:is-empty={tank.hasSensor && !tank.filled}
							class:is-unknown={!tank.hasSensor}
						>
							{tank.stateText}
						</span>
					</div>
				{/each}
			</div>
		</div>

		<!-- Кнопки ёмкостей: настоящие кнопки поверх полотна, доступны с клавиатуры. -->
		<div class="hits">
			{#each tankBadges as tank (tank.key)}
				{#if tank.hasSensor}
					<button
						type="button"
						class="hit"
						class:is-highlighted={highlightedTank === tank.index}
						style:left={xPct(tank.tank.cx - tank.tank.rx - 8)}
						style:top={yPct(tank.tank.mouth - 16)}
						style:width={xPct(tank.tank.rx * 2 + 16)}
						style:height={yPct(tank.tank.height + 26)}
						aria-pressed={highlightedTank === tank.index}
						aria-label={tankHint(tank)}
						title={tankHint(tank)}
						onclick={() => toggleTankHighlight(tank.index)}
					></button>
				{/if}
			{/each}
		</div>

		<!--
			Компактный режим: номера на аппаратах вместо подписей. Показываются
			только на узкой сцене, где чипы перекрывают друг друга.
		-->
		<div class="markers" aria-hidden="true">
			{#each legendItems as item, index (item.key)}
				<span
					class="marker"
					class:is-critical={item.critical}
					style:left={xPct(item.anchor[0])}
					style:top={yPct(item.anchor[1])}
				>
					<b>{index + 1}</b>
				</span>
			{/each}
		</div>
	</div>

	<!-- Компактный режим: те же значения списком под сценой. -->
	<dl class="legend">
		{#each legendItems as item, index (item.key)}
			<div class="legend-row" class:is-critical={item.critical}>
				<dt>
					<span class="legend-n">{index + 1}</span>
					<span>{item.label}</span>
				</dt>
				<dd>{item.value}</dd>
			</div>
		{/each}
	</dl>
</div>

<style lang="scss">
	/* ======================== Каркас ======================== */

	/*
	 * Схема занимает ширину колонки, но не выходит за высоту окна: ширина
	 * ограничена тем, сколько даёт доступная высота при пропорции 1000:1120.
	 */
	.schematic {
		container-type: inline-size;
		width: min(100%, calc((100dvh - 12rem) * 0.720690));
		margin-inline: auto;
		min-width: 0;
	}

	.stage {
		position: relative;
		width: 100%;
		aspect-ratio: 836 / 1160;
	}

	.scene {
		position: absolute;
		inset: 0;
	}

	.drawing {
		display: block;
		width: 100%;
		height: 100%;
	}

	/* ======================== Краски сцены ======================== */

	/*
	 * Цвета — только токены темы, смешанные между собой. Свет и тень металла
	 * считаются от `base-content`: в светлой теме он тёмный (затемняет белый),
	 * в тёмной — светлый (высветляет тёмный фон). Поэтому объём читается в
	 * обеих темах без отдельных наборов цветов.
	 */
	.stop-warm {
		stop-color: var(--color-error);
	}

	.stop-cold {
		stop-color: var(--color-info);
	}

	/*
	 * Свет и тень металла. Проценты считаются от base-content, поэтому
	 * в тёмной теме тот же рецепт даёт светлый металл на тёмном фоне.
	 *
	 * Подняты с 9/17/30 до 14/24/40: на светлой теме контур аппаратов был
	 * 1.53:1 (пустое стекло 1.23:1) и силуэт держался только на голубой
	 * колонне. Теперь форма читается и по металлу.
	 */
	.stop-metal-light {
		stop-color: color-mix(in oklab, var(--color-base-content) 14%, var(--color-base-100));
	}

	.stop-metal-mid {
		stop-color: color-mix(in oklab, var(--color-base-content) 24%, var(--color-base-200));
	}

	.stop-metal-dark {
		stop-color: color-mix(in oklab, var(--color-base-content) 40%, var(--color-base-300));
	}

	/*
	 * Стекло приёмных ёмкостей. Край плотнее середины: пустой сосуд
	 * остаётся видимым за счёт светлого обода, а не за счёт заливки —
	 * сквозь стекло должна быть видна жидкость.
	 */
	.stop-glass-mid {
		stop-color: color-mix(in oklab, var(--color-base-100) 80%, transparent);
	}

	.stop-glass-edge {
		stop-color: color-mix(in oklab, var(--color-base-content) 16%, var(--color-base-100));
	}

	.stop-glass-dark {
		stop-color: color-mix(in oklab, var(--color-base-content) 8%, var(--color-base-200));
		stop-opacity: 0.75;
	}

	.stop-shade-strong {
		stop-color: var(--color-neutral);
		stop-opacity: 0.4;
	}

	.stop-shade-soft {
		stop-color: var(--color-neutral);
		stop-opacity: 0.14;
	}

	.stop-shade-none {
		stop-color: var(--color-neutral);
		stop-opacity: 0;
	}

	.stop-highlight {
		stop-color: var(--color-neutral-content);
		stop-opacity: 0.26;
	}

	.stop-floor-center {
		stop-color: var(--color-neutral);
		stop-opacity: 0.22;
	}

	.stop-floor-mid {
		stop-color: var(--color-neutral);
		stop-opacity: 0.09;
	}

	.stop-floor-edge {
		stop-color: var(--color-neutral);
		stop-opacity: 0;
	}

	.stop-glow-center {
		stop-color: var(--color-error);
		stop-opacity: 0.5;
	}

	.stop-glow-edge {
		stop-color: var(--color-error);
		stop-opacity: 0;
	}

	/* ======================== Геометрия ======================== */

	.floor ellipse {
		fill: url(#floorShadow);
	}

	/* Трубы: обод даёт толщину, тело — металл, поток — бегущие штрихи. */
	.pipe-rim {
		fill: none;
		stroke: color-mix(in oklab, var(--color-base-content) 34%, var(--color-base-300));
		stroke-width: 17;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.pipe-body {
		fill: none;
		stroke: url(#metalVertical);
		stroke-width: 12;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.pipe-water .pipe-body {
		stroke: color-mix(in oklab, var(--color-error) var(--hot, 50%), var(--color-info));
	}

	/* Линии отбора: закрытая ветка приглушена, открытая — цветом primary. */
	.pipe-product .pipe-rim {
		stroke-width: 13;
	}

	.pipe-product .pipe-body {
		stroke-width: 8;
		stroke: color-mix(in oklab, var(--color-base-content) 26%, var(--color-base-200));
	}

	.pipe-product.is-active .pipe-rim {
		stroke: color-mix(in oklab, var(--color-primary) 35%, var(--color-base-300));
	}

	.pipe-product.is-active .pipe-body {
		stroke: var(--color-primary);
	}

	.pipe-flow {
		fill: none;
		stroke: var(--color-base-100);
		stroke-width: 2.8;
		stroke-linecap: round;
		stroke-linejoin: round;
		stroke-dasharray: 5 12;
		stroke-opacity: 0.6;
	}

	.flow-arrow polygon {
		fill: color-mix(in oklab, var(--color-error) var(--hot, 50%), var(--color-info));
	}

	.cube-body {
		fill: url(#metalVertical);
		stroke: color-mix(in oklab, var(--color-base-content) 38%, transparent);
		stroke-width: 1.5;
	}

	/* Жидкость в кубе: тон задаёт температура. */
	.temp-fill {
		fill: color-mix(in oklab, var(--color-error) var(--hot, 35%), var(--color-info));
		fill-opacity: 0.42;
	}

	.liquid-wave {
		fill: none;
		stroke: color-mix(in oklab, var(--color-error) var(--hot, 35%), var(--color-info));
		stroke-width: 2.8;
		stroke-opacity: 0.9;
	}

	/*
	 * ТЭН: трубка, а не линия. Толстый штрих с круглыми торцами читается как
	 * трубчатый нагреватель; при нагреве он краснеет и пульсирует.
	 */
	.heater {
		fill: none;
		stroke: var(--color-base-content);
		stroke-opacity: 0.42;
		stroke-width: 11;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.heater.is-hot {
		stroke: var(--color-error);
		stroke-opacity: 1;
	}

	.heater-flange {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.34;
		stroke-width: 1.3;
	}

	.heater-flange.is-hot {
		stroke: var(--color-error);
		stroke-opacity: 0.8;
	}

	.heater-stub {
		fill: var(--color-base-300);
		stroke: var(--color-base-content);
		stroke-opacity: 0.34;
		stroke-width: 1.2;
	}

	.heater-glow {
		fill: url(#heatGlow);
		opacity: 0;
	}

	.heater-glow.is-hot {
		opacity: 1;
	}

	.bubble {
		fill: var(--color-base-100);
		fill-opacity: 0.55;
	}

	/*
	 * Плоская крышка куба: эллипс по борту. Светлая плоскость сверху и
	 * тёмный обод дают объём, не превращая куб в «кастрюлю с выпуклостью».
	 */
	.cube-lid {
		fill: url(#metalTop);
	}

	.cube-lid-rim {
		fill: none;
		stroke: var(--color-base-content);
		stroke-opacity: 0.34;
		stroke-width: 1.6;
	}

	.vessel-shade,
	.column-shade,
	.jacket-shade {
		fill: url(#formShade);
		pointer-events: none;
	}

	.column-body {
		fill: url(#columnTemperature);
		stroke: color-mix(in oklab, var(--color-base-content) 34%, transparent);
		stroke-width: 1.3;
	}

	.packing {
		fill: none;
		stroke: var(--color-neutral-content);
		stroke-opacity: 0.2;
		stroke-width: 1.2;
	}

	.flange {
		fill: url(#metalVertical);
		stroke: var(--color-base-content);
		stroke-opacity: 0.18;
		stroke-width: 1.1;
	}

	.flange-top {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.22;
		stroke-width: 1.1;
	}

	/*
	 * Рубашки охлаждения (дефлегматор и доохладитель): полупрозрачное стекло.
	 * Сквозь него видна внутренняя труба — путь пара и отбора читается
	 * непрерывным, а вода в рубашке красится температурой контура.
	 */
	.jacket-body {
		fill: color-mix(in oklab, var(--color-base-100) 55%, transparent);
		stroke: var(--color-base-content);
		stroke-opacity: 0.42;
		stroke-width: 1.5;
	}

	.jacket-water {
		fill-opacity: 0.28;
	}

	.jacket-rib {
		fill: none;
		stroke: var(--color-base-content);
		stroke-opacity: 0.26;
		stroke-width: 1.6;
	}

	.jacket-flow {
		fill: none;
		stroke: var(--color-base-100);
		stroke-width: 2.4;
		stroke-opacity: 0.5;
		stroke-linecap: round;
		stroke-dasharray: 4 11;
	}

	/* Верхний торец рубашки: светлее тела, читается как эллипс сверху. */
	.jacket-top {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.34;
		stroke-width: 1.4;
	}

	.aftercooler-tube {
		stroke: var(--color-primary);
		stroke-width: 6;
		stroke-linecap: round;
		stroke-opacity: 0.75;
	}

	.nozzle {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.24;
		stroke-width: 1.1;
	}

	.tsa-tube {
		fill: url(#metalVertical);
		stroke: var(--color-base-content);
		stroke-opacity: 0.24;
		stroke-width: 1.1;
	}

	/* ТСА: трубка стоит на крышке, сверху виден её торец. */
	.tsa-tube {
		fill: url(#metalVertical);
		stroke: var(--color-base-content);
		stroke-opacity: 0.28;
		stroke-width: 1.1;
	}

	/*
	 * Тёмное седло вставки: скрывает плоский срез трубы в гнезде.
	 * Один рецепт на все узлы — ТСА, вход колонны, вход доохладителя.
	 */
	.tsa-base {
		fill: color-mix(in oklab, var(--color-base-content) 22%, var(--color-base-300));
		stroke: var(--color-base-content);
		stroke-opacity: 0.34;
		stroke-width: 1;
	}


	.tsa-mouth {
		fill: var(--color-base-300);
		stroke: var(--color-base-content);
		stroke-opacity: 0.4;
		stroke-width: 1.1;
	}

	/*
	 * Бобышка входа колонны: высокая втулка на крышке куба. Плотная заливка
	 * металлом без прозрачности — иначе сквозь неё просвечивал тёплый низ
	 * градиента колонны и читался как красная полоска.
	 */
	/* Плита входа колонны: тот же язык, что у фланца ТСА. */
	.entry-plate {
		fill: url(#metalVertical);
		stroke: var(--color-base-content);
		stroke-opacity: 0.34;
		stroke-width: 1.2;
	}

	.entry-plate-top {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.34;
		stroke-width: 1.2;
	}

	/* Стакан на плите: светлее плиты сверху, темнее у основания. */
	.entry-collar {
		fill: url(#metalVertical);
		stroke: var(--color-base-content);
		stroke-opacity: 0.36;
		stroke-width: 1.2;
	}

	.entry-collar-top {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.36;
		stroke-width: 1.2;
	}

	/* Торец горизонтального штуцера: тонкий эллипс на внешней грани. */
	.nozzle-face {
		fill: var(--color-base-300);
		stroke: var(--color-base-content);
		stroke-opacity: 0.38;
		stroke-width: 1;
	}

	/* Приёмные ёмкости: стекло, сквозь которое видна жидкость. */
	.tank-body {
		fill: url(#glassBody);
		stroke: var(--color-base-content);
		stroke-opacity: 0.4;
		stroke-width: 1.4;
	}

	.tank-liquid {
		fill: var(--color-primary);
		fill-opacity: 0.26;
	}

	.tank-liquid.is-filled {
		fill-opacity: 0.52;
	}

	.tank-liquid.is-unknown {
		fill: var(--color-base-content);
		fill-opacity: 0.1;
	}

	.tank-wave {
		fill: none;
		stroke: var(--color-primary);
		stroke-opacity: 0.55;
		stroke-width: 2;
	}

	.tank-wave.is-filled {
		stroke-opacity: 0.9;
	}

	.tank-tick {
		stroke: var(--color-base-content);
		stroke-opacity: 0.28;
		stroke-width: 1;
	}

	.tank-shade {
		fill: url(#formShade);
		pointer-events: none;
	}

	.tank-mouth {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.26;
		stroke-width: 1.1;
	}

	/* Горловина поверх трубы: продукт визуально входит внутрь сосуда. */
	.tank-neck {
		fill: color-mix(in oklab, var(--color-base-content) 28%, var(--color-base-300));
		stroke: var(--color-base-content);
		stroke-opacity: 0.4;
		stroke-width: 1;
	}

	/* Отверстие горловины: тёмный центр, сквозь который видно трубу. */
	.tank-neck-inner {
		fill: color-mix(in oklab, var(--color-base-content) 45%, var(--color-base-300));
		stroke: none;
	}

	.receiver.is-active-tank .tank-body {
		stroke: var(--color-primary);
		stroke-opacity: 0.85;
	}

	/*
	 * Узел отбора на колонне — стакан: обечайка шире трубы с диоптром.
	 * Металл тот же, что у труб; активный узел подсвечен цветом primary.
	 */
	.unit-band {
		fill: url(#metalVertical);
		stroke: var(--color-base-content);
		stroke-opacity: 0.32;
		stroke-width: 1.2;
	}

	.unit-cap {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.3;
		stroke-width: 1.1;
	}

	/* Диоптр: тёмное окно с бликом — по нему смотрят стекающую флегму. */
	.unit-sight {
		fill: color-mix(in oklab, var(--color-base-content) 32%, var(--color-base-300));
		stroke: var(--color-base-content);
		stroke-opacity: 0.36;
		stroke-width: 1;
	}

	.unit-sight-glass {
		fill: color-mix(in oklab, var(--color-primary) 30%, transparent);
		stroke: var(--color-base-100);
		stroke-opacity: 0.5;
		stroke-width: 0.8;
	}

	.unit-stub {
		fill: url(#metalVertical);
		stroke: var(--color-base-content);
		stroke-opacity: 0.26;
		stroke-width: 1;
	}

	.unit-clamp {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.32;
		stroke-width: 1.1;
	}

	.takeoff-unit.is-active .unit-band {
		stroke: var(--color-primary);
		stroke-opacity: 0.85;
	}

	.takeoff-unit.is-active .unit-clamp {
		stroke: var(--color-primary);
		stroke-opacity: 0.9;
	}

	.takeoff-unit.is-active .unit-sight-glass {
		fill: color-mix(in oklab, var(--color-primary) 62%, transparent);
	}

	/* Клапаны: цвет ручки — состояние отбора. */
	.valve {
		color: color-mix(in oklab, var(--color-base-content) 35%, transparent);
	}

	.valve.is-open {
		color: var(--color-primary);
	}

	.valve-body {
		fill: url(#metalTop);
		stroke: var(--color-base-content);
		stroke-opacity: 0.28;
		stroke-width: 1.3;
	}

	.valve-hub {
		fill: var(--color-base-300);
	}

	.valve-handle {
		stroke: currentColor;
		stroke-width: 4.6;
		stroke-linecap: round;
	}

	.valve-knob {
		fill: currentColor;
	}

	.drop {
		fill: var(--color-primary);
		opacity: 0;
	}

	.leader {
		stroke: var(--color-base-content);
		stroke-opacity: 0.3;
		stroke-width: 1.2;
		stroke-dasharray: 3 4;
	}

	.leader.is-critical {
		stroke: var(--color-error);
		stroke-opacity: 0.75;
	}

	.leader-dot {
		fill: var(--color-base-content);
		fill-opacity: 0.4;
	}

	.leader-dot.is-critical {
		fill: var(--color-error);
		fill-opacity: 1;
	}

	/* ======================== HTML-слой подписей ======================== */

	.labels {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.chip {
		position: absolute;
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 4.6rem;
		padding: 0.3rem 0.5rem 0.35rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 14%, transparent);
		border-radius: 0.45rem;
		background: color-mix(in oklab, var(--color-base-100) 93%, transparent);
		color: var(--color-base-content);
		line-height: 1.15;
		transform: translate(-50%, -50%);
		white-space: nowrap;
	}

	/*
	 * Плашка на самом аппарате: у колонны и куба подпись стоит прямо на
	 * передней плоскости, поэтому фон должен быть плотнее — иначе цифры
	 * теряются на градиенте металла и на жидкости.
	 */
	.chip.is-on-part {
		background: color-mix(in oklab, var(--color-base-100) 90%, transparent);
		box-shadow: 0 1px 6px color-mix(in oklab, var(--color-neutral) 22%, transparent);
	}

	.chip-label {
		/*
		 * Это имена объектов, а не декоративный микротекст: при 55 %
		 * контраст был 3.87:1 на светлой теме (ниже 4.5:1). 78 % при
		 * весе 600 даёт около 6:1 в обеих темах.
		 */
		color: color-mix(in oklab, var(--color-base-content) 78%, transparent);
		font-size: 0.63rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.chip-value {
		font-size: 0.82rem;
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}

	/* Давление второй строкой: мельче температуры, но тем же тоном. */
	.chip-sub {
		color: color-mix(in oklab, var(--color-base-content) 65%, transparent);
		font-size: 0.66rem;
		font-variant-numeric: tabular-nums;
	}

	/* Шкала температуры: заполненная часть — смесь info → error. */
	.chip-meter {
		display: block;
		height: 2px;
		margin-top: 2px;
		border-radius: 1px;
		background: color-mix(in oklab, var(--color-base-content) 12%, transparent);
		overflow: hidden;

		i {
			display: block;
			height: 100%;
			border-radius: inherit;
			background: color-mix(in oklab, var(--color-error) var(--hot, 50%), var(--color-info));
		}
	}

	.chip.is-critical {
		border-color: var(--color-error);
		box-shadow: 0 0 0 1px color-mix(in oklab, var(--color-error) 45%, transparent);
	}

	.chip.is-critical .chip-value,
	.chip.is-critical .chip-label,
	.chip.is-critical .chip-sub {
		color: var(--color-error);
	}

	/*
	 * «Заполнено» — штатное состояние ёмкости, а не авария. Красным в
	 * интерфейсе помечаются тревоги и перегрев, поэтому здесь обычный
	 * контрастный текст: уровень видно по высоте жидкости в сосуде.
	 */
	.tank-state.is-filled {
		color: var(--color-base-content);
	}

	.tank-state.is-empty {
		color: color-mix(in oklab, var(--color-base-content) 60%, transparent);
	}

	.tank-state.is-unknown {
		color: color-mix(in oklab, var(--color-base-content) 62%, transparent);
		font-weight: 500;
	}

	/*
	 * Плашка ёмкости стоит вплотную к соседней: «Подголовники» — длинное
	 * слово, и в одну строку подписи наезжали друг на друга. Разрешаем
	 * перенос и сужаем блок, чтобы ряды плашек не пересекались.
	 */
	.tank-badge {
		min-width: 0;
		max-width: 5.6rem;
		align-items: center;
		text-align: center;
		white-space: normal;

		.chip-label {
			line-height: 1.1;
		}
	}

	.tank-badge.is-uncalibrated {
		border-style: dashed;
		opacity: 0.8;
	}

	.tank-badge.is-highlighted {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 1px var(--color-primary);
	}

	/* ======================== Интерактив ======================== */

	.hits {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.hit {
		position: absolute;
		border: 0;
		border-radius: 0.75rem;
		background: transparent;
		pointer-events: auto;
		cursor: pointer;
	}

	.hit.is-highlighted {
		outline: 1px dashed var(--color-primary);
		outline-offset: 3px;
	}

	.hit:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 3px;
	}

	/* ======================== Компактный режим ======================== */

	.markers {
		position: absolute;
		inset: 0;
		display: none;
		pointer-events: none;
	}

	.marker {
		position: absolute;
		display: grid;
		place-items: center;
		width: clamp(16px, 3.4cqw, 22px);
		height: clamp(16px, 3.4cqw, 22px);
		border: 1.5px solid var(--color-base-100);
		border-radius: 999px;
		background: var(--color-primary);
		color: var(--color-primary-content);
		font-size: clamp(9px, 1.9cqw, 11px);
		font-weight: 700;
		line-height: 1;
		transform: translate(-50%, -50%);
		box-shadow: 0 0 0 1px color-mix(in oklab, var(--color-base-content) 25%, transparent);
	}

	.marker.is-critical {
		background: var(--color-error);
		color: var(--color-error-content);
	}

	.legend {
		display: none;
		margin: 0.4rem 0 0;
		gap: 0.25rem;
		flex-wrap: wrap;
	}

	.legend-row {
		display: flex;
		align-items: baseline;
		gap: 0.35rem;
		padding: 0.15rem 0.45rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 10%, transparent);
		border-radius: 0.4rem;
		font-size: 0.74rem;
		line-height: 1.2;

		dt {
			display: flex;
			align-items: baseline;
			gap: 0.3rem;
			margin: 0;
			color: color-mix(in oklab, var(--color-base-content) 65%, transparent);
		}

		dd {
			margin: 0;
			font-weight: 600;
			font-variant-numeric: tabular-nums;
			white-space: nowrap;
		}

		&.is-critical {
			border-color: color-mix(in oklab, var(--color-error) 55%, transparent);

			dd,
			dt {
				color: var(--color-error);
			}
		}
	}

	.legend-n {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 1.05rem;
		height: 1.05rem;
		border-radius: 999px;
		background: var(--color-base-200);
		color: var(--color-base-content);
		font-size: 0.64rem;
		font-weight: 700;
	}

	/*
	 * Узкая сцена (телефон, зажатая колонка): чипы перекрывают геометрию
	 * и друг друга, поэтому вместо них — номера на аппаратах и список под
	 * сценой. На широкой сцене подписи остаются у элементов.
	 */
	@container (max-width: 440px) {
		.labels,
		.leaders {
			display: none;
		}

		.markers {
			display: block;
		}

		.legend {
			display: flex;
		}

		/*
		 * В компактном режиме под сценой появляется список, и он отнимает
		 * высоту. Сцену ужимаем так, чтобы сцена и список вместе помещались
		 * в окно: иначе на 1280×720 и 1440×900 нижний край уходил за экран.
		 * 18rem — строка состояния, отступы и высота списка.
		 */
		.stage {
			width: min(100%, calc((100dvh - 18rem) * 0.720690));
			margin-inline: auto;
		}
	}

	/* ======================== Анимации ======================== */

	/*
	 * Вся динамика — только при разрешённом движении. В reduce остаются
	 * статические состояния: цвет клапана, заполнение ёмкости, цвет нагрева.
	 */
	@media (prefers-reduced-motion: no-preference) {
		.pipe-flow,
		.jacket-flow {
			animation: flow 1.4s linear infinite;
		}

		.wave {
			animation: waveShift 3.6s linear infinite;
		}

		.heater.is-hot {
			animation: heaterPulse 1.6s ease-in-out infinite alternate;
		}

		.heater.is-hot.is-overclocking {
			animation-duration: 0.7s;
		}

		.bubble {
			animation: bubbleRise 2.8s ease-in infinite;
		}

		.drop {
			animation: dropFall 2.25s ease-in infinite;
		}

		.chip.is-critical {
			animation: criticalRing 1.4s ease-out infinite;
		}

		@keyframes flow {
			to {
				stroke-dashoffset: -34;
			}
		}

		@keyframes waveShift {
			to {
				transform: translateX(-34px);
			}
		}

		@keyframes heaterPulse {
			from {
				stroke-opacity: 0.72;
			}
			to {
				stroke-opacity: 1;
			}
		}

		@keyframes bubbleRise {
			0% {
				opacity: 0;
				transform: translateY(0);
			}
			20% {
				opacity: 0.7;
			}
			100% {
				opacity: 0;
				transform: translateY(-26px);
			}
		}

		@keyframes dropFall {
			0% {
				opacity: 0;
				transform: translateY(0) scale(0.85);
			}
			16% {
				opacity: 1;
				transform: translateY(10px) scale(1);
			}
			74% {
				opacity: 1;
				transform: translateY(40px) scale(1);
			}
			100% {
				opacity: 0;
				transform: translateY(52px) scale(0.9);
			}
		}

		@keyframes criticalRing {
			0% {
				box-shadow: 0 0 0 0 color-mix(in oklab, var(--color-error) 55%, transparent);
			}
			70% {
				box-shadow: 0 0 0 8px color-mix(in oklab, var(--color-error) 0%, transparent);
			}
			100% {
				box-shadow: 0 0 0 0 color-mix(in oklab, var(--color-error) 0%, transparent);
			}
		}
	}
</style>
