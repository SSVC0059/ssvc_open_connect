import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
	buildPrompt,
	parseLlmOutput,
	validateLlmOutput,
	MOCK_LLM_OUTPUT,
	LLM_SCHEMA_TEXT
} from '../llmPrompt.mjs';

function validOutput(overrides = {}) {
	return { ...structuredClone(MOCK_LLM_OUTPUT), ...overrides };
}

test('MOCK_LLM_OUTPUT проходит схему', () => {
	const result = validateLlmOutput(validOutput());
	assert.deepEqual(result, { ok: true, errors: [] });
});

test('схема отклоняет гипотезу без evidence', () => {
	const value = validOutput();
	delete value.hypotheses[0].evidence;
	const result = validateLlmOutput(value);
	assert.equal(result.ok, false);
	assert.ok(result.errors.some((error) => error.includes('hypotheses[0].evidence')));
});

test('схема отклоняет evidence без цифр (ссылку на лог)', () => {
	const value = validOutput();
	value.hypotheses[0].evidence = 'датчик температуры';
	const result = validateLlmOutput(value);
	assert.equal(result.ok, false);
	assert.ok(result.errors.some((error) => error.includes('цифры')));
});

test('схема отклоняет confidence вне 0…1 и неизвестное решение D1/D2/D4', () => {
	const badConfidence = validOutput();
	badConfidence.hypotheses[0].confidence = 1.5;
	assert.equal(validateLlmOutput(badConfidence).ok, false);

	const badDecision = validOutput();
	badDecision.decisions.D2 = 'maybe';
	const result = validateLlmOutput(badDecision);
	assert.equal(result.ok, false);
	assert.ok(result.errors.some((error) => error.includes('decisions.D2')));
});

test('схема требует data_quality из перечисления и limitations', () => {
	const value = validOutput({ data_quality: 'great', limitations: 'нет данных' });
	const result = validateLlmOutput(value);
	assert.equal(result.ok, false);
	assert.ok(result.errors.some((error) => error.includes('data_quality')));
	assert.ok(result.errors.some((error) => error.includes('limitations')));
});

test('parseLlmOutput: JSON в ```json-блоке и невалидный ответ', () => {
	const fenced = '```json\n{"run_id":"x"}\n```';
	const parsed = parseLlmOutput(fenced);
	assert.equal(parsed.ok, true);
	assert.deepEqual(parsed.value, { run_id: 'x' });

	const broken = parseLlmOutput('{oops}');
	assert.equal(broken.ok, false);
	assert.ok(broken.errors[0].includes('невалидный JSON'));

	assert.equal(parseLlmOutput('').ok, false);
});

test('buildPrompt: содержит схему, запрет подгонки и данные прогона', () => {
	const run = {
		runId: 'run-1',
		version: 2.3,
		totals: { durationSec: 3600, volumeMl: 1000 },
		stages: [{ code: 1, label: 'heads', durationSec: 3600, volumeMl: 1000, flowMlh: 1000, strengthAvg: 96, td2End: 80, stops: 0 }],
		quality: { valid: true, gaps: [], notes: [] }
	};
	const plan = { feasible: true, stages: { heads: { durationSec: 3600, volumeMl: 1000 } }, totals: { durationSec: 3600, volumeMl: 1000 }, issues: [] };
	const comparison = { classification: 'ok', metrics: {}, totals: {}, rows: [], anomalies: [] };

	const prompt = buildPrompt({ runRecord: run, plan, comparison, runJson: { notes: 'без пауз' } });
	assert.ok(prompt.includes(LLM_SCHEMA_TEXT.slice(0, 40)));
	assert.ok(prompt.includes('Запрещено'));
	assert.ok(prompt.includes('run-1'));
	assert.ok(prompt.includes('без пауз'));
	assert.ok(prompt.includes('evidence'));
});
