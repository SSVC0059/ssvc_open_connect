<svelte:options runes />

<script lang="ts">
	import { fetchXkc25VerifyStatus, postXkc25Calibrate } from '$lib/api/ssvcApi';
	import type {
		Xkc25CalibrationStep,
		Xkc25SensorConfig,
		Xkc25SensorStatus,
		Xkc25StartGuardMode,
		Xkc25StatusResponse,
		Xkc25TriggerAction,
		Xkc25VerifyStatusResponse
	} from '$lib/types/ssvc';
	import { modals } from 'svelte-modals';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import AlertTriangle from '~icons/tabler/alert-triangle';
	import CircleCheck from '~icons/tabler/circle-check';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';

	let {
		disabled = false,
		sensors = $bindable<Xkc25SensorConfig[]>([]),
		triggerAction = $bindable<Xkc25TriggerAction>(1),
		sharedTankIndex = $bindable(0),
		startGuardMode = $bindable<Xkc25StartGuardMode>(1),
		status = null,
		/** Адреса PCF8574, занятые выходами реле: входной расширитель не должен с ними совпадать. */
		relayAddresses = [],
		/** В редакторе есть несохранённые правки подключения: слоты прошивки ещё не совпадают с UI. */
		dirty = false,
		/** Идёт шаг калибровки: родитель на это время приостанавливает опрос статуса. */
		busy = $bindable(false),
		/** Последний опрос статуса не удался: живые значения на экране устарели. */
		stale = false,
		onStatusRefresh
	}: {
		disabled?: boolean;
		sensors: Xkc25SensorConfig[];
		triggerAction: Xkc25TriggerAction;
		sharedTankIndex: number;
		startGuardMode: Xkc25StartGuardMode;
		status?: Xkc25StatusResponse | null;
		relayAddresses?: number[];
		dirty?: boolean;
		busy: boolean;
		stale?: boolean;
		onStatusRefresh?: () => void | Promise<void>;
	} = $props();

	const MAX_SENSORS = 3;
	/** Дефолтные пины платы: SSVC_XKC25_GPIO_1/2/3 в platformio.ini. */
	const DEFAULT_GPIOS = [4, 5, 6];
	const GPIO_PINS = Array.from({ length: 40 }, (_, pin) => pin);
	const ZONE_LABELS = ['Приёмная ёмкость 1', 'Приёмная ёмкость 2', 'Приёмная ёмкость 3'];

	/** Источник сигнала датчика: нативный GPIO или бит входного расширителя PCF8574. */
	const PIN_SOURCE_GPIO = 0;
	const PIN_SOURCE_PCF = 1;
	/** Типовые адреса PCF8574; 0x22 — входной расширитель сухих контактов на KC868-A6. */
	const PCF_INPUT_DEFAULT_ADDR = 0x22;
	const PCF_INPUT_ADDRESSES = [0x22, 0x20, 0x21, 0x23, 0x24, 0x25, 0x26, 0x27];
	const PCF_BITS = Array.from({ length: 8 }, (_, bit) => bit);

	function hexAddr(address: number): string {
		return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`;
	}

	/**
	 * Пины, занятые другими подсистемами платы (I²C, UART, 1-Wire, линии тревоги).
	 * Прошивка допускает любой пин 0..39, поэтому конфликт не блокируется, а помечается:
	 * схема подключения зависит от платы.
	 */
	const RESERVED_GPIOS: Record<number, string> = {
		8: 'линия тревоги',
		11: 'I²C SCL',
		12: 'I²C SDA',
		13: 'линия тревоги',
		15: '1-Wire',
		16: '1-Wire',
		17: 'UART TX',
		18: 'UART RX'
	};

	type WizardStep = 'without' | 'with' | 'verify';

	let wizardIndex = $state<number | null>(null);
	let wizardStep = $state<WizardStep>('without');
	let wizardTone = $state<'ok' | 'warn' | 'error' | ''>('');
	let wizardMessage = $state('');
	let wizardChecklist = $state<string[]>([]);

	const guardHint = $derived.by(() => {
		if (startGuardMode === 0) return 'Проверок нет: старт выполняется всегда.';
		if (startGuardMode === 1) return 'Старт разрешён, причина возвращается как предупреждение.';
		return 'Старт отклоняется, пока включён хотя бы один некалиброванный датчик. Если датчик неисправен — выключите его или выберите «предупреждать»/«не проверять».';
	});

	/** Пауза и остановка — взаимоисключающие режимы, поэтому это выбор, а не два переключателя. */
	const actionHint = $derived.by(() => {
		if (triggerAction === 0) return 'Датчик только сообщает о заполнении: отбор продолжается.';
		if (triggerAction === 1)
			return 'Отбор встаёт на паузу; когда сигнал снят, отбор возобновляется.';
		return 'Ректификация прерывается: процесс нужно запускать заново.';
	});

	/** Есть ли датчик, который физически переставляется между ёмкостями. */
	const hasSharedSensor = $derived(sensors.some((sensor) => sensor.sharedAcrossTanks === true));

	function reservedNote(pin: number): string | undefined {
		return RESERVED_GPIOS[pin];
	}

	/** Источник сигнала датчика (0 — GPIO, 1 — PCF8574). */
	function pinSourceOf(sensor: Xkc25SensorConfig): number {
		return sensor.pinSource === PIN_SOURCE_PCF ? PIN_SOURCE_PCF : PIN_SOURCE_GPIO;
	}

	function pcfAddressOf(sensor: Xkc25SensorConfig): number {
		return sensor.pcfAddress ?? PCF_INPUT_DEFAULT_ADDR;
	}

	function pcfBitOf(sensor: Xkc25SensorConfig): number {
		return sensor.pcfBit ?? 0;
	}

	/** Человекочитаемая подпись источника: «GPIO 4» / «PCF8574 0x22 · P3». */
	function sensorPinLabel(sensor: Xkc25SensorConfig): string {
		if (pinSourceOf(sensor) === PIN_SOURCE_PCF) {
			return `PCF8574 ${hexAddr(pcfAddressOf(sensor))} · P${pcfBitOf(sensor)}`;
		}
		return `GPIO ${sensor.gpio}`;
	}

	/** Ключ занятого входа с учётом источника: GPIO и бит расширителя не «схлопываются». */
	function pinKey(sensor: Xkc25SensorConfig): string {
		if (pinSourceOf(sensor) === PIN_SOURCE_PCF) {
			return `p:${pcfAddressOf(sensor)}:${pcfBitOf(sensor)}`;
		}
		return `g:${Number(sensor.gpio)}`;
	}

	/** Номер другого датчика на том же входе: конфликт виден ещё до сохранения. */
	function duplicateGpioOwner(index: number): number | null {
		const sensor = sensors[index];
		if (!sensor) return null;
		const key = pinKey(sensor);
		const duplicate = sensors.findIndex((candidate, i) => i !== index && pinKey(candidate) === key);
		return duplicate === -1 ? null : duplicate + 1;
	}

	/**
	 * Живое состояние сопоставляется по источнику и входу, а не по порядку: после
	 * добавления или удаления датчика нумерация в редакторе и в прошивке расходится.
	 */
	function statusFor(sensor: Xkc25SensorConfig): Xkc25SensorStatus | undefined {
		const source = pinSourceOf(sensor);
		return status?.sensors?.find((candidate) => {
			if ((candidate.pinSource ?? PIN_SOURCE_GPIO) !== source) return false;
			if (source === PIN_SOURCE_PCF) {
				return (
					candidate.pcfAddress === pcfAddressOf(sensor) && candidate.pcfBit === pcfBitOf(sensor)
				);
			}
			return candidate.gpio === sensor.gpio;
		});
	}

	/** Адрес расширителя занят выходами реле: вход и выход на одном чипе конфликтуют. */
	function pcfAddressIsRelay(sensor: Xkc25SensorConfig): boolean {
		return relayAddresses.some((addr) => Number(addr) === pcfAddressOf(sensor));
	}

	function rawLevelText(rawLevel: number): string {
		if (rawLevel === 1) return 'высокий (1)';
		if (rawLevel === 0) return 'низкий (0)';
		return 'нет данных';
	}

	/**
	 * «Жидкость напротив датчика» по текущему уровню пина и полярности.
	 * Поле `filled` прошивка считает в цикле опроса датчиков (раз в 10 с), а `rawLevel`
	 * читается в момент запроса — из-за этого вердикт отставал от подписи «Сигнал на пине»
	 * и менялся только со следующим циклом опроса.
	 */
	function liveFilled(sensor: Xkc25SensorStatus): boolean {
		if (sensor.rawLevel < 0) return sensor.filled;
		return sensor.activeLow ? sensor.rawLevel === 0 : sensor.rawLevel === 1;
	}

	function nextFreeGpio(): number {
		const used = new Set(sensors.map((sensor) => sensor.gpio));
		const preferred = DEFAULT_GPIOS.find((pin) => !used.has(pin));
		if (preferred != null) return preferred;
		const free = GPIO_PINS.find((pin) => !used.has(pin));
		return free ?? DEFAULT_GPIOS[0];
	}

	function nextFreeZone(): number {
		const used = new Set(sensors.map((sensor) => sensor.zoneIndex));
		for (let zone = 0; zone < ZONE_LABELS.length; zone += 1) {
			if (!used.has(zone)) return zone;
		}
		return 0;
	}

	function addSensor() {
		if (sensors.length >= MAX_SENSORS) return;
		sensors = [
			...sensors,
			{
				enabled: true,
				pinSource: PIN_SOURCE_GPIO,
				gpio: nextFreeGpio(),
				pcfAddress: PCF_INPUT_DEFAULT_ADDR,
				pcfBit: 0,
				activeLow: true,
				zoneIndex: nextFreeZone(),
				calibrated: false
			}
		];
	}

	function removeSensor(index: number) {
		sensors = sensors.filter((_, i) => i !== index);
		// Нумерация карточек сдвинулась: открытый мастер больше не относится к тому же датчику.
		closeWizard();
	}

	function confirmRemoveSensor(index: number) {
		const sensor = sensors[index];
		const details = sensor
			? ` — ${sensorPinLabel(sensor)}, ${ZONE_LABELS[sensor.zoneIndex] ?? 'зона не выбрана'}`
			: '';
		modals.open(ConfirmDialog, {
			title: `Удаление датчика ${index + 1}`,
			message: `Удалить датчик ${index + 1}${details}? Калибровка этого датчика будет потеряна.`,
			labels: {
				cancel: { label: 'Отмена', icon: Cancel },
				confirm: { label: 'Удалить', icon: Check }
			},
			onConfirm: () => {
				modals.close();
				removeSensor(index);
			}
		});
	}

	/**
	 * Изменение пина, зоны, полярности или включения делает прежнюю калибровку
	 * недостоверной (см. план 6.0.2), поэтому здесь она сбрасывается сразу —
	 * так же её снимет прошивка при сохранении.
	 */
	function updateSensor(index: number, patch: Partial<Xkc25SensorConfig>) {
		const current = sensors[index];
		if (!current) return;
		const currentSource = pinSourceOf(current);
		const currentPcfAddr = pcfAddressOf(current);
		const currentPcfBit = pcfBitOf(current);
		const wiringChanged =
			(patch.enabled !== undefined && patch.enabled !== current.enabled) ||
			(patch.pinSource !== undefined && patch.pinSource !== currentSource) ||
			(patch.gpio !== undefined && patch.gpio !== current.gpio) ||
			(patch.pcfAddress !== undefined && patch.pcfAddress !== currentPcfAddr) ||
			(patch.pcfBit !== undefined && patch.pcfBit !== currentPcfBit) ||
			(patch.activeLow !== undefined && patch.activeLow !== current.activeLow) ||
			(patch.zoneIndex !== undefined && patch.zoneIndex !== current.zoneIndex);
		const next: Xkc25SensorConfig = { ...current, ...patch };
		if (wiringChanged) {
			next.calibrated = false;
			next.calibratedAt = 0;
		}
		sensors = sensors.map((sensor, i) => (i === index ? next : sensor));
	}

	function onPinSourceChange(index: number, rawValue: string) {
		const source = Number(rawValue);
		if (source !== PIN_SOURCE_GPIO && source !== PIN_SOURCE_PCF) return;
		const sensor = sensors[index];
		if (!sensor) return;
		// При переключении на PCF подставляем адрес/бит по умолчанию, если их ещё нет.
		updateSensor(index, {
			pinSource: source,
			pcfAddress: pcfAddressOf(sensor),
			pcfBit: pcfBitOf(sensor)
		});
	}

	function onGpioChange(index: number, rawValue: string) {
		const pin = Number(rawValue);
		if (!Number.isInteger(pin) || pin < 0 || pin > 39) return;
		updateSensor(index, { gpio: pin });
	}

	function onPcfAddressChange(index: number, rawValue: string) {
		const address = Number(rawValue);
		if (!Number.isInteger(address) || address < 0x08 || address > 0x77) return;
		updateSensor(index, { pcfAddress: address });
	}

	function onPcfBitChange(index: number, rawValue: string) {
		const bit = Number(rawValue);
		if (!Number.isInteger(bit) || bit < 0 || bit > 7) return;
		updateSensor(index, { pcfBit: bit });
	}

	function onZoneChange(index: number, rawValue: string) {
		const zoneIndex = Number(rawValue);
		if (!Number.isInteger(zoneIndex) || zoneIndex < 0 || zoneIndex >= ZONE_LABELS.length) return;
		updateSensor(index, { zoneIndex });
	}

	function onGuardChange(rawValue: string) {
		const mode = Number(rawValue);
		if (mode !== 0 && mode !== 1 && mode !== 2) return;
		startGuardMode = mode;
	}

	/** Пауза и остановка взаимоисключающие: выбран ровно один режим реакции. */
	function onTriggerActionChange(rawValue: string) {
		const action = Number(rawValue);
		if (action !== 0 && action !== 1 && action !== 2) return;
		triggerAction = action;
	}

	function onSharedTankChange(rawValue: string) {
		const zoneIndex = Number(rawValue);
		if (!Number.isInteger(zoneIndex) || zoneIndex < 0 || zoneIndex >= ZONE_LABELS.length) return;
		sharedTankIndex = zoneIndex;
	}

	/**
	 * Переносит состояние датчика из ответа прошивки: после калибровки меняются
	 * вычисленная полярность и признак калибровки — их нужно сразу отразить в карточке.
	 */
	function applySensorFromStatus(index: number, live: Xkc25SensorStatus | undefined) {
		if (!live) return;
		const current = sensors[index];
		if (!current) return;
		sensors = sensors.map((sensor, i) =>
			i === index
				? {
						...sensor,
						activeLow: live.activeLow ?? sensor.activeLow,
						calibrated: live.calibrated ?? sensor.calibrated,
						calibratedAt: live.calibratedAt ?? sensor.calibratedAt,
						levelWithoutLiquid: live.levelWithoutLiquid ?? sensor.levelWithoutLiquid,
						levelWithLiquid: live.levelWithLiquid ?? sensor.levelWithLiquid
					}
				: sensor
		);
	}

	function openWizard(index: number) {
		wizardIndex = index;
		wizardStep = 'without';
		wizardTone = '';
		wizardMessage = '';
		wizardChecklist = [];
	}

	function goToWizardStep(step: WizardStep) {
		wizardStep = step;
		wizardTone = '';
		wizardMessage = '';
		wizardChecklist = [];
	}

	/** Возврат на предыдущий шаг: измерение предыдущего шага при этом не сбрасывается. */
	function wizardBack() {
		if (wizardStep === 'with') {
			goToWizardStep('without');
		} else if (wizardStep === 'verify') {
			goToWizardStep('with');
		}
	}

	function closeWizard() {
		wizardIndex = null;
		busy = false;
		wizardTone = '';
		wizardMessage = '';
		wizardChecklist = [];
	}

	/**
	 * Опрос результата verify_return: POST уже вернул 202, ожидание идёт в задаче
	 * опроса контроллера. Предохранитель — 15 с, чтобы UI не висел на зависшем датчике.
	 */
	async function waitForVerifyReturn(index: number): Promise<Xkc25VerifyStatusResponse | null> {
		const deadline = Date.now() + 15000;
		while (Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, 300));
			const status = await fetchXkc25VerifyStatus();
			if (!status || status.status === 'none') return null;
			if (status.status === 'done' && (status.index == null || status.index === index)) {
				return status;
			}
		}
		return null;
	}

	async function runCalibrationStep(step: Xkc25CalibrationStep) {
		const index = wizardIndex;
		if (index == null || busy) return;
		if (dirty) {
			// Слоты прошивки ещё не совпадают с редактором: шаг ушёл бы не тому датчику.
			wizardTone = 'warn';
			wizardMessage =
				'Датчики изменены, но не сохранены. Сохраните настройки, перезагрузите контроллер и повторите калибровку.';
			return;
		}
		busy = true;
		wizardTone = '';
		wizardMessage = '';
		wizardChecklist = [];

		const outcome = await postXkc25Calibrate(
			index,
			step,
			step === 'verify_return' ? 5000 : undefined
		);

		if (step === 'verify_return' && outcome.status === 202) {
			// Контроллер принял задание: ожидание возврата идёт в его задаче опроса,
			// поэтому результат забирается отдельным запросом, а не телом POST.
			const final = await waitForVerifyReturn(index);
			busy = false;
			if (!final) {
				wizardTone = 'error';
				wizardMessage = 'Контроллер не сообщил результат проверки возврата.';
				return;
			}
			wizardTone = final.code === 'verify_failed' ? 'warn' : 'ok';
			wizardMessage = final.message ?? '';
			wizardChecklist = [];
			await onStatusRefresh?.();
			return;
		}

		busy = false;
		const body = outcome.body;
		if (!body) {
			wizardTone = 'error';
			wizardMessage = outcome.error
				? `Запрос не выполнен: ${outcome.error}`
				: `Контроллер ответил HTTP ${outcome.status} без тела ответа.`;
			return;
		}

		wizardMessage = body.message || body.error || body.code || 'Шаг калибровки отклонён.';
		wizardChecklist = body.checklist ?? [];
		// Прошивка могла уточнить полярность датчика — сразу показываем это в карточке.
		applySensorFromStatus(index, body.sensor);

		if (outcome.status !== 200) {
			wizardTone = 'error';
			return;
		}

		if (step === 'without_liquid') {
			wizardTone = 'ok';
			wizardStep = 'with';
		} else if (step === 'with_liquid') {
			if (body.completed) {
				wizardTone = 'ok';
				wizardStep = 'verify';
			} else {
				// Уровни совпали: датчик не отреагировал на изменение уровня жидкости.
				wizardTone = 'warn';
			}
		} else {
			wizardTone = body.code === 'verify_failed' ? 'warn' : 'ok';
		}

		await onStatusRefresh?.();
	}
</script>

<div class="flex flex-col gap-4">
	<section class="space-y-3">
		<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
			Датчики уровня
		</h3>
		<p class="text-base-content/60 text-sm">
			XKC-25-NPN — бесконтактный ёмкостный датчик: крепится на внешнюю стенку неметаллической
			ёмкости (толщина стенки или зазор до 20 мм), питание 5–12 В, выход OUT — на выбранный GPIO или
			на бит входного расширителя PCF8574 (на KC868-A6 сухие контакты — на 0x22). До трёх датчиков,
			каждый на своей приёмной ёмкости.
		</p>

		{#if dirty}
			<p
				class="border-warning/50 bg-warning/10 flex items-start gap-1.5 rounded-lg border p-2 text-xs leading-snug"
			>
				<AlertTriangle class="text-warning mt-0.5 size-4 shrink-0" aria-hidden="true" />
				<span>
					Настройки датчиков изменены, но не сохранены: калибровка привязана к сохранённой
					конфигурации. Сохраните настройки и перезагрузите контроллер.
				</span>
			</p>
		{/if}

		{#if sensors.length === 0}
			<p class="text-base-content/60 text-sm">Датчики не добавлены.</p>
		{:else}
			<ul class="m-0 flex list-none flex-col gap-3 p-0">
				{#each sensors as sensor, idx (idx)}
					{@const live = statusFor(sensor)}
					{@const reserved =
						pinSourceOf(sensor) === PIN_SOURCE_GPIO ? reservedNote(sensor.gpio) : undefined}
					{@const pinTakenByOther = duplicateGpioOwner(idx)}
					{@const pinIsRelay = pinSourceOf(sensor) === PIN_SOURCE_PCF && pcfAddressIsRelay(sensor)}
					<li class="border-base-content/10 flex flex-col gap-3 rounded-xl border p-3">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<span class="text-sm font-semibold">Датчик {idx + 1}</span>
							<div class="flex flex-wrap items-center gap-1">
								<span class="badge badge-sm {sensor.enabled ? 'badge-success' : 'badge-ghost'}">
									{sensor.enabled ? 'Включён' : 'Выключен'}
								</span>
								<span
									class="badge badge-sm {sensor.calibrated ? 'badge-success' : 'badge-warning'}"
								>
									{sensor.calibrated ? 'Откалиброван' : 'Не откалиброван'}
								</span>
							</div>
						</div>

						<div
							class="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))]"
						>
							<label class="grid gap-1">
								<span class="text-xs font-medium">Источник сигнала</span>
								<select
									class="select select-bordered select-sm w-full"
									value={pinSourceOf(sensor)}
									onchange={(e) => onPinSourceChange(idx, e.currentTarget.value)}
									disabled={disabled || busy}
									aria-label="Источник сигнала датчика {idx + 1}"
								>
									<option value={PIN_SOURCE_GPIO}>GPIO (нативный пин)</option>
									<option value={PIN_SOURCE_PCF}>PCF8574 (I²C, сухой контакт)</option>
								</select>
							</label>

							{#if pinSourceOf(sensor) === PIN_SOURCE_PCF}
								<label class="grid gap-1">
									<span class="text-xs font-medium">Адрес входного расширителя</span>
									<select
										class="select select-bordered select-sm w-full"
										value={pcfAddressOf(sensor)}
										onchange={(e) => onPcfAddressChange(idx, e.currentTarget.value)}
										disabled={disabled || busy}
										aria-label="Адрес PCF8574 датчика {idx + 1}"
									>
										{#each PCF_INPUT_ADDRESSES as address (address)}
											<option value={address}>{hexAddr(address)}</option>
										{/each}
									</select>
								</label>

								<label class="grid gap-1">
									<span class="text-xs font-medium">Бит расширителя</span>
									<select
										class="select select-bordered select-sm w-full"
										value={pcfBitOf(sensor)}
										onchange={(e) => onPcfBitChange(idx, e.currentTarget.value)}
										disabled={disabled || busy}
										aria-label="Бит PCF8574 датчика {idx + 1}"
									>
										{#each PCF_BITS as bit (bit)}
											<option value={bit}>P{bit}</option>
										{/each}
									</select>
								</label>
							{:else}
								<label class="grid gap-1">
									<span class="text-xs font-medium">Пин выхода OUT</span>
									<select
										class="select select-bordered select-sm w-full"
										value={sensor.gpio}
										onchange={(e) => onGpioChange(idx, e.currentTarget.value)}
										disabled={disabled || busy}
										aria-label="GPIO датчика {idx + 1}"
									>
										{#each GPIO_PINS as pin (pin)}
											<option value={pin}>
												GPIO {pin}{RESERVED_GPIOS[pin] ? ` — ${RESERVED_GPIOS[pin]}` : ''}
											</option>
										{/each}
									</select>
								</label>
							{/if}

							<label class="grid gap-1">
								<span class="text-xs font-medium">Приёмная ёмкость</span>
								<select
									class="select select-bordered select-sm w-full"
									value={sensor.sharedAcrossTanks ? sharedTankIndex : sensor.zoneIndex}
									onchange={(e) => onZoneChange(idx, e.currentTarget.value)}
									disabled={disabled || busy || sensor.sharedAcrossTanks === true}
									aria-label="Приёмная ёмкость датчика {idx + 1}"
								>
									{#each ZONE_LABELS as label, zoneIndex (zoneIndex)}
										<option value={zoneIndex}>{label}</option>
									{/each}
								</select>
								{#if sensor.sharedAcrossTanks}
									<span class="text-base-content/60 text-xs">
										Датчик переносной: ёмкость задаёт общая настройка «Датчик сейчас на ёмкости».
									</span>
								{/if}
							</label>
						</div>

						<label class="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="toggle toggle-primary toggle-sm"
								checked={sensor.enabled}
								onchange={(e) => updateSensor(idx, { enabled: e.currentTarget.checked })}
								disabled={disabled || busy}
								aria-label="Датчик {idx + 1}: подключён и активен"
							/>
							<span>Датчик подключён и активен</span>
						</label>

						<label class="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="toggle toggle-primary toggle-sm"
								checked={sensor.sharedAcrossTanks === true}
								onchange={(e) => updateSensor(idx, { sharedAcrossTanks: e.currentTarget.checked })}
								disabled={disabled || busy}
								aria-label="Датчик {idx + 1}: один прибор используется на всех ёмкостях"
							/>
							<span>Один датчик на все ёмкости (переставляется вручную)</span>
						</label>
						{#if sensor.sharedAcrossTanks}
							<p class="text-base-content/60 text-xs leading-snug">
								Датчик переставляется с ёмкости на ёмкость по фракциям: в общих опциях укажите, на
								какой ёмкости он стоит сейчас. Калибровка проходится один раз и при перестановке не
								сбрасывается.
							</p>
						{/if}

						<label class="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="toggle toggle-primary toggle-sm"
								checked={sensor.activeLow}
								onchange={(e) => updateSensor(idx, { activeLow: e.currentTarget.checked })}
								disabled={disabled || busy}
								aria-label="Датчик {idx + 1}: жидкость определяется низким уровнем на пине"
							/>
							<span>«Жидкость есть» = низкий уровень на пине (LOW)</span>
						</label>
						<p class="text-base-content/60 text-xs leading-snug">
							Полярность определяет калибровка. Ручное переключение полярности, а также смена пина,
							зоны или включения сбрасывают калибровку датчика — после таких правок пройдите
							калибровку заново.
						</p>

						{#if live && live.live}
							<div
								class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border p-2 text-xs
									{!live.calibrated ? 'border-warning/50 bg-warning/10' : 'border-base-content/10 bg-base-content/5'}"
							>
								<span class="font-medium">
									Сигнал на пине: <strong>{rawLevelText(live.rawLevel)}</strong>
								</span>
								<span class={liveFilled(live) ? 'text-error font-bold' : ''}>
									{liveFilled(live)
										? 'Жидкость напротив датчика есть'
										: 'Жидкости напротив датчика нет'}
								</span>
								{#if !live.calibrated}
									<span class="text-base-content/60 basis-full">
										Датчик не откалиброван: показан сырой уровень пина.
									</span>
								{/if}
								{#if stale}
									<span class="text-base-content/60 basis-full">
										Связь с контроллером потеряна: значения могли устареть.
									</span>
								{/if}
							</div>
						{:else if status}
							<p class="text-base-content/60 text-xs leading-snug">
								{sensor.enabled
									? 'Данные недоступны: сохраните настройки и перезагрузите контроллер.'
									: 'Датчик выключен.'}
							</p>
						{/if}

						{#if !sensor.calibrated}
							<p
								class="border-warning/50 bg-warning/10 flex items-start gap-1.5 rounded-lg border p-2 text-xs leading-snug"
							>
								<AlertTriangle class="text-warning mt-0.5 size-4 shrink-0" aria-hidden="true" />
								<span>Работа датчика не проверена: калибровка не пройдена.</span>
							</p>
						{/if}
						{#if reserved}
							<p
								class="border-base-content/10 bg-base-content/5 text-base-content/80 flex items-start gap-1.5 rounded-lg border p-2 text-xs leading-snug"
							>
								<AlertTriangle class="mt-0.5 size-4 shrink-0 opacity-60" aria-hidden="true" />
								<span
									>GPIO {sensor.gpio} зарезервирован ({reserved}). Проверьте, что пин свободен.</span
								>
							</p>
						{/if}
						{#if pinIsRelay}
							<p
								class="border-base-content/10 bg-base-content/5 text-base-content/80 flex items-start gap-1.5 rounded-lg border p-2 text-xs leading-snug"
							>
								<AlertTriangle class="mt-0.5 size-4 shrink-0 opacity-60" aria-hidden="true" />
								<span>
									Адрес {hexAddr(pcfAddressOf(sensor))} занят выходами реле. Вход датчика и реле не могут
									делить один расширитель — выберите адрес входного расширителя (на KC868-A6 — 0x22).
								</span>
							</p>
						{/if}
						{#if pinTakenByOther}
							<p
								class="border-base-content/10 bg-base-content/5 text-base-content/80 flex items-start gap-1.5 rounded-lg border p-2 text-xs leading-snug"
							>
								<AlertTriangle class="mt-0.5 size-4 shrink-0 opacity-60" aria-hidden="true" />
								<span>
									{sensorPinLabel(sensor)} уже занят датчиком {pinTakenByOther}. У каждого датчика
									должен быть свой вход.
								</span>
							</p>
						{/if}

						<div class="flex flex-wrap items-center gap-2">
							<button
								type="button"
								class="btn btn-primary btn-sm"
								onclick={() => openWizard(idx)}
								disabled={disabled || dirty || busy || !sensor.enabled}
							>
								Калибровать
							</button>
							<button
								type="button"
								class="btn btn-outline btn-error btn-sm"
								onclick={() => confirmRemoveSensor(idx)}
								disabled={disabled || busy}
							>
								Удалить
							</button>
						</div>
						{#if !sensor.enabled}
							<p class="text-base-content/60 text-xs">Включите датчик, чтобы пройти калибровку.</p>
						{/if}

						{#if wizardIndex === idx}
							<div
								class="border-base-content/10 bg-base-content/5 flex flex-col gap-3 rounded-lg border border-dashed p-3"
								aria-busy={busy}
							>
								<div class="flex items-center justify-between gap-2">
									<span class="text-sm font-semibold">Калибровка датчика {idx + 1}</span>
									<button type="button" class="btn btn-xs btn-ghost" onclick={closeWizard}>
										Закрыть
									</button>
								</div>

								<ol
									class="m-0 flex list-none flex-wrap items-center gap-1 p-0"
									aria-label="Шаги калибровки датчика"
								>
									<li
										class="badge badge-sm {wizardStep === 'without'
											? 'badge-primary'
											: 'badge-success'}"
									>
										1. Без жидкости
									</li>
									<li
										class="badge badge-sm {wizardStep === 'with'
											? 'badge-primary'
											: wizardStep === 'verify'
												? 'badge-success'
												: 'badge-ghost'}"
									>
										2. С жидкостью
									</li>
									<li
										class="badge badge-sm {wizardStep === 'verify'
											? 'badge-primary'
											: 'badge-ghost'}"
									>
										3. Проверка возврата
									</li>
								</ol>

								{#if wizardStep === 'without'}
									<p class="text-base-content/60 text-xs leading-snug">
										Опустите уровень жидкости ниже метки датчика и нажмите кнопку: прошивка снимет
										серию чтений и запомнит состояние без жидкости.
									</p>
									<button
										type="button"
										class="btn btn-primary btn-sm self-start"
										onclick={() => runCalibrationStep('without_liquid')}
										disabled={busy}
									>
										{#if busy}<span class="loading loading-spinner loading-xs" aria-hidden="true"
											></span>{/if}
										Запомнить состояние без жидкости
									</button>
								{:else if wizardStep === 'with'}
									<p class="text-base-content/60 text-xs leading-snug">
										Поднимите уровень жидкости выше метки датчика, подождите до 500 мс (время
										реакции датчика) и нажмите кнопку.
									</p>
									<div class="flex flex-wrap items-center gap-2">
										<button
											type="button"
											class="btn btn-primary btn-sm"
											onclick={() => runCalibrationStep('with_liquid')}
											disabled={busy}
										>
											{#if busy}<span class="loading loading-spinner loading-xs" aria-hidden="true"
												></span>{/if}
											Запомнить состояние с жидкостью
										</button>
										<button
											type="button"
											class="btn btn-ghost btn-sm"
											onclick={wizardBack}
											disabled={busy}
										>
											Назад
										</button>
									</div>
								{:else}
									<p class="text-base-content/60 text-xs leading-snug">
										Калибровка сохранена. Рекомендуется проверить возврат: опустите уровень ниже
										метки датчика и нажмите кнопку.
									</p>
									<div class="flex flex-wrap items-center gap-2">
										<button
											type="button"
											class="btn btn-outline btn-sm"
											onclick={() => runCalibrationStep('verify_return')}
											disabled={busy}
										>
											{#if busy}<span class="loading loading-spinner loading-xs" aria-hidden="true"
												></span>{/if}
											Проверить возврат
										</button>
										<button type="button" class="btn btn-ghost btn-sm" onclick={closeWizard}>
											Готово
										</button>
										<button
											type="button"
											class="btn btn-ghost btn-sm"
											onclick={wizardBack}
											disabled={busy}
										>
											Назад
										</button>
									</div>
								{/if}

								{#if wizardMessage}
									<div
										class="alert py-2 {wizardTone === 'ok' ? 'alert-success' : ''}{wizardTone ===
										'warn'
											? 'alert-warning'
											: ''}{wizardTone === 'error' ? 'alert-error' : ''}{wizardTone === ''
											? 'alert-info'
											: ''}"
										role="status"
										aria-live="polite"
									>
										<span class="text-sm">
											{#if wizardTone === 'ok'}
												<CircleCheck class="mr-1 inline size-4" aria-hidden="true" />
											{/if}
											{wizardMessage}
										</span>
									</div>
								{/if}

								{#if wizardChecklist.length > 0}
									<div class="text-base-content/60 text-xs">
										<span class="font-semibold">Проверьте подключение:</span>
										<ul class="mt-1 list-disc pl-4">
											{#each wizardChecklist as item}
												<li>{item}</li>
											{/each}
										</ul>
									</div>
								{/if}
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				class="btn btn-outline btn-sm"
				onclick={addSensor}
				disabled={disabled || busy || sensors.length >= MAX_SENSORS}
			>
				Добавить датчик
			</button>
			<span class="text-base-content/60 text-xs">Добавлено {sensors.length} из {MAX_SENSORS}</span>
		</div>
	</section>

	<section class="border-base-content/10 space-y-3 border-t pt-4">
		<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">Общие опции</h3>

		<label class="grid max-w-md gap-1">
			<span class="text-sm font-medium">Что делать при срабатывании датчика</span>
			<select
				class="select select-bordered select-sm w-full"
				value={triggerAction}
				onchange={(e) => onTriggerActionChange(e.currentTarget.value)}
				{disabled}
			>
				<option value={0}>Только уведомление</option>
				<option value={1}>Поставить отбор на паузу</option>
				<option value={2}>Прервать ректификацию</option>
			</select>
			<span class="text-base-content/60 text-xs leading-snug">{actionHint}</span>
		</label>

		{#if hasSharedSensor}
			<label class="grid max-w-md gap-1">
				<span class="text-sm font-medium">Переносной датчик сейчас стоит на ёмкости</span>
				<select
					class="select select-bordered select-sm w-full"
					value={sharedTankIndex}
					onchange={(e) => onSharedTankChange(e.currentTarget.value)}
					{disabled}
				>
					{#each ZONE_LABELS as label, zoneIndex (zoneIndex)}
						<option value={zoneIndex}>{label}</option>
					{/each}
				</select>
				<span class="text-base-content/60 text-xs leading-snug">
					Переключите, когда физически переставили датчик: зона сменится без перезагрузки,
					калибровка сохранится.
				</span>
			</label>
		{/if}

		<label class="grid max-w-md gap-1">
			<span class="text-sm font-medium">Проверка перед стартом, если датчик не откалиброван</span>
			<select
				class="select select-bordered select-sm w-full"
				value={startGuardMode}
				onchange={(e) => onGuardChange(e.currentTarget.value)}
				{disabled}
			>
				<option value={0}>Не проверять (off)</option>
				<option value={1}>Предупреждать, но запускать (warn)</option>
				<option value={2}>Блокировать старт (block)</option>
			</select>
			<span class="text-base-content/60 text-xs leading-snug">{guardHint}</span>
		</label>

		<p class="text-base-content/60 text-sm leading-snug">
			Защита действует на команды через веб-UI, MQTT и ботов. Старт физической кнопкой SSVC-0059 она
			предотвратить не может — придёт только уведомление.
		</p>
	</section>

	{#if status && (status.blockStart || status.warnings.length > 0)}
		<section
			class="border-base-content/10 space-y-2 border-t pt-4"
			role="status"
			aria-live="polite"
		>
			<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
				Состояние проверки старта
			</h3>
			{#if status.blockStart}
				<div class="alert alert-error py-2">
					<span class="text-sm">
						Старт будет отклонён (режим block):
						{status.blockReasons.join('; ')}
					</span>
				</div>
			{/if}
			{#if status.warnings.length > 0}
				<div class="alert alert-warning py-2">
					<ul class="list-disc pl-4 text-sm">
						{#each status.warnings as warning}
							<li>{warning}</li>
						{/each}
					</ul>
				</div>
			{/if}
		</section>
	{/if}
</div>
