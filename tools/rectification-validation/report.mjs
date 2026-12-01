/**
 * Отчёт по прогону: markdown для человека и diff.json для машинной
 * обработки/LLM. Сырые логи в репозиторий не попадают — отчёт пишется
 * в каталог, который передал пользователь (обычно `.local/validation/reports/…`).
 *
 * Отчёт строится и без плана (`plan === null`, `--analysis-only`): тогда
 * остаются только разделы по самому журналу — стадии, события, качество,
 * баланс. Классификация в этом режиме — `analysis_only`.
 */

import fs from 'node:fs';
import path from 'node:path';

export function formatDuration(seconds) {
	if (!Number.isFinite(seconds)) return '—';
	const total = Math.round(Math.abs(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	const mm = String(minutes).padStart(2, '0');
	const ss = String(rest).padStart(2, '0');
	return hours > 0 ? `${hours}:${mm}:${ss}` : `${minutes}:${ss}`;
}

/** Секунды от начала прогона → `ч:мм:сс` (для событий). */
function formatClock(seconds) {
	if (!Number.isFinite(seconds)) return '—';
	const total = Math.max(0, Math.round(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function signed(value, unit = '') {
	if (!Number.isFinite(value)) return '—';
	return `${value > 0 ? '+' : ''}${value}${unit}`;
}

function mdCell(value) {
	if (value === null || value === undefined || value === '') return '—';
	return String(value).replace(/\|/g, '\\|');
}

function ml(value) {
	return Number.isFinite(value) ? `${value}` : '—';
}

function stageRow(row) {
	const actual = row.actual;
	const expected = row.expected;
	const duration = `${formatDuration(actual?.durationSec)} / ${formatDuration(expected?.durationSec)}`;
	const volume = `${ml(actual?.volumeMl)} / ${ml(expected?.volumeMl)}`;
	const delta = `${signed(row.delta?.durationPct, ' %')} / ${signed(row.delta?.volumePct, ' %')}`;
	const reasons = row.reasons.length ? row.reasons.join('; ') : 'в допуске';
	return `| ${mdCell(row.label)} | ${duration} | ${volume} | ${delta} | ${mdCell(row.status)} | ${mdCell(reasons)} |`;
}

/** Разделы, которые есть всегда: стадии, события, качество. */
function runSections(runRecord, lines) {
	const stages = runRecord.stages ?? [];
	lines.push('## Стадии по журналу', '');
	lines.push(
		'| Стадия | Код | Длительность | Открытие/период | Объём (трапеция) | Объём (счётчики) | ТД1 корр. | ТД2 корр. | «Спирт.» куба |',
		'|---|---|---|---|---|---|---|---|---|'
	);
	for (const stage of stages) {
		const opening = `${mdCell(stage.avgOpenSec)} / ${mdCell(stage.avgPeriodSec)}`;
		const td1 = `${mdCell(stage.td1CorrectionStart)} → ${mdCell(stage.td1CorrectionEnd)}`;
		const td2 = `${mdCell(stage.td2CorrectionStart)} → ${mdCell(stage.td2CorrectionEnd)}`;
		const strength = `${mdCell(stage.cubeStrengthStart ?? stage.strengthAvg)} → ${mdCell(stage.cubeStrengthEnd)}`;
		lines.push(
			`| ${mdCell(stage.label ?? '—')} | ${stage.code} | ${formatDuration(stage.durationSec)} | ${opening} | ` +
				`${ml(stage.volumeMl)} | ${ml(stage.volumeByCountersMl)} | ${td1} | ${td2} | ${strength} |`
		);
	}
	lines.push('');

	const predec = runRecord.events?.predec ?? [];
	lines.push('## События', '');
	if (!predec.length) {
		lines.push('- Предекрементов в журнале нет.');
	} else {
		lines.push(
			'| # | Время | Стадия | Открытие до → после | ТД1 корр. | ТД2 корр. |',
			'|---|---|---|---|---|---|'
		);
		predec.forEach((event, index) => {
			lines.push(
				`| ${index + 1} | ${formatClock(event.timeSec)} | ${mdCell(event.stage)} | ` +
					`${mdCell(event.openBefore)} → ${mdCell(event.openAfter)} | ${mdCell(event.td1Correction)} | ${mdCell(event.td2Correction)} |`
			);
		});
	}
	const stops = (runRecord.events?.list ?? []).filter((event) => event.kind === 'stop_start');
	if (stops.length) {
		lines.push('', `Остановок отбора: ${stops.length} (первая — ${formatClock(stops[0].timeSec)}).`);
	}

	// Рост скорости внутри стадии — вмешательство оператора или смена настройки
	// на ходу. Такие строки объясняют расхождение с планом и не должны
	// выглядеть как ошибка модели.
	const manualChanges = runRecord.quality?.manualSpeedChanges ?? [];
	if (manualChanges.length) {
		lines.push('', '| # | Время | Стадия | Скважность до → после |', '|---|---|---|---|');
		manualChanges.forEach((change, index) => {
			lines.push(
				`| ${index + 1} | ${formatClock(change.timeSec)} | ${mdCell(change.stage)} | ` +
					`${change.flowPctBefore} → ${change.flowPctAfter} % |`
			);
		});
		lines.push('', 'Рост скорости внутри стадии — вмешательство оператора или смена настройки на ходу; ' +
			'сравнение с планом может расходиться по причине прогона, а не модели.');
	}
	lines.push('');
}

function qualitySections(runRecord, lines) {
	const quality = runRecord.quality ?? {};
	lines.push('## Качество данных', '');
	lines.push('| Показатель | Значение |', '|---|---|');
	lines.push(`| Строк прочитано / всего | ${quality.rowsRead ?? 0} / ${quality.rowsTotal ?? 0} |`);
	lines.push(`| Гэпов | ${quality.gaps?.length ?? 0} |`);
	lines.push(`| Объём надёжен / частичный | ${quality.volumeReliable ? 'да' : 'нет'} / ${quality.volumePartial ? 'да' : 'нет'} |`);
	if (quality.volumeCountersMismatchPct !== null && quality.volumeCountersMismatchPct !== undefined) {
		lines.push(`| Трапеция vs счётчики клапанов | ${quality.volumeCountersMismatchPct} % |`);
	}
	if (quality.irregularIntervals?.length) {
		lines.push(`| Нерегулярных интервалов | ${quality.irregularIntervals.length} |`);
	}
	if (quality.td2Spikes) lines.push(`| Выбросов ТД2 (> 2 °C от соседей) | ${quality.td2Spikes} |`);
	if (Number.isFinite(quality.pressureOffsetMmHg)) {
		lines.push(`| Давление «куб − атм» | ${quality.pressureOffsetMmHg} мм рт. ст. |`);
	}
	lines.push('');

	if (quality.balance) {
		lines.push('## Баланс по журналу', '');
		lines.push(
			`- Оценка начального объёма: **${quality.balance.volumeL} л** при крепости **${quality.balance.strengthPct} % об.** ` +
				`(АС ${quality.balance.asL} л, разброс ${quality.balance.spreadL} л).`
		);
		if (quality.balance.againstProfile) {
			lines.push(
				`- По профилю: ${quality.balance.againstProfile.asProfileL} л АС; расхождение ${signed(quality.balance.againstProfile.deltaPct, ' %')}.`
			);
		}
		lines.push('');
	}

	if (quality.profileMismatches?.length) {
		lines.push('## Профиль не совпадает с журналом', '');
		lines.push('| Поле | В журнале | В профиле |', '|---|---|---|');
		for (const item of quality.profileMismatches) {
			lines.push(`| ${item.field} | ${item.log} | ${item.profile} |`);
		}
		lines.push('', 'Сравнение с планом может быть некорректным: профиль, вероятно, правили после прогона.', '');
	}

	if (quality.irregularIntervals?.length) {
		lines.push('## Нерегулярные интервалы', '');
		lines.push('| Строка | Время | Шаг, с | Стадии |', '|---|---|---|---|');
		for (const interval of quality.irregularIntervals.slice(0, 20)) {
			lines.push(
				`| ${interval.line} | ${formatClock(interval.timeSec)} | ${interval.dt} | ${interval.stageFrom} → ${interval.stageTo} |`
			);
		}
		if (quality.irregularIntervals.length > 20) {
			lines.push('', `…и ещё ${quality.irregularIntervals.length - 20}.`);
		}
		lines.push('');
	}

	if (quality.gaps?.length) {
		lines.push('## Пропущенные строки лога', '');
		lines.push('| Строка | Причина | Начало строки |', '|---|---|---|');
		for (const gap of quality.gaps.slice(0, 20)) {
			lines.push(`| ${gap.line} | ${mdCell(gap.reason)} | ${mdCell(gap.raw)} |`);
		}
		if (quality.gaps.length > 20) lines.push('', `…и ещё ${quality.gaps.length - 20}.`);
		lines.push('');
	}
}

/**
 * @param {{runRecord: object, plan?: object|null, comparison?: object|null, runJson?: object}} input
 * @returns {string} markdown
 */
export function renderReport({ runRecord, plan = null, comparison = null, runJson = {} }) {
	const quality = comparison?.quality ?? runRecord.quality ?? {};
	const lines = [];

	lines.push(`# Отчёт по прогону ${runRecord.runId ?? '(без run_id)'}`, '');
	lines.push(
		`- Версия лога: **${runRecord.versionFull ?? runRecord.version ?? 'неизвестна'}**; дата: ${runRecord.date ?? '—'}; оператор: ${runRecord.operator ?? '—'}.`
	);
	lines.push(
		`- Профиль: ${runRecord.profile?.id ?? '—'} (${runRecord.profile?.volumeL ?? '—'} л, ${runRecord.profile?.strengthVol ?? '—'} % об., ${runRecord.profile?.powerKw ?? '—'} кВт).`
	);
	const mapSource = runRecord.stageMapSource === 'inferred' ? 'выведена из лога — проверьте' : (runRecord.stageMapSource ?? 'нет');
	lines.push(`- Карта стадий: ${JSON.stringify(runRecord.stageMap ?? null)} (${mapSource}).`);
	lines.push(
		`- Качество данных: строк ${quality.rowsRead ?? 0} из ${quality.rowsTotal ?? 0}, гэпов ${quality.gaps?.length ?? 0}, профиль ${quality.profileMissing ? 'нет' : 'есть'}.`
	);
	if (runJson.notes) lines.push(`- Заметки оператора: ${runJson.notes}`);
	lines.push('');

	lines.push('## Классификация', '');
	if (!plan || !comparison) {
		lines.push('**analysis_only** — сравнение с планом не выполнялось (нет профиля или включён `--analysis-only`).');
	} else {
		lines.push(
			`**${comparison.classification}** — по правилам: \`data_quality\` (нет профиля/лога), \`data_insufficient\` (данных мало и расхождений нет), ` +
				'`run_anomaly` (стопы/гэпы/паузы), `model_error` (расхождение без аномалий), `ok`.'
		);
		if (comparison.planInvalid) {
			lines.push(
				'',
				`> **План невыполним** (${comparison.planErrors.join(', ')}): сравнение объёмов и таймеров недостоверно — ` +
					'сначала исправьте профиль/настройки SSVC.'
			);
		}
		if (comparison.anomalies.length) {
			lines.push('', 'Признаки аномалии прогона:');
			for (const anomaly of comparison.anomalies) lines.push(`- ${anomaly}`);
		}
	}
	if (quality.notes?.length) {
		lines.push('', 'Ограничения данных:');
		for (const note of quality.notes) lines.push(`- ${note}`);
	}
	lines.push('');

	if (plan && comparison) {
		lines.push('## Метрики', '');
		lines.push('| Метрика | Значение |', '|---|---|');
		lines.push(`| Стадий сравнено | ${comparison.metrics.comparedStages} |`);
		lines.push(`| MAPE длительности | ${signed(comparison.metrics.durationMapePct, ' %')} |`);
		lines.push(`| Bias длительности | ${signed(comparison.metrics.durationBiasPct, ' %')} |`);
		lines.push(`| MAPE объёма | ${signed(comparison.metrics.volumeMapePct, ' %')} |`);
		lines.push(`| Bias объёма | ${signed(comparison.metrics.volumeBiasPct, ' %')} |`);
		lines.push('');

		lines.push('## План модели', '');
		lines.push('| Стадия | Длительность | Объём, мл | Скорость, мл/ч |', '|---|---|---|---|');
		for (const [label, stage] of Object.entries(plan.stages)) {
			if (!stage.volumeMl && !stage.durationSec) continue;
			lines.push(
				`| ${label} | ${formatDuration(stage.durationSec)} | ${mdCell(stage.volumeMl)} | ${mdCell(stage.flowMlh)} |`
			);
		}
		lines.push(
			`| **Всего** | ${formatDuration(plan.totals.durationSec)} | ${mdCell(plan.totals.volumeMl)} | — |`
		);
		if (Number.isFinite(plan.residualFortress)) {
			lines.push('', `Крепость остатка в кубе по плану: **${plan.residualFortress} % об.** (${plan.residueMl ?? '—'} мл).`);
		}
		lines.push('');
	}

	runSections(runRecord, lines);
	qualitySections(runRecord, lines);

	if (plan && comparison) {
		lines.push('## Сравнение по стадиям', '');
		lines.push('| Стадия | Факт / план, время | Факт / план, мл | Δ время / объём | Статус | Причина |');
		lines.push('|---|---|---|---|---|---|');
		for (const row of comparison.rows) lines.push(stageRow(row));
		lines.push('');

		lines.push('## Итоги', '');
		lines.push(
			`- Факт: ${formatDuration(comparison.totals.actual?.durationSec)}; план: ${formatDuration(comparison.totals.expected?.durationSec)}; Δ ${signed(comparison.totals.delta.durationPct, ' %')}.`
		);
		const partialNote = comparison.totals.actual?.volumePartial
			? ` (неполный: нет ёмкости для ${comparison.totals.actual.stagesWithoutVolume.join(', ')})`
			: '';
		lines.push(
			`- Объём: факт ${mdCell(comparison.totals.actual?.volumeMl)} мл${partialNote}; план ${mdCell(comparison.totals.expected?.volumeMl)} мл; Δ ${signed(comparison.totals.delta.volumePct, ' %')}.`
		);
		lines.push('');

		if (comparison.evidence.length) {
			lines.push('## Расхождения (evidence)', '');
			for (const item of comparison.evidence) lines.push(`- ${item}`);
			lines.push('');
		}
	}

	lines.push('## Допущения', '');
	lines.push('- Стадии сопоставлены по `stageMap` из run.json, `--stage-map` или (пометка «выведена из лога») эвристике по кодам и длительностям.');
	lines.push('- Поток стадии = (открытие / период) × ёмкость клапана из метаданных (V1/V2/V3); ёмкости подставляются по плану: головы — V1, подголовники — V3, тело — V2, хвосты — V3.');
	lines.push('- Объём считается двумя способами: трапеция по строкам и счётчики открытия клапанов (ГУО/УО/СУО × ёмкость). Расхождение > 2 % — повод проверить `valve_bw`.');
	lines.push('- Колонка «Спиртуозность» — расчётная крепость КУБА по ТД2 (D2), а не измеренная крепость продукта. Для тела она сравнивается с остатком плана (`residualFortress`).');
	lines.push('- Температура конца тела сравнивается по `ТД2 коррекция` — устройство работает именно по ней.');
	lines.push('- План берётся из той же модели `@ssvc/rectification`, что у интерфейса и MCP; длительность голов включает стабилизацию (`timers.heads`).');
	lines.push('- Отчёт не доказывает причину расхождения: только фиксирует его и относит к классу; решение — за технологом.');

	return lines.join('\n');
}

/**
 * Пишет `report.md` и `diff.json` в каталог.
 * @returns {{reportPath: string, diffPath: string}}
 */
export function writeReport(outDir, { runRecord, plan = null, comparison = null, runJson = {} }) {
	fs.mkdirSync(outDir, { recursive: true });
	const reportPath = path.join(outDir, 'report.md');
	const diffPath = path.join(outDir, 'diff.json');
	fs.writeFileSync(reportPath, renderReport({ runRecord, plan, comparison, runJson }), 'utf-8');
	fs.writeFileSync(diffPath, JSON.stringify({ run: runRecord, plan, comparison }, null, 2), 'utf-8');
	return { reportPath, diffPath };
}
