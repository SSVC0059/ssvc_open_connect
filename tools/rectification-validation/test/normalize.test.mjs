import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLog } from '../parseLog.mjs';
import { normalize, STAGE_VALVE } from '../normalize.mjs';

const HEADER = [
	'V;2.3',
	'H;0,06',
	'PRE;0',
	'V1;10000',
	'V2;12000',
	'V3;7000',
	'Этап;Время;Т.отбора;Клапан открыт;Период;Скорость отбора;Давление;Давление в кубе;ТД1;ТД2;ТД1 коррекция;ТД2 коррекция;ГУО, с;УО, с;СУО, с;Спиртуозность;Остановка;Всего остановок;Упреждений'
].join('\n');

/** Строка лога; время в минутах, открытие/период в секундах. */
function row({ stage, minute, open, period, strength = '96,0', stop = 0, td2 = '80,00' }) {
	const h = Math.floor(minute / 60);
	const m = minute % 60;
	const time = `${h}:${String(m).padStart(2, '0')}:00`;
	const pct = ((open / period) * 100).toFixed(2).replace('.', ',');
	return [
		stage,
		time,
		'0,00',
		String(open).replace('.', ','),
		String(period),
		`${pct}%`,
		'741,3',
		'751,3',
		'77,50',
		td2,
		'78,14',
		'83,49',
		'0000',
		'0000',
		'0000',
		strength,
		String(stop),
		String(stop ? 1 : 0),
		'0'
	].join(';');
}

function stage1Rows(count) {
	return Array.from({ length: count }, (_, index) =>
		row({ stage: 1, minute: index, open: 10, period: 100 })
	);
}

test('normalize: 5 минут, open=10/period=100, V1=10000 → 1000 мл/ч и 83,3 мл', () => {
	const parsed = parseLog([HEADER, ...stage1Rows(6)].join('\n'));
	const run = normalize(parsed, {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { run_id: 'synthetic', stageMap: { 1: 'heads' } }
	});

	assert.equal(run.runId, 'synthetic');
	assert.equal(run.stages.length, 1);

	const heads = run.stages[0];
	assert.equal(heads.label, 'heads');
	assert.equal(heads.code, 1);
	assert.equal(heads.rows, 6);
	assert.equal(heads.startSec, 0);
	assert.equal(heads.endSec, 300);
	assert.equal(heads.durationSec, 300);
	assert.equal(heads.flowMlh, 1000);
	assert.equal(heads.volumeMl, 83.3);
	assert.equal(heads.strengthAvg, 96);
	assert.equal(run.totals.durationSec, 300);
	assert.equal(run.totals.volumeMl, 83.3);
	assert.equal(run.quality.valid, true);
	assert.equal(run.quality.volumeReliable, true);
});

test('normalize: границы стадий по смене кода Этап, отсутствующие стадии помечены', () => {
	const rows = [
		...Array.from({ length: 3 }, (_, i) => row({ stage: 1, minute: i, open: 10, period: 100 })),
		...Array.from({ length: 3 }, (_, i) => row({ stage: 2, minute: 3 + i, open: 3, period: 60 }))
	];
	const run = normalize(parseLog([HEADER, ...rows].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 1: 'heads', 2: 'late_heads' } }
	});

	assert.deepEqual(
		run.stages.map((stage) => stage.label),
		['heads', 'late_heads']
	);
	assert.equal(run.stages[0].durationSec, 120);
	assert.equal(run.stages[1].startSec, 180);
	assert.equal(run.stages[1].durationSec, 120);
	assert.deepEqual(run.quality.missingStages, ['hearts', 'tails']);
	assert.equal(run.quality.valid, true);
});

test('normalize: неизвестный код стадии не угадывается и обнуляет объём', () => {
	const rows = Array.from({ length: 3 }, (_, i) => row({ stage: 7, minute: i, open: 10, period: 100 }));
	const run = normalize(parseLog([HEADER, ...rows].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 1: 'heads' } }
	});

	assert.deepEqual(run.quality.unknownStages, [7]);
	assert.equal(run.stages[0].label, null);
	assert.equal(run.stages[0].volumeMl, null);
	assert.equal(run.quality.volumeReliable, false);
	assert.equal(run.totals.volumeMl, null);
});

test('normalize: без stageMap прогон невалиден, стадии остаются кодами', () => {
	const run = normalize(parseLog([HEADER, ...stage1Rows(2)].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: {}
	});

	assert.equal(run.quality.valid, false);
	assert.equal(run.quality.stageMapMissing, true);
	assert.equal(run.stages[0].label, null);
	assert.ok(run.quality.notes.some((note) => note.includes('stageMap')));
});

test('normalize: без профиля прогон невалиден', () => {
	const run = normalize(parseLog([HEADER, ...stage1Rows(2)].join('\n')), {
		profile: null,
		run: { stageMap: { 1: 'heads' } }
	});

	assert.equal(run.quality.valid, false);
	assert.equal(run.quality.profileMissing, true);
	assert.ok(run.quality.notes.some((note) => note.includes('profile.json')));
});

test('normalize: стопы в логе считаются по строкам и итогу', () => {
	const rows = [
		row({ stage: 3, minute: 0, open: 2, period: 10, stop: 1 }),
		row({ stage: 3, minute: 1, open: 2, period: 10 }),
		row({ stage: 3, minute: 2, open: 2, period: 10 })
	];
	const run = normalize(parseLog([HEADER, ...rows].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 3: 'hearts' } }
	});

	assert.equal(run.stages[0].stops, 1);
	assert.equal(run.events.stopRows, 1);
});

test('STAGE_VALVE: головы — V1, подголовники — V3, тело — V2, хвосты — V3', () => {
	assert.deepEqual(STAGE_VALVE, { heads: 'v1', late_heads: 'v3', hearts: 'v2', tails: 'v3' });
});
