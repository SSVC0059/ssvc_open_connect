/**
 * Промпт и строгая схема для LLM-анализа расхождений.
 *
 * LLM здесь — аналитик расхождений, а не источник истины: он объясняет diff,
 * но не меняет модель и не подгоняет константы. Каждая гипотеза обязана
 * ссылаться на колонку/время/строку лога (evidence), иначе отклоняется.
 */

export const DATA_QUALITY_VALUES = ['ok', 'partial', 'invalid'];

export const DECISION_VALUES = ['confirm', 'revise', 'unknown'];

export const LLM_SCHEMA_TEXT = `{
  "run_id": "string",
  "summary": "string",
  "data_quality": "ok | partial | invalid",
  "hypotheses": [
    {
      "cause": "string",
      "evidence": "string — колонка/время/строка лога, обязательно с числом или диапазоном",
      "confidence": 0.0,
      "model_parameter": "string | null",
      "recommended_change": "string | null"
    }
  ],
  "decisions": { "D1": "confirm | revise | unknown", "D2": "…", "D4": "…" },
  "limitations": ["string"]
}`;

function compact(value, limit = 4000) {
	const text = JSON.stringify(value);
	return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

/**
 * Строит текст промпта. Вход — уже нормализованные данные, без сырого лога
 * (сырые строки попадают только как evidence в diff/отчёте).
 *
 * `plan`/`comparison` могут быть `null` (режим `--analysis-only`): тогда
 * промпт просит разобрать сам журнал — стадии, события, аномалии, качество —
 * без сравнения с планом и без выводов `model_error`.
 */
export function buildPrompt({ runRecord, plan = null, comparison = null, runJson = {}, notes = '' }) {
	const lines = [
		'Ты — аналитик расхождений между планом ректификации и фактическим прогоном.',
		'Задача: объяснить, где и почему факт расходится с планом, и какие гипотезы это подтверждают.',
		'Запрещено: менять модель, предлагать «подогнать» константы под один прогон, утверждать причину без evidence.',
		'',
		'Верни СТРОГО один JSON-объект без markdown и пояснений по схеме:',
		LLM_SCHEMA_TEXT,
		'',
		'Правила:',
		'1. Каждая гипотеза обязана ссылаться на колонку/время/строку лога в поле evidence (например: «ТД2 91,4→96,8 °C, 02:10–02:40», «строка 47, open/period 2,1 с/10 с»).',
		'2. confidence — число 0…1; без evidence гипотеза отклоняется.',
		'3. data_quality = invalid, если нет profile.json/run.json или лог битый; partial — если есть гэпы/стопы.',
		'4. decisions: D1 (пар/верх колонны), D2 (hearts_finish_temp — ТД2 или куб), D4 (крепость хвостов) — confirm/revise/unknown ТОЛЬКО по данным этого прогона.',
		'5. limitations — что проверить нельзя (один прогон, нет измеренных объёмов и т.п.).',
		''
	];
	if (!plan || !comparison) {
		lines.push(
			'6. Профиль и план не переданы: сравнивать не с чем. Разбирай сам журнал — стадии, события предекремента, аномалии, качество; решения D1/D2/D4 — по данным ТД и крепости куба.',
			''
		);
	}
	lines.push(
		`Прогон: ${compact({
			run_id: runRecord.runId,
			version: runRecord.versionFull ?? runRecord.version,
			stageMap: runRecord.stageMap,
			stageMapSource: runRecord.stageMapSource,
			totals: runRecord.totals,
			events: runRecord.events,
			stages: runRecord.stages.map((stage) => ({
				code: stage.code,
				label: stage.label,
				durationSec: stage.durationSec,
				volumeMl: stage.volumeMl,
				volumeByCountersMl: stage.volumeByCountersMl,
				flowMlh: stage.flowMlh,
				cubeStrengthAvg: stage.cubeStrengthAvg,
				cubeStrengthEnd: stage.cubeStrengthEnd,
				td1CorrectionEnd: stage.td1CorrectionEnd,
				td2CorrectionEnd: stage.td2CorrectionEnd,
				stops: stage.stops
			}))
		})}`,
		`Качество данных: ${compact(runRecord.quality)}`,
		plan ? `План модели: ${compact(plan)}` : 'План модели: не передан.',
		comparison
			? `Расхождение: ${compact({
					classification: comparison.classification,
					metrics: comparison.metrics,
					totals: comparison.totals,
					rows: comparison.rows,
					anomalies: comparison.anomalies
				})}`
			: 'Расхождение: не считалось (нет профиля или --analysis-only).',
		notes ? `Заметки оператора: ${notes}` : 'Заметки оператора: нет.',
		runJson.notes ? `Комментарий run.json: ${runJson.notes}` : ''
	);
	return lines.filter(Boolean).join('\n');
}

/** Достаёт JSON из ответа модели (допускает ```json-блок). */
export function parseLlmOutput(text) {
	if (typeof text !== 'string' || !text.trim()) {
		return { ok: false, errors: ['пустой ответ'] };
	}
	const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
	const candidate = (fenced ? fenced[1] : text).trim();
	try {
		return { ok: true, value: JSON.parse(candidate), errors: [] };
	} catch (error) {
		return { ok: false, errors: [`невалидный JSON: ${error.message}`] };
	}
}

/**
 * Проверяет объект ответа LLM по схеме. Возвращает `{ok, errors}`;
 * ошибки — человекочитаемые, без исключений.
 */
export function validateLlmOutput(value) {
	const errors = [];
	const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
	if (!isObject) return { ok: false, errors: ['ответ должен быть JSON-объектом'] };

	if (typeof value.run_id !== 'string' || !value.run_id.trim()) errors.push('run_id: непустая строка');
	if (typeof value.summary !== 'string' || !value.summary.trim()) errors.push('summary: непустая строка');
	if (!DATA_QUALITY_VALUES.includes(value.data_quality)) {
		errors.push(`data_quality: одно из ${DATA_QUALITY_VALUES.join('|')}`);
	}
	if (!Array.isArray(value.hypotheses)) {
		errors.push('hypotheses: массив');
	} else {
		value.hypotheses.forEach((hypothesis, index) => {
			const prefix = `hypotheses[${index}]`;
			if (!hypothesis || typeof hypothesis !== 'object') {
				errors.push(`${prefix}: объект`);
				return;
			}
			if (typeof hypothesis.cause !== 'string' || !hypothesis.cause.trim()) {
				errors.push(`${prefix}.cause: непустая строка`);
			}
			const evidence = hypothesis.evidence;
			if (typeof evidence !== 'string' || evidence.trim().length < 8) {
				errors.push(`${prefix}.evidence: обязательное описание со ссылкой на лог`);
			} else if (!/\d/.test(evidence)) {
				errors.push(`${prefix}.evidence: нужен номер строки, время или значение (цифры)`);
			}
			const confidence = hypothesis.confidence;
			if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) {
				errors.push(`${prefix}.confidence: число 0…1`);
			}
			if (hypothesis.model_parameter !== null && typeof hypothesis.model_parameter !== 'string') {
				errors.push(`${prefix}.model_parameter: строка или null`);
			}
			if (hypothesis.recommended_change !== null && typeof hypothesis.recommended_change !== 'string') {
				errors.push(`${prefix}.recommended_change: строка или null`);
			}
		});
	}
	if (!value.decisions || typeof value.decisions !== 'object') {
		errors.push('decisions: объект D1/D2/D4');
	} else {
		for (const key of ['D1', 'D2', 'D4']) {
			if (!DECISION_VALUES.includes(value.decisions[key])) {
				errors.push(`decisions.${key}: одно из ${DECISION_VALUES.join('|')}`);
			}
		}
	}
	if (!Array.isArray(value.limitations) || value.limitations.some((item) => typeof item !== 'string')) {
		errors.push('limitations: массив строк');
	}

	return { ok: errors.length === 0, errors };
}

/** Валидный пример ответа — для тестов и CI без сети. */
export const MOCK_LLM_OUTPUT = {
	run_id: 'fixture-run',
	summary: 'Длительность тела короче плана; совпадение с ростом ТД2 и стопом.',
	data_quality: 'partial',
	hypotheses: [
		{
			cause: 'Ранний рост ТД2 сократил тело',
			evidence: 'ТД2 91,4→96,8 °C на 02:10–02:40, строка 47',
			confidence: 0.6,
			model_parameter: 'hearts_finish_temp',
			recommended_change: 'Проверить расположение датчика ТД2 (D2)'
		}
	],
	decisions: { D1: 'unknown', D2: 'revise', D4: 'unknown' },
	limitations: ['Один прогон; измеренные объёмы фракций отсутствуют']
};
