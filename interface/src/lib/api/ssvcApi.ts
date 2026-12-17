import { page } from '$app/state';
import { user } from '$lib/stores/user';
import { get, writable } from 'svelte/store';
import type { AlarmThresholdsState, TemperatureResponse } from '$lib/types/Sensors';
import type {
	CommandAcceptedResponse,
	OcGeneralSettings,
	OcHardwareConfigResponse,
	OcHardwareFaultsResponse,
	SendCommandResponse,
	RelayRuleMetadata,
	SsvcOpenConnectInfo,
	SsvcOpenConnectMessage,
	SsvcLogStatus,
	SsvcSettings,
	SubsystemsState,
	TelegramConfig,
	VkConfig,
	VkPeersResponse,
	Xkc25CalibrationResponse,
	Xkc25CalibrationStep,
	Xkc25StatusResponse,
	Xkc25VerifyStatusResponse
} from '$lib/types/ssvc';


// ======================== API-функции ======================== //

/**
 * Получение настроек SSVC
 */
export async function fetchSettings(): Promise<SsvcSettings | undefined> {
	const response = await apiFetch<{ ssvcSettings: SsvcSettings }>('/rest/settings');
	return response.success ? response.data.ssvcSettings : undefined;
}

let infoPromise: Promise<SsvcOpenConnectInfo | undefined> | null = null;

/**
 * Поколение кеша /rest/oc/info. Увеличивается при сбросе кеша, чтобы уже
 * смонтированные компоненты могли перечитать версию API и набор возможностей.
 */
export const infoCacheVersion = writable(0);

/**
 * Получение информации о версии SSVC и OpenConnect SsvcOpenConnectInfo с кешированием.
 */
export function getInfo(): Promise<SsvcOpenConnectInfo | undefined> {
	if (!infoPromise) {
		infoPromise = (async () => {
			try {
				const response = await apiFetch<SsvcOpenConnectInfo>('/rest/oc/info');
				if (response.success) {
					return response.data;
				}
				// Сбрасываем промис в случае ошибки, чтобы разрешить повторную попытку
				infoPromise = null;
				return undefined;
			} catch (error) {
				// Также сбрасываем при исключении
				infoPromise = null;
				throw error;
			}
		})();
	}
	return infoPromise;
}

/**
 * Сброс кеша getInfo().
 *
 * Нужен при переподключении к контроллеру: версия SSVC и набор доступных
 * возможностей API могли измениться (например, контроллер заменили или
 * обновили прошивку), поэтому закешированный ответ больше не актуален.
 */
export function resetInfoCache(): void {
	infoPromise = null;
	// Будим подписчиков: сброса промиса недостаточно, у уже смонтированных
	// компонентов остаётся прочитанное ранее состояние совместимости.
	infoCacheVersion.update((version) => version + 1);
}

/**
 * Обновление отдельного поля в настройках
 */
export async function updateSetting(field: string, value: unknown): Promise<boolean> {
	const url = `/rest/settings`;
	const body = { [field]: value };
	const response = await apiFetch<unknown>(url, 'PUT', body);
	return response.success;
}

/**
 * Сохранение настроек SSVC на сервере.
 *
 * Принимает как полный объект, так и частичное обновление: мастер запуска и
 * другие формы отправляют только изменённые поля, чтобы не перезаписывать
 * настройки, выставленные непосредственно на контроллере.
 */
export async function saveSettings(
	settings: Partial<SsvcSettings> | undefined
): Promise<boolean> {
	const url = '/rest/settings';
	const response = await apiFetch<unknown>(url, 'PUT', settings);

	if (!response.success) {
		console.error('Failed to save settings:', response.error);
	}
	return response.success;
}

/**
 * Получение температур датчиков по зонам
 */
export async function fetchSensorsTemperatureByZone(): Promise<TemperatureResponse | null> {
	const response = await apiFetch<TemperatureResponse>('/rest/sensor');
	return response.success ? response.data : null;
}

/**
 * Обновление зоны датчика
 */
export async function updateSensorZone(address: string, zone: string): Promise<boolean> {
	const url = `/rest/sensors/zone?address=${encodeURIComponent(address)}&zone=${encodeURIComponent(zone)}`;
	const response = await apiFetch<unknown>(url, 'PUT');
	return response.success;
}

/**
 * Получение настроек Telegram.
 *
 * Контроллер не возвращает сам токен (он даёт доступ к боту), только
 * признак token_set. Пустая строка в token означает «токен не менять».
 */
export async function getTelegramSettings(): Promise< TelegramConfig| null> {
	const url = `/rest/telegram/config`;
	const response = await apiFetch<TelegramConfig>(url, 'GET');
	if (!response.success) {
		console.error('Ошибка загрузки настроек Telegram');
		return null;
	}
	return response.data;
}

/**
 * Сохранение настроек Telegram.
 *
 * @param settings token передаётся только при замене; если его нет,
 *                контроллер сохраняет прежний токен.
 * @returns true при успешном сохранении, false при ошибке
 */
export async function saveTelegramSettings(settings: TelegramConfig): Promise<boolean> {
	const payload: { token?: string; chat_id: string } = { chat_id: settings.chat_id };
	if (settings.token) {
		payload.token = settings.token;
	}
	const response = await apiFetch<{ success: boolean }>(
		'/rest/telegram/config',
		'PUT',
		payload
	);

	if (!response.success) {
		console.error('Ошибка сохранения настроек Telegram:', response.error);
		return false;
	}

	return true;
}

export async function getVkSettings(): Promise<VkConfig | null> {
	const response = await apiFetch<VkConfig>('/rest/vk/config', 'GET');
	if (!response.success) {
		return null;
	}
	return response.data;
}

export async function saveVkSettings(settings: VkConfig): Promise<boolean> {
	const response = await apiFetch<{ result?: boolean }>('/rest/vk/config', 'PUT', settings);
	if (!response.success) {
		console.error('Ошибка сохранения VK:', response.error);
		return false;
	}
	return true;
}

/** Recent VK dialog peer_id list (messages.getConversations). Uses saved token unless overridden. */
export async function fetchVkConversationPeers(
	access_token?: string,
	api_version?: string
): Promise<VkPeersResponse | null> {
	const body: Record<string, string> = {};
	if (access_token) {
		body.access_token = access_token;
	}
	if (api_version) {
		body.api_version = api_version;
	}
	const response = await apiFetch<VkPeersResponse>('/rest/vk/peers', 'POST', body);
	if (!response.success) {
		return null;
	}
	return response.data;
}

export async function setSubsystemState(states: Record<string, boolean>): Promise<boolean> {
	const response = await apiFetch<{ success: boolean }>(
		'/rest/subsystem',
		'PUT',
		states
	);
	// Backend replies HTTP 200 with { success, errors } even when a subsystem failed to
	// change, so response.data is the whole body, not a boolean. Check data.success
	// explicitly so a real toggle failure is never masked as success.
	return response.success ? response.data.success === true : false;
}

export async function getSubsystemState(): Promise<SubsystemsState | null> {
	const response = await apiFetch<SubsystemsState>(
		'/rest/subsystem',
		'GET'
	);
	return response.success ? response.data : null;
}

/** Общие настройки Open Connect: режим «Только чтение». */
export async function fetchGeneralSettings(): Promise<OcGeneralSettings | null> {
	const response = await apiFetch<OcGeneralSettings>('/rest/oc/general-settings', 'GET');
	return response.success ? response.data : null;
}

/** Сохранить общие настройки Open Connect. */
export async function saveGeneralSettings(settings: OcGeneralSettings): Promise<boolean> {
	const response = await apiFetch<OcGeneralSettings>(
		'/rest/oc/general-settings',
		'PUT',
		settings
	);
	if (!response.success) {
		console.error('Ошибка сохранения общих настроек:', response.error);
		return false;
	}
	return true;
}

export async function fetchHardwareConfig(): Promise<OcHardwareConfigResponse | null> {
	const response = await apiFetch<OcHardwareConfigResponse>('/rest/oc/hardware-config', 'GET');
	return response.success ? response.data : null;
}

/**
 * Активные аппаратные сбои: устройство не подтверждает адрес (NACK),
 * не обнаружено или недоступна сама шина I²C.
 *
 * Проверки в конфиге показывают только «ответил/не ответил» в момент запроса,
 * а этот список содержит сбои, которые уже зафиксированы монитором аварий
 * (в том числе при повторных попытках дисплея/RTC).
 */
export async function fetchHardwareFaults(): Promise<OcHardwareFaultsResponse | null> {
	const response = await apiFetch<OcHardwareFaultsResponse>('/rest/oc/hardware-faults', 'GET');
	return response.success ? response.data : null;
}

export async function putHardwareConfig(
	partial: Partial<
		Omit<OcHardwareConfigResponse, 'capabilities' | 'needsReboot' | 'schemaVersion'>
	>
): Promise<OcHardwareConfigResponse> {
	const response = await apiFetch<OcHardwareConfigResponse>(
		'/rest/oc/hardware-config',
		'PUT',
		partial
	);
	if (!response.success) {
		// Контроллер объясняет отказ в теле 400: без этого UI показывал
		// «сохранено» при фактически отклонённых настройках.
		throw new Error(response.error || 'Контроллер отклонил настройки');
	}
	return response.data;
}

/** Ответ калибровки барометра SSVC по BMP581. */
export type PressureCalibrationResult = {
	status: 'ok' | 'error';
	/** Показание BMP581 на момент калибровки, мм рт. ст. */
	bmp581?: number;
	/** Показание барометра SSVC на момент калибровки, мм рт. ст. */
	ssvc?: number;
	/** Сохранённая поправка: `BMP581 − SSVC`. */
	pressureOffsetMmhg?: number;
	reason?: string;
	message?: string;
	limit?: number;
};

/**
 * Калибрует барометр SSVC по BMP581: оба прибора стоят в одной среде, поправка
 * считается на контроллере и сохраняется в конфиг оборудования.
 *
 * Тело не отправляется намеренно: значения читаются с самих приборов, иначе
 * клиент мог бы записать произвольную поправку.
 */
export async function calibrateSsvcPressure(): Promise<PressureCalibrationResult> {
	const response = await apiFetch<PressureCalibrationResult>(
		'/rest/oc/pressure/calibrate',
		'POST'
	);
	if (!response.success) {
		throw new Error(response.error || 'Не удалось выполнить калибровку');
	}
	return response.data;
}

/**
 * Живое состояние датчиков XKC-25: сырой уровень пина, признак заполнения,
 * статус калибровки и результат предстартовой проверки.
 */
export async function fetchXkc25Status(): Promise<Xkc25StatusResponse | null> {
	const response = await apiFetch<Xkc25StatusResponse>('/rest/oc/xkc25/status', 'GET');
	return response.success ? response.data : null;
}

/**
 * Результат асинхронной проверки возврата XKC-25.
 *
 * POST шага verify_return отвечает 202 и больше не ждёт датчик: ожидание
 * выполняет задача опроса контроллера, а терминальное состояние забирается здесь.
 */
export async function fetchXkc25VerifyStatus(): Promise<Xkc25VerifyStatusResponse | null> {
	const response = await apiFetch<Xkc25VerifyStatusResponse>(
		'/rest/oc/xkc25/verify-status',
		'GET'
	);
	return response.success ? response.data : null;
}

/**
 * Итог шага мастера калибровки XKC-25.
 *
 * apiFetch считает любой не-2xx ответ ошибкой и теряет тело, а шаги калибровки
 * отвечают осмысленным JSON и при 409/404 (нестабильный сигнал, нет реакции,
 * датчик недоступен). Поэтому запрос выполняется напрямую и тело читается
 * независимо от HTTP-статуса.
 */
export type Xkc25CalibrationOutcome = {
	/** HTTP-статус: 200 — шаг выполнен, 409/404/500 — состояние помешало шагу. */
	status: number;
	/** Разобранное тело ответа; null — ответ не получен или не является JSON. */
	body: Xkc25CalibrationResponse | null;
	/** Текст ошибки транспорта, когда тело недоступно. */
	error?: string;
};

export async function postXkc25Calibrate(
	index: number,
	step: Xkc25CalibrationStep,
	timeoutMs?: number
): Promise<Xkc25CalibrationOutcome> {
	const payload: { index: number; step: Xkc25CalibrationStep; timeoutMs?: number } = {
		index,
		step
	};
	if (timeoutMs != null) {
		payload.timeoutMs = timeoutMs;
	}
	try {
		const response = await fetch('/rest/oc/xkc25/calibrate', {
			method: 'POST',
			headers: getAuthHeaders(),
			body: JSON.stringify(payload)
		});
		const text = await response.text();
		let body: Xkc25CalibrationResponse | null = null;
		if (text) {
			try {
				body = JSON.parse(text) as Xkc25CalibrationResponse;
			} catch {
				body = null;
			}
		}
		return { status: response.status, body };
	} catch (error) {
		return {
			status: 0,
			body: null,
			error: error instanceof Error ? error.message : 'Unknown error'
		};
	}
}

/**
 * Отправка команды на сервер
 */
/**
 * Отправка команды на сервер
 */
export async function sendCommand(command: string): Promise<SendCommandResponse> {
	const response = await apiFetch<CommandAcceptedResponse>(
		'/rest/commands',
		'POST',
		{ commands: command }
	);

	if (!response.success) {
		console.error('Ошибка выполнения команды:', response.error);
		return { success: false, message: response.error };
	}

	// 200 — это «принято в очередь» (тело всегда JSON, без поля message).
	return { success: true, message: 'Command accepted' };
}

// ======================== Телеметрия ======================== //

/**
 * Получение полной телеметрии
 */
export async function fetchTelemetry(): Promise<SsvcOpenConnectMessage | null> {
	const response = await apiFetch<SsvcOpenConnectMessage>('/rest/telemetry', 'GET');
	if (!response.success) {
		console.error('Ошибка при получении телеметрии:', response.error);
	}
	return response.success ? response.data : null;
}

export async function fetchRelayRuleMetadata(): Promise<RelayRuleMetadata | null> {
	const response = await apiFetch<RelayRuleMetadata>('/rest/oc/relay/metadata', 'GET');
	return response.success ? response.data : null;
}


/**
 * Отправка команды с автоматическим обновлением статуса
 */
export async function sendTelemetryCommand(command: string): Promise<ApiResponse<unknown>> {

	return await apiFetch<unknown>('/rest/commands', 'POST', { commands: command });
}

/** Результат запроса статуса журнала: данные контроллера или сохранённая причина отказа. */
export type LogStatusResult =
	| { ok: true; data: SsvcLogStatus }
	| { ok: false; httpStatus: number | null; code: string; message: string };

/** Результат старта загрузки: 202 (запущено), 200 text/csv (готов сразу) или ошибка. */
export type LogDownloadStart =
	| { kind: 'accepted'; status: SsvcLogStatus | null }
	| { kind: 'ready'; blob: Blob }
	| { kind: 'error'; httpStatus: number | null; code: string; message: string };

// Таймауты GET_LOG-пути: статус отвечает быстро, тело CSV может идти долго.
// Клиентский idle timeout (LOG_IDLE_TIMEOUT_MS) больше backend-ового TRANSFER_TIMEOUT_MS
// (10 с), чтобы ошибку контроллера успел сообщить сам backend.
const LOG_STATUS_TIMEOUT_MS = 5000;
const LOG_CSV_TIMEOUT_MS = 60000;
export const LOG_IDLE_TIMEOUT_MS = 15000;

const isAbortError = (error: unknown): boolean =>
	error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

/**
 * fetch с собственным таймаутом и поддержкой внешнего AbortSignal.
 *
 * Общий apiFetch намеренно не меняется: у него другое поведение ошибок,
 * а GET_LOG-путь обязан отличать таймаут от HTTP-отказа.
 */
async function fetchLogResponse(
	url: string,
	init: RequestInit,
	timeoutMs: number,
	signal?: AbortSignal
): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(
		() => controller.abort(new DOMException('timeout', 'TimeoutError')),
		timeoutMs
	);
	const abortFromCaller = () => controller.abort(new DOMException('cancelled', 'AbortError'));
	if (signal) {
		if (signal.aborted) {
			abortFromCaller();
		} else {
			signal.addEventListener('abort', abortFromCaller, { once: true });
		}
	}
	try {
		return await fetch(url, { ...init, signal: controller.signal });
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', abortFromCaller);
	}
}

/** Код и сообщение отказа backend ({"error":"..."}), иначе HTTP-статус. */
async function readLogErrorPayload(response: Response): Promise<{ code: string; message: string }> {
	try {
		const payload = await response.json();
		if (payload && typeof payload.error === 'string') {
			return { code: payload.error, message: payload.error };
		}
	} catch {
		// Тело не JSON — ограничиваемся HTTP-статусом.
	}
	return { code: '', message: `HTTP ${response.status}: ${response.statusText}` };
}

async function requestLogStatus(url: string, signal?: AbortSignal): Promise<LogStatusResult> {
	try {
		const response = await fetchLogResponse(
			url,
			{ method: 'GET', headers: getAuthHeaders(), cache: 'no-store' },
			LOG_STATUS_TIMEOUT_MS,
			signal
		);
		if (!response.ok) {
			return {
				ok: false,
				httpStatus: response.status,
				...(await readLogErrorPayload(response))
			};
		}
		return { ok: true, data: (await response.json()) as SsvcLogStatus };
	} catch (error) {
		return {
			ok: false,
			httpStatus: null,
			code: isAbortError(error) ? 'aborted' : 'network_error',
			message: isAbortError(error) ? 'Запрос статуса журнала прерван' : 'Нет связи с контроллером'
		};
	}
}

/**
 * Опрос статуса журнала.
 *
 * statusOnly=1 обязателен для polling: без него GET из состояния IDLE сам
 * запускает LIST, и опрос превращается в побочный запрос списка.
 */
export async function fetchLogStatus(
	signal?: AbortSignal,
	options: { statusOnly?: boolean } = {}
): Promise<LogStatusResult> {
	return requestLogStatus(options.statusOnly ? '/rest/logs?statusOnly=1' : '/rest/logs', signal);
}

/**
 * Явное обновление списка журналов: refresh=1 запрашивает LIST заново даже при
 * уже полученном списке. В активной файловой сессии backend отвечает 409.
 */
export async function refreshLogList(signal?: AbortSignal): Promise<LogStatusResult> {
	return requestLogStatus('/rest/logs?refresh=1', signal);
}

/**
 * Первый запрос журнала. Различает готовый CSV (200) и запущенную передачу (202),
 * чтобы готовый файл сохранялся сразу и polling не запускался.
 */
export async function startLogDownload(
	processId: number,
	signal?: AbortSignal
): Promise<LogDownloadStart> {
	try {
		const response = await fetchLogResponse(
			`/rest/logs/${processId}`,
			{ method: 'GET', headers: getAuthHeaders(), cache: 'no-store' },
			LOG_CSV_TIMEOUT_MS,
			signal
		);

		const contentType = response.headers.get('content-type') ?? '';
		if (response.ok && contentType.startsWith('text/csv')) {
			return { kind: 'ready', blob: await response.blob() };
		}

		if (response.status === 202) {
			let status: SsvcLogStatus | null = null;
			try {
				status = (await response.json()) as SsvcLogStatus;
			} catch {
				status = null;
			}
			return { kind: 'accepted', status };
		}

		if (response.ok) {
			return {
				kind: 'error',
				httpStatus: response.status,
				code: '',
				message: 'Контроллер вернул не CSV'
			};
		}

		return {
			kind: 'error',
			httpStatus: response.status,
			...(await readLogErrorPayload(response))
		};
	} catch (error) {
		return {
			kind: 'error',
			httpStatus: null,
			code: isAbortError(error) ? 'aborted' : 'network_error',
			message: isAbortError(error) ? 'Запрос журнала прерван' : 'Нет связи с контроллером'
		};
	}
}

export async function downloadLog(processId: number, signal?: AbortSignal): Promise<Blob> {
	const response = await fetchLogResponse(
		`/rest/logs/${processId}`,
		{ method: 'GET', headers: getAuthHeaders(), cache: 'no-store' },
		LOG_CSV_TIMEOUT_MS,
		signal
	);
	if (!response.ok || response.headers.get('content-type')?.startsWith('text/csv') !== true) {
		throw new Error(`Не удалось скачать журнал: HTTP ${response.status}`);
	}
	return response.blob();
}

/**
 * Отмена текущей передачи журнала (сброс состояния на OpenConnect).
 */
export async function cancelLogDownload(signal?: AbortSignal): Promise<boolean> {
	try {
		const response = await fetchLogResponse(
			'/rest/logs',
			{ method: 'DELETE', headers: getAuthHeaders(), cache: 'no-store' },
			LOG_STATUS_TIMEOUT_MS,
			signal
		);
		return response.ok;
	} catch {
		return false;
	}
}

/**
 * Получение всех настроек порогов тревоги.
 */
export async function fetchAlarmThresholds(): Promise<AlarmThresholdsState | null> {
	const response = await apiFetch<AlarmThresholdsState>('/rest/alarms');
	if (!response.success) {
		console.error('Ошибка при получении порогов:', response.error);
	}
	return response.success ? response.data : null;
}


/**
 * Обновление настроек порогов тревоги (отправка полной структуры).
 * В StatefulService это соответствует методу POST.
 *
 * @param state Полный объект AlarmThresholdsState для отправки.
 */
export async function updateAlarmThresholds(state: AlarmThresholdsState): Promise<boolean> {
	const response = await apiFetch<AlarmThresholdsState>('/rest/alarms', 'POST', state);
	return response.success;
}

// ======================== Базовые функции ======================== //
type ApiResponse<T> = { success: true; data: T } | { success: false; error: string };

/**
 * Возвращает заголовки авторизации
 */
export function getAuthHeaders(): HeadersInit {
	const currentUser = get(user);

	const authHeader =
		page.data.features.security && currentUser.bearer_token
			? `Bearer ${currentUser.bearer_token}`
			: 'Basic';

	return {
		Authorization: authHeader,
		'Content-Type': 'application/json',
		Accept: '*/*',
	};
}

/**
 * Пути, для которых 401 не запускает обновление токена: сам вход и сам refresh
 * (иначе получилась бы рекурсия).
 */
const REFRESH_EXCLUDED_PATHS = ['/rest/signIn', '/rest/refreshToken'];

/** Единственное обновление в полёте: параллельные 401 не плодят запросы. */
let refreshInFlight: Promise<boolean> | null = null;

function shouldRefreshToken(url: string): boolean {
	// На не-secure сборке JWT нет вообще — обновлять нечего.
	if (!page.data.features.security) return false;
	return !REFRESH_EXCLUDED_PATHS.some((path) => url.startsWith(path));
}

/**
 * Запрашивает у устройства новый токен и сохраняет его в стор тем же способом,
 * что и вход (user.init): декодирует username/admin из payload и пишет
 * bearer_token в localStorage.
 */
async function refreshAccessToken(): Promise<boolean> {
	if (refreshInFlight) return refreshInFlight;

	const attempt = (async (): Promise<boolean> => {
		try {
			const response = await fetch('/rest/refreshToken', {
				method: 'GET',
				headers: getAuthHeaders(),
				cache: 'no-store'
			});
			if (!response.ok) return false;
			const data = (await response.json()) as { token?: unknown };
			if (typeof data.token !== 'string' || data.token === '') return false;
			user.init(data.token);
			return true;
		} catch (error) {
			console.error('Не удалось обновить токен:', error);
			return false;
		}
	})();

	refreshInFlight = attempt;
	try {
		return await attempt;
	} finally {
		if (refreshInFlight === attempt) refreshInFlight = null;
	}
}

/**
 * Универсальный fetch-запрос с обработкой ошибок
 */
export async function apiFetch<T>(
	url: string,
	method: string = 'GET',
	body?: unknown,
	isRetry: boolean = false
): Promise<ApiResponse<T>> {
	try {
		const response = await fetch(url, {
			method,
			headers: getAuthHeaders(),
			body: body ? JSON.stringify(body) : undefined,
			// Свежие данные с контроллера (избегаем устаревшего кэша GET после POST)
			cache: method === 'GET' ? 'no-store' : 'default'
		});

		// Токен истёк: один раз обновляем его и повторяем исходный запрос.
		// isRetry ограничивает повтор одним разом, а refresh идёт напрямую
		// (не через apiFetch), поэтому зацикливания нет.
		if (response.status === 401 && !isRetry && shouldRefreshToken(url)) {
			if (await refreshAccessToken()) {
				return apiFetch<T>(url, method, body, true);
			}
			// Обновление не удалось — отдаём исходную ошибку 401 ниже.
		}

		if (!response.ok) {
			// Тело отказа несёт причину (какие параметры отвергнуты), без него
			// пользователю остаётся только «HTTP 400».
			let details = '';
			try {
				const body = await response.text();
				if (body) details = ` — ${body}`;
			} catch {
				// Тело недоступно — статуса достаточно.
			}
			return {
				success: false,
				error: `HTTP ${response.status}: ${response.statusText}${details}`
			};
		}

		const text = await response.text();
		// Пустое тело (204/устройство ушло в перезагрузку) — это не объект T,
		// поэтому null приводится явно, а не объявляется «как есть».
		const data = (text ? JSON.parse(text) : null) as T;

		return { success: true, data };
	} catch (error) {
		console.error(`API error (${method} ${url}):`, error);
		return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
	}
}

// ======================== Перезагрузка контроллера ======================== //

/**
 * Команда перезагрузки контроллера.
 *
 * Устройство уходит в перезапуск сразу после приёма команды и штатно рвёт
 * соединение, не отдав тело ответа, поэтому обрыв связи ошибкой не считаем:
 * команда уже доставлена. Ошибка — только явный HTTP-отказ устройства
 * (например 401 без авторизации).
 */
export async function requestRestart(): Promise<{ ok: boolean; error?: string }> {
	try {
		const response = await fetch('/rest/restart', {
			method: 'POST',
			headers: getAuthHeaders()
		});
		if (response.ok) return { ok: true };
		return { ok: false, error: `HTTP ${response.status}: ${response.statusText}` };
	} catch {
		return { ok: true };
	}
}

/**
 * Опрос «контроллер жив»: нужен после перезагрузки, когда штатная связь
 * (WebSocket) ещё не восстановилась. Запрос ограничен по времени, иначе
 * обращение к выключенному устройству висит до таймаута браузера.
 */
export async function pingDevice(timeoutMs = 2000): Promise<boolean> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetch('/rest/oc/info', {
			method: 'GET',
			headers: getAuthHeaders(),
			cache: 'no-store',
			signal: controller.signal
		});
		return response.ok;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}
