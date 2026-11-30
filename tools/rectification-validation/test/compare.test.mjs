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

test('compare: гэпы и заметки качества относят прогон к run_anomaly', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan, {
		stageFactor: { heads: 2 },
		quality: { gaps: [{ line: 4, reason: 'bad_time' }], notes: ['нет измеренных объёмов'] }
	});
	const diff = compare(run, plan);

	assert.equal(diff.classification, 'run_anomaly');
	assert.ok(diff.anomalies.some((item) => item.includes('пропущено строк')));
	assert.ok(diff.anomalies.some((item) => item.includes('нет измеренных объёмов')));
});

test('compare: невалидный прогон → data_quality', () => {
	const { plan } = planFor();
	const run = runFromPlan(plan);
	run.quality.valid = false;
	const diff = compare(run, plan);

	assert.equal(diff.classification, 'data_quality');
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
