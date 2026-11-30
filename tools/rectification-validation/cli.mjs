#!/usr/bin/env node
/**
 * CLI валидации ректификации: run-dir → report.md + diff.json.
 *
 * Ожидаемая структура каталога прогона:
 *   log.csv        CSV с SD-карты (CP1251, `;`, десятичная запятая) — обязателен
 *   profile.json   профиль, с которым шёл прогон — обязателен
 *   run.json       run_id, дата, оператор, stageMap, valveByStage, notes — желателен
 *
 * Сеть не используется. Сырые логи в репозиторий не коммитятся (`.local/`).
 *
 * Запуск:
 *   node tools/rectification-validation/cli.mjs \
 *     --run-dir .local/validation/runs/<id> \
 *     --out .local/validation/reports/<id>
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseLog } from './parseLog.mjs';
import { normalize } from './normalize.mjs';
import { buildExpectedPlan, compare } from './compare.mjs';
import { writeReport, formatDuration } from './report.mjs';
import { buildPrompt } from './llmPrompt.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function parseArgs(argv) {
	const args = { runDir: null, out: null, profile: null, log: null, encoding: 'windows-1251', help: false };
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

function findLogFile(runDir, runJson, explicit) {
	if (explicit) return path.resolve(explicit);
	if (runJson?.log) return path.resolve(runDir, runJson.log);
	const csv = fs
		.readdirSync(runDir)
		.filter((name) => name.toLowerCase().endsWith('.csv'))
		.sort();
	return csv.length ? path.join(runDir, csv[0]) : null;
}

/** Разбор профиля: полный профиль или обёртка `{ profile: … }`. */
function unwrapProfile(value) {
	return value?.profile && typeof value.profile === 'object' ? value.profile : value;
}

export function runValidation({ runDir, outDir, profilePath = null, logPath = null, encoding = 'windows-1251' }) {
	if (!runDir || !fs.existsSync(runDir)) throw new Error(`каталог прогона не найден: ${runDir}`);
	const runJsonPath = path.join(runDir, 'run.json');
	const profileJsonPath = profilePath ? path.resolve(profilePath) : path.join(runDir, 'profile.json');
	const runJson = readJson(runJsonPath, 'run.json') ?? {};
	const rawProfile = readJson(profileJsonPath, 'profile.json');
	if (!rawProfile) throw new Error(`нет profile.json: ${profileJsonPath}`);
	const profile = unwrapProfile(rawProfile);

	const logFile = findLogFile(runDir, runJson, logPath);
	if (!logFile) throw new Error(`в каталоге прогона нет CSV-лога: ${runDir}`);

	const parsed = parseLog(fs.readFileSync(logFile), { encoding });
	const runRecord = normalize(parsed, { profile, run: runJson });
	const plan = buildExpectedPlan(profile);
	const comparison = compare(runRecord, plan);
	const prompt = buildPrompt({ runRecord, plan, comparison, runJson, notes: runJson.notes ?? '' });

	const finalOut = outDir ?? path.join('.local', 'validation', 'reports', String(runRecord.runId ?? path.basename(runDir)));
	const paths = writeReport(finalOut, { runRecord, plan, comparison, runJson });
	fs.writeFileSync(path.join(finalOut, 'llm-input.json'), JSON.stringify({ prompt }, null, 2), 'utf-8');

	return { runRecord, plan, comparison, paths, prompt };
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
		const { runRecord, comparison, paths } = runValidation({
			runDir: args.runDir,
			outDir: args.out,
			profilePath: args.profile,
			logPath: args.log,
			encoding: args.encoding
		});

		console.log(`Прогон: ${runRecord.runId ?? '(без run_id)'} (лог ${runRecord.version ?? '?'})`);
		console.log(
			`Строк: ${runRecord.quality.rowsRead}, гэпов: ${runRecord.quality.gaps.length}, качество: ${runRecord.quality.valid ? 'valid' : 'invalid'}`
		);
		console.log(
			`Факт ${formatDuration(comparison.totals.actual?.durationSec)} / план ${formatDuration(comparison.totals.expected?.durationSec)}; объём ${comparison.totals.actual?.volumeMl ?? '—'} / ${comparison.totals.expected?.volumeMl ?? '—'} мл`
		);
		console.log(`Классификация: ${comparison.classification}`);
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
  --log <file>      явный CSV вместо первого *.csv в каталоге
  --encoding <enc>  кодировка лога (по умолчанию windows-1251)
  --help            эта справка`);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
	process.exitCode = main();
}
