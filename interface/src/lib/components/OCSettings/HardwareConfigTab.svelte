<svelte:options runes />

<script lang="ts">
	import { onMount } from 'svelte';
	import {
		fetchHardwareConfig,
		fetchHardwareFaults,
		fetchXkc25Status,
		putHardwareConfig
	} from '$lib/api/ssvcApi';
	import type {
		OcHardwareConfigResponse,
		OcHardwareFaultsResponse,
		Xkc25SensorConfig,
		Xkc25StartGuardMode,
		Xkc25StatusResponse,
		Xkc25TriggerAction
	} from '$lib/types/ssvc';
	import { modals } from 'svelte-modals';
	import RebootProgressDialog from '$lib/components/RebootProgressDialog.svelte';
	import Xkc25Section from '$lib/components/OCSettings/Xkc25Section.svelte';
	import SensorsSettings from '$lib/components/OCSettings/SensorsSettings.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { COMPACT_MQ } from '$lib/breakpoints';
	import CircleCheck from '~icons/tabler/circle-check';
	import CircleX from '~icons/tabler/circle-x';

	let {
		disabled = false,
		onSaved,
		thermalEnabled = true
	}: {
		disabled?: boolean;
		onSaved?: () => void | Promise<void>;
		/** Включена ли подсистема датчиков температуры (для подсказки в разделе). */
		thermalEnabled?: boolean;
	} = $props();

	let cfg = $state<OcHardwareConfigResponse | null>(null);
	let loadError = $state('');
	let saveError = $state('');
	let isLoading = $state(true);
	let isSaving = $state(false);

	/** Состояние секции XKC-25 держим отдельно: поля конфига необязательные, а редактору нужны значения. */
	let xkc25Sensors = $state<Xkc25SensorConfig[]>([]);
	/** Реакция на срабатывание — взаимоисключающий режим: 0 уведомление / 1 пауза / 2 остановка. */
	let xkc25TriggerAction = $state<Xkc25TriggerAction>(1);
	/** Ёмкость, на которой сейчас стоит переносной датчик (один прибор на все ёмкости). */
	let xkc25SharedTankIndex = $state(0);
	let xkc25StartGuardMode = $state<Xkc25StartGuardMode>(1);
	let xkc25Status = $state<Xkc25StatusResponse | null>(null);
	/** Последний опрос статуса не удался: живые данные показываем как устаревшие. */
	let xkc25StatusStale = $state(false);
	let xkc25CalibrationBusy = $state(false);

	/**
	 * Активные аппаратные сбои. Проверки внутри конфига отвечают лишь на вопрос
	 * «устройство ответило в момент запроса», а здесь — то, что монитор аварий
	 * уже зафиксировал (включая повторные попытки дисплея, RTC и реле).
	 */
	let hardwareFaults = $state<OcHardwareFaultsResponse | null>(null);

	type HardwareSectionId = 'thermal' | 'bmp581' | 'xkc25' | 'ds3231' | 'lcd1602' | 'relay';
	type MobilePanel = 'list' | 'editor';

	/**
	 * Группы левой колонки: датчики отделены от прочих устройств. Новый датчик
	 * добавляется в группу «Датчики» — отдельная вкладка для него не нужна.
	 */
	interface HardwareGroup {
		id: string;
		title: string;
		sections: HardwareSectionId[];
	}

	const hardwareGroups: HardwareGroup[] = [
		{ id: 'sensors', title: 'Датчики', sections: ['thermal', 'bmp581', 'xkc25'] },
		{ id: 'devices', title: 'Устройства', sections: ['ds3231', 'lcd1602', 'relay'] }
	];
	const sectionOrder: HardwareSectionId[] = hardwareGroups.flatMap((group) => group.sections);
	let selectedSection = $state<HardwareSectionId>('thermal');
	let isNarrowLayout = $state(false);
	let mobilePanel = $state<MobilePanel>('list');

	const MAX_RELAY_CHIPS = 8;
	const I2C_MIN = 8;
	const I2C_MAX = 119;
	const PCF8574_DEFAULT_ADDRESSES = [0x24, 0x25, 0x26, 0x27, 0x20, 0x21, 0x22, 0x23];
	/** Адрес входного расширителя PCF8574 по умолчанию (сухие контакты KC868-A6 — 0x22). */
	const XKC25_PCF_INPUT_DEFAULT_ADDR = 0x22;
	let bmp581HexInput = $state('');
	let ds3231HexInput = $state('');
	let lcd1602HexInput = $state('');
	let relayHexInputs = $state<string[]>([]);

	function formatHexAddress(value: number): string {
		return `0x${Math.trunc(value).toString(16).toUpperCase().padStart(2, '0')}`;
	}

	function parseI2cAddress(raw: string): number | null {
		const v = raw.trim();
		if (!v) return null;
		let parsed = Number.NaN;
		if (/^0x[0-9a-f]+$/i.test(v)) {
			parsed = Number.parseInt(v.slice(2), 16);
		} else if (/^[0-9]+$/.test(v)) {
			parsed = Number.parseInt(v, 10);
		} else if (/^[0-9a-f]+$/i.test(v)) {
			parsed = Number.parseInt(v, 16);
		}
		if (!Number.isInteger(parsed) || parsed < I2C_MIN || parsed > I2C_MAX) {
			return null;
		}
		return parsed;
	}

	function hasDuplicateAddresses(addresses: number[]): boolean {
		return new Set(addresses).size !== addresses.length;
	}

	function chooseNextRelayAddress(): number {
		const used = new Set(
			relayHexInputs
				.map((raw) => parseI2cAddress(raw))
				.filter((address): address is number => address != null)
		);
		const preferred = PCF8574_DEFAULT_ADDRESSES.find((address) => !used.has(address));
		if (preferred != null) {
			return preferred;
		}
		for (let address = I2C_MIN; address <= I2C_MAX; address += 1) {
			if (!used.has(address)) {
				return address;
			}
		}
		return 0x24;
	}

	$effect(() => {
		if (!cfg) return;
		bmp581HexInput = formatHexAddress(cfg.bmp581I2cAddress);
		ds3231HexInput = formatHexAddress(cfg.ds3231I2cAddress);
		lcd1602HexInput = formatHexAddress(cfg.lcd1602I2cAddress ?? 0x27);
		relayHexInputs = cfg.relayPcf8574Addresses.map((a) => formatHexAddress(a));
	});

	/**
	 * Переносит поля XKC-25 из ответа контроллера в состояние редактора.
	 * Вызывается только при загрузке и после сохранения, чтобы не затирать
	 * несохранённые правки секции при изменении других полей конфига.
	 */
	function syncXkc25State(config: OcHardwareConfigResponse) {
		xkc25Sensors = (config.xkc25Sensors ?? []).map((sensor) => ({ ...sensor }));
		const action = config.xkc25TriggerAction;
		xkc25TriggerAction = action === 0 || action === 1 || action === 2 ? action : 1;
		const tank = Number(config.xkc25SharedTankIndex ?? 0);
		xkc25SharedTankIndex = tank === 0 || tank === 1 || tank === 2 ? tank : 0;
		const mode = config.xkc25StartGuardMode;
		xkc25StartGuardMode = mode === 0 || mode === 1 || mode === 2 ? mode : 1;
	}

	async function refreshXkc25Status() {
		try {
			const next = await fetchXkc25Status();
			if (next) {
				xkc25Status = next;
				xkc25StatusStale = false;
				return;
			}
			// Ответа с данными нет: держим прежние значения, но помечаем их устаревшими.
			xkc25StatusStale = true;
		} catch {
			xkc25StatusStale = true;
		}
	}

	async function refreshHardwareFaults() {
		try {
			const next = await fetchHardwareFaults();
			// Сбой опроса не сбрасывает список: показываем последние известные данные.
			if (next) {
				hardwareFaults = next;
			}
		} catch {
			// Список сбоев — вспомогательный: ошибку сети здесь молча пропускаем.
		}
	}

	async function load() {
		isLoading = true;
		loadError = '';
		try {
			cfg = await fetchHardwareConfig();
			if (cfg && (!cfg.relayPcf8574Addresses || cfg.relayPcf8574Addresses.length === 0)) {
				cfg.relayPcf8574Addresses = [0x24];
			}
			if (cfg) {
				if (typeof cfg.rtcEnabled !== 'boolean') {
					cfg.rtcEnabled = false;
				}
				if (cfg.ds3231I2cAddress == null || Number.isNaN(Number(cfg.ds3231I2cAddress))) {
					cfg.ds3231I2cAddress = 104;
				}
				if (typeof cfg.lcd1602Enabled !== 'boolean') {
					cfg.lcd1602Enabled = false;
				}
				if (cfg.lcd1602I2cAddress == null || Number.isNaN(Number(cfg.lcd1602I2cAddress))) {
					cfg.lcd1602I2cAddress = 0x27;
				}
				syncXkc25State(cfg);
			}
			await refreshXkc25Status();
			await refreshHardwareFaults();
		} catch (err) {
			loadError = err instanceof Error ? err.message : 'Ошибка загрузки';
		} finally {
			isLoading = false;
		}
	}

	$effect(() => {
		load();
	});

	/** Живой уровень пина нужен только в открытой секции XKC-25: опрос ~1 Гц. */
	$effect(() => {
		// Во время шага калибровки опрос не нужен: он даёт лишнюю нагрузку и гонку за состояние.
		if (selectedSection !== 'xkc25' || isLoading || xkc25CalibrationBusy) return;
		const timer = setInterval(() => {
			void refreshXkc25Status();
		}, 1000);
		return () => clearInterval(timer);
	});

	/** Секция размонтируется при переходе к другому модулю: занятость калибровки снимаем. */
	$effect(() => {
		if (selectedSection !== 'xkc25' && xkc25CalibrationBusy) {
			xkc25CalibrationBusy = false;
		}
	});

	/**
	 * Сбои появляются и снимаются асинхронно (у дисплея — повторные попытки
	 * с нарастающей паузой), поэтому список обновляем и по таймеру.
	 */
	$effect(() => {
		if (isLoading) return;
		const timer = setInterval(() => {
			void refreshHardwareFaults();
		}, 5000);
		return () => clearInterval(timer);
	});

	onMount(() => {
		const mediaQuery = window.matchMedia(COMPACT_MQ);
		const syncLayout = () => {
			isNarrowLayout = mediaQuery.matches;
			if (!mediaQuery.matches) {
				mobilePanel = 'list';
			}
		};
		syncLayout();
		mediaQuery.addEventListener('change', syncLayout);
		return () => mediaQuery.removeEventListener('change', syncLayout);
	});

	async function save() {
		if (!cfg || disabled) return;
		saveError = '';
		const bmpAddr = parseI2cAddress(bmp581HexInput);
		const rtcAddr = parseI2cAddress(ds3231HexInput);
		const lcdAddr = parseI2cAddress(lcd1602HexInput);
		const relayAddrs = relayHexInputs.map((a) => parseI2cAddress(a));
		if (
			bmpAddr == null ||
			rtcAddr == null ||
			lcdAddr == null ||
			relayAddrs.some((a) => a == null)
		) {
			saveError = 'Проверьте I2C адреса: используйте 0xNN (или число 8..119).';
			return;
		}
		const parsedRelayAddrs = relayAddrs.filter((address): address is number => address != null);
		if (hasDuplicateAddresses(parsedRelayAddrs)) {
			saveError =
				'Адреса PCF8574 для реле не должны повторяться: каждый чип должен иметь уникальный I2C адрес.';
			return;
		}
		const xkc25InputKeys: string[] = [];
		for (const sensor of xkc25Sensors) {
			const source = sensor.pinSource === 1 ? 1 : 0;
			if (source === 1) {
				const address = Number(sensor.pcfAddress ?? XKC25_PCF_INPUT_DEFAULT_ADDR);
				const bit = Number(sensor.pcfBit ?? 0);
				if (!Number.isInteger(address) || address < 0x08 || address > 0x77) {
					saveError = 'Проверьте адрес входного расширителя PCF8574 у датчиков уровня: 0x08..0x77.';
					return;
				}
				if (!Number.isInteger(bit) || bit < 0 || bit > 7) {
					saveError = 'Проверьте бит входного расширителя PCF8574 у датчиков уровня: 0..7.';
					return;
				}
				if (parsedRelayAddrs.includes(address)) {
					saveError = `Адрес ${address} занят выходами реле: входной расширитель датчика уровня не может с ним совпадать.`;
					return;
				}
				xkc25InputKeys.push(`p:${address}:${bit}`);
			} else {
				const pin = Number(sensor.gpio);
				if (!Number.isInteger(pin) || pin < 0 || pin > 39) {
					saveError = 'Проверьте пины датчиков уровня: допустимы GPIO 0..39.';
					return;
				}
				xkc25InputKeys.push(`g:${pin}`);
			}
		}
		if (new Set(xkc25InputKeys).size !== xkc25InputKeys.length) {
			saveError =
				'У датчиков уровня не должны повторяться входы: у каждого датчика свой GPIO или бит расширителя.';
			return;
		}
		if (
			xkc25Sensors.some(
				(sensor) =>
					!Number.isInteger(sensor.zoneIndex) || sensor.zoneIndex < 0 || sensor.zoneIndex > 2
			)
		) {
			saveError = 'Проверьте привязку датчиков уровня к приёмным ёмкостям (1..3).';
			return;
		}
		cfg.bmp581I2cAddress = bmpAddr;
		cfg.ds3231I2cAddress = rtcAddr;
		cfg.lcd1602I2cAddress = lcdAddr;
		cfg.relayPcf8574Addresses = parsedRelayAddrs;
		isSaving = true;
		try {
			const next = await putHardwareConfig({
				pressureSensorEnabled: cfg.pressureSensorEnabled,
				bmp581I2cAddress: Number(cfg.bmp581I2cAddress),
				userRelayPcfEnabled: cfg.userRelayPcfEnabled,
				relayPcf8574Addresses: cfg.relayPcf8574Addresses.map((a) => Number(a)),
				rtcEnabled: cfg.rtcEnabled,
				ds3231I2cAddress: Number(cfg.ds3231I2cAddress),
				lcd1602Enabled: cfg.lcd1602Enabled,
				lcd1602I2cAddress: Number(cfg.lcd1602I2cAddress),
				// Калибровочные поля не отправляем: прошивка их по PUT игнорирует (см. 6.1.3).
				xkc25Sensors: xkc25Sensors.map((sensor) => ({
					enabled: sensor.enabled,
					pinSource: sensor.pinSource === 1 ? 1 : 0,
					gpio: Number(sensor.gpio),
					pcfAddress: Number(sensor.pcfAddress ?? XKC25_PCF_INPUT_DEFAULT_ADDR),
					pcfBit: Number(sensor.pcfBit ?? 0),
					activeLow: sensor.activeLow,
					zoneIndex: Number(sensor.zoneIndex),
					sharedAcrossTanks: sensor.sharedAcrossTanks === true
				})),
				xkc25TriggerAction,
				xkc25SharedTankIndex,
				xkc25StartGuardMode
			});
			// putHardwareConfig бросает при отказе контроллера: успешное сохранение
			// всегда возвращает конфиг, поэтому проверка на null больше не нужна.
			cfg = next;
			syncXkc25State(next);
			await refreshXkc25Status();
			await onSaved?.();
		} catch (err) {
			saveError = err instanceof Error ? err.message : 'Ошибка сохранения';
		} finally {
			isSaving = false;
		}
	}

	/**
	 * Перезагрузка контроллера: диалог сам отправляет команду и показывает шкалу,
	 * пока устройство не вернётся на связь. Данные перечитываем только после
	 * возврата — иначе запросы уходят в перезагружающийся контроллер.
	 */
	function openRestartModal() {
		modals.open(RebootProgressDialog, {
			title: 'Перезагрузка устройства',
			message: 'После изменения оборудования нужна перезагрузка контроллера. Перезагрузить сейчас?',
			onFinished: async () => {
				await load();
				await onSaved?.();
			}
		});
	}

	const relayLocked = $derived(cfg?.capabilities?.relayOptionsAvailable !== true);
	const showRebootBanner = $derived(cfg?.needsReboot === true || cfg?.pendingReboot === true);

	/**
	 * Структурный ключ подключения: пока он расходится с прошивкой, слоты датчиков
	 * в редакторе и в контроллере не совпадают, и калибровать нельзя.
	 */
	function xkc25WiringKey(list: Xkc25SensorConfig[]): string {
		return JSON.stringify(
			list.map((sensor) => [
				sensor.enabled,
				// Источник и бит входят в ключ: иначе переход GPIO → PCF и смена бита
				// не считались бы правкой подключения (dirty), и калибровка не блокировалась.
				sensor.pinSource === 1 ? 1 : 0,
				Number(sensor.gpio),
				Number(sensor.pcfAddress ?? XKC25_PCF_INPUT_DEFAULT_ADDR),
				Number(sensor.pcfBit ?? 0),
				Number(sensor.zoneIndex)
				// activeLow сюда не входит: это результат калибровки, а не правка
				// подключения. Иначе после калибровки форма выглядела бы изменённой
				// и следующий шаг мастера блокировался бы.
			])
		);
	}

	const xkc25Dirty = $derived(
		xkc25WiringKey(xkc25Sensors) !== xkc25WiringKey(cfg?.xkc25Sensors ?? [])
	);

	const xkc25EnabledSensors = $derived(xkc25Sensors.filter((sensor) => sensor.enabled));
	/** У GPIO нет подтверждения наличия датчика: подтверждением считаем пройденную калибровку. */
	const xkc25AllCalibrated = $derived(
		xkc25EnabledSensors.length > 0 &&
			xkc25EnabledSensors.every((sensor) => sensor.calibrated === true)
	);

	const healthyModules = $derived.by(() => {
		if (!cfg) return 0;
		let healthy = 0;
		if (cfg.pressureSensorEnabled && cfg.bmp581ProbeOk === true) healthy += 1;
		if (cfg.rtcEnabled && cfg.ds3231ProbeOk === true) healthy += 1;
		if (cfg.lcd1602Enabled && cfg.lcd1602ProbeOk === true) healthy += 1;
		if (cfg.userRelayPcfEnabled && cfg.relayHardwareOk === true) healthy += 1;
		if (xkc25AllCalibrated) healthy += 1;
		return healthy;
	});

	const activeHardwareFaults = $derived(hardwareFaults?.faults ?? []);
	const i2cBusDown = $derived(hardwareFaults?.i2cBusActive === false);
	/** Кто ответил на шине в момент последнего опроса — для локализации сбоя. */
	const i2cScanLabel = $derived(
		(hardwareFaults?.i2cScan ?? []).map((address) => formatHexAddress(address)).join(', ')
	);

	const FAULT_ROLE_LABELS: Record<string, string> = {
		i2c_bus: 'Шина I²C',
		lcd1602: 'Дисплей LCD1602',
		ds3231: 'Часы DS3231',
		bmp581: 'Датчик давления BMP581'
	};

	/** Роли расширителей реле нумерованы: `pcf8574_port0` … `pcf8574_port7`. */
	function faultRoleLabel(role: string): string {
		const known = FAULT_ROLE_LABELS[role];
		if (known) return known;
		const portMatch = /^pcf8574_port(\d+)$/.exec(role);
		if (portMatch) {
			return `Расширитель PCF8574 №${Number(portMatch[1]) + 1}`;
		}
		return role;
	}

	/**
	 * Подпись под полем адреса: показывает, во что разобрано введённое значение.
	 * Нужна из-за неоднозначности записи без префикса: «27» — это десятичное 27
	 * (0x1B), а не 0x27 (39).
	 */
	function addressEcho(raw: string): string {
		const parsed = parseI2cAddress(raw);
		if (parsed == null) {
			return 'Не разобран: укажите 0xNN или число 8..119';
		}
		return `Распознан адрес ${formatHexAddress(parsed)} (десятичное ${parsed})`;
	}

	function addRelayChip() {
		if (!cfg || cfg.relayPcf8574Addresses.length >= MAX_RELAY_CHIPS) return;
		const nextAddress = chooseNextRelayAddress();
		cfg.relayPcf8574Addresses = [...cfg.relayPcf8574Addresses, nextAddress];
		relayHexInputs = [...relayHexInputs, formatHexAddress(nextAddress)];
	}

	function removeRelayChip(idx: number) {
		if (!cfg || cfg.relayPcf8574Addresses.length <= 1) return;
		cfg.relayPcf8574Addresses = cfg.relayPcf8574Addresses.filter((_, i) => i !== idx);
		relayHexInputs = relayHexInputs.filter((_, i) => i !== idx);
	}

	function commitBmpAddress() {
		if (!cfg) return;
		const parsed = parseI2cAddress(bmp581HexInput);
		if (parsed == null) {
			saveError = 'Неверный адрес BMP581. Пример: 0x47';
			return;
		}
		cfg.bmp581I2cAddress = parsed;
		bmp581HexInput = formatHexAddress(parsed);
		saveError = '';
	}

	function commitDsAddress() {
		if (!cfg) return;
		const parsed = parseI2cAddress(ds3231HexInput);
		if (parsed == null) {
			saveError = 'Неверный адрес DS3231. Пример: 0x68';
			return;
		}
		cfg.ds3231I2cAddress = parsed;
		ds3231HexInput = formatHexAddress(parsed);
		saveError = '';
	}

	function commitLcdAddress() {
		if (!cfg) return;
		const parsed = parseI2cAddress(lcd1602HexInput);
		if (parsed == null) {
			saveError = 'Неверный адрес LCD1602. Пример: 0x27';
			return;
		}
		cfg.lcd1602I2cAddress = parsed;
		lcd1602HexInput = formatHexAddress(parsed);
		saveError = '';
	}

	function updateRelayHexInput(idx: number, value: string) {
		const next = [...relayHexInputs];
		next[idx] = value;
		relayHexInputs = next;
	}

	function commitRelayAddress(idx: number) {
		if (!cfg) return;
		const parsed = parseI2cAddress(relayHexInputs[idx] ?? '');
		if (parsed == null) {
			saveError = `Неверный адрес PCF8574 для чипа ${idx + 1}. Пример: 0x24`;
			return;
		}
		cfg.relayPcf8574Addresses[idx] = parsed;
		updateRelayHexInput(idx, formatHexAddress(parsed));
		saveError = '';
	}

	function sectionTitle(id: HardwareSectionId): string {
		if (id === 'thermal') return 'Датчики температуры';
		if (id === 'bmp581') return 'Датчик давления (BMP581)';
		if (id === 'ds3231') return 'Часы реального времени (DS3231)';
		if (id === 'lcd1602') return 'LCD1602 (I2C дисплей)';
		if (id === 'xkc25') return 'Датчики уровня (XKC-25)';
		return 'Реле / PCF8574';
	}

	function sectionStatus(id: HardwareSectionId): string {
		if (!cfg) return 'Нет данных';
		if (id === 'thermal') return thermalEnabled ? 'Включен' : 'Выключен';
		if (id === 'bmp581') return cfg.pressureSensorEnabled ? 'Включен' : 'Выключен';
		if (id === 'ds3231') return cfg.rtcEnabled ? 'Включен' : 'Выключен';
		if (id === 'lcd1602') return cfg.lcd1602Enabled ? 'Включен' : 'Выключен';
		if (id === 'xkc25') {
			if (xkc25EnabledSensors.length === 0) return 'Выключен';
			return xkc25AllCalibrated ? 'Включен' : 'Не откалиброван';
		}
		if (relayLocked) return 'Зарезервирован';
		return cfg.userRelayPcfEnabled ? 'Включен' : 'Выключен';
	}

	function sectionStatusBadgeClass(id: HardwareSectionId): string {
		if (!cfg) return 'badge-ghost';
		if (id === 'thermal') return thermalEnabled ? 'badge-success' : 'badge-ghost';
		if (id === 'bmp581') {
			if (!cfg.pressureSensorEnabled) return 'badge-ghost';
			if (cfg.bmp581ProbeOk === true) return 'badge-success';
			if (cfg.bmp581ProbeOk === false) return 'badge-error';
			return 'badge-warning';
		}
		if (id === 'ds3231') {
			if (!cfg.rtcEnabled) return 'badge-ghost';
			if (cfg.ds3231ProbeOk === true) return 'badge-success';
			if (cfg.ds3231ProbeOk === false) return 'badge-error';
			return 'badge-warning';
		}
		if (id === 'lcd1602') {
			if (!cfg.lcd1602Enabled) return 'badge-ghost';
			if (cfg.lcd1602ProbeOk === true) return 'badge-success';
			if (cfg.lcd1602ProbeOk === false) return 'badge-error';
			return 'badge-warning';
		}
		if (id === 'xkc25') {
			if (xkc25EnabledSensors.length === 0) return 'badge-ghost';
			// У GPIO нет пробинга: подтверждением считаем пройденную калибровку.
			return xkc25AllCalibrated ? 'badge-success' : 'badge-warning';
		}
		if (relayLocked) return 'badge-ghost';
		if (!cfg.userRelayPcfEnabled) return 'badge-ghost';
		if (cfg.relayHardwareOk === true) return 'badge-success';
		if (cfg.relayHardwareOk === false) return 'badge-error';
		return 'badge-warning';
	}

	function sectionSummary(id: HardwareSectionId): string {
		if (!cfg) return 'Конфигурация недоступна';
		if (id === 'thermal') return 'Привязка к зонам и пороги тревог';
		if (id === 'bmp581') {
			return `I2C ${formatHexAddress(cfg.bmp581I2cAddress)} (${cfg.bmp581I2cAddress})`;
		}
		if (id === 'ds3231') {
			return `I2C ${formatHexAddress(cfg.ds3231I2cAddress)} (${cfg.ds3231I2cAddress})`;
		}
		if (id === 'lcd1602') {
			const address = cfg.lcd1602I2cAddress ?? 0x27;
			return `I2C ${formatHexAddress(address)} (${address})`;
		}
		if (id === 'xkc25') {
			if (xkc25Sensors.length === 0) return 'Датчики не добавлены';
			return `${xkc25Sensors.length} из 3 · включено ${xkc25EnabledSensors.length}`;
		}
		const chips = cfg.relayPcf8574Addresses.length;
		return `${chips} чип(ов)`;
	}

	function openSection(id: HardwareSectionId) {
		selectedSection = id;
		if (isNarrowLayout) {
			mobilePanel = 'editor';
		}
	}

	function showSectionList() {
		mobilePanel = 'list';
	}

	function previousSection() {
		const idx = sectionOrder.indexOf(selectedSection);
		if (idx > 0) {
			openSection(sectionOrder[idx - 1]);
		}
	}

	function nextSection() {
		const idx = sectionOrder.indexOf(selectedSection);
		if (idx < sectionOrder.length - 1) {
			openSection(sectionOrder[idx + 1]);
		}
	}

	function isFirstSection(): boolean {
		return sectionOrder.indexOf(selectedSection) === 0;
	}

	function isLastSection(): boolean {
		return sectionOrder.indexOf(selectedSection) === sectionOrder.length - 1;
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
	{#if isLoading}
		<div class="flex items-center gap-2 py-3">
			<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
			<p class="text-base-content/60 text-sm">Загрузка конфигурации оборудования…</p>
		</div>
	{:else if loadError}
		<div class="flex flex-col items-start gap-2">
			<p class="text-error text-sm">{loadError}</p>
			<button type="button" class="btn btn-outline btn-sm" onclick={() => load()}>Повторить</button>
		</div>
	{:else if cfg}
		<header class="flex flex-wrap items-center justify-between gap-3">
			<p class="text-base-content/60 min-w-0 text-sm">
				Активные и подтверждённые модули:
				<span class="text-base-content font-medium">{healthyModules} из 5</span>
			</p>
			<button
				type="button"
				class="btn btn-primary btn-sm"
				disabled={disabled || isSaving}
				onclick={() => save()}
			>
				{#if isSaving}
					<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
				{/if}
				Сохранить
			</button>
		</header>

		{#if saveError}
			<div class="alert alert-error py-2">
				<span class="text-sm">{saveError}</span>
			</div>
		{/if}

		{#if i2cBusDown || activeHardwareFaults.length > 0}
			<div class="alert alert-error py-2" role="alert">
				<div class="flex flex-col gap-1 text-sm">
					{#if i2cBusDown}
						<span class="font-semibold">
							Шина I²C недоступна: устройства на ней не опрашиваются.
						</span>
					{/if}
					{#if activeHardwareFaults.length > 0}
						<span class="font-semibold">Аппаратные сбои: {activeHardwareFaults.length}</span>
						<ul class="list-disc pl-4">
							{#each activeHardwareFaults as fault (fault.role + ':' + fault.address)}
								<li class="flex flex-wrap items-baseline gap-x-1.5">
									<span class="font-semibold">{faultRoleLabel(fault.role)}</span>
									{#if fault.address > 0}
										<span class="tabular-nums opacity-85">{formatHexAddress(fault.address)}</span>
									{/if}
									<span class="opacity-90">{fault.codeLabel}</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if hardwareFaults && !i2cBusDown}
						<span class="text-xs tabular-nums opacity-85">
							Отвечают на шине: {i2cScanLabel || 'никто'}
						</span>
					{/if}
				</div>
			</div>
		{/if}

		<div class="grid min-w-0 items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
			{#if !isNarrowLayout || mobilePanel === 'list'}
				<!--
						Разделы — вертикальный список, как на широком экране. Горизонтальная
						лента с `overflow-x-auto` обрезала длинные названия («Датчик давления
						(BMP581)», «Часы реального времени») и заставляла прокручивать
						навигацию вбок — это читалось как случайная полоса прокрутки.
					-->
				<ul class="m-0 flex list-none flex-col gap-3 p-0" aria-label="Разделы оборудования">
					{#each hardwareGroups as group (group.id)}
						<li class="min-w-0">
							<p
								class="text-base-content/50 px-3 pb-1 text-xs font-semibold tracking-wide uppercase"
							>
								{group.title}
							</p>
							<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
								{#each group.sections as sectionId (sectionId)}
									<li class="min-w-0">
										<button
											type="button"
											class="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-normal transition {selectedSection ===
											sectionId
												? 'bg-base-content/10 font-medium'
												: 'hover:bg-base-content/5'}"
											aria-current={selectedSection === sectionId ? 'true' : undefined}
											onclick={() => openSection(sectionId)}
										>
											<span class="flex min-w-0 flex-col gap-0.5">
												<span class="leading-snug">{sectionTitle(sectionId)}</span>
												<span class="text-base-content/60 truncate text-xs">
													{sectionSummary(sectionId)}
												</span>
											</span>
											<span
												class="badge badge-sm {sectionStatusBadgeClass(
													sectionId
												)} ml-auto shrink-0 self-start"
											>
												{sectionStatus(sectionId)}
											</span>
										</button>
									</li>
								{/each}
							</ul>
						</li>
					{/each}
				</ul>
			{/if}

			{#if !isNarrowLayout || mobilePanel === 'editor'}
				<div class="border-base-content/10 min-w-0 lg:min-h-[26rem] lg:border-l lg:pl-5">
					<!--
						Единая шапка выбранного раздела на всех ширинах, как в «Профилях»
						и «Общих настройках SSVC»: название, статус и сводка. Навигационные
						кнопки нужны только в узком режиме, где список и редактор делят экран.
					-->
					<header
						class="border-base-content/10 mb-4 flex flex-wrap items-start justify-between gap-2 border-b pb-3"
					>
						<div class="min-w-0">
							<div class="flex flex-wrap items-center gap-2">
								<h3 class="text-lg font-semibold">{sectionTitle(selectedSection)}</h3>
								<span class="badge badge-sm {sectionStatusBadgeClass(selectedSection)}">
									{sectionStatus(selectedSection)}
								</span>
							</div>
							<p class="text-base-content/60 mt-0.5 text-sm">
								{sectionSummary(selectedSection)}
							</p>
						</div>
						{#if isNarrowLayout}
							<div class="flex flex-wrap items-center gap-1">
								<button type="button" class="btn btn-sm btn-outline" onclick={showSectionList}>
									К списку
								</button>
								<button
									type="button"
									class="btn btn-sm btn-outline"
									onclick={previousSection}
									disabled={isFirstSection()}
								>
									Назад
								</button>
								<button
									type="button"
									class="btn btn-sm btn-outline"
									onclick={nextSection}
									disabled={isLastSection()}
								>
									Далее
								</button>
							</div>
						{/if}
					</header>

					{#if selectedSection === 'thermal'}
						<div class="flex min-w-0 flex-col gap-5">
							{#if !thermalEnabled}
								<div class="alert alert-info py-2" role="status">
									<span class="text-sm">
										Подсистема датчиков температуры выключена: датчики не опрашиваются.
										Пороги и привязку к зонам можно настроить заранее — они применятся после
										включения подсистемы.
									</span>
								</div>
							{/if}
							<SensorsSettings sensorType="temperature" />
						</div>
					{:else if selectedSection === 'bmp581'}
						<div class="flex min-w-0 flex-col gap-5">
							<section class="flex min-w-0 flex-col">
								<SectionHeading level={3}>Параметры устройства</SectionHeading>
								<SettingRow
									label="Включить модуль давления на шине I²C"
									labelFor="bmp581-enabled"
								>
									<input
										id="bmp581-enabled"
										type="checkbox"
										class="toggle toggle-primary toggle-sm"
										bind:checked={cfg.pressureSensorEnabled}
										{disabled}
									/>
								</SettingRow>
								<SettingRow
									label="Адрес I²C BMP581 (7-bit, HEX)"
									labelFor="bmp581-address"
									hint="Например: 0x46, 0x47 (допустимо также 70, 71)"
								>
									<div class="flex flex-col items-end gap-1">
										<input
											id="bmp581-address"
											type="text"
											inputmode="text"
											placeholder="0x47"
											class="input input-bordered input-sm w-28 max-w-full text-right"
											bind:value={bmp581HexInput}
											onblur={commitBmpAddress}
											{disabled}
										/>
										<span class="text-base-content/60 text-xs tabular-nums">
											{addressEcho(bmp581HexInput)}
										</span>
									</div>
								</SettingRow>
							</section>

							<SensorsSettings sensorType="pressure" />

							{#if showRebootBanner}
								<div class="alert alert-warning py-2" role="status">
									<span class="text-sm">Изменения применятся после перезагрузки.</span>
									<button type="button" class="btn btn-xs btn-neutral" onclick={openRestartModal}>
										Перезагрузить
									</button>
								</div>
							{/if}
						</div>
					{:else if selectedSection === 'ds3231'}
						<div class="flex min-w-0 flex-col gap-5">
							<section class="flex min-w-0 flex-col">
								<SectionHeading level={3}>Параметры устройства</SectionHeading>
								<SettingRow
									label="Включить DS3231 на шине I²C"
									labelFor="ds3231-enabled"
								>
									<input
										id="ds3231-enabled"
										type="checkbox"
										class="toggle toggle-primary toggle-sm"
										bind:checked={cfg.rtcEnabled}
										{disabled}
									/>
								</SettingRow>
								<SettingRow
									label="Адрес I²C DS3231 (7-bit, HEX)"
									labelFor="ds3231-address"
									hint="По умолчанию: 0x68 (104)"
								>
									<div class="flex flex-col items-end gap-1">
										<input
											id="ds3231-address"
											type="text"
											inputmode="text"
											placeholder="0x68"
											class="input input-bordered input-sm w-28 max-w-full text-right"
											bind:value={ds3231HexInput}
											onblur={commitDsAddress}
											{disabled}
										/>
										<span class="text-base-content/60 text-xs tabular-nums">
											{addressEcho(ds3231HexInput)}
										</span>
									</div>
								</SettingRow>
							</section>
							{#if showRebootBanner}
								<div class="alert alert-warning py-2" role="status">
									<span class="text-sm">Изменения применятся после перезагрузки.</span>
									<button type="button" class="btn btn-xs btn-neutral" onclick={openRestartModal}>
										Перезагрузить
									</button>
								</div>
							{/if}
						</div>
					{:else if selectedSection === 'lcd1602'}
						<div class="flex min-w-0 flex-col gap-5">
							<section class="flex min-w-0 flex-col">
								<SectionHeading level={3}>Параметры устройства</SectionHeading>
								<SettingRow label="Включить LCD1602 на шине I²C" labelFor="lcd1602-enabled">
									<input
										id="lcd1602-enabled"
										type="checkbox"
										class="toggle toggle-primary toggle-sm"
										bind:checked={cfg.lcd1602Enabled}
										{disabled}
									/>
								</SettingRow>
								<SettingRow
									label="Адрес I²C LCD1602 (7-bit, HEX)"
									labelFor="lcd1602-address"
									hint="По умолчанию: 0x27 (39)"
								>
									<div class="flex flex-col items-end gap-1">
										<div class="flex items-center gap-2">
											{#if cfg.lcd1602ProbeOk === true}
												<span
													class="text-success inline-flex items-center gap-1 text-xs font-semibold"
												>
													<CircleCheck class="size-4" />
													OK
												</span>
											{:else if cfg.lcd1602ProbeOk === false}
												<span class="text-error inline-flex items-center gap-1 text-xs font-semibold">
													<CircleX class="size-4" />
													Нет ответа
												</span>
											{:else}
												<span class="text-base-content/50 text-xs font-semibold">Нет данных</span>
											{/if}
											<input
												id="lcd1602-address"
												type="text"
												inputmode="text"
												placeholder="0x27"
												class="input input-bordered input-sm w-28 max-w-full text-right"
												bind:value={lcd1602HexInput}
												onblur={commitLcdAddress}
												{disabled}
											/>
										</div>
										<span class="text-base-content/60 text-xs tabular-nums">
											{addressEcho(lcd1602HexInput)}
										</span>
									</div>
								</SettingRow>
							</section>
							{#if showRebootBanner}
								<div class="alert alert-warning py-2" role="status">
									<span class="text-sm">Изменения применятся после перезагрузки.</span>
									<button type="button" class="btn btn-xs btn-neutral" onclick={openRestartModal}>
										Перезагрузить
									</button>
								</div>
							{/if}
						</div>
					{:else if selectedSection === 'xkc25'}
						<div class="flex min-w-0 flex-col gap-5">
							<Xkc25Section
								bind:sensors={xkc25Sensors}
								bind:triggerAction={xkc25TriggerAction}
								bind:sharedTankIndex={xkc25SharedTankIndex}
								bind:startGuardMode={xkc25StartGuardMode}
								bind:busy={xkc25CalibrationBusy}
								status={xkc25Status}
								relayAddresses={cfg?.relayPcf8574Addresses ?? []}
								stale={xkc25StatusStale}
								dirty={xkc25Dirty}
								onStatusRefresh={refreshXkc25Status}
								{disabled}
							/>

							{#if showRebootBanner}
								<div class="alert alert-warning py-2" role="status">
									<span class="text-sm">Изменения применятся после перезагрузки.</span>
									<button type="button" class="btn btn-xs btn-neutral" onclick={openRestartModal}>
										Перезагрузить
									</button>
								</div>
							{/if}
						</div>
					{:else}
						<div class="flex min-w-0 flex-col gap-5">
							<section class="flex min-w-0 flex-col">
								<SectionHeading level={3}>Параметры реле</SectionHeading>
								{#if relayLocked}
									<div class="alert alert-info my-2 py-2">
										<span class="text-sm">
											В этой сборке прошивки расширитель реле по I²C не используется — поля
											зарезервированы.
										</span>
									</div>
								{/if}
								<SettingRow
									label="Реле на PCF8574"
									labelFor="relay-enabled"
									hint="Порядок адресов задаёт порядок чипов; первый используется линиями системной тревоги"
								>
									<input
										id="relay-enabled"
										type="checkbox"
										class="toggle toggle-primary toggle-sm"
										bind:checked={cfg.userRelayPcfEnabled}
										disabled={disabled || relayLocked}
									/>
								</SettingRow>
							</section>

							<section class="border-base-content/10 flex min-w-0 flex-col gap-3 border-t pt-4">
								<SectionHeading level={3}>Чипы расширителей</SectionHeading>
								<ul
									class="m-0 grid list-none items-start gap-3 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr))]"
								>
									{#each cfg.relayPcf8574Addresses as _, chipIdx (chipIdx)}
										<li class="border-base-content/10 flex min-w-0 flex-col gap-2 rounded-xl border p-3">
											<div class="flex items-start justify-between gap-2">
												<div class="flex min-w-0 flex-wrap items-center gap-1.5">
													<span class="text-sm font-semibold">Чип {chipIdx + 1}</span>
													{#if cfg.relayPcf8574ProbeOk != null && cfg.relayPcf8574ProbeOk[chipIdx] !== undefined}
														<span
															class="badge badge-sm {cfg.relayPcf8574ProbeOk[chipIdx]
																? 'badge-success'
																: 'badge-error'}"
														>
															{#if cfg.relayPcf8574ProbeOk[chipIdx]}
																<CircleCheck class="size-3.5" aria-hidden="true" />
																OK
															{:else}
																<CircleX class="size-3.5" aria-hidden="true" />
																Нет ответа
															{/if}
														</span>
													{:else}
														<span class="badge badge-ghost badge-sm">Нет данных</span>
													{/if}
												</div>
												<button
													type="button"
													class="btn btn-outline btn-error btn-sm"
													disabled={disabled ||
														relayLocked ||
														cfg.relayPcf8574Addresses.length <= 1}
													onclick={() => removeRelayChip(chipIdx)}
												>
													Удалить
												</button>
											</div>
											<SettingRow
												label="Адрес PCF8574 (7-bit, HEX)"
												labelFor={`relay-address-${chipIdx}`}
												hint={addressEcho(relayHexInputs[chipIdx] ?? '')}
											>
												<input
													id={`relay-address-${chipIdx}`}
													type="text"
													inputmode="text"
													placeholder="0x24"
													class="input input-bordered input-sm w-28 max-w-full text-right"
													value={relayHexInputs[chipIdx] ?? ''}
													oninput={(e) =>
														updateRelayHexInput(
															chipIdx,
															(e.currentTarget as HTMLInputElement).value
														)}
													onblur={() => commitRelayAddress(chipIdx)}
													disabled={disabled || relayLocked}
												/>
											</SettingRow>
										</li>
									{/each}
								</ul>
								<button
									type="button"
									class="btn btn-outline btn-sm self-start"
									disabled={disabled ||
										relayLocked ||
										cfg.relayPcf8574Addresses.length >= MAX_RELAY_CHIPS}
									onclick={() => addRelayChip()}
								>
									Добавить чип
								</button>
							</section>

							{#if cfg.relayHardwareOk === false || showRebootBanner}
								<section class="border-base-content/10 flex min-w-0 flex-col gap-3 border-t pt-4">
									{#if cfg.relayHardwareOk === false}
										<div class="alert alert-warning py-2">
											<span class="text-sm">
												Не все реле-модули отвечают на I²C. После сохранения проверьте проводку и
												перезагрузку.
											</span>
										</div>
									{/if}
									{#if showRebootBanner}
										<div class="alert alert-warning py-2" role="status">
											<span class="text-sm">Изменения применятся после перезагрузки.</span>
											<button
												type="button"
												class="btn btn-xs btn-neutral"
												onclick={openRestartModal}
											>
												Перезагрузить
											</button>
										</div>
									{/if}
								</section>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</div>
