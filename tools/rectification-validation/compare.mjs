/**
 * Сравнение фактического прогона (RunRecord) с планом модели.
 *
 * План строится той же моделью `@ssvc/rectification`, что у интерфейса и MCP,
 * поэтому расхождение — это либо ошибка модели, либо аномалия прогона.
 * Классификация намеренно консервативная: при любых признаках аномалии
 * (стоп, гэп в логе, пауза) прогон относится к `run_anomaly`, а не к `model_error`.
 *
 * Важно: заметки о КАЧЕСТВЕ ДАННЫХ (`quality.notes`) не делают прогон аномальным.
 * Они ограничивают доверие к сравнению (например, «объём неполный»), но не
 * объясняют расхождение. Иначе `model_error` недостижим, пока в логе есть хоть
 * одно замечание, и главная задача инструмента перестаёт работать.
 *
 * «Спиртуозность» в журнале — расчётная крепость КУБА по ТД2 (D2), а не
 * измеренная крепость продукта. Поэтому сравнивается она с остатком плана
 * (`analytics.residualFortress`), а не с 96 %/45 %.
 */

import { DistillationCycleModel } from '../../packages/rectification/src/index.js';

export const DEFAULT_THRESHOLDS = Object.freeze({
	durationPct: 15,
	durationMinSec: 600,
	volumePct: 15,
	tempC: 1.0,
	strengthPct: 2.0
});

const STAGES = ['heads', 'late_heads', 'hearts', 'tails'];

/** План модели в форме, пригодной для сравнения со стадиями лога. */
export function buildExpectedPlan(profile) {
	const result = new DistillationCycleModel().calculateProcess(profile);
	const analytics = result.analytics;

	const stage = (label, timer, volume, flow, extra = {}) => ({
		label,
		durationSec: Number.isFinite(timer) ? timer : null,
		volumeMl: Number.isFinite(volume) ? volume : null,
		flowMlh: Number.isFinite(flow) ? flow : null,
		...extra
	});

	const stages = {
		heads: stage('heads', analytics.timers.heads, analytics.fractions.headsMl, analytics.flows.heads, {
			strength: 96
		}),
		late_heads: stage(
			'late_heads',
			analytics.timers.late_heads,
			analytics.fractions.lateHeadsMl,
			analytics.flows.late_heads,
			{ strength: 96 }
		),
		hearts: stage('hearts', analytics.timers.hearts, analytics.fractions.heartsMl, analytics.flows.hearts, {
			// Температура конца тела — по кубу/ТД2, как в профиле (D2).
			finishTemp: profile?.ssvcSettings?.hearts_finish_temp ?? null,
			strength: 96
		}),
		tails: stage('tails', analytics.timers.tails, analytics.fractions.tailsMl, analytics.flows.tails, {
			// Крепость хвостов — допущение D4: явное значение или 45 %.
			strength: profile?.tails?.strengthPct ?? 45
		})
	};

	const volumeSum = STAGES.reduce((sum, key) => sum + (stages[key].volumeMl ?? 0), 0);

	return {
		feasible: analytics.feasible !== false,
		issues: analytics.issues ?? [],
		stabilizationSec: analytics.stabilizationSec ?? 0,
		// Крепость остатка в кубе после всех включённых стадий — то, с чем
		// сопоставима «Спиртуозность» журнала на конце тела (D2).
		residualFortress: Number.isFinite(analytics.residualFortress) ? analytics.residualFortress : null,
		residueMl: Number.isFinite(analytics.residueMl) ? analytics.residueMl : null,
		stages,
		totals: {
			durationSec: analytics.timers.total_process,
			volumeMl: Number(volumeSum.toFixed(1))
		}
	};
}

function pctDelta(actual, expected) {
	if (!Number.isFinite(actual) || !Number.isFinite(expected) || expected === 0) return null;
	return Number((((actual - expected) / expected) * 100).toFixed(1));
}

function absDelta(actual, expected) {
	if (!Number.isFinite(actual) || !Number.isFinite(expected)) return null;
	return Number((actual - expected).toFixed(2));
}

function compareStage(label, actual, expected, thresholds, evidence, planResidualFortress = null) {
	const durationPct = pctDelta(actual?.durationSec, expected?.durationSec);
	const durationSec = absDelta(actual?.durationSec, expected?.durationSec);
	const volumePct = pctDelta(actual?.volumeMl, expected?.volumeMl);
	const flowPct = pctDelta(actual?.flowMlh, expected?.flowMlh);
	// Температура конца: устройство живёт по исправленной ТД2, сырая может
	// отличаться на 0.5–0.7 °C при низком атмосферном давлении.
	const tempEnd = absDelta(
		actual?.td2CorrectionEnd ?? actual?.td2End,
		expected?.finishTemp > 0 ? expected.finishTemp : null
	);

	const reasons = [];
	if (
		durationPct !== null &&
		Math.abs(durationPct) > thresholds.durationPct &&
		Math.abs(durationSec) > thresholds.durationMinSec
	) {
		reasons.push(`длительность ${durationPct > 0 ? '+' : ''}${durationPct} %`);
	}
	if (volumePct !== null && Math.abs(volumePct) > thresholds.volumePct) {
		reasons.push(`объём ${volumePct > 0 ? '+' : ''}${volumePct} %`);
	}
	if (tempEnd !== null && Math.abs(tempEnd) > thresholds.tempC) {
		reasons.push(`T конца ${tempEnd > 0 ? '+' : ''}${tempEnd} °C`);
	}
	// Крепость продукта журнал не измеряет: колонка «Спиртуозность» — крепость
	// куба. Для тела сравниваем её с остатком плана; для остальных стадий
	// сравнения крепости нет вовсе.
	if (label === 'hearts') {
		const strengthPct = absDelta(actual?.cubeStrengthEnd ?? actual?.strengthEnd, planResidualFortress);
		if (strengthPct !== null && Math.abs(strengthPct) > thresholds.strengthPct) {
			reasons.push(`крепость куба ${strengthPct > 0 ? '+' : ''}${strengthPct} об.%`);
		}
	}
	if (reasons.length) {
		evidence.push(`${label}: ${reasons.join(', ')} (строк лога: ${actual?.rows ?? 0}).`);
	}

	const strengthBasis =
		label === 'hearts' && Number.isFinite(planResidualFortress)
			? { kind: 'cube_residual', expected: planResidualFortress }
			: { kind: 'not_measured', expected: null };

	return {
		label,
		actual: actual ?? null,
		expected,
		delta: {
			durationSec,
			durationPct,
			volumePct,
			flowPct,
			tempEnd,
			strengthPct:
				strengthBasis.kind === 'cube_residual'
					? absDelta(actual?.cubeStrengthEnd ?? actual?.strengthEnd, strengthBasis.expected)
					: null
		},
		strengthBasis,
		reasons,
		status: reasons.length ? 'mismatch' : 'ok'
	};
}

/**
 * @param {object} runRecord
 * @param {object} expectedPlan
 * @param {Partial<typeof DEFAULT_THRESHOLDS>} [thresholds]
 */
export function compare(runRecord, expectedPlan, thresholds = {}) {
	const limits = { ...DEFAULT_THRESHOLDS, ...thresholds };
	const byLabel = new Map(runRecord.stages.filter((stage) => stage.label).map((stage) => [stage.label, stage]));
	const evidence = [];
	const rows = [];

	for (const label of STAGES) {
		const actual = byLabel.get(label) ?? null;
		const expected = expectedPlan.stages[label] ?? null;
		// Отключённая в профиле стадия не участвует в сравнении.
		const expectedActive = Boolean(expected && (expected.durationSec || expected.volumeMl));
		if (!actual && !expectedActive) continue;
		if (!actual) {
			rows.push({
				label,
				actual: null,
				expected,
				delta: {},
				strengthBasis: { kind: 'not_measured', expected: null },
				reasons: ['стадия есть в плане, но не найдена в логе'],
				status: 'missing_run'
			});
			continue;
		}
		if (!expectedActive) {
			// Стадия реально шла, но план её не считает (0 объёма/времени).
			// Раньше такая строка молча исчезала из отчёта — читатель не знал
			// ни что стадия была, ни что план её не учёл.
			rows.push({
				label,
				actual,
				expected: expected ?? null,
				delta: {},
				strengthBasis: { kind: 'not_measured', expected: null },
				reasons: [
					expected
						? 'стадия есть в логе, но план её не считает (0 объёма/времени — проверьте valve_bw и enabled)'
						: 'стадия есть в логе, но не запланирована моделью'
				],
				status: 'unplanned_stage'
			});
			continue;
		}
		rows.push(compareStage(label, actual, expected, limits, evidence, expectedPlan.residualFortress ?? null));
	}

	const comparable = rows.filter((row) => row.status === 'ok' || row.status === 'mismatch');
	const durationErrors = comparable
		.map((row) => row.delta.durationPct)
		.filter((value) => value !== null);
	const volumeErrors = comparable.map((row) => row.delta.volumePct).filter((value) => value !== null);
	const mape = (values) =>
		values.length ? Number((values.reduce((sum, value) => sum + Math.abs(value), 0) / values.length).toFixed(1)) : null;
	const bias = (values) =>
		values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1)) : null;

	// Аномалии прогона — только события: стопы, гэпы, паузы. Замечания о
	// качестве данных сюда не попадают (см. шапку файла): они не объясняют
	// расхождение, а всего лишь ограничивают доверие к сравнению.
	const anomalies = [];
	if (runRecord.events?.stopRows > 0) anomalies.push(`стопы в логе: ${runRecord.events.stopRows}`);
	if (runRecord.events?.list?.some((event) => event.kind === 'stop_start')) {
		anomalies.push(`остановки отбора: ${runRecord.events.list.filter((event) => event.kind === 'stop_start').length}`);
	}
	if (runRecord.quality?.gaps?.length) anomalies.push(`пропущено строк: ${runRecord.quality.gaps.length}`);
	// Рост скорости внутри стадии — вмешательство оператора. Это объясняет
	// расхождение с планом, поэтому прогон относится к run_anomaly, а не к
	// ошибке модели.
	const manualChanges = runRecord.quality?.manualSpeedChanges ?? [];
	if (manualChanges.length) {
		anomalies.push(
			`вмешательств в скорость: ${manualChanges.length} (первое — ${manualChanges[0].flowPctBefore} → ${manualChanges[0].flowPctAfter} %)`
		);
	}

	// Незавершённые стадии, которые шли в логе, но не попали в план, — не
	// ошибка модели: план мог быть невыполнимым. Это отдельный вид строки.
	const mismatches = rows.filter((row) => row.status === 'mismatch' || row.status === 'missing_run');
	const planErrors = (expectedPlan.issues ?? []).filter((issue) => issue.severity === 'error');

	let classification = 'ok';
	if (!runRecord.quality?.valid && mismatches.length) classification = 'data_quality';
	else if (!runRecord.quality?.valid) classification = 'data_insufficient';
	else if (mismatches.length && anomalies.length) classification = 'run_anomaly';
	else if (mismatches.length) classification = 'model_error';

	const totals = {
		actual: runRecord.totals,
		expected: expectedPlan.totals,
		delta: {
			durationPct: pctDelta(runRecord.totals?.durationSec, expectedPlan.totals?.durationSec),
			volumePct: pctDelta(runRecord.totals?.volumeMl, expectedPlan.totals?.volumeMl)
		}
	};

	return {
		runId: runRecord.runId,
		version: runRecord.version,
		versionFull: runRecord.versionFull ?? null,
		stageMap: runRecord.stageMap,
		stageMapSource: runRecord.stageMapSource ?? null,
		thresholds: limits,
		rows,
		totals,
		metrics: {
			durationMapePct: mape(durationErrors),
			durationBiasPct: bias(durationErrors),
			volumeMapePct: mape(volumeErrors),
			volumeBiasPct: bias(volumeErrors),
			comparedStages: comparable.length
		},
		classification,
		anomalies,
		planInvalid: planErrors.length > 0,
		planErrors: planErrors.map((issue) => issue.code),
		evidence,
		issues: expectedPlan.issues ?? [],
		quality: runRecord.quality
	};
}
