import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseLog, parseNumber, parseClock, decodeLog, LOG_COLUMNS } from '../parseLog.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '..', 'fixtures');

/**
 * CP1251-байты маленького лога (заголовок по-русски) — проверяем реальную
 * кодировку журнала с SD-карты, а не только UTF-8-фикстуры.
 */
const CP1251_BASE64 =
	'VjsyLjMNCkg7MCwwNg0KUFJFOzANClYxOzEwMDAwDQpWMjsxMjAwMA0KVjM7NzAwMA0K3fLg7zvC8OXs/zvSLu7y4e7w4DvK6+Dv4O0g7vLq8PvyO8/l8Oju5DvR6u7w7vHy/CDu8uHu4OA7xODi6+Xt6OU7xODi6+Xt6OUg4iDq8+HlO9LEMTvSxDI70sQxIOru8PDl6vbo/zvSxDIg6u7w8OXq9uj/O8PTziwg8TvTziwg8TvR084sIPE70e/o8PLz7uft7vHy/DvO8fLg7e7i6uA7wvHl4+4g7vHy4O3u4u7qO9Pv8OXm5OXt6OkNCjE7MDowMDowMDswLDAwOzksNDA7MTAwOzksNDAlOzc0MSwzOzc1MSwzOzc3LDUwOzgzLDE5Ozc4LDE0OzgzLDQ5OzAwMDA7MDAwMDswMDAwOzQ0LDA7MDswOzANCjE7MDowMTowMDswLDAwOzEwLDAwOzEwMDsxMCwwMCU7NzQxLDM7NzUxLDM7NzcsNjA7ODMsMjU7NzgsMjA7ODMsNTU7MDAwMDswMDAwOzAwMDA7NDQsMTswOzA7MA==';

test('decodeLog: CP1251 из Buffer и BOM в строке', () => {
	const decoded = decodeLog(Buffer.from(CP1251_BASE64, 'base64'));
	assert.match(decoded, /^V;2\.3/);
	assert.ok(decoded.includes('Этап;Время'));
	assert.ok(!decoded.includes('\uFEFF'));
	assert.equal(decodeLog('\uFEFFV;2.3').startsWith('V;'), true);
});

test('parseNumber: запятая, проценты, пустое значение', () => {
	assert.equal(parseNumber('9,40'), 9.4);
	assert.equal(parseNumber('9,40%'), 9.4);
	assert.equal(parseNumber(' 741,3 '), 741.3);
	assert.equal(parseNumber('0000'), 0);
	assert.equal(parseNumber(''), null);
	assert.equal(parseNumber(undefined), null);
});

test('parseClock: часы/минуты/секунды', () => {
	assert.equal(parseClock('0:00:00'), 0);
	assert.equal(parseClock('0:01:00'), 60);
	assert.equal(parseClock('1:02:03'), 3723);
	assert.equal(parseClock('плохо'), null);
});

test('parseLog: метаданные, заголовок и 19 колонок', () => {
	const parsed = parseLog(fs.readFileSync(path.join(FIXTURES, '2.3-heads.csv')));
	assert.equal(parsed.meta.version, 2.3);
	assert.equal(parsed.meta.hyst, 0.06);
	assert.equal(parsed.meta.predec, 0);
	assert.equal(parsed.meta.v1, 7000);
	assert.equal(parsed.meta.v2, 12000);
	assert.equal(parsed.meta.v3, 7000);
	assert.equal(parsed.headerFound, true);
	assert.equal(parsed.columns.length, 19);
	assert.equal(LOG_COLUMNS.length, 19);
	assert.equal(parsed.rows.length, 4);
	assert.equal(parsed.gaps.length, 0);

	const first = parsed.rows[0];
	assert.equal(first.stage, 1);
	assert.equal(first.timeSec, 0);
	assert.equal(first.openSec, 2.44);
	assert.equal(first.periodSec, 120);
	assert.equal(first.flowPct, 2.03);
	assert.equal(first.td2, 78.4);
	assert.equal(first.strength, 96);
	assert.equal(first.stop, false);
	assert.equal(first.totalStops, 0);
});

test('parseLog: хвосты 2.2 и крепость хвостов', () => {
	const parsed = parseLog(fs.readFileSync(path.join(FIXTURES, '2.2-tails.csv')));
	assert.equal(parsed.meta.version, 2.2);
	assert.equal(parsed.rows.length, 4);
	assert.equal(parsed.rows[0].stage, 4);
	assert.equal(parsed.rows[0].strength, 45);
	assert.equal(parsed.rows[0].td2, 90.2);
});

test('parseLog: битые и пустые строки попадают в gaps, а не теряются', () => {
	const text = [
		'V;2.3',
		'H;0,06',
		'Этап;Время;Т.отбора;Клапан открыт;Период;Скорость отбора;Давление;Давление в кубе;ТД1;ТД2;ТД1 коррекция;ТД2 коррекция;ГУО, с;УО, с;СУО, с;Спиртуозность;Остановка;Всего остановок;Упреждений',
		'',
		'1;0:00:00;0,00;9,40;100;9,40%;741,3;751,3;77,50;83,19;78,14;83,49;0000;0000;0000;44,0;0;0;0',
		'1;сломано;0;1;1;1%;1;1;1;1;1;1;0;0;0;1;0;0;0',
		'1;0:02:00;0,00;9,40;100',
		'9;0:03:00;0,00;9,40;100;9,40%;741,3;751,3;77,50;83,19;78,14;83,49;0000;0000;0000;44,0;0;0;0'
	].join('\r\n');

	const parsed = parseLog(text);
	assert.equal(parsed.rows.length, 2);
	assert.equal(parsed.gaps.length, 2);
	assert.deepEqual(
		parsed.gaps.map((gap) => gap.reason),
		['bad_time', 'columns_5']
	);
	// Код 9 — не ошибка парсера: семантику стадий задаёт stageMap, а не парсер.
	assert.equal(parsed.rows[1].stage, 9);
});

test('parseLog: без заголовка используется документированный порядок колонок', () => {
	const text = [
		'V;2.3',
		'1;0:00:00;0,00;9,40;100;9,40%;741,3;751,3;77,50;83,19;78,14;83,49;0000;0000;0000;44,0;0;0;0'
	].join('\n');
	const parsed = parseLog(text);
	assert.equal(parsed.rows.length, 1);
	assert.ok(parsed.warnings.includes('header_missing'));
	assert.ok(parsed.warnings.includes('header_missing') && parsed.headerFound);
});

test('parseLog: лог без строк даёт warning no_rows', () => {
	const parsed = parseLog('V;2.3\nH;0,06\n');
	assert.equal(parsed.rows.length, 0);
	assert.ok(parsed.warnings.includes('no_rows'));
});
