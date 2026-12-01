import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { main, parseArgs, runValidation } from '../cli.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN_DIR = path.join(HERE, '..', 'fixtures', 'run-p1');

function tempDir(prefix = 'rect-validation-') {
	return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('parseArgs: обязательные аргументы и ошибки', () => {
	const args = parseArgs(['--run-dir', 'runs/1', '--out', 'reports/1', '--encoding', 'windows-1251']);
	assert.equal(args.runDir, 'runs/1');
	assert.equal(args.out, 'reports/1');
	assert.equal(args.encoding, 'windows-1251');

	assert.throws(() => parseArgs(['--run-dir']), /нужно значение/);
	assert.throws(() => parseArgs(['--unknown']), /неизвестный аргумент/);
});

test('runValidation: fixture run → report.md, diff.json, llm-input.json', () => {
	const outDir = tempDir();
	const { runRecord, comparison, paths } = runValidation({ runDir: RUN_DIR, outDir });

	assert.equal(runRecord.runId, 'p1-fixture');
	assert.equal(runRecord.version, 2.3);
	assert.equal(runRecord.stages.length, 3, 'в фикстуре три стадии, хвосты выключены');
	assert.equal(runRecord.stages[0].label, 'heads');
	assert.ok(Number.isFinite(runRecord.stages[0].durationSec));
	assert.equal(comparison.classification, 'ok');
	assert.equal(comparison.rows.length, 3);

	assert.ok(fs.existsSync(paths.reportPath));
	assert.ok(fs.existsSync(paths.diffPath));
	assert.ok(fs.existsSync(path.join(outDir, 'llm-input.json')));

	const report = fs.readFileSync(paths.reportPath, 'utf-8');
	assert.ok(report.includes('# Отчёт по прогону p1-fixture'));
	assert.ok(report.includes('## Классификация'));
	assert.ok(report.includes('## Сравнение по стадиям'));
	assert.ok(report.includes('ok'));

	const diff = JSON.parse(fs.readFileSync(paths.diffPath, 'utf-8'));
	assert.equal(diff.comparison.classification, 'ok');
	assert.ok(diff.plan.stages.heads.volumeMl > 0);

	const llm = JSON.parse(fs.readFileSync(path.join(outDir, 'llm-input.json'), 'utf-8'));
	assert.ok(llm.prompt.includes('Ты — аналитик расхождений'));
});

test('runValidation: нет profile.json → понятная ошибка', () => {
	const runDir = tempDir();
	fs.copyFileSync(path.join(RUN_DIR, 'log.csv'), path.join(runDir, 'log.csv'));

	assert.throws(() => runValidation({ runDir, outDir: tempDir() }), /нет profile\.json/);
});

test('runValidation: нет каталога прогона → ошибка', () => {
	assert.throws(() => runValidation({ runDir: path.join(os.tmpdir(), 'definitely-missing-dir-xyz'), outDir: tempDir() }), /не найден/);
});

test('main: --help → 0, отсутствие --run-dir → 2, плохой каталог → 1', () => {
	assert.equal(main(['--help']), 0);
	assert.equal(main([]), 2);
	assert.equal(main(['--run-dir', path.join(os.tmpdir(), 'missing-run-xyz')]), 1);
});

test('main: успешный прогон фикстуры → 0 и отчёт по указанному --out', () => {
	const outDir = tempDir();
	const code = main(['--run-dir', RUN_DIR, '--out', outDir]);
	assert.equal(code, 0);
	assert.ok(fs.existsSync(path.join(outDir, 'report.md')));
});

test('runValidation: несколько CSV в каталоге → ошибка со списком', () => {
	const runDir = tempDir();
	fs.copyFileSync(path.join(RUN_DIR, 'log.csv'), path.join(runDir, 'a.csv'));
	fs.copyFileSync(path.join(RUN_DIR, 'log.csv'), path.join(runDir, 'b.csv'));
	fs.copyFileSync(path.join(RUN_DIR, 'profile.json'), path.join(runDir, 'profile.json'));

	assert.throws(() => runValidation({ runDir, outDir: tempDir() }), /несколько CSV: a\.csv, b\.csv/);
});

test('runValidation: --analysis-only без профиля строит отчёт и не сравнивает', () => {
	const runDir = tempDir();
	fs.copyFileSync(path.join(RUN_DIR, 'log.csv'), path.join(runDir, 'log.csv'));
	const outDir = tempDir();
	const { comparison, runRecord, paths } = runValidation({ runDir, outDir, analysisOnly: true });

	assert.equal(comparison, null, 'сравнения с планом нет');
	assert.equal(runRecord.quality.profileMissing, true);
	assert.equal(runRecord.stageMapSource, 'inferred');
	// Синтетическая фикстура не похожа на реальный лог (средняя стадия длинная),
	// поэтому проверяем только то, что карта выведена и покрывает все коды;
	// сами правила вывода — в normalize.test.mjs.
	assert.deepEqual(Object.keys(runRecord.stageMap).sort(), ['1', '2', '3']);
	const report = fs.readFileSync(paths.reportPath, 'utf-8');
	assert.ok(report.includes('analysis_only'));
	assert.ok(!report.includes('## Сравнение по стадиям'));
});

test('runValidation: --stage-map без профиля — карта из CLI имеет приоритет и валидируется', () => {
	const runDir = tempDir();
	fs.copyFileSync(path.join(RUN_DIR, 'log.csv'), path.join(runDir, 'log.csv'));

	const { runRecord } = runValidation({
		runDir,
		outDir: tempDir(),
		analysisOnly: true,
		stageMapOverride: '{"1":"heads","2":"late_heads","3":"hearts"}'
	});
	assert.equal(runRecord.stageMapSource, 'cli');
	assert.deepEqual(runRecord.stageMap, { 1: 'heads', 2: 'late_heads', 3: 'hearts' });

	assert.throws(
		() =>
			runValidation({
				runDir,
				outDir: tempDir(),
				analysisOnly: true,
				stageMapOverride: '{"1":"heads"}'
			}),
		/не покрывает коды из лога: 2, 3/
	);
});
