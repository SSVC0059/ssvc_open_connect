#!/usr/bin/env node
/**
 * CLI валидации ректификации: run-dir → report.md + diff.json.
 *
 * Ожидаемая структура каталога прогона:
 *   log.csv        CSV с SD-карты (CP1251, `;`, десятичная запятая) — обязателен
 *   profile.json   профиль, с которым шёл прогон — обязателен (кроме --analysis-only)
 *   run.json       run_id, дата, оператор, stageMap, valveByStage, notes — желателен
 *
 * Без `run.json.stageMap` карта стадий выводится из лога (`inferStageMap`):
 * это эвристика по кодам и длительностям, в отчёте она помечается как «проверьте».
 *
 * Сеть не используется. Сырые логи в репозиторий не коммитятся (`.local/`).
 *
 * Запуск:
 *   node tools/rectification-validation/cli.mjs \
 *     --run-dir .local/validation/runs/<id> \
 *     --out .local/validation/reports/<id>
 *
 * Только анализ (без профиля и сравнения с планом):
 *   node tools/rectification-validation/cli.mjs --run-dir <id> --analysis-only
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseLog } from './parseLog.mjs';
import { inferStageMap, normalize } from './normalize.mjs';
import { buildExpectedPlan, compare } from './compare.mjs';
import { writeReport, formatDuration } from './report.mjs';
import { buildPrompt } from './llmPrompt.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function parseArgs(argv) {
	const args = {
		runDir: null,
		out: null,
		profile: null,
		log: null,
		encoding: 'windows-1251',
		analysisOnly: false,
		stageMap: null,
		help: false
	};
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		const value = () => {
			const next = argv[i + 1];
			if (!next || next.startsWith('--')) throw new Error(`для ${arg} нужно значение`);
			i += 1;
			return next;
		};
		if (arg === '--run-dir') args.runDir = value();
		else if (arg === '--out') args.out = value();
		else if (arg === '--profile') args.profile = value();
		else if (arg === '--log') args.log = value();
		else if (arg === '--encoding') args.encoding = value();
		else if (arg === '--stage-map') args.stageMap = value();
		else if (arg === '--analysis-only' || arg === '--no-plan') args.analysisOnly = true;
		else if (arg === '--help' || arg === '-h') args.help = true;
		else throw new Error(`неизвестный аргумент: ${arg}`);
	}
	return args;
}

function readJson(filePath, label) {
	if (!fs.existsSync(filePath)) return null;
	try {
		return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
	} catch (error) {
		throw new Error(`${label} не является JSON: ${error.message}`);
	}
}

/**
 * Парсит `--stage-map '{"1":"heads","2":"hearts"}'` и проверяет, что карта
 * покрывает все коды из лога. Ошибка — до чтения профиля и расчёта плана:
 * чужая нумерация стадий хуже, чем честный отказ.
 */
function parseStageMapOption(raw, parsed) {
	let value;
	try {
		value = JSON.parse(raw);
	} catch (error) {
		throw new Error(`--stage-map не является JSON: ${error.message}`);
	}
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error('--stage-map должен быть объектом вида {"1":"heads","2":"hearts"}');
	}
	const codes = [...new Set(parsed.rows.map((row) => row.stage))];
	const missing = codes.filter((code) => !value[String(code)]);
	if (missing.length) {
		throw new Error(
			`--stage-map не покрывает коды из лога: ${missing.join(', ')}. ` +
				`В логе: ${codes.join(', ')}; известно: ${Object.keys(value).join(', ')}`
		);
	}
	return value;
}

function findLogFile(runDir, runJson, explicit) {
	if (explicit) return path.resolve(explicit);
	if (runJson?.log) return path.resolve(runDir, runJson.log);
	const csv = fs
		.readdirSync(runDir)
		.filter((name) => name.toLowerCase().endsWith('.csv'))
		.sort();
	if (!csv.length) return null;
	// Несколько CSV в каталоге — повод спросить, а не угадывать: молча
	// сравнивать не тот прогон хуже, чем понятная ошибка.
	if (csv.length > 1) {
		throw new Error(
			`в каталоге ${runDir} несколько CSV: ${csv.join(', ')}. Укажите нужный через --log`
		);
	}
	return path.join(runDir, csv[0]);
}

/** Разбор профиля: полный профиль или обёртка `{ profile: … }`. */
function unwrapProfile(value) {
	return value?.profile && typeof value.profile === 'object' ? value.profile : value;
}

export function runValidation({
	runDir,
	outDir,
	profilePath = null,
	logPath = null,
	encoding = 'windows-1251',
	analysisOnly = false,
	stageMapOverride = null
}) {
	if (!runDir || !fs.existsSync(runDir)) throw new Error(`каталог прогона не найден: ${runDir}`);
	const runJsonPath = path.join(runDir, 'run.json');
	const profileJsonPath = profilePath ? path.resolve(profilePath) : path.join(runDir, 'profile.json');
	const runJson = readJson(runJsonPath, 'run.json') ?? {};

	const logFile = findLogFile(runDir, runJson, logPath);
	if (!logFile) throw new Error(`в каталоге прогона нет CSV-лога: ${runDir}`);
	const parsed = parseLog(fs.readFileSync(logFile), { encoding });

	const rawProfile = readJson(profileJsonPath, 'profile.json');
	if (!rawProfile && !analysisOnly) throw new Error(`нет profile.json: ${profileJsonPath}`);
	const profile = rawProfile ? unwrapProfile(rawProfile) : null;

	// Приоритет карты стадий: явный --stage-map → run.json → вывод из лога.
	let stageMap = runJson.stageMap ?? null;
	let stageMapSource = stageMap ? 'run.json' : null;
	if (stageMapOverride) {
		stageMap = parseStageMapOption(stageMapOverride, parsed);
		stageMapSource = 'cli';
	} else if (!stageMap) {
		stageMap = inferStageMap(parsed);
		stageMapSource = stageMap ? 'inferred' : null;
	}

	const runRecord = normalize(parsed, { profile, run: { ...runJson, stageMap, stageMapSource } });
	const plan = profile ? buildExpectedPlan(profile) : null;
	const comparison = plan ? compare(runRecord, plan) : null;
	const prompt = buildPrompt({ runRecord, plan, comparison, runJson, notes: runJson.notes ?? '' });

	const finalOut = outDir ?? path.join('.local', 'validation', 'reports', String(runRecord.runId ?? path.basename(runDir)));
	const paths = writeReport(finalOut, { runRecord, plan, comparison, runJson });
	fs.writeFileSync(path.join(finalOut, 'llm-input.json'), JSON.stringify({ prompt }, null, 2), 'utf-8');

	return { runRecord, plan, comparison, paths, prompt, analysisOnly };
}

export function main(argv = process.argv.slice(2)) {
	let args;
	try {
		args = parseArgs(argv);
	} catch (error) {
		console.error(`Ошибка: ${error.message}`);
		publicHelp();
		return 2;
	}
	if (args.help) {
		publicHelp();
		return 0;
	}
	if (!args.runDir) {
		console.error('Ошибка: укажите --run-dir');
		publicHelp();
		return 2;
	}

	try {
		const { runRecord, comparison, paths, analysisOnly } = runValidation({
			runDir: args.runDir,
			outDir: args.out,
			profilePath: args.profile,
			logPath: args.log,
			encoding: args.encoding,
			analysisOnly: args.analysisOnly,
			stageMapOverride: args.stageMap
		});

		console.log(`Прогон: ${runRecord.runId ?? '(без run_id)'} (лог ${runRecord.versionFull ?? runRecord.version ?? '?'})`);
		console.log(
			`Строк: ${runRecord.quality.rowsRead}, гэпов: ${runRecord.quality.gaps.length}, качество: ${runRecord.quality.valid ? 'valid' : 'invalid'}`
		);
		if (runRecord.stageMapSource === 'inferred') {
			console.log(`Карта стадий выведена из лога: ${JSON.stringify(runRecord.stageMap)} — проверьте.`);
		}
		if (!analysisOnly && comparison) {
			console.log(
				`Факт ${formatDuration(comparison.totals.actual?.durationSec)} / план ${formatDuration(comparison.totals.expected?.durationSec)}; объём ${comparison.totals.actual?.volumeMl ?? '—'} / ${comparison.totals.expected?.volumeMl ?? '—'} мл`
			);
			console.log(`Классификация: ${comparison.classification}`);
		} else {
			console.log('Режим анализа: сравнение с планом не выполнялось (нет профиля или --analysis-only).');
		}
		console.log(`Отчёт: ${paths.reportPath}`);
		console.log(`Diff:  ${paths.diffPath}`);
		return 0;
	} catch (error) {
		console.error(`Ошибка: ${error.message}`);
		return 1;
	}
}

function publicHelp() {
	console.log(`Использование: node ${path.relative(process.cwd(), path.join(HERE, 'cli.mjs'))} --run-dir <dir> [--out <dir>]

  --run-dir <dir>   каталог прогона: log.csv, profile.json, run.json (опционально)
  --out <dir>       каталог отчёта (по умолчанию .local/validation/reports/<run_id>)
  --profile <file>  явный profile.json вместо <run-dir>/profile.json
  --log <file>      явный CSV вместо единственного *.csv в каталоге
  --encoding <enc>  кодировка лога (по умолчанию windows-1251)
  --stage-map <json>  карта стадий, если её нет в run.json: '{"1":"heads","2":"late_heads","3":"hearts"}'
  --analysis-only   без профиля и сравнения с планом: только разбор лога
  --help            эта справка`);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
	process.exitCode = main();
}
