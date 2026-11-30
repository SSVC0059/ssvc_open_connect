/**
 * Отчёт по сравнению прогона с планом: markdown для человека и diff.json для
 * машинной обработки/LLM. Сырые логи в репозиторий не попадают — отчёт пишется
 * в каталог, который передал пользователь (обычно `.local/validation/reports/…`).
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

function signed(value, unit = '') {
	if (!Number.isFinite(value)) return '—';
	return `${value > 0 ? '+' : ''}${value}${unit}`;
}

function mdCell(value) {
	if (value === null || value === undefined || value === '') return '—';
	return String(value).replace(/\|/g, '\\|');
}

function stageRow(row) {
	const actual = row.actual;
	const expected = row.expected;
	const duration = `${formatDuration(actual?.durationSec)} / ${formatDuration(expected?.durationSec)}`;
	const volume = `${mdCell(actual?.volumeMl)} / ${mdCell(expected?.volumeMl)}`;
	const delta = `${signed(row.delta?.durationPct, ' %')} / ${signed(row.delta?.volumePct, ' %')}`;
	const reasons = row.reasons.length ? row.reasons.join('; ') : 'в допуске';
	return `| ${mdCell(row.label)} | ${duration} | ${volume} | ${delta} | ${mdCell(row.status)} | ${mdCell(reasons)} |`;
}

/**
 * @param {{runRecord: object, plan: object, comparison: object, runJson?: object}} input
 * @returns {string} markdown
 */
export function renderReport({ runRecord, plan, comparison, runJson = {} }) {
	const quality = comparison.quality ?? {};
	const lines = [];

	lines.push(`# Отчёт по прогону ${runRecord.runId ?? '(без run_id)'}`, '');
	lines.push(
		`- Версия лога: **${runRecord.version ?? 'неизвестна'}**; дата: ${runRecord.date ?? '—'}; оператор: ${runRecord.operator ?? '—'}.`
	);
	lines.push(
		`- Профиль: ${runRecord.profile?.id ?? '—'} (${runRecord.profile?.volumeL ?? '—'} л, ${runRecord.profile?.strengthVol ?? '—'} % об., ${runRecord.profile?.powerKw ?? '—'} кВт).`
	);
	lines.push(
		`- Качество данных: строк прочитано ${quality.rowsRead ?? 0} из ${quality.rowsTotal ?? 0}, гэпов ${quality.gaps?.length ?? 0}, профиль ${quality.profileMissing ? 'нет' : 'есть'}, stageMap ${quality.stageMapMissing ? 'нет' : 'есть'}.`
	);
	if (runJson.notes) lines.push(`- Заметки оператора: ${runJson.notes}`);
	lines.push('');

	lines.push('## Классификация', '');
	lines.push(`**${comparison.classification}** — по правилам: \`data_quality\` (нет профиля/лога), \`run_anomaly\` (стопы/гэпы/паузы), \`model_error\` (расхождение без аномалий), \`ok\`.`);
	if (comparison.anomalies.length) {
		lines.push('', 'Признаки аномалии прогона:');
		for (const anomaly of comparison.anomalies) lines.push(`- ${anomaly}`);
	}
	lines.push('');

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
	lines.push('');

	lines.push('## Сравнение по стадиям', '');
	lines.push('| Стадия | Факт / план, время | Факт / план, мл | Δ время / объём | Статус | Причина |');
	lines.push('|---|---|---|---|---|---|');
	for (const row of comparison.rows) lines.push(stageRow(row));
	lines.push('');

	lines.push('## Итоги', '');
	lines.push(
		`- Факт: ${formatDuration(comparison.totals.actual?.durationSec)}; план: ${formatDuration(comparison.totals.expected?.durationSec)}; Δ ${signed(comparison.totals.delta.durationPct, ' %')}.`
	);
	lines.push(
		`- Объём: факт ${mdCell(comparison.totals.actual?.volumeMl)} мл; план ${mdCell(comparison.totals.expected?.volumeMl)} мл; Δ ${signed(comparison.totals.delta.volumePct, ' %')}.`
	);
	lines.push('');

	if (comparison.evidence.length) {
		lines.push('## Расхождения (evidence)', '');
		for (const item of comparison.evidence) lines.push(`- ${item}`);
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

	if (quality.notes?.length) {
		lines.push('## Ограничения и заметки', '');
		for (const note of quality.notes) lines.push(`- ${note}`);
		lines.push('');
	}

	lines.push('## Допущения', '');
	lines.push('- Стадии сопоставлены по `stageMap` из run.json, а не по «догадке» о кодах `Этап`.');
	lines.push('- Поток стадии = (открытие / период) × ёмкость клапана из метаданных (V1/V2/V3); ёмкости подставляются по плану: головы — V1, подголовники — V3, тело — V2, хвосты — V3.');
	lines.push('- План берётся из той же модели `@ssvc/rectification`, что у интерфейса и MCP; длительность голов включает стабилизацию (`timers.heads`).');
	lines.push('- Крепость голов/подголовников/тела для сравнения — 96 % об.; хвостов — `tails.strengthPct` или 45 % (D4).');
	lines.push('- Отчёт не доказывает причину расхождения: только фиксирует его и относит к классу; решение — за технологом.');

	return lines.join('\n');
}

/**
 * Пишет `report.md` и `diff.json` в каталог.
 * @returns {{reportPath: string, diffPath: string}}
 */
export function writeReport(outDir, { runRecord, plan, comparison, runJson = {} }) {
	fs.mkdirSync(outDir, { recursive: true });
	const reportPath = path.join(outDir, 'report.md');
	const diffPath = path.join(outDir, 'diff.json');
	fs.writeFileSync(reportPath, renderReport({ runRecord, plan, comparison, runJson }), 'utf-8');
	fs.writeFileSync(
		diffPath,
		JSON.stringify({ run: runRecord.totals, plan, comparison }, null, 2),
		'utf-8'
	);
	return { reportPath, diffPath };
}
