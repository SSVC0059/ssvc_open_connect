import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultProfile } from '../../../packages/rectification/src/index.js';
import { buildExpectedPlan, compare, DEFAULT_THRESHOLDS } from '../compare.mjs';

function planFor(overrides = {}) {
	const profile = { ...createDefaultProfile(), ...overrides };
	return { profile, plan: buildExpectedPlan(profile) };
}

/** RunRecord из плана: фактическое = план × factor для каждой стадии. */
function runFromPlan(plan, { factor = 1.05, stageFactor = {}, anomalies = {}, quality = {} } = {}) {
	const stages = [];
	for (const [label, expected] of Object.entries(plan.stages)) {
		if (!expected.durationSec && !expected.volumeMl) continue;
		const k = stageFactor[label] ?? factor;
		stages.push({
			code: Object.keys(plan.stages).indexOf(label) + 1,
			label,
			rows: 10,
			durationSec: Math.round(expected.durationSec * k),
			volumeMl: Number(((expected.volumeMl ?? 0) * k).toFixed(1)),
			flowMlh: expected.flowMlh,
			strengthAvg: expected.strength,
			td2End: expected.finishTemp > 0 ? expected.finishTemp : 85,
			stops: 0
		});
	}
	return {
		runId: 'synthetic-run',
		version: 2.3,
		stageMap: { 1: 'heads', 2: 'late_heads', 3: 'hearts', 4: 'tails' },
		stages,
		totals: {
			durationSec: stages.reduce((sum, stage) => sum + stage.durationSec, 0),
			volumeMl: Number(stages.reduce((sum, stage) => sum + stage.volumeMl, 0).toFixed(1))
		},
		events: { stopRows: anomalies.stopRows ?? 0 },
		quality: { valid: true, gaps: [], notes: [], ...quality }
	};
}

test('buildExpectedPlan: стадии, таймеры и допущения D4', () => {
	const { profile, plan } = planFor({ tails: { percent: 5, enabled: true, targetFlowMlh: 1500, strengthPct: 45 } });
	assert.equal(plan.feasible, true);
	assert.ok(plan.stages.heads.durationSec > 0);
	assert.ok(plan.stages.heads.volumeMl > 0);
	assert.ok(plan.stages.tails.volumeMl > 0);
	assert.equal(plan.stages.tails.strength, 45);
	assert.equal(plan.stages.heads.strength, 96);
	assert.equal(plan.stages.hearts.finishTemp, profile.ssvcSettings.hearts_finish_temp);
	assert.ok(plan.totals.durationSec > 0);
});

test('compare: факт в допуске → ok и метрики near zero', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan, { factor: 1.03, stageFactor: { late_heads: 1.02 } });
	const diff = compare(run, plan);

	assert.equal(diff.rows.length, 3, 'хвосты выключены — стадия не сравнивается');
	assert.equal(diff.classification, 'ok');
	assert.ok(diff.rows.every((row) => row.status === 'ok'));
	assert.ok(Math.abs(diff.metrics.durationMapePct) < 5);
	assert.ok(Math.abs(diff.metrics.volumeMapePct) < 5);
	assert.equal(diff.anomalies.length, 0);
});

test('compare: большое расхождение без аномалий → model_error', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan, { stageFactor: { hearts: 0.5 } });
	const diff = compare(run, plan);

	assert.equal(diff.classification, 'model_error');
	const hearts = diff.rows.find((row) => row.label === 'hearts');
	assert.equal(hearts.status, 'mismatch');
	assert.ok(hearts.reasons.some((reason) => reason.includes('длительность')));
	assert.ok(diff.evidence.some((item) => item.startsWith('hearts:')));
});

test('compare: расхождение при стопах в логе → run_anomaly', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan, { stageFactor: { hearts: 0.5 }, anomalies: { stopRows: 2 } });
	const diff = compare(run, plan);

	assert.equal(diff.classification, 'run_anomaly');
	assert.ok(diff.anomalies.some((item) => item.includes('стопы')));
});

test('compare: гэпы относят прогон к run_anomaly, а заметки о данных — нет', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan, {
		stageFactor: { heads: 2 },
		quality: { gaps: [{ line: 4, reason: 'bad_time' }], notes: ['нет измеренных объёмов'] }
	});
	const diff = compare(run, plan);

	assert.equal(diff.classification, 'run_anomaly');
	assert.ok(diff.anomalies.some((item) => item.includes('пропущено строк')));
	// Заметки о качестве данных не объясняют расхождение и не делают прогон
	// аномальным: иначе model_error недостижим при любом замечании.
	assert.ok(!diff.anomalies.some((item) => item.includes('нет измеренных объёмов')));
});

test('compare: невалидный прогон с расхождениями → data_quality, без расхождений → data_insufficient', () => {
	const { plan } = planFor();
	const withMismatch = runFromPlan(plan, { stageFactor: { hearts: 0.5 } });
	withMismatch.quality.valid = false;
	assert.equal(compare(withMismatch, plan).classification, 'data_quality');

	const withoutMismatch = runFromPlan(plan);
	withoutMismatch.quality.valid = false;
	assert.equal(compare(withoutMismatch, plan).classification, 'data_insufficient');
});

test('compare: стадия плана отсутствует в логе → missing_run', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan);
	run.stages = run.stages.filter((stage) => stage.label !== 'late_heads');
	const diff = compare(run, plan);

	const missing = diff.rows.find((row) => row.label === 'late_heads');
	assert.equal(missing.status, 'missing_run');
	assert.equal(diff.classification, 'model_error');
});

test('compare: пороги переопределяются', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan, { factor: 1.1 });
	const strict = compare(run, plan, { durationPct: 5 });
	const loose = compare(run, plan, { durationPct: 50 });

	assert.equal(strict.classification, 'model_error');
	assert.equal(loose.classification, 'ok');
	assert.equal(DEFAULT_THRESHOLDS.durationPct, 15);
});

test('compare: крепость куба тела сравнивается с остатком плана, продукт 96 % не используется', () => {
	const { plan } = planFor({ ssvcSettings: { ...createDefaultProfile().ssvcSettings, valve_bw: [7000, 12000, 7000], hearts_finish_temp: 0 } });
	const run = runFromPlan(plan);
	const hearts = run.stages.find((stage) => stage.label === 'hearts');
	// «Спиртуозность» журнала = крепость куба: ставим её равной остатку плана.
	hearts.cubeStrengthEnd = plan.residualFortress;
	hearts.strengthAvg = 96; // измеренной крепости продукта в журнале нет
	const diff = compare(run, plan);
	const row = diff.rows.find((item) => item.label === 'hearts');
	assert.equal(row.strengthBasis.kind, 'cube_residual');
	assert.equal(row.strengthBasis.expected, plan.residualFortress);
	assert.equal(row.status, 'ok', 'совпадение с остатком — не mismatch');

	// Сильное расхождение с остатком — mismatch с причиной «крепость куба».
	hearts.cubeStrengthEnd = plan.residualFortress + 10;
	const diff2 = compare(run, plan);
	const row2 = diff2.rows.find((item) => item.label === 'hearts');
	assert.equal(row2.status, 'mismatch');
	assert.ok(row2.reasons.some((reason) => reason.includes('крепость куба')));
});

test('compare: температура конца берётся из ТД2 коррекция', () => {
	const { plan } = planFor({ ssvcSettings: { ...createDefaultProfile().ssvcSettings, hearts_finish_temp: 96 } });
	const run = runFromPlan(plan);
	const hearts = run.stages.find((stage) => stage.label === 'hearts');
	hearts.td2End = 96 - 5; // сырая далеко от цели
	hearts.td2CorrectionEnd = 96; // исправленная — точно в цели
	const diff = compare(run, plan);
	const row = diff.rows.find((item) => item.label === 'hearts');
	assert.equal(row.delta.tempEnd, 0);
	assert.equal(row.status, 'ok');
});

test('compare: стадия есть в логе, но план её не считает → unplanned_stage, не молчание', () => {
	const { plan } = planFor({ late_heads: { percent: 0, enabled: true, targetFlowMlh: 150 } });
	const run = runFromPlan(plan);
	run.stages.push({
		code: 2,
		label: 'late_heads',
		rows: 5,
		durationSec: 240,
		volumeMl: null,
		flowMlh: 0,
		strengthAvg: 72,
		td2End: 80,
		stops: 0
	});
	const diff = compare(run, plan);
	const row = diff.rows.find((item) => item.label === 'late_heads');
	assert.equal(row.status, 'unplanned_stage');
	assert.ok(row.reasons[0].includes('план её не считает'));
	assert.equal(diff.classification, 'ok', 'unplanned_stage не делает прогон ошибочным');
});

test('compare: ошибка плана помечается плашкой (planInvalid)', () => {
	const emptyProfile = { ...createDefaultProfile(), ssvcSettings: { ...createDefaultProfile().ssvcSettings, valve_bw: [6000, 12655, 0] }, late_heads: { percent: 2, enabled: true, targetFlowMlh: 150 } };
	const plan = buildExpectedPlan(emptyProfile);
	assert.equal(plan.feasible, false);
	const run = runFromPlan(plan);
	const diff = compare(run, plan);
	assert.equal(diff.planInvalid, true);
	assert.ok(diff.planErrors.includes('VALVE_BW_INVALID'));
});
