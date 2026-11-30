/**
 * Нормализация разобранного лога в `RunRecord` для сравнения с планом модели.
 *
 * Смысл кодов `Этап` берётся из `run.json` (`stageMap`), а не угадывается:
 * разные прошивки/режимы нумеруют стадии по-разному. Пропускная способность
 * клапана стадии берётся из метаданных лога (`V1`, `V2`, `V3`) по правилу
 * плана: головы — V1, подголовники — V3, тело — V2, хвосты — V3.
 */

/** Стадия плана → клапан, которым она отбирается (см. `VALVE_INDEX`). */
export const STAGE_VALVE = Object.freeze({
	heads: 'v1',
	late_heads: 'v3',
	hearts: 'v2',
	tails: 'v3'
});

const DEFAULT_STAGE_ORDER = ['heads', 'late_heads', 'hearts', 'tails'];

function mean(values) {
	const finite = values.filter((value) => Number.isFinite(value));
	if (!finite.length) return null;
	return finite.reduce((sum, value) => sum + value, 0) / finite.length;
}

function lastFinite(values) {
	for (let i = values.length - 1; i >= 0; i -= 1) {
		if (Number.isFinite(values[i])) return values[i];
	}
	return null;
}

function firstFinite(values) {
	for (const value of values) {
		if (Number.isFinite(value)) return value;
	}
	return null;
}

function stageCapacity(meta, label) {
	const key = STAGE_VALVE[label];
	if (!key) return null;
	const value = meta[key];
	return Number.isFinite(value) && value > 0 ? value : null;
}

function buildStageSegment(code, label, rows, meta, { valveByStage } = {}) {
	const valveKey = valveByStage?.[label] ?? STAGE_VALVE[label] ?? null;
	const capacity =
		valveKey && Number.isFinite(meta[valveKey]) && meta[valveKey] > 0 ? meta[valveKey] : stageCapacity(meta, label);

	const flows = rows.map((row) => {
		if (capacity === null || !(row.periodSec > 0)) return null;
		const openSec = Number.isFinite(row.openSec) ? row.openSec : (row.flowPct / 100) * row.periodSec;
		return (openSec / row.periodSec) * capacity;
	});

	let volumeMl = 0;
	let volumeKnown = capacity !== null;
	for (let i = 0; i < rows.length; i += 1) {
		const flow = flows[i];
		if (!Number.isFinite(flow)) {
			volumeKnown = false;
			continue;
		}
		const next = rows[i + 1];
		if (!next) continue;
		const dt = next.timeSec - rows[i].timeSec;
		if (dt <= 0) continue;
		// Трапеция: строка — отсчёт в момент времени, а не «за следующий интервал».
		const nextFlow = Number.isFinite(flows[i + 1]) ? flows[i + 1] : flow;
		volumeMl += (((flow + nextFlow) / 2) * dt) / 3600;
	}

	const startSec = rows[0].timeSec;
	const endSec = rows[rows.length - 1].timeSec;

	return {
		code,
		label,
		rows: rows.length,
		startSec,
		endSec,
		durationSec: Math.max(0, endSec - startSec),
		avgOpenSec: Number(mean(rows.map((row) => row.openSec))?.toFixed(3) ?? null),
		avgPeriodSec: Number(mean(rows.map((row) => row.periodSec))?.toFixed(3) ?? null),
		avgFlowPct: Number(mean(rows.map((row) => row.flowPct))?.toFixed(2) ?? null),
		flowMlh: Number(mean(flows)?.toFixed(1) ?? null),
		volumeMl: volumeKnown ? Number(volumeMl.toFixed(1)) : null,
		td1Start: firstFinite(rows.map((row) => row.td1)),
		td1End: lastFinite(rows.map((row) => row.td1)),
		td2Start: firstFinite(rows.map((row) => row.td2)),
		td2End: lastFinite(rows.map((row) => row.td2)),
		strengthAvg: Number(mean(rows.map((row) => row.strength))?.toFixed(2) ?? null),
		strengthEnd: lastFinite(rows.map((row) => row.strength)),
		stops: rows.filter((row) => row.stop).length
	};
}

/**
 * @param {ReturnType<import('./parseLog.mjs').parseLog>} parsed
 * @param {{profile?: object|null, run?: object}} [options]
 * @returns {object} RunRecord
 */
export function normalize(parsed, { profile = null, run = {} } = {}) {
	const stageMap = run.stageMap ?? null;
	const notes = [];
	const warnings = [...(parsed.warnings ?? [])];

	if (!profile) notes.push('Нет profile.json: объём/крепость/мощность прогона неизвестны.');
	if (!stageMap && parsed.rows.length) {
		notes.push('Нет stageMap в run.json: стадии остаются числовыми кодами, сравнение с планом невозможно.');
	}

	const ordered = [...parsed.rows].sort((a, b) => a.timeSec - b.timeSec);
	let firstRow = null;
	let previous = null;
	for (const row of ordered) {
		if (previous && row.timeSec < previous.timeSec) {
			notes.push(`Время лога уменьшилось на строке ${row.line}; строки отсортированы.`);
		}
		if (!firstRow) firstRow = row;
		previous = row;
	}

	const segments = [];
	let current = null;
	for (const row of ordered) {
		if (!current || current.code !== row.stage) {
			current = { code: row.stage, rows: [] };
			segments.push(current);
		}
		current.rows.push(row);
	}

	const stages = segments.map((segment) => {
		const label = stageMap ? (stageMap[String(segment.code)] ?? null) : null;
		return buildStageSegment(segment.code, label, segment.rows, parsed.meta, { valveByStage: run.valveByStage });
	});

	const unknownStages = [...new Set(stages.filter((stage) => !stage.label).map((stage) => stage.code))];
	const stageOrder = Object.values(stageMap ?? {}).filter((label) => DEFAULT_STAGE_ORDER.includes(label));
	const missingStages =
		stageMap && stageOrder.length
			? DEFAULT_STAGE_ORDER.filter((label) => !stageOrder.includes(label))
			: [];

	const volumeReliable = stages.every((stage) => stage.volumeMl !== null);
	if (!volumeReliable && parsed.rows.length) {
		notes.push('Объём по логу неполный: нет ёмкости клапана или периода для части стадий.');
	}

	const totalStops = parsed.rows.length ? lastFinite(parsed.rows.map((row) => row.totalStops)) : null;
	const lastRow = ordered[ordered.length - 1];
	const firstTime = firstRow?.timeSec ?? 0;
	const lastTime = lastRow?.timeSec ?? 0;

	return {
		runId: run.run_id ?? run.runId ?? null,
		version: parsed.meta.version,
		operator: run.operator ?? null,
		date: run.date ?? null,
		profile: profile
			? {
					id: profile.id ?? null,
					name: profile.name ?? null,
					volumeL: profile.volumeL ?? null,
					strengthVol: profile.strengthVol ?? null,
					powerKw: profile.powerKw ?? null
				}
			: null,
		meta: { ...parsed.meta },
		stageMap,
		stages,
		totals: {
			durationSec: Math.max(0, lastTime - firstTime),
			volumeMl: volumeReliable ? Number(stages.reduce((sum, stage) => sum + stage.volumeMl, 0).toFixed(1)) : null,
			avgFlowMlh: Number(
				mean(stages.map((stage) => stage.flowMlh))?.toFixed(1) ?? null
			),
			stops: totalStops
		},
		events: {
			stopRows: parsed.rows.filter((row) => row.stop).length,
			maxWarnings: parsed.rows.length ? Math.max(0, ...parsed.rows.map((row) => row.warnings ?? 0)) : 0
		},
		quality: {
			valid: Boolean(parsed.rows.length && profile && stageMap),
			rowsRead: parsed.rows.length,
			rowsTotal: parsed.rows.length + parsed.gaps.length,
			gaps: parsed.gaps,
			missingStages,
			unknownStages,
			volumeReliable,
			stageMapMissing: !stageMap,
			profileMissing: !profile,
			notes,
			warnings
		}
	};
}
