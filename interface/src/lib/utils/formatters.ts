/**
 * Русские форматтеры для калькулятора ректификации.
 *
 * Один источник форматирования для редактора профиля и страницы документации:
 * подписи и точность не должны расходиться между экранами (план §5.1, п. 10).
 * Все функции — чистые: не бросают исключений и не возвращают `NaN`/`Infinity`
 * в текст, для нечисловых входов отдают `—`.
 */

const RU_LOCALE = 'ru-RU';
const DASH = '—';

/** Intl разделяет разряды неразрывным пробелом; в тексте используем обычный. */
function normalizeSpaces(value: string): string {
	return value.replace(/[\u00A0\u202F]/g, ' ');
}

/**
 * Число в русской записи: десятичная запятая, пробел между разрядами.
 *
 * @param value Число.
 * @param minDigits Минимум знаков после запятой.
 * @param maxDigits Максимум знаков после запятой.
 */
function formatNumberRu(value: number, minDigits: number, maxDigits: number): string {
	const formatter = new Intl.NumberFormat(RU_LOCALE, {
		minimumFractionDigits: minDigits,
		maximumFractionDigits: maxDigits
	});
	return normalizeSpaces(formatter.format(value));
}

/**
 * Длительность в формате `мм:сс` (минуты:секунды).
 *
 * Используется для полей, которые на контроллере и в API измеряются секундами
 * (`start_delay`, стабилизация), но пользователю удобнее видеть минуты и
 * секунды. В отличие от `formatDuration`, часы не выделяются: максимум
 * `start_delay` — 18000 с, то есть `300:00`.
 */
export function formatMinutesSeconds(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) {
		return DASH;
	}
	const total = Math.round(seconds);
	const minutes = Math.floor(total / 60);
	const rest = total % 60;
	return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/** Собирает секунды из минут и секунд для полей формата `мм:сс`. */
export function parseMinutesSeconds(minutes: number, seconds: number): number {
	const m = Number.isFinite(minutes) ? Math.max(0, Math.trunc(minutes)) : 0;
	const s = Number.isFinite(seconds) ? Math.max(0, Math.trunc(seconds)) : 0;
	return m * 60 + s;
}

/**
 * Длительность в формате `ч:мм:сс`.
 *
 * Ноль — это реальная длительность выключенного этапа, поэтому `0:00:00`.
 * Отрицательные, `NaN` и `Infinity` не имеют физического смысла — `—`.
 */
export function formatDuration(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) {
		return DASH;
	}
	const total = Math.round(seconds);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	const pad = (part: number): string => String(part).padStart(2, '0');
	return `${hours}:${pad(minutes)}:${pad(rest)}`;
}

/** Единица объёма, которую выбрал форматтер. */
export type VolumeUnit = 'ml' | 'l';

export interface FormatVolumeOptions {
	/** `auto` — миллилитры до 1000 мл, дальше литры. */
	unit?: VolumeUnit | 'auto';
	/** Знаков после запятой для литров (по умолчанию 2). */
	maxFractionDigits?: number;
}

/**
 * Объём: миллилитры для малых значений, литры для больших.
 *
 * В миллилитрах значение округляется до целого — объёмы фракций в модели
 * считаются с точностью до миллилитра.
 */
export function formatVolume(valueMl: number, options: FormatVolumeOptions = {}): string {
	if (!Number.isFinite(valueMl)) {
		return DASH;
	}
	const unit = options.unit ?? 'auto';
	const maxFractionDigits = options.maxFractionDigits ?? 2;
	const useLiters = unit === 'l' || (unit === 'auto' && Math.abs(valueMl) >= 1000);
	if (useLiters) {
		return `${formatNumberRu(valueMl / 1000, 0, maxFractionDigits)} л`;
	}
	return `${formatNumberRu(Math.round(valueMl), 0, 0)} мл`;
}

/** Температура с фиксированным числом знаков (по умолчанию один) и запятой. */
export function formatTemp(valueC: number, digits = 1): string {
	if (!Number.isFinite(valueC)) {
		return DASH;
	}
	return `${formatNumberRu(valueC, digits, digits)} °C`;
}

/** Расход в мл/ч: целое число, как в подписях калькулятора. */
export function formatFlow(valueMlh: number): string {
	if (!Number.isFinite(valueMlh)) {
		return DASH;
	}
	return `${formatNumberRu(Math.round(valueMlh), 0, 0)} мл/ч`;
}

/** Процент с фиксированным числом знаков (по умолчанию один). */
export function formatPercent(value: number, digits = 1): string {
	if (!Number.isFinite(value)) {
		return DASH;
	}
	return `${formatNumberRu(value, digits, digits)} %`;
}

/**
 * Безразмерное отношение (КПН/ФЧ): фиксированное число знаков, без единицы.
 *
 * КПН — доля, а не процент, поэтому `formatPercent` здесь не подходит.
 */
export function formatRatio(value: number, digits = 1): string {
	if (!Number.isFinite(value)) {
		return DASH;
	}
	return formatNumberRu(value, digits, digits);
}

/**
 * Форматирует количество секунд в читаемую строку (days, hours, minutes, seconds).
 *
 * Оставлено для существующих потребителей; калькулятор использует
 * `formatDuration` с русским форматом `ч:мм:сс`.
 */
export function convertSeconds(seconds: number): string {
	let minutes = Math.floor(seconds / 60);
	let hours = Math.floor(minutes / 60);
	let days = Math.floor(hours / 24);

	hours = hours % 24;
	minutes = minutes % 60;
	seconds = seconds % 60;

	let result = '';
	if (days > 0) {
		result += days + ' day' + (days > 1 ? 's' : '') + ' ';
	}
	if (hours > 0) {
		result += hours + ' hour' + (hours > 1 ? 's' : '') + ' ';
	}
	if (minutes > 0) {
		result += minutes + ' minute' + (minutes > 1 ? 's' : '') + ' ';
	}
	result += seconds + ' second' + (seconds > 1 ? 's' : '');

	return result;
}

/**
 * Число в русской записи без округления: `0.12` → `0,12`.
 *
 * Для значений, которые показываются как есть (настройки SSVC, пороги):
 * разряды не группируются, точность задаёт сама вызывающая форма, а округление
 * уже произошло в модели. `formatValue` был скопирован в четырёх формах SSVC —
 * один из них меняли, остальные три оставались в старом виде.
 */
export function formatRuNumber(value: number): string {
	if (!Number.isFinite(value)) return DASH;
	return String(value).replace('.', ',');
}

/**
 * Число с фиксированной точностью в русской записи: `(78.456, 2)` → `78,46`.
 *
 * Заменяет разбросанные по компонентам `value.toFixed(n).replace('.', ',')`.
 */
export function formatRuFixed(value: number, digits = 2): string {
	if (!Number.isFinite(value)) return DASH;
	return value.toFixed(digits).replace('.', ',');
}
