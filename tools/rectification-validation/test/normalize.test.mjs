import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLog } from '../parseLog.mjs';
import { normalize, STAGE_VALVE, inferStageMap } from '../normalize.mjs';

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

test('inferStageMap: 2 кода — 2.2 (головы/тело), 3 кода — по длительности средней', () => {
	const header = HEADER;
	const line = (stage, minute, open = 2, period = 10) => {
		const time = `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}:00`;
		return [stage, time, '0,00', String(open).replace('.', ','), String(period), '20%', '741,3', '751,3',
			'77,50', '80,00', '78,14', '80,10', '0000', '0000', '0000', '40,0', '0', '0', '0'].join(';');
	};
	const build = (spec) => {
		const rows = [];
		let minute = 0;
		for (const [stage, minutes] of spec) {
			for (let i = 0; i < minutes; i += 1) rows.push(line(stage, minute + i));
			minute += minutes;
		}
		return parseLog([header, ...rows].join('\n'));
	};

	assert.deepEqual(inferStageMap(build([[1, 30], [2, 60]])), { 1: 'heads', 2: 'hearts' });
	// Короткая средняя стадия — подголовники 2.3.
	assert.deepEqual(inferStageMap(build([[1, 30], [2, 4], [3, 60]])), {
		1: 'heads',
		2: 'late_heads',
		3: 'hearts'
	});
	// Длинная средняя — тело, последняя — хвосты.
	assert.deepEqual(inferStageMap(build([[1, 30], [2, 60], [3, 20]])), {
		1: 'heads',
		2: 'hearts',
		3: 'tails'
	});
	assert.deepEqual(inferStageMap(build([[1, 30], [2, 4], [3, 60], [4, 20]])), {
		1: 'heads',
		2: 'late_heads',
		3: 'hearts',
		4: 'tails'
	});
	assert.equal(inferStageMap(build([[1, 5], [2, 5], [3, 5], [4, 5], [5, 5]])), null);
});

test('normalize: частичный объём — V3=0 не обнуляет итог по известным стадиям', () => {
	const header = HEADER.replace('V3;7000', 'V3;0');
	const rows = [
		...Array.from({ length: 4 }, (_, i) => row({ stage: 1, minute: i, open: 10, period: 100 })),
		...Array.from({ length: 2 }, (_, i) => row({ stage: 2, minute: 4 + i, open: 2, period: 40 })),
		...Array.from({ length: 6 }, (_, i) => row({ stage: 3, minute: 6 + i, open: 3, period: 6 }))
	];
	const run = normalize(parseLog([header, ...rows].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 1: 'heads', 2: 'late_heads', 3: 'hearts' } }
	});

	assert.equal(run.stages[1].volumeMl, null, 'подголовники без V3');
	assert.ok(run.stages[2].volumeMl > 0, 'тело посчитано');
	assert.ok(run.totals.volumeMl > 0, 'итог по известным стадиям, а не null');
	assert.equal(run.quality.volumePartial, true);
	assert.equal(run.quality.volumeReliable, false);
	assert.deepEqual(run.quality.stagesWithoutVolume, ['late_heads']);
	assert.ok(run.quality.notes.some((note) => note.includes('late_heads')));
});

test('normalize: объём по счётчикам клапанов и расхождение с трапецией', () => {
	const rows = [
		...Array.from({ length: 4 }, (_, i) => row({ stage: 1, minute: i, open: 10, period: 100 }))
	];
	// ГУО: 600 с открытия при V1=10000 → 1666.7 мл; трапеция даёт столько же
	// только если открытие постоянно. Ставим счётчики вручную.
	const lines = rows.slice();
	const cells = (i) => lines[i].split(';');
	// строка 0: ГУО 0; строка 3: ГУО 600
	{
		const c = cells(3);
		c[12] = '0600';
		lines[3] = c.join(';');
	}
	const run = normalize(parseLog([HEADER, ...lines].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 1: 'heads' } }
	});

	const heads = run.stages[0];
	assert.equal(heads.volumeByCountersMl, 1666.7);
	assert.ok(heads.volumeMl > 0);
	assert.ok(Number.isFinite(run.quality.volumeCountersMismatchPct));
});

test('normalize: предекремент распознаётся по приросту warning и снижению открытия', () => {
	const rows = [
		row({ stage: 3, minute: 0, open: 2, period: 10 }),
		row({ stage: 3, minute: 1, open: 2, period: 10 }),
		row({ stage: 3, minute: 2, open: 1.5, period: 10 }),
		row({ stage: 3, minute: 3, open: 1.5, period: 10 })
	];
	// warning только в строке 2 (индекс 2) — вместе со снижением открытия.
	const cells = rows[2].split(';');
	cells[18] = '1';
	rows[2] = cells.join(';');

	const run = normalize(parseLog([HEADER, ...rows].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 3: 'hearts' } }
	});

	assert.equal(run.events.predec.length, 1);
	const event = run.events.predec[0];
	assert.equal(event.openBefore, 2);
	assert.equal(event.openAfter, 1.5);
	assert.equal(run.events.list.filter((item) => item.kind === 'predec').length, 1);
});

test('normalize: профиль сверяется с метаданными лога', () => {
	const parsed = parseLog([HEADER, ...stage1Rows(3)].join('\n'));
	// В журнале PRE;0, а в профиле predec=13 — расхождение; valve_bw[0] тоже.
	const mismatched = normalize(parsed, {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5, ssvcSettings: { hyst: 0.25, predec: 13, valve_bw: [9000, 12000, 7000] } },
		run: { stageMap: { 1: 'heads' } }
	});
	assert.ok(mismatched.quality.profileMismatches.some((item) => item.field === 'hyst'));
	assert.ok(mismatched.quality.profileMismatches.some((item) => item.field === 'predec'));
	assert.ok(mismatched.quality.profileMismatches.some((item) => item.field === 'valve_bw[0]'));
	assert.ok(mismatched.quality.notes.some((note) => note.includes('Профиль не совпадает')));

	const matched = normalize(parsed, {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5, ssvcSettings: { hyst: 0.06, predec: 0, valve_bw: [10000, 12000, 7000] } },
		run: { stageMap: { 1: 'heads' } }
	});
	assert.deepEqual(matched.quality.profileMismatches, []);
});

test('normalize: нерегулярный интервал помечается', () => {
	const rows = [
		row({ stage: 1, minute: 0, open: 2, period: 10 }),
		row({ stage: 1, minute: 1, open: 2, period: 10 }),
		row({ stage: 1, minute: 2, open: 2, period: 10 }),
		// Пропуск: следующая строка через 3 минуты вместо одной.
		row({ stage: 1, minute: 5, open: 2, period: 10 })
	];
	const run = normalize(parseLog([HEADER, ...rows].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 1: 'heads' } }
	});

	assert.equal(run.quality.irregularIntervals.length, 1);
	assert.equal(run.quality.irregularIntervals[0].dt, 180);
});

test('normalize: рост скорости внутри стадии — вмешательство, а не плановая формула', () => {
	const rows = [
		row({ stage: 3, minute: 0, open: 1, period: 4 }),
		row({ stage: 3, minute: 1, open: 1, period: 4 }),
		row({ stage: 3, minute: 2, open: 3.2, period: 4 }),
		row({ stage: 3, minute: 3, open: 3.2, period: 4 }),
		// Снижение — не вмешательство: формула и предекремент только снижают.
		row({ stage: 3, minute: 4, open: 2, period: 4 })
	];
	const run = normalize(parseLog([HEADER, ...rows].join('\n')), {
		profile: { volumeL: 18, strengthVol: 40, powerKw: 2.5 },
		run: { stageMap: { 3: 'hearts' } }
	});

	assert.equal(run.quality.manualSpeedChanges.length, 1);
	const change = run.quality.manualSpeedChanges[0];
	assert.equal(change.flowPctBefore, 25);
	assert.equal(change.flowPctAfter, 80);
	assert.equal(change.timeSec, 120);
	assert.ok(run.quality.notes.some((note) => note.includes('Рост скорости внутри стадии')));
});
