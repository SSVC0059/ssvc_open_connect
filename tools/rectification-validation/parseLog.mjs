/**
 * Парсер CSV-лога ректификации с SD-карты контроллера (GET_LOG / журналы).
 *
 * Формат описан в `docs/ssvc_uart_api_docs.md`: CP1251, разделитель `;`,
 * десятичная запятая, строки раз в минуту; первые строки — метаданные
 * (`V;2.3`, `H;0,06`, `PRE;0`, `V1;…`, `V2;…`, `V3;…`), затем заголовок
 * из 19 колонок и строки данных.
 *
 * Парсер ничего не угадывает о смысле кодов `Этап`: он сохраняет код как есть,
 * а сопоставление со стадиями плана делает `normalize.mjs` по `stageMap`
 * из `run.json`. Битые/неполные строки попадают в `gaps`, а не теряются молча.
 */

/** Порядок колонок заголовка из документации SSVC (19 колонок). */
export const LOG_COLUMNS = Object.freeze([
	'stage',
	'time',
	't_selection',
	'open_sec',
	'period_sec',
	'flow_pct',
	'pressure',
	'cube_pressure',
	'td1',
	'td2',
	'td1_correction',
	'td2_correction',
	'guo_sec',
	'uo_sec',
	'suo_sec',
	'strength',
	'stop',
	'total_stops',
	'warnings'
]);

const META_KEYS = new Map([
	['H', 'hyst'],
	['PRE', 'predec'],
	['V1', 'v1'],
	['V2', 'v2'],
	['V3', 'v3']
]);

/**
 * Разбирает версию прошивки из `V;2.3.28`.
 *
 * `parseNumber('2.3.28')` возвращает null: три числа — не десятичная дробь.
 * Совместимость сохраняется: `version` остаётся числом `2.3` (тесты и отчёты
 * на него опираются), а полная строка и патч вынесены отдельно. Без патча
 * нельзя отличить 2.2.56 от 2.3.28, а от ветки зависит `stageMap`.
 */
export function parseFirmwareVersion(raw) {
	const text = String(raw ?? '').trim();
	const match = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(text);
	if (!match) {
		return { version: null, versionFull: text || null, versionPatch: null };
	}
	return {
		version: Number(`${match[1]}.${match[2]}`),
		versionFull: text,
		versionPatch: match[3] ? Number(match[3]) : null
	};
}

/**
 * Декодирует Buffer в строку и снимает BOM.
 *
 * Реальные журналы — CP1251, но фикстуры и ручные выгрузки часто в UTF-8.
 * Поэтому сначала пробуем строгий UTF-8: если байты невалидны (типичный CP1251),
 * откатываемся на заявленную кодировку. Явно переданная кодировка всё равно
 * имеет приоритет, если UTF-8 не подошёл.
 */
export function decodeLog(input, encoding = 'windows-1251') {
	if (typeof input === 'string') return input.replace(/^\uFEFF/, '');
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(input).replace(/^\uFEFF/, '');
	} catch {
		return new TextDecoder(encoding).decode(input).replace(/^\uFEFF/, '');
	}
}

/** Число из лога: запятая как десятичный разделитель, `%`, пустые значения. */
export function parseNumber(raw) {
	if (raw === null || raw === undefined) return null;
	const cleaned = String(raw).trim().replace(/%$/, '').replace(',', '.');
	if (!cleaned) return null;
	const value = Number(cleaned);
	return Number.isFinite(value) ? value : null;
}

/** `0:01:00` / `1:02:03` / `00:00:10` → секунды; нераспознанное — null. */
export function parseClock(raw) {
	const match = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(String(raw ?? '').trim());
	if (!match) return null;
	return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function splitLine(line) {
	return line.split(';').map((cell) => cell.trim());
}

function looksLikeHeader(cells) {
	return (cells[0] ?? '').toLowerCase().startsWith('этап');
}

/**
 * Разбирает одну строку данных. Возвращает `{ row }` или `{ gap }`.
 * Строка считается валидной, если распознаны код стадии и время.
 */
export function parseRow(cells, line) {
	const stage = Number.parseInt(cells[0], 10);
	if (!Number.isInteger(stage) || stage < 1) {
		return { gap: { line, reason: 'bad_stage', raw: cells.join(';').slice(0, 160) } };
	}
	const timeSec = parseClock(cells[1]);
	if (timeSec === null) {
		return { gap: { line, reason: 'bad_time', raw: cells.join(';').slice(0, 160) } };
	}

	const openSec = parseNumber(cells[3]);
	const periodSec = parseNumber(cells[4]);
	const flowPct =
		parseNumber(cells[5]) ?? (openSec !== null && periodSec > 0 ? (openSec / periodSec) * 100 : null);

	return {
		row: {
			line,
			stage,
			timeSec,
			tSelection: parseNumber(cells[2]),
			openSec,
			periodSec,
			flowPct,
			pressure: parseNumber(cells[6]),
			cubePressure: parseNumber(cells[7]),
			td1: parseNumber(cells[8]),
			td2: parseNumber(cells[9]),
			td1Correction: parseNumber(cells[10]),
			td2Correction: parseNumber(cells[11]),
			guoSec: parseNumber(cells[12]),
			uoSec: parseNumber(cells[13]),
			suoSec: parseNumber(cells[14]),
			strength: parseNumber(cells[15]),
			stop: parseNumber(cells[16]) === 1,
			totalStops: parseNumber(cells[17]),
			warnings: parseNumber(cells[18])
		}
	};
}

/**
 * @param {string | Uint8Array} input CSV-лог (строка или сырые байты CP1251).
 * @returns {{meta: object, rows: object[], gaps: object[], warnings: string[], headerFound: boolean, columns: readonly string[]}}
 */
export function parseLog(input, { encoding = 'windows-1251' } = {}) {
	const text = decodeLog(input, encoding);
	const lines = text.split(/\r?\n/);
	const meta = {
		version: null,
		versionFull: null,
		versionPatch: null,
		hyst: null,
		predec: null,
		v1: null,
		v2: null,
		v3: null
	};
	const rows = [];
	const gaps = [];
	const warnings = [];
	let headerFound = false;
	let lineNumber = 0;

	for (const raw of lines) {
		lineNumber += 1;
		const line = raw.trim();
		if (!line) continue;

		const cells = splitLine(line);
		const key = cells[0].toUpperCase();
		if (!headerFound && key === 'V') {
			// Версия — единственное поле, которое не число: "2.3.28".
			Object.assign(meta, parseFirmwareVersion(cells[1]));
			continue;
		}
		if (!headerFound && META_KEYS.has(key)) {
			meta[META_KEYS.get(key)] = parseNumber(cells[1]);
			continue;
		}

		if (!headerFound && looksLikeHeader(cells)) {
			headerFound = true;
			if (cells.length < LOG_COLUMNS.length) {
				warnings.push(`header_has_${cells.length}_columns`);
			}
			continue;
		}

		if (!headerFound) {
			// Заголовка нет, но данные уже пошли: разбираем по документированному порядку.
			warnings.push('header_missing');
			headerFound = true;
		}

		if (cells.length < LOG_COLUMNS.length) {
			gaps.push({
				line: lineNumber,
				reason: `columns_${cells.length}`,
				raw: line.slice(0, 160)
			});
			continue;
		}

		const parsed = parseRow(cells, lineNumber);
		if (parsed.gap) gaps.push(parsed.gap);
		else rows.push(parsed.row);
	}

	if (!rows.length) warnings.push('no_rows');

	return { meta, rows, gaps, warnings, headerFound, columns: LOG_COLUMNS };
}
