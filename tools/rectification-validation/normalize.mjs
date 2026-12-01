/**
 * Нормализация разобранного лога в `RunRecord` для сравнения с планом модели.
 *
 * Смысл кодов `Этап` берётся из `run.json` (`stageMap`), а не угадывается:
 * разные прошивки/режимы нумеруют стадии по-разному. Пропускная способность
 * клапана стадии берётся из метаданных лога (`V1`, `V2`, `V3`) по правилу
 * плана: головы — V1, подголовники — V3, тело — V2, хвосты — V3.
 *
 * Кроме объёма по трапеции считается независимый объём по счётчикам открытия
 * клапанов (`ГУО/УО/СУО`): это единственная проверка, что `open/period` и
 * `valve_bw` согласованы. Если ёмкость клапана нулевая (в 2.3-логах `V3;0`),
 * стадия остаётся без объёма, но итог по остальным стадиям не теряется.
 */

/** Стадия плана → клапан, которым она отбирается (см. `VALVE_INDEX`). */
export const STAGE_VALVE = Object.freeze({
	heads: 'v1',
	late_heads: 'v3',
	hearts: 'v2',
	tails: 'v3'
});

const DEFAULT_STAGE_ORDER = ['heads', 'late_heads', 'hearts', 'tails'];

/** Крепость продукта для баланса по логу: головы/подголовники/тело — 96 % (D1). */
const PRODUCT_STRENGTH = 0.96;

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

function median(values) {
	const finite = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
	if (!finite.length) return null;
	const middle = Math.floor(finite.length / 2);
	return finite.length % 2 === 1 ? finite[middle] : (finite[middle - 1] + finite[middle]) / 2;
}

/** Наиболее частый шаг времени (обычно 60 с) — для поиска нерегулярных интервалов. */
function modalStep(steps) {
	const counts = new Map();
	for (const dt of steps) {
		if (Number.isFinite(dt) && dt > 0) counts.set(dt, (counts.get(dt) ?? 0) + 1);
	}
	let best = null;
	for (const [dt, count] of counts) {
		if (!best || count > best.count) best = { dt, count };
	}
	return best?.dt ?? null;
}

/** Объём по счётчикам клапанов: секунды открытия × ёмкость / 3600. */
function volumeByCounters(rows, capacities, previousRow) {
	const keys = ['guoSec', 'uoSec', 'suoSec'];
	const capacityList = [capacities.v1, capacities.v2, capacities.v3];
	const last = rows[rows.length - 1];
	if (!last) return { guoSec: null, uoSec: null, suoSec: null, volumeMl: null };
	const deltas = {};
	const parts = [];
	for (let i = 0; i < keys.length; i += 1) {
		const key = keys[i];
		const before = Number.isFinite(previousRow?.[key]) ? previousRow[key] : 0;
		const after = Number.isFinite(last[key]) ? last[key] : null;
		const delta = after === null ? null : Math.max(0, after - before);
		deltas[key] = delta;
		if (delta !== null && Number.isFinite(capacityList[i]) && capacityList[i] > 0) {
			parts.push((delta * capacityList[i]) / 3600);
		}
	}
	return {
		...deltas,
		volumeMl: parts.length ? Number(parts.reduce((sum, value) => sum + value, 0).toFixed(1)) : null
	};
}

/**
 * Ёмкости клапанов: из журнала, а при нулях — из профиля.
 *
 * В журналах 2.2.56 поля `V1..V3` бывают нулевыми (`V1;0`): устройство их
 * не заявило, но профиль того же прогона их знает. Без такого фолбэка объём
 * по такому логу не посчитать вовсе, хотя `ГУО/УО/СУО` в нём есть.
 * Источник каждой ёмкости фиксируется: в отчёте видно, чему верить.
 */
export function resolveCapacities(meta, profile) {
	const valveBw = Array.isArray(profile?.ssvcSettings?.valve_bw) ? profile.ssvcSettings.valve_bw : [];
	const keys = ['v1', 'v2', 'v3'];
	const values = {};
	const sources = {};
	keys.forEach((key, index) => {
		const logged = meta?.[key];
		if (Number.isFinite(logged) && logged > 0) {
			values[key] = logged;
			sources[key] = 'log';
		} else if (Number.isFinite(valveBw[index]) && valveBw[index] > 0) {
			values[key] = valveBw[index];
			sources[key] = 'profile';
		} else {
			values[key] = null;
			sources[key] = 'none';
		}
	});
	return { values, sources };
}

function buildStageSegment(code, label, rows, capacities, { valveByStage, previousRow } = {}) {
	const valveKey = valveByStage?.[label] ?? STAGE_VALVE[label] ?? null;
	const capacity =
		valveKey && Number.isFinite(capacities[valveKey]) && capacities[valveKey] > 0
			? capacities[valveKey]
			: null;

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

	const counters = volumeByCounters(rows, capacities, previousRow);
	const startSec = rows[0].timeSec;
	const endSec = rows[rows.length - 1].timeSec;
	const td1Values = rows.map((row) => row.td1);
	const td2Values = rows.map((row) => row.td2);
	const td1CorrectionValues = rows.map((row) => row.td1Correction);
	const td2CorrectionValues = rows.map((row) => row.td2Correction);
	const strengthValues = rows.map((row) => row.strength);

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
		// Независимая проверка объёма: суммарные секунды открытия × ёмкости.
		volumeByCountersMl: counters.volumeMl,
		counters: { guoSec: counters.guoSec, uoSec: counters.uoSec, suoSec: counters.suoSec },
		td1Start: firstFinite(td1Values),
		td1End: lastFinite(td1Values),
		td1CorrectionStart: firstFinite(td1CorrectionValues),
		td1CorrectionEnd: lastFinite(td1CorrectionValues),
		td2Start: firstFinite(td2Values),
		td2End: lastFinite(td2Values),
		td2CorrectionStart: firstFinite(td2CorrectionValues),
		td2CorrectionEnd: lastFinite(td2CorrectionValues),
		// «Спиртуозность» в журнале — расчётная крепость КУБА по ТД2 (D2),
		// а не измеренная крепость продукта. Имя `cubeStrength*` — основное,
		// `strength*` оставлено как совместимый alias для отчётов/LLM.
		cubeStrengthStart: firstFinite(strengthValues),
		cubeStrengthAvg: Number(mean(strengthValues)?.toFixed(2) ?? null),
		cubeStrengthEnd: lastFinite(strengthValues),
		strengthAvg: Number(mean(strengthValues)?.toFixed(2) ?? null),
		strengthEnd: lastFinite(strengthValues),
		stops: rows.filter((row) => row.stop).length
	};
}

/**
 * События прогона: предекремент, предупреждения и остановки.
 *
 * Предекремент на устройстве срабатывает по ТД1 и снижает скорость на
 * `decrement` %. В журнале это видно как прирост накопительного счётчика
 * «Упреждений» вместе с уменьшением открытия клапана. Обычное предупреждение
 * (без снижения) выделяется в отдельный вид: смешивать их нельзя.
 */
export function detectEvents(ordered) {
	const events = [];
	for (let i = 1; i < ordered.length; i += 1) {
		const previous = ordered[i - 1];
		const row = ordered[i];
		const previousWarnings = Number.isFinite(previous.warnings) ? previous.warnings : 0;
		const warnings = Number.isFinite(row.warnings) ? row.warnings : 0;
		if (row.stop && !previous.stop) {
			events.push({ kind: 'stop_start', line: row.line, timeSec: row.timeSec, stage: row.stage });
		}
		if (!row.stop && previous.stop) {
			events.push({ kind: 'stop_end', line: row.line, timeSec: row.timeSec, stage: row.stage });
		}
		if (warnings <= previousWarnings) continue;
		const decreased =
			Number.isFinite(row.openSec) && Number.isFinite(previous.openSec) && row.openSec < previous.openSec;
		events.push({
			kind: decreased ? 'predec' : 'warning',
			line: row.line,
			timeSec: row.timeSec,
			stage: row.stage,
			warningFrom: previousWarnings,
			warningTo: warnings,
			td1: previous.td1,
			td1Correction: previous.td1Correction,
			td2: previous.td2,
			td2Correction: previous.td2Correction,
			openBefore: previous.openSec,
			openAfter: row.openSec,
			period: row.periodSec
		});
	}
	return events;
}

/** Секунды от начала прогона → `ч:мм:сс` (для заметок и событий). */
function formatSeconds(seconds) {
	const total = Math.max(0, Math.round(Number(seconds) || 0));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/**
 * Ручные изменения скорости внутри стадии.
 *
 * Формула и предекремент только снижают скорость, а смена стадии сбрасывает
 * базу. Поэтому рост скважности (`open/period`) внутри одной стадии без
 * прироста счётчика «Упреждений» — это вмешательство оператора (или смена
 * настройки на ходу). Такие строки нельзя записывать в ошибку модели.
 */
export function detectManualSpeedChanges(ordered) {
	const changes = [];
	for (let i = 1; i < ordered.length; i += 1) {
		const previous = ordered[i - 1];
		const row = ordered[i];
		if (row.stage !== previous.stage) continue;
		const flow = (item) =>
			Number.isFinite(item.openSec) && item.periodSec > 0 ? item.openSec / item.periodSec : null;
		const before = flow(previous);
		const after = flow(row);
		if (before === null || after === null || before <= 0) continue;
		if (after <= before * 1.05) continue;
		// Прирост «Упреждений» мог бы объяснить рост — не приписываем его руке.
		const warningsBefore = Number.isFinite(previous.warnings) ? previous.warnings : 0;
		const warningsAfter = Number.isFinite(row.warnings) ? row.warnings : 0;
		if (warningsAfter > warningsBefore) continue;
		changes.push({
			kind: 'flow_increase',
			line: row.line,
			timeSec: row.timeSec,
			stage: row.stage,
			openBefore: previous.openSec,
			periodBefore: previous.periodSec,
			openAfter: row.openSec,
			periodAfter: row.periodSec,
			flowPctBefore: Number((before * 100).toFixed(1)),
			flowPctAfter: Number((after * 100).toFixed(1))
		});
	}
	return changes;
}

/** Нерегулярные интервалы между строками: переходы стадий, паузы, дробные строки. */
export function detectIrregularIntervals(ordered) {
	const steps = [];
	for (let i = 1; i < ordered.length; i += 1) steps.push(ordered[i].timeSec - ordered[i - 1].timeSec);
	const modal = modalStep(steps);
	if (modal === null) return [];
	const tolerance = Math.max(5, modal * 0.2);
	const irregular = [];
	for (let i = 1; i < ordered.length; i += 1) {
		const dt = ordered[i].timeSec - ordered[i - 1].timeSec;
		if (!(dt > 0)) continue;
		if (Math.abs(dt - modal) <= tolerance) continue;
		irregular.push({
			line: ordered[i].line,
			timeSec: ordered[i].timeSec,
			dt,
			stageFrom: ordered[i - 1].stage,
			stageTo: ordered[i].stage
		});
	}
	return irregular;
}

/**
 * Сверка профиля с метаданными журнала.
 *
 * Профиль приходит «текущий», а не исторический. Если после прогона меняли
 * `valve_bw`, план молча сравнится с чужими ёмкостями. В журнале есть
 * независимые свидетельства (`H`, `PRE`, `V1..V3`) — их и сверяем.
 */
export function profileConsistency(parsed, profile) {
	const diffs = [];
	const settings = profile?.ssvcSettings ?? {};
	const near = (a, b, eps) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;
	if (Number.isFinite(parsed.meta.hyst) && Number.isFinite(settings.hyst) && !near(parsed.meta.hyst, settings.hyst, 0.005)) {
		diffs.push({ field: 'hyst', log: parsed.meta.hyst, profile: settings.hyst });
	}
	if (
		Number.isFinite(parsed.meta.predec) &&
		Number.isFinite(settings.predec) &&
		!near(parsed.meta.predec * 100, settings.predec, 0.5)
	) {
		diffs.push({ field: 'predec', log: parsed.meta.predec * 100, profile: settings.predec });
	}
	const valveBw = Array.isArray(settings.valve_bw) ? settings.valve_bw : [];
	['v1', 'v2', 'v3'].forEach((key, index) => {
		const logged = parsed.meta[key];
		// Ноль в журнале — «ёмкость не заявлена», а не расхождение.
		if (Number.isFinite(logged) && logged > 0 && Number.isFinite(valveBw[index]) && logged !== valveBw[index]) {
			diffs.push({ field: `valve_bw[${index}]`, log: logged, profile: valveBw[index] });
		}
	});
	return diffs;
}

/**
 * Оценка начального АС и объёма заливки по самому журналу.
 *
 * Для каждой строки после прогрева `AS0 = (V₀ − P)·s + 0.96·P`, где `P` —
 * накопленный объём по счётчикам, `s` — «Спиртуозность» (крепость куба по ТД2).
 * Подбираем `V₀`, при котором `AS0` не зависит от времени: если профиль от
 * другого прогона, расхождение с `volumeL × strengthVol` будет заметным.
 *
 * Метод не зависит от `valve_bw`: неверная ёмкость одинаково масштабирует `P`
 * и в оценке, и в профиле — поэтому сверяется именно баланс АС.
 */
export function estimateInitialBalance(parsed, { productStrength = PRODUCT_STRENGTH, capacities: capacityOverride } = {}) {
	const capacities = capacityOverride
		? [capacityOverride.v1, capacityOverride.v2, capacityOverride.v3]
		: [parsed.meta.v1, parsed.meta.v2, parsed.meta.v3];
	if (!capacities.some((value) => Number.isFinite(value) && value > 0)) return null;
	const points = [];
	for (const row of parsed.rows) {
		if (row.timeSec < 600) continue;
		const strength = Number.isFinite(row.strength) ? row.strength / 100 : null;
		if (strength === null || !(strength > 0.02 && strength < 0.9)) continue;
		const volumeL =
			((row.guoSec ?? 0) * (capacities[0] ?? 0) +
				(row.uoSec ?? 0) * (capacities[1] ?? 0) +
				(row.suoSec ?? 0) * (capacities[2] ?? 0)) /
			3600000;
		if (!(volumeL > 0.5)) continue;
		points.push({ strength, volumeL });
	}
	if (points.length < 10) return null;

	const residuals = (volumeL) => {
		const values = points.map((point) => volumeL * point.strength + point.volumeL * (productStrength - point.strength));
		const average = values.reduce((sum, value) => sum + value, 0) / values.length;
		let variance = 0;
		for (const value of values) variance += (value - average) * (value - average);
		return { average, variance };
	};

	let best = null;
	for (let volumeL = 5; volumeL <= 250; volumeL += 0.05) {
		const { average, variance } = residuals(volumeL);
		if (!best || variance < best.variance) best = { volumeL, average, variance };
	}
	if (!best || best.volumeL <= 0) return null;
	return {
		volumeL: Number(best.volumeL.toFixed(1)),
		strengthPct: Number(((best.average / best.volumeL) * 100).toFixed(1)),
		asL: Number(best.average.toFixed(1)),
		spreadL: Number(Math.sqrt(best.variance / points.length).toFixed(2)),
		points: points.length
	};
}

/**
 * Автовывод `stageMap` по самому журналу (когда `run.json` нет).
 *
 * Нумерация `Этап` зависит от ветки прошивки, поэтому угадывать её по одному
 * числу нельзя. Но коды и длительности видны в логе:
 *  - два кода — 2.2.x: головы и тело;
 *  - три кода: короткая средняя стадия (≤ 15 мин) — подголовники 2.3.x,
 *    иначе средняя — тело, а последняя — хвосты;
 *  - четыре кода — полный набор 2.3.x.
 *
 * Результат помечается `stageMapSource: 'inferred'` и обязан попасть в отчёт
 * как «проверьте»: уверенность здесь эвристическая, а не документальная.
 *
 * @returns {Record<string, string>|null}
 */
export function inferStageMap(parsed) {
	const codes = [...new Set(parsed.rows.map((row) => row.stage))].sort((a, b) => a - b);
	if (!codes.length) return null;
	const spanSec = (code) => {
		const rows = parsed.rows.filter((row) => row.stage === code);
		return rows[rows.length - 1].timeSec - rows[0].timeSec;
	};
	const toMap = (labels) => Object.fromEntries(codes.map((code, index) => [String(code), labels[index]]));

	if (codes.length === 2) return toMap(['heads', 'hearts']);
	if (codes.length === 3) {
		const middleSpan = spanSec(codes[1]);
		return middleSpan <= 15 * 60 ? toMap(['heads', 'late_heads', 'hearts']) : toMap(['heads', 'hearts', 'tails']);
	}
	if (codes.length === 4) return toMap(['heads', 'late_heads', 'hearts', 'tails']);
	return null;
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

	const resolved = resolveCapacities(parsed.meta, profile);
	const capacities = resolved.values;
	if (Object.values(resolved.sources).includes('profile') && !profile) {
		// Защита от будущих правок: источник 'profile' без профиля невозможен.
		notes.push('Ёмкости клапанов взяты из профиля, а профиля нет: объём может быть неверным.');
	}
	if (Object.values(resolved.sources).includes('profile')) {
		const fromProfile = Object.entries(resolved.sources)
			.filter(([, source]) => source === 'profile')
			.map(([key]) => key.toUpperCase());
		notes.push(`Ёмкости ${fromProfile.join(', ')} взяты из профиля: в журнале они нулевые.`);
	}

	const stages = segments.map((segment) => {
		const label = stageMap ? (stageMap[String(segment.code)] ?? null) : null;
		const firstIndex = ordered.indexOf(segment.rows[0]);
		return buildStageSegment(segment.code, label, segment.rows, capacities, {
			valveByStage: run.valveByStage,
			previousRow: firstIndex > 0 ? ordered[firstIndex - 1] : null
		});
	});

	const unknownStages = [...new Set(stages.filter((stage) => !stage.label).map((stage) => stage.code))];
	const stageOrder = Object.values(stageMap ?? {}).filter((label) => DEFAULT_STAGE_ORDER.includes(label));
	const missingStages =
		stageMap && stageOrder.length
			? DEFAULT_STAGE_ORDER.filter((label) => !stageOrder.includes(label))
			: [];

	const stagesWithoutVolume = stages
		.filter((stage) => stage.label && stage.volumeMl === null)
		.map((stage) => stage.label);
	const knownVolumeMl = stages
		.filter((stage) => Number.isFinite(stage.volumeMl))
		.reduce((sum, stage) => sum + stage.volumeMl, 0);
	const knownCounterVolumeMl = stages
		.filter((stage) => Number.isFinite(stage.volumeByCountersMl))
		.reduce((sum, stage) => sum + stage.volumeByCountersMl, 0);
	const hasKnownVolume = stages.some((stage) => Number.isFinite(stage.volumeMl));
	const hasKnownCounterVolume = stages.some((stage) => Number.isFinite(stage.volumeByCountersMl));

	const volumeReliable = hasKnownVolume && stagesWithoutVolume.length === 0;
	const volumePartial = hasKnownVolume && stagesWithoutVolume.length > 0;
	if (!hasKnownVolume && parsed.rows.length) {
		notes.push('Объём по логу не посчитан: нет ёмкости клапана (V1/V2/V3 = 0) или периода.');
	} else if (volumePartial) {
		notes.push(
			`Объём по логу неполный: нет ёмкости клапана для стадий ${stagesWithoutVolume.join(', ')}; ` +
				'итог — по известным стадиям.'
		);
	}

	// Независимая проверка: счётчики открытия × ёмкости должны совпасть с трапецией.
	let volumeCountersMismatchPct = null;
	if (hasKnownVolume && hasKnownCounterVolume && knownCounterVolumeMl > 0) {
		volumeCountersMismatchPct = Number(
			(Math.abs(knownVolumeMl - knownCounterVolumeMl) / knownCounterVolumeMl * 100).toFixed(2)
		);
		if (volumeCountersMismatchPct > 2) {
			notes.push(
				`Объём по трапеции расходится со счётчиками клапанов на ${volumeCountersMismatchPct} %: ` +
					'проверьте valve_bw, период и пропуски строк.'
			);
		}
	}

	const events = detectEvents(ordered);
	const predecEvents = events.filter((event) => event.kind === 'predec');
	const manualSpeedChanges = detectManualSpeedChanges(ordered);
	if (manualSpeedChanges.length) {
		notes.push(
			`Рост скорости внутри стадии (вмешательство оператора или смена настройки): ${manualSpeedChanges.length} ` +
				'— первая на ' +
				`${formatSeconds(manualSpeedChanges[0].timeSec)} (${manualSpeedChanges[0].flowPctBefore} → ` +
				`${manualSpeedChanges[0].flowPctAfter} %).`
		);
	}
	const irregularIntervals = detectIrregularIntervals(ordered);
	if (irregularIntervals.length) {
		notes.push(`Интервалов не по ${modalStep(
			ordered.slice(1).map((row, index) => row.timeSec - ordered[index].timeSec)
		)} с: ${irregularIntervals.length} (переходы стадий, паузы, дробные строки).`);
	}

	const profileMismatches = profileConsistency(parsed, profile);
	if (profileMismatches.length) {
		notes.push(
			`Профиль не совпадает с журналом: ${profileMismatches
				.map((item) => `${item.field} (лог ${item.log}, профиль ${item.profile})`)
				.join(', ')}. Сравнение с планом может быть некорректным.`
		);
	}

	const balance = estimateInitialBalance(parsed, { capacities });
	let balanceAgainstProfile = null;
	if (balance && Number.isFinite(profile?.volumeL) && Number.isFinite(profile?.strengthVol) && profile.volumeL > 0) {
		const asProfile = (profile.volumeL * profile.strengthVol) / 100;
		const deltaPct = asProfile > 0 ? Number((((balance.asL - asProfile) / asProfile) * 100).toFixed(1)) : null;
		balanceAgainstProfile = { asProfileL: Number(asProfile.toFixed(1)), deltaPct };
		if (deltaPct !== null && Math.abs(deltaPct) > 5) {
			notes.push(
				`Баланс АС по журналу расходится с профилем на ${deltaPct}% ` +
					`(${balance.asL} л против ${Number(asProfile.toFixed(1))} л): похоже, профиль не от этого прогона.`
			);
		}
	}

	// Выбросы ТД2: одиночные строки, отличающиеся от соседей больше чем на 2 °C.
	let td2Spikes = 0;
	for (let i = 1; i < ordered.length - 1; i += 1) {
		const reference = median([ordered[i - 1].td2, ordered[i + 1].td2]);
		if (Number.isFinite(reference) && Number.isFinite(ordered[i].td2) && Math.abs(ordered[i].td2 - reference) > 2) {
			td2Spikes += 1;
		}
	}
	if (td2Spikes) {
		notes.push(`Выбросов ТД2 (одиночные строки, > 2 °C от соседей): ${td2Spikes} — вероятный шум датчика.`);
	}

	const pressureOffsets = parsed.rows
		.map((row) => row.cubePressure - row.pressure)
		.filter((value) => Number.isFinite(value));

	const totalStops = parsed.rows.length ? lastFinite(parsed.rows.map((row) => row.totalStops)) : null;
	const lastRow = ordered[ordered.length - 1];
	const firstTime = firstRow?.timeSec ?? 0;
	const lastTime = lastRow?.timeSec ?? 0;

	return {
		runId: run.run_id ?? run.runId ?? null,
		version: parsed.meta.version,
		versionFull: parsed.meta.versionFull ?? null,
		versionPatch: parsed.meta.versionPatch ?? null,
		operator: run.operator ?? null,
		date: run.date ?? null,
		stageMapSource: run.stageMapSource ?? (stageMap ? 'run.json' : null),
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
			volumeMl: hasKnownVolume ? Number(knownVolumeMl.toFixed(1)) : null,
			volumeByCountersMl: hasKnownCounterVolume ? Number(knownCounterVolumeMl.toFixed(1)) : null,
			volumePartial,
			stagesWithoutVolume,
			avgFlowMlh: Number(mean(stages.map((stage) => stage.flowMlh))?.toFixed(1) ?? null),
			stops: totalStops
		},
		events: {
			stopRows: parsed.rows.filter((row) => row.stop).length,
			maxWarnings: parsed.rows.length ? Math.max(0, ...parsed.rows.map((row) => row.warnings ?? 0)) : 0,
			predec: predecEvents,
			list: events
		},
		quality: {
			valid: Boolean(parsed.rows.length && profile && stageMap),
			rowsRead: parsed.rows.length,
			rowsTotal: parsed.rows.length + parsed.gaps.length,
			gaps: parsed.gaps,
			missingStages,
			unknownStages,
			volumeReliable,
			volumePartial,
			stagesWithoutVolume,
			volumeCountersMismatchPct,
			irregularIntervals,
			manualSpeedChanges,
			profileMismatches,
			balance: balance ? { ...balance, againstProfile: balanceAgainstProfile } : null,
			td2Spikes,
			pressureOffsetMmHg: median(pressureOffsets),
			stageMapMissing: !stageMap,
			profileMissing: !profile,
			notes,
			warnings
		}
	};
}
