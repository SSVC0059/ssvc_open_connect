/**
 * Единые тесты математики ректификации.
 *
 * Это единственный источник истины для расчёта: интерфейс, MCP и документация
 * используют тот же `src/index.js`, поэтому проверять три копии не нужно.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { DistillationCycleModel, PRODUCT_STRENGTH, RHO_WATER_HOT, VALVE_INDEX, clampFirstPredecTd2, createDefaultProfile, formulaStartTempForMode, normalizeFormulaStartTemp } from '../src/index.js';

const model = new DistillationCycleModel();

function close(actual, expected, epsilon = 1e-6, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message} ожидалось ${expected}, получено ${actual}`,
  );
}

test('физика: температура кипения воды и азеотропа', () => {
  close(model.calculateBoilingTemp(0), 99.97, 0.01, 'вода');
  close(model.calculateBoilingTemp(97.17), 78.15, 0.01, 'азеотроп');
  close(model.calculateBoilingTemp(-10), 99.97, 0.01, 'отрицательная крепость');
});

test('физика: бисекция возвращает крепость по температуре', () => {
  const strength = model.findStrengthByTemp(85);
  close(model.calculateBoilingTemp(strength), 85, 0.05, 'обратный пересчёт');
});

test('флегмовое число: нулевой отбор — 999, положительный — конечно', () => {
  assert.equal(model.calculateRefluxRatio(10, 0), 999);
  assert.ok(Number.isFinite(model.calculateRefluxRatio(10, 2)));
});

test('АС: 20 л × 40 % = 8000 мл, 18 л × 40 % = 7200 мл', () => {
  const twenty = createDefaultProfile();
  twenty.volumeL = 20;
  twenty.strengthVol = 40;
  assert.equal(model.calculateProcess(twenty).analytics.totalAS, 8000);

  const eighteen = createDefaultProfile();
  eighteen.volumeL = 18;
  eighteen.strengthVol = 40;
  assert.equal(model.calculateProcess(eighteen).analytics.totalAS, 7200);
});

test('тело по температуре: hearts_finish_temp даёт объём и пересчитывает процент', () => {
  const profile = createDefaultProfile();
  profile.volumeL = 10;
  profile.strengthVol = 40;
  profile.ssvcSettings.hearts_finish_temp = 90;

  const result = model.calculateProcess(profile);
  assert.ok(result.analytics.fractions.heartsMl > 0);
  assert.notEqual(result.hearts.percent, 75);
  // T1: тело должно заканчиваться на заданной крепости куба, а не «примерно».
  close(result.analytics.residualFortress, model.findStrengthByTemp(90), 0.05, 'крепость остатка');
  close(
    model.calculateBoilingTemp(result.analytics.residualFortress),
    90,
    0.2,
    'температура остатка',
  );
});

test('формула: финальная и средняя скорости ниже начальной', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.formula = 1;
  profile.ssvcSettings.decrement = 10;
  profile.ssvcSettings.hearts_finish_temp = 95;
  profile.hearts.targetFlowMlh = 2000;

  const result = model.calculateProcess(profile);
  // Линия формулы 92→99 °C задаёт снижение; `decrement` (10 %) в модель
  // времени тела больше не входит — это настройка устройства, не линия.
  assert.ok(result.analytics.flows.hearts_final < result.analytics.flows.hearts);
  assert.ok(result.analytics.flows.hearts_avg < result.analytics.flows.hearts);
  assert.ok(result.analytics.flows.hearts_avg > result.analytics.flows.hearts_final);
});

test('подголовники: заданная скорость пересчитывается в объём и таймер', () => {
  const profile = createDefaultProfile();
  profile.late_heads.enabled = true;
  profile.late_heads.percent = 10;
  profile.late_heads.targetFlowMlh = 200;

  const result = model.calculateProcess(profile);
  assert.ok(result.analytics.fractions.lateHeadsMl > 0);
  assert.ok(result.analytics.timers.late_heads > 0);
  assert.ok(result.ssvcSettings.late_heads[0] > 0);
});

test('подголовники: авторасчёт при нулевой скорости', () => {
  const profile = createDefaultProfile();
  profile.late_heads.enabled = true;
  profile.late_heads.percent = 10;
  profile.late_heads.targetFlowMlh = 0;

  const result = model.calculateProcess(profile);
  assert.ok(result.analytics.fractions.lateHeadsMl > 0);
  assert.ok(result.analytics.timers.late_heads > 0);
  assert.ok(result.analytics.flows.late_heads > 0);
  assert.ok(result.ssvcSettings.late_heads[0] > 0);
});

test('подголовники «Авто»: скорость зависит от мощности, а не от клапана 3', () => {
  const make = (powerKw) => {
    const profile = createDefaultProfile();
    profile.late_heads.enabled = true;
    profile.late_heads.percent = 10;
    profile.late_heads.targetFlowMlh = 0;
    profile.powerKw = powerKw;
    return model.calculateProcess(profile).analytics.flows.late_heads;
  };

  const low = make(1);
  const mid = make(2.5);
  const high = make(5);
  // Больше мощность — больше пара — быстрее отбор (R=15 постоянный).
  assert.ok(low < mid && mid < high, `мощность не влияет: ${low}, ${mid}, ${high}`);
  // Поток пара ∝ мощности: 2.5 кВт → 12.2 л/ч конденсата → /16 ≈ 763 мл/ч.
  close(mid, 763, 2, 'авто подголовников при 2.5 кВт');
  close(high / mid, 2, 0.02, 'удвоение мощности удваивает отбор');

  // Клапан 3 не участвует: при той же мощности и другом клапане отбор тот же.
  const narrow = createDefaultProfile();
  narrow.late_heads.enabled = true;
  narrow.late_heads.targetFlowMlh = 0;
  narrow.ssvcSettings.valve_bw = [7000, 12000, 14000];
  assert.equal(model.calculateProcess(narrow).analytics.flows.late_heads, mid);
});

test('подголовники «Авто»: целевое ФЧ настраивается, явная скорость его перекрывает', () => {
  const base = createDefaultProfile();
  base.late_heads.enabled = true;
  base.late_heads.percent = 10;
  base.late_heads.targetFlowMlh = 0;

  const slow = structuredClone(base);
  slow.late_heads.targetRefluxRatio = 30;
  const fast = structuredClone(base);
  fast.late_heads.targetRefluxRatio = 5;

  const slowFlow = model.calculateProcess(slow).analytics.flows.late_heads;
  const fastFlow = model.calculateProcess(fast).analytics.flows.late_heads;
  assert.ok(slowFlow < fastFlow, 'больший КПН должен давать меньший отбор');

  const manual = structuredClone(base);
  manual.late_heads.targetRefluxRatio = 30;
  manual.late_heads.targetFlowMlh = 500;
  assert.equal(model.calculateProcess(manual).analytics.flows.late_heads, 500);

  // Невалидное ФЧ в «Авто» — ошибка, а не молчаливый дефолт.
  const bad = structuredClone(base);
  bad.late_heads.targetRefluxRatio = 0;
  const badResult = model.calculateProcess(bad);
  assert.equal(badResult.analytics.feasible, false);
  assert.ok(
    badResult.analytics.issues.some((issue) => issue.code === 'LATE_HEADS_TARGET_R_RANGE'),
    JSON.stringify(badResult.analytics.issues),
  );
});

test('хвосты: включаются отдельно, подголовники не рассчитываются', () => {
  const profile = createDefaultProfile();
  profile.late_heads.enabled = false;
  profile.tails.enabled = true;
  profile.tails.percent = 5;
  profile.tails.targetFlowMlh = 1500;

  const result = model.calculateProcess(profile);
  assert.ok(result.analytics.fractions.tailsMl > 0);
  assert.ok(result.analytics.timers.tails > 0);
  assert.equal(result.analytics.flows.tails, 1500);
  assert.equal(result.analytics.fractions.lateHeadsMl, 0);
  assert.equal(result.analytics.timers.late_heads, 0);
});

test('createDefaultProfile: полный ssvcSettings и valve_bw (без мёртвого valve_bw_tails)', () => {
  const profile = createDefaultProfile();
  // A5/Task 15: `valve_bw_tails` не читается ни моделью, ни прошивкой — поля нет.
  assert.equal(Object.hasOwn(profile.ssvcSettings, 'valve_bw_tails'), false);
  assert.deepEqual(profile.ssvcSettings.valve_bw, [7000, 12000, 7000]);
  assert.equal(profile.ssvcSettings.release_timer, 0);
  assert.equal(profile.ssvcSettings.release_speed, 0);
  assert.equal(profile.ssvcSettings.heads_final, 0);
  assert.deepEqual(profile.ssvcSettings.parallel_v3, []);
});

test('release_timer/release_speed/heads_final: null, undefined и -1 равны нулю', () => {
  const base = createDefaultProfile();
  base.volumeL = 10;
  base.strengthVol = 40;
  // Task 7: сами release/heads_final считаются только при extended_heads=1.
  base.ssvcSettings.extended_heads = 1;
  const expected = model.calculateProcess(base);

  const pick = (analytics) => ({
    heads_release: analytics.flows.heads_release,
    releaseMl: analytics.fractions.releaseMl,
    heads_final_flow: analytics.flows.heads_final,
    heads_flow: analytics.flows.heads,
    heads_timer: analytics.timers.heads,
  });

  const a = createDefaultProfile();
  a.volumeL = 10;
  a.strengthVol = 40;
  a.ssvcSettings.extended_heads = 1;
  delete a.ssvcSettings.release_speed;
  a.ssvcSettings.release_timer = null;
  a.ssvcSettings.heads_final = -1;

  const b = createDefaultProfile();
  b.volumeL = 10;
  b.strengthVol = 40;
  b.ssvcSettings.extended_heads = 1;
  b.ssvcSettings.release_timer = undefined;
  b.ssvcSettings.release_speed = undefined;
  b.ssvcSettings.heads_final = -1;

  assert.deepEqual(pick(model.calculateProcess(a).analytics), pick(expected.analytics));
  assert.deepEqual(pick(model.calculateProcess(b).analytics), pick(expected.analytics));
});

test('сброс голов: положительные release_timer/release_speed увеличивают отбор', () => {
  const base = createDefaultProfile();
  base.volumeL = 10;
  base.strengthVol = 40;
  const without = model.calculateProcess(base);

  const withRelease = createDefaultProfile();
  withRelease.volumeL = 10;
  withRelease.strengthVol = 40;
  // Task 7/T7: «Сброс и снижение» — один тумблер extended_heads.
  withRelease.ssvcSettings.extended_heads = 1;
  withRelease.ssvcSettings.release_timer = 3600;
  withRelease.ssvcSettings.release_speed = 60;
  const withR = model.calculateProcess(withRelease);

  assert.equal(without.analytics.flows.heads_release, 0);
  assert.equal(without.analytics.fractions.releaseMl, 0);
  assert.equal(withR.analytics.flows.heads_release, 3500);
  close(withR.analytics.fractions.releaseMl, 3500, 0.5);
});

test('heads_final задаёт финальную скорость голов', () => {
  const profile = createDefaultProfile();
  profile.volumeL = 10;
  profile.strengthVol = 40;
  profile.heads.targetFlowMlh = 2000;
  // Task 7/T7: heads_final учитывается только при extended_heads=1.
  profile.ssvcSettings.extended_heads = 1;
  // Task 4: 120 с > OPEN_MAX (99.9) — неисполнимое открытие. Валидное значение
  // в периоде голов (120 с): 30 с при клапане 7000 мл/ч даёт 1750 мл/ч.
  profile.ssvcSettings.heads_final = 30;

  const result = model.calculateProcess(profile);
  assert.equal(result.analytics.flows.heads, 2000);
  assert.equal(result.analytics.flows.heads_final, 1750);
  assert.ok(result.analytics.flows.heads_final < result.analytics.flows.heads);
});

test('время открытия клапана голов зависит от мощности', () => {
  const low = createDefaultProfile();
  low.powerKw = 2;
  const high = createDefaultProfile();
  high.powerKw = 4;

  const rLow = model.calculateProcess(low);
  const rHigh = model.calculateProcess(high);

  assert.ok(rLow.ssvcSettings.heads[0] > 0);
  assert.ok(rHigh.ssvcSettings.heads[0] > 0);
  assert.notEqual(rHigh.ssvcSettings.heads[0], rLow.ssvcSettings.heads[0]);
  assert.equal(rHigh.ssvcSettings.heads[1], rLow.ssvcSettings.heads[1]);
});

test('границы: нулевая мощность, 97.17 % и малый объём', () => {
  const zeroPower = createDefaultProfile();
  zeroPower.powerKw = 0;
  zeroPower.volumeL = 10;
  zeroPower.strengthVol = 40;
  const zero = model.calculateProcess(zeroPower);
  assert.equal(zero.analytics.totalAS, 4000);
  assert.ok(zero.analytics.timers.total_process >= 0);

  const azeotrope = createDefaultProfile();
  azeotrope.strengthVol = 97.17;
  close(model.calculateProcess(azeotrope).analytics.boilingTemp, 78.15, 0.01);

  const small = createDefaultProfile();
  small.volumeL = 0.5;
  small.strengthVol = 40;
  const tiny = model.calculateProcess(small);
  assert.equal(tiny.analytics.totalAS, 200);
  assert.ok(tiny.analytics.fractions.heartsMl >= 0);
});

test('чистота: calculateProcess не мутирует вход и детерминирован', () => {
  const profile = createDefaultProfile();
  profile.volumeL = 18;
  profile.strengthVol = 40;
  const before = structuredClone(profile);

  const first = model.calculateProcess(profile);
  const second = model.calculateProcess(profile);

  assert.deepEqual(profile, before, 'входной профиль изменён');
  assert.deepEqual(first.analytics, second.analytics, 'повторный расчёт отличается');
});

test('таймеры: total_process не учитывает стабилизацию дважды', () => {
  const profile = createDefaultProfile();
  profile.volumeL = 18;
  profile.strengthVol = 40;
  profile.stabilizationMin = 20;
  profile.tails.enabled = false;

  const result = model.calculateProcess(profile);
  const { heads, late_heads: lateHeads, hearts, tails, total_process: total } = result.analytics.timers;

  // heads уже включает стабилизацию: 1200 с не должны попасть в сумму второй раз.
  assert.equal(total, heads + lateHeads + hearts + tails, 'total_process ≠ сумма этапов');
  assert.ok(
    Math.abs(total - (heads + lateHeads + hearts + tails + 1200)) > 1,
    'стабилизация посчитана повторно',
  );
});

// ============================================================================
// Task 1: контракт модели — issues, feasible, лимиты входа, конечность JSON
// ============================================================================

/** Коды проблем результата — стабильный контракт для UI/MCP. */
const issueCodes = (result) => result.analytics.issues.map((issue) => issue.code);
const issueByCode = (result, code) =>
  result.analytics.issues.find((issue) => issue.code === code);

/** Проверяет невалидный вход: feasible=false, нужный code/field и конечный JSON. */
function assertInvalid(profile, code, field) {
  const result = model.calculateProcess(profile);

  assert.equal(
    result.analytics.feasible,
    false,
    `ожидалось feasible=false для ${code}, issues: ${JSON.stringify(result.analytics.issues)}`,
  );
  const issue = issueByCode(result, code);
  assert.ok(issue, `нет issue ${code}; получены: ${issueCodes(result).join(', ')}`);
  assert.equal(issue.severity, 'error');
  if (field !== undefined) {
    assert.equal(issue.field, field);
  }
  const json = JSON.stringify(result);
  assert.ok(!/Infinity|NaN/.test(json), `JSON содержит Infinity/NaN: ${json.slice(0, 400)}`);
  return result;
}

test('контракт: дефолтный профиль — issues=[], feasible=true, stabilizationSec', () => {
  const profile = createDefaultProfile();
  const result = model.calculateProcess(profile);

  assert.deepEqual(result.analytics.issues, []);
  assert.equal(result.analytics.feasible, true);
  // Стабилизация 20 мин — отдельным полем результата (Task 9 перенесёт её из heads_timer).
  assert.equal(result.analytics.stabilizationSec, 1200);
  // Пары рассчитаны, а не заменены входными.
  assert.ok(result.ssvcSettings.heads[0] > 0);
  assert.equal(result.ssvcSettings.heads[1], profile.ssvcSettings.heads[1]);
});

test('контракт: volumeL=0 — VOLUME_INVALID', () => {
  const profile = createDefaultProfile();
  profile.volumeL = 0;
  assertInvalid(profile, 'VOLUME_INVALID', 'volumeL');
});

test('контракт: strengthVol=98 — STRENGTH_RANGE', () => {
  const profile = createDefaultProfile();
  profile.strengthVol = 98;
  assertInvalid(profile, 'STRENGTH_RANGE', 'strengthVol');
});

test('контракт: powerKw=0 — POWER_INVALID, пары не отдаются', () => {
  const profile = createDefaultProfile();
  profile.powerKw = 0;
  const result = assertInvalid(profile, 'POWER_INVALID', 'powerKw');

  // Для невалидного входа вычисленные пары не должны уходить на устройство.
  assert.deepEqual(result.ssvcSettings.heads, profile.ssvcSettings.heads);
  assert.deepEqual(result.ssvcSettings.late_heads, profile.ssvcSettings.late_heads);
});

test('контракт: valve_bw=[0,1,1] — VALVE_BW_INVALID', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.valve_bw = [0, 1, 1];
  assertInvalid(profile, 'VALVE_BW_INVALID', 'ssvcSettings.valve_bw[0]');
});

test('контракт: valve_bw=[0,0,0] — по ошибке на стадию, а не одна', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.valve_bw = [0, 0, 0];
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const valveIssues = result.analytics.issues.filter((issue) => issue.code === 'VALVE_BW_INVALID');
  assert.deepEqual(
    valveIssues.map((issue) => issue.field).sort(),
    ['ssvcSettings.valve_bw[0]', 'ssvcSettings.valve_bw[1]', 'ssvcSettings.valve_bw[2]'],
  );
  const messages = valveIssues.map((issue) => issue.message).join(' ');
  for (const label of ['голов', 'тела', 'подголовников']) {
    assert.ok(messages.includes(label), `стадия «${label}» не названа: ${messages}`);
  }

  // Поздние фракции делят valve_bw[2] — обе стадии должны быть названы.
  const both = createDefaultProfile();
  both.ssvcSettings.valve_bw = [0, 0, 0];
  both.tails.enabled = true;
  const bothResult = model.calculateProcess(both);
  const bothValveIssues = bothResult.analytics.issues.filter(
    (issue) => issue.code === 'VALVE_BW_INVALID',
  );
  assert.equal(bothValveIssues.length, 4);
  assert.ok(bothValveIssues.some((issue) => issue.message.includes('хвостов')));
});

test('контракт: period=0 и period=1000 — PERIOD_RANGE', () => {
  const zero = createDefaultProfile();
  zero.ssvcSettings.heads = [0, 0];
  const zeroResult = assertInvalid(zero, 'PERIOD_RANGE', 'ssvcSettings.heads[1]');
  assert.deepEqual(zeroResult.ssvcSettings.heads, [0, 0]);

  const huge = createDefaultProfile();
  huge.ssvcSettings.heads = [0, 1000];
  assertInvalid(huge, 'PERIOD_RANGE', 'ssvcSettings.heads[1]');
});

test('контракт: stabilizationMin=301 — STABILIZATION_RANGE', () => {
  const profile = createDefaultProfile();
  profile.stabilizationMin = 301;
  assertInvalid(profile, 'STABILIZATION_RANGE', 'stabilizationMin');
});

test('контракт: любой невалидный вход даёт конечный JSON без Infinity/NaN', () => {
  const cases = [
    (p) => { p.volumeL = 0; },
    (p) => { p.volumeL = -1; },
    (p) => { p.strengthVol = -5; },
    (p) => { p.strengthVol = 98; },
    (p) => { p.powerKw = 0; },
    (p) => { p.powerKw = Number.NaN; },
    (p) => { p.stabilizationMin = 301; },
    (p) => { p.ssvcSettings.valve_bw = [0, 1, 1]; },
    (p) => { p.ssvcSettings.heads = [0, 0]; },
    (p) => { p.ssvcSettings.heads = [0, 1000]; },
  ];

  for (const mutate of cases) {
    const profile = createDefaultProfile();
    mutate(profile);
    const result = model.calculateProcess(profile);
    assert.equal(result.analytics.feasible, false, `вход не признан невалидным: ${String(mutate)}`);
    assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
  }
});

test('контракт: источник ошибки клапана — фактическое поле, а не индекс стадии (F4)', () => {
  // Подголовники и хвосты используют клапан 3; отдельных виртуальных полей нет.
  const late = createDefaultProfile();
  late.ssvcSettings.valve_bw = [7000, 12000, -5];
  const lateIssue = model
    .calculateProcess(late)
    .analytics.issues.find(
      (issue) => issue.code === 'VALVE_BW_INVALID' && issue.message.includes('подголовников'),
    );
  assert.ok(lateIssue, 'нет ошибки по подголовникам');
  assert.equal(lateIssue.field, 'ssvcSettings.valve_bw[2]');

  const tails = createDefaultProfile();
  tails.late_heads.enabled = false;
  tails.tails.enabled = true;
  tails.ssvcSettings.valve_bw = [7000, 12000, -5];
  const tailsIssue = model
    .calculateProcess(tails)
    .analytics.issues.find(
      (issue) => issue.code === 'VALVE_BW_INVALID' && issue.message.includes('хвостов'),
    );
  assert.ok(tailsIssue, 'нет ошибки по хвостам');
  assert.equal(tailsIssue.field, 'ssvcSettings.valve_bw[2]');

  // Fallback хвостов на valve_bw[1] удалён: хвосты ссылаются только на клапан 3.
  const noThird = createDefaultProfile();
  noThird.late_heads.enabled = false;
  noThird.tails.enabled = true;
  noThird.ssvcSettings.valve_bw = [7000, 12000];
  const noThirdIssue = model
    .calculateProcess(noThird)
    .analytics.issues.find(
      (issue) => issue.code === 'VALVE_BW_INVALID' && issue.message.includes('хвостов'),
    );
  assert.ok(noThirdIssue, 'нет ошибки по хвостам без клапана 3');
  assert.equal(noThirdIssue.field, 'ssvcSettings.valve_bw[2]');
});

test('контракт: нечисловой выход — текст issues не обещает «заменено на 0» для отброшенных настроек (F5)', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.heads = [5, 120];
  profile.heads.percent = Number.NaN;
  const result = model.calculateProcess(profile);

  const settingsIssues = result.analytics.issues.filter(
    (issue) => issue.code === 'OUTPUT_NOT_FINITE' && issue.field === 'ssvcSettings',
  );
  assert.equal(settingsIssues.length, 1, JSON.stringify(result.analytics.issues));
  assert.ok(settingsIssues[0].message.includes('отброшены'));
  assert.ok(settingsIssues[0].message.includes('возвращены входные настройки'));
  assert.ok(!settingsIssues[0].message.includes('заменено на 0'));

  // Отдельных issues по вычисленным парам/таймерам больше нет.
  assert.ok(
    !result.analytics.issues.some((issue) => (issue.field ?? '').startsWith('ssvcSettings.')),
  );
  // А поле корня, которое действительно заменено на 0, сообщается как раньше.
  const percentIssue = result.analytics.issues.find((issue) => issue.field === 'heads.percent');
  assert.ok(percentIssue, 'нет issue по heads.percent');
  assert.ok(percentIssue.message.includes('заменено на 0'));
  // Пары — входные.
  assert.deepEqual(result.ssvcSettings.heads, [5, 120]);
});

test('контракт: при ошибке входа независимое нечисловое поле всё равно сообщается (F6)', () => {
  // volumeL=0 даёт производные NaN, но heads.percent — независимая проблема,
  // которую нельзя ожидать до починки объёма.
  const profile = createDefaultProfile();
  profile.volumeL = 0;
  profile.heads.percent = Number.NaN;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  assert.ok(issueCodes(result).includes('VOLUME_INVALID'));
  const percentIssue = result.analytics.issues.find(
    (issue) => issue.code === 'OUTPUT_NOT_FINITE' && issue.field === 'heads.percent',
  );
  assert.ok(percentIssue, `нет issue по heads.percent: ${JSON.stringify(result.analytics.issues)}`);
  // Производный шум по analytics/ssvcSettings подавлен.
  assert.ok(
    !result.analytics.issues.some(
      (issue) => issue.field === 'analytics' || issue.field === 'ssvcSettings',
    ),
  );
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('контракт: нечисловой выход — пары не отдаются, даже если вход прошёл валидацию', () => {
  // heads.percent валидацией не покрыт (это Task 6), но от него зависит расчёт:
  // проверяем, что нефинитный результат тоже блокирует пары (F1).
  const profile = createDefaultProfile();
  profile.ssvcSettings.heads = [5, 120];
  profile.heads.percent = Number.NaN;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  assert.ok(issueByCode(result, 'OUTPUT_NOT_FINITE'), 'нет OUTPUT_NOT_FINITE');
  // На устройство уходит входная пара, а не посчитанная (0/NaN → 0).
  assert.deepEqual(result.ssvcSettings.heads, [5, 120]);
  assert.equal(result.ssvcSettings.heads_timer, profile.ssvcSettings.heads_timer);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('контракт: переполнение расчёта при конечном входе — пары не отдаются', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.heads = [5, 120];
  // Конечный, но огромный объём переполняет АС (1e307 л × 40 % → Infinity).
  // Проценты фракций при этом в норме: перебор ловит именно OUTPUT_NOT_FINITE,
  // а не FRACTION_SUM_EXCEEDS_100 (Task 5).
  profile.volumeL = 1e307;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  assert.ok(issueByCode(result, 'OUTPUT_NOT_FINITE'));
  assert.deepEqual(result.ssvcSettings.heads, [5, 120]);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('контракт: ошибки входа не порождают ложных OUTPUT_NOT_FINITE', () => {
  // Пустой/нечисловой объём даёт NaN в производных полях, но это следствие
  // одной ошибки входа, а не отдельные проблемы полей формы (F3).
  const zeroVolume = createDefaultProfile();
  zeroVolume.volumeL = 0;
  const zeroResult = model.calculateProcess(zeroVolume);
  assert.deepEqual(issueCodes(zeroResult), ['VOLUME_INVALID']);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(zeroResult)));

  const nanVolume = createDefaultProfile();
  nanVolume.volumeL = Number.NaN;
  const nanResult = model.calculateProcess(nanVolume);
  assert.deepEqual(issueCodes(nanResult), ['VOLUME_INVALID']);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(nanResult)));
});

// ============================================================================
// Task 2: один период, один индекс клапана (A3 + S1)
// ============================================================================

test('Task 2: FractionSettings без period — ни в дефолте, ни в результате', () => {
  const stages = ['heads', 'late_heads', 'hearts', 'tails'];
  const profile = createDefaultProfile();
  const result = model.calculateProcess(profile);

  for (const stage of stages) {
    assert.equal(
      Object.hasOwn(profile[stage], 'period'),
      false,
      `createDefaultProfile().${stage}.period существует`,
    );
    assert.equal(
      Object.hasOwn(result[stage], 'period'),
      false,
      `calculateProcess().${stage}.period существует`,
    );
  }
});

test('Task 2: период — только ssvcSettings.X[1]; legacy fraction.period игнорируется', () => {
  const profile = createDefaultProfile();
  // Мёртвые поля из старых профилей: другие числа, чем в канонических парах.
  profile.heads.period = 360;
  profile.tails.period = 360;
  profile.ssvcSettings.heads = [0, 120];
  profile.ssvcSettings.tails = [0, 2];

  const result = model.calculateProcess(profile);

  assert.equal(result.ssvcSettings.heads[1], 120, 'период голов должен быть 120, а не 360');
  assert.equal(result.ssvcSettings.tails[1], 2, 'период хвостов должен быть 2, а не 360');
  // Мёртвый ключ не возвращается в результат и вход не мутируется.
  assert.equal(Object.hasOwn(result.heads, 'period'), false);
  assert.equal(Object.hasOwn(result.tails, 'period'), false);
  assert.equal(profile.heads.period, 360);

  // Открытие голов считается по 120 с: ошибка источника дала бы втрое больше.
  const expectedOpen = Number(((result.analytics.flows.heads / 7000) * 120).toFixed(1));
  const wrongOpen = Number(((result.analytics.flows.heads / 7000) * 360).toFixed(1));
  assert.equal(result.ssvcSettings.heads[0], expectedOpen);
  assert.notEqual(result.ssvcSettings.heads[0], wrongOpen);
});

test('Task 2: открытие тела — по клапану [1] (12000), не по [0] и не по [2]', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.valve_bw = [7000, 12000, 3000];
  profile.hearts.targetFlowMlh = 2500;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true);
  assert.equal(result.ssvcSettings.hearts[1], 10, 'период — ssvcSettings.hearts[1]');
  // 2500 / 12000 × 10 = 2.08 → 2.1 с. По [0] было бы 3.6, по [2] — 8.3.
  assert.equal(result.ssvcSettings.hearts[0], 2.1);
  assert.equal(result.analytics.flows.hearts, 2500);
});

test('Task 2: хвосты используют клапан [2] (3000), fallback [1] удалён', () => {
  const profile = createDefaultProfile();
  profile.late_heads.enabled = false;
  profile.tails.enabled = true;
  profile.tails.targetFlowMlh = 1500;
  profile.ssvcSettings.valve_bw = [7000, 12000, 3000];

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true);
  assert.equal(result.ssvcSettings.tails[1], 2);
  // 1500 / 3000 × 2 = 1.0 с. Fallback на клапан тела дал бы 0.3.
  assert.equal(result.ssvcSettings.tails[0], 1);
  assert.equal(result.analytics.flows.tails, 1500);
});

test('Task 2: VALVE_INDEX — единый контракт индексов клапанов', () => {
  assert.deepEqual({ ...VALVE_INDEX }, { heads: 0, body: 1, third: 2 });
  assert.ok(Object.isFrozen(VALVE_INDEX));
});

// ============================================================================
// Task 3 / T1: тело по температуре — точка равновесия
// ============================================================================

/**
 * АС и объём куба к началу тела — из ВХОДНОГО профиля, не из результата.
 *
 * Task 6/D9: процент фракции — доля АС, а продукт голов/подголовников уходит
 * при 96 % об. Поэтому `AS = totalAS·percent/100` (ровно percent), а объём
 * продукта = `AS / 0.96`. Старая семантика считала `percent` объёмом продукта
 * и вычитала `0.96·V` АС, из-за чего куб к телу был другим.
 * Хвосты и `release` на этот баланс не влияют: release — часть объёма голов.
 */
function bodyInputs(profile) {
  const totalAS = profile.volumeL * 1000 * (profile.strengthVol / 100);
  const headsAS = totalAS * (profile.heads.percent / 100);
  const lateHeadsAS = profile.late_heads.enabled
    ? totalAS * (profile.late_heads.percent / 100)
    : 0;
  return {
    totalAS,
    headsAS,
    lateHeadsAS,
    asStart: totalAS - (headsAS + lateHeadsAS),
    volumeStartL: profile.volumeL - (headsAS + lateHeadsAS) / PRODUCT_STRENGTH / 1000,
  };
}

/** Аналитическая формула тела: `P = (A − 1000·V·s)/(0.96 − s)` (s — доли). */
function analyticalHeartsMl(profile, finishTemp) {
  const s = model.findStrengthByTemp(finishTemp) / 100;
  const { asStart, volumeStartL } = bodyInputs(profile);
  return (asStart - volumeStartL * 1000 * s) / (PRODUCT_STRENGTH - s);
}

test('Task 3/6: P1 (18 л / 40 %, 90 °C) — тело ≈4696 мл, остаток 15.7 %', () => {
  const profile = createDefaultProfile(); // P1: 18 л, 40 %, головы 3 %, подголовники 7 %
  profile.ssvcSettings.hearts_finish_temp = 90;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  // До T1 тела было 3953 мл: старый делитель 0.96 не учитывал уходящий объём.
  // Task 6/D9: головы/подголовники теперь отдают ровно percent АС (216/504) и
  // 225/525 мл 96 %-продукта, поэтому куб к телу другой: 4696 вместо 4726.
  close(result.analytics.fractions.heartsMl, 4696, 47, 'heartsMl (P1)');
  close(result.analytics.residualFortress, 15.7, 0.05, 'residualFortress (P1)');
  close(model.calculateBoilingTemp(result.analytics.residualFortress), 90, 0.2, 'T остатка');
  // Тот же объём по аналитической формуле (допуск 1 %).
  close(
    result.analytics.fractions.heartsMl,
    analyticalHeartsMl(profile, 90),
    47,
    'heartsMl по формуле',
  );
});

test('Task 3/6: P1 + хвосты 5 % — residualFortress после всех стадий ≈13.7 %', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.hearts_finish_temp = 90;
  profile.tails.enabled = true;
  profile.tails.percent = 5;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  // Task 6/D9: хвосты — 45 %-продукт (800 мл при 360 мл АС), поэтому финальный
  // остаток крепче конца тела (15.7 %), но и крепче прежних 13.3 % (было 360 мл
  // 96 %-продукта: тот же АС в меньшем объёме). T остатка ≈90.87 °C.
  close(result.analytics.residualFortress, 13.7, 0.05, 'residualFortress с хвостами');
  close(
    model.calculateBoilingTemp(result.analytics.residualFortress),
    90.87,
    0.2,
    'T финального остатка',
  );
  // Критерий «T(остаток) ≈ hearts_finish_temp» относится к стадии тела, а не к
  // финальному остатку с хвостами (отдельного heartsEndFortress пока нет).
  assert.ok(
    Math.abs(model.calculateBoilingTemp(result.analytics.residualFortress) - 90) > 0.2,
    'финальный остаток не должен выдавать себя за конец тела',
  );
});

test('Task 3: цикл 85/88/90/93/95 — остаток выходит на заданную T куба', () => {
  for (const finishTemp of [85, 88, 90, 93, 95]) {
    const profile = createDefaultProfile();
    profile.ssvcSettings.hearts_finish_temp = finishTemp;

    const result = model.calculateProcess(profile);
    assert.equal(
      result.analytics.feasible,
      true,
      `${finishTemp} °C: ${JSON.stringify(result.analytics.issues)}`,
    );

    const residualTemp = model.calculateBoilingTemp(result.analytics.residualFortress);
    assert.ok(
      Math.abs(residualTemp - finishTemp) <= 0.2,
      `${finishTemp} °C: T остатка ${residualTemp.toFixed(3)} °C`,
    );

    const expected = analyticalHeartsMl(profile, finishTemp);
    close(
      result.analytics.fractions.heartsMl,
      expected,
      Math.max(1, Math.abs(expected) * 0.01),
      `${finishTemp} °C: P`,
    );
  }
});

test('Task 3/6: масс-баланс — остаток из входных A и 0.96·P сходится с totalAS', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.hearts_finish_temp = 90;

  const result = model.calculateProcess(profile);
  const { totalAS, headsAS, lateHeadsAS, asStart } = bodyInputs(profile);
  const P = result.analytics.fractions.heartsMl;
  // Ожидаемый остаток — из входных A и объёма тела, а не из самого результата.
  const expectedResidualAS = asStart - PRODUCT_STRENGTH * P;
  const actualResidualAS = (result.analytics.residueMl * result.analytics.residualFortress) / 100;

  close(actualResidualAS, expectedResidualAS, 10, 'остаток АС из A и P');
  close(
    actualResidualAS + headsAS + lateHeadsAS + PRODUCT_STRENGTH * P,
    totalAS,
    totalAS * 0.01,
    'баланс АС по входным объёмам',
  );
});

test('Task 3: 0.96 − s ≤ 0 — HEARTS_TARGET_UNREACHABLE, пары не отдаются', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.heads = [5, 120];
  profile.ssvcSettings.hearts_finish_temp = 78.2; // крепость куба ≈96.3 % > 96 %

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const issue = result.analytics.issues.find(
    (item) => item.code === 'HEARTS_TARGET_UNREACHABLE',
  );
  assert.ok(issue, `нет HEARTS_TARGET_UNREACHABLE: ${JSON.stringify(result.analytics.issues)}`);
  assert.equal(issue.severity, 'error');
  assert.equal(issue.field, 'ssvcSettings.hearts_finish_temp');
  assert.ok(issue.message.includes('96'), issue.message);
  // Вычисленные пары при ошибке не уходят на устройство, а входной процент
  // тела сохраняется (0 означал бы «тело 0 %» вместо ошибки).
  assert.deepEqual(result.ssvcSettings.heads, [5, 120]);
  assert.equal(result.analytics.fractions.heartsMl, 0);
  assert.equal(result.hearts.percent, profile.hearts.percent);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 3: P < 0 — HEARTS_TARGET_UNREACHABLE, а не отрицательный объём тела', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.hearts_finish_temp = 82; // s выше крепости куба к началу тела

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const issue = result.analytics.issues.find(
    (item) => item.code === 'HEARTS_TARGET_UNREACHABLE',
  );
  assert.ok(issue, `нет HEARTS_TARGET_UNREACHABLE: ${JSON.stringify(result.analytics.issues)}`);
  assert.equal(issue.severity, 'error');
  assert.equal(issue.field, 'ssvcSettings.hearts_finish_temp');
  // Текст описывает фактическую причину: целевая крепость выше крепости куба
  // к началу тела, а не «не хватает АС».
  assert.ok(issue.message.includes('выше крепости куба'), issue.message);
  // Task 6/D9: куб к началу тела — 6480 мл АС в 17.25 л = 37.6 % (было 37.7 %
  // при старой семантике голов/подголовников как объёма продукта).
  assert.ok(issue.message.includes('37.6'), issue.message);
  assert.equal(result.analytics.fractions.heartsMl, 0);
  assert.equal(result.hearts.percent, profile.hearts.percent);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 3: отрицательный остаток — RESIDUAL_NEGATIVE, а не 0.1 %', () => {
  // Сумма включённых фракций здесь ≤ 100 % (3+7+0+40): иначе перебор поймал бы
  // FRACTION_SUM_EXCEEDS_100 раньше (Task 5/C4). Тело считается по температуре
  // (hearts.percent игнорируется), поэтому 40 % хвостов уводят АС ниже нуля.
  const profile = createDefaultProfile();
  profile.ssvcSettings.hearts_finish_temp = 90;
  profile.hearts.percent = 0;
  profile.tails.enabled = true;
  profile.tails.percent = 40; // больше, чем остаётся после тела

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const issue = result.analytics.issues.find((item) => item.code === 'RESIDUAL_NEGATIVE');
  assert.ok(issue, `нет RESIDUAL_NEGATIVE: ${JSON.stringify(result.analytics.issues)}`);
  assert.equal(issue.severity, 'error');
  assert.ok(issue.message.includes('Остаток'), issue.message);
  // Раньше Math.max(0.1, …) скрывал ошибку баланса: остаток не должен стать 0.1.
  assert.ok(result.analytics.residualFortress < 0, `остаток ${result.analytics.residualFortress}`);
  assert.notEqual(result.analytics.residualFortress, 0.1);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 3/D2: hearts_finish_temp — температура куба, а не верха колонны', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.hearts_finish_temp = 90;

  const result = model.calculateProcess(profile);

  // Инвариант D2 (профиль без хвостов): целевая крепость берётся из кривой
  // кипения куба (`findStrengthByTemp`), поэтому T финального остатка = заданной.
  // С включёнными хвостами финальный остаток крепче — см. тест P1 + хвосты 5 %.
  close(result.analytics.residualFortress, model.findStrengthByTemp(90), 0.05);
  close(model.calculateBoilingTemp(result.analytics.residualFortress), 90, 0.2);
});

// ============================================================================
// Task 4 / C1 + C3: лимиты устройства, конечность, арифметические дыры
// ============================================================================

/** Стадии в порядке пар `ssvcSettings.<stage>[open, period]`. */
const TASK4_STAGES = ['heads', 'late_heads', 'hearts', 'tails'];

/** Проверяет пару `[open, period]` на исполнимость контракта устройства. */
function assertPairWithinLimits(pair, label) {
  assert.ok(Array.isArray(pair), `${label}: пара не массив`);
  const [open, period] = pair;
  assert.ok(Number.isFinite(open) && Number.isFinite(period), `${label}: нечисловая пара`);
  assert.ok(period >= 1 && period <= 999, `${label}: period=${period} вне 1…999`);
  assert.ok(open >= 0, `${label}: отрицательное открытие ${open}`);
  assert.ok(
    open <= Math.min(99.9, period) + 1e-9,
    `${label}: open=${open} > min(period, 99.9)`,
  );
}

test('Task 4/C1: матрица volume×power×bw×period×heads_final×decrement — конечность и лимиты', () => {
  const volumes = [0.5, 18, 1000];
  const powers = [0, 2.5, 50];
  const bandwidths = [0, 7000, 20000];
  const periods = [1, 120, 1000];
  const headsFinals = [0, 30, 120];
  // Контракт SSVC: декремент 0…100 включительно, ошибочное значение — 101.
  const decrements = [0, 10, 101];
  let total = 0;
  let feasibleCount = 0;
  const coveredCodes = new Set();

  for (const volumeL of volumes) {
    for (const powerKw of powers) {
      for (const bw of bandwidths) {
        for (const period of periods) {
          for (const headsFinal of headsFinals) {
            for (const decrement of decrements) {
              const profile = createDefaultProfile();
              profile.volumeL = volumeL;
              profile.powerKw = powerKw;
              profile.ssvcSettings.valve_bw = [bw, bw, bw];
              for (const stage of TASK4_STAGES) {
                profile.ssvcSettings[stage] = [0, period];
              }
              profile.ssvcSettings.heads_final = headsFinal;
              profile.ssvcSettings.decrement = decrement;
              // Декремент имеет смысл только с включённой формулой.
              profile.ssvcSettings.formula = decrement > 0 ? 1 : 0;
              // Task 7/T4: формула считается от formula_start_temp; в матрице
              // фиксируем валидное значение, чтобы покрыть основной путь.
              profile.ssvcSettings.formula_start_temp = decrement > 0 ? 84 : 0;
              // Task 7/T7: heads_final/release учитываются только при
              // extended_heads=1; проверяем их при включённой опции.
              profile.ssvcSettings.extended_heads = headsFinal > 0 ? 1 : 0;

              const label = `v=${volumeL},P=${powerKw},bw=${bw},period=${period},hf=${headsFinal},dec=${decrement}`;
              const result = model.calculateProcess(profile);
              total += 1;

              const json = JSON.stringify(result);
              assert.ok(!/Infinity|NaN/.test(json), `${label}: JSON содержит Infinity/NaN`);
              for (const stage of TASK4_STAGES) {
                const pair = result.ssvcSettings[stage];
                assert.ok(
                  Array.isArray(pair) && pair.every(Number.isFinite),
                  `${label}: пара ${stage} = ${JSON.stringify(pair)}`,
                );
              }

              for (const issue of result.analytics.issues) {
                coveredCodes.add(issue.code);
              }

              if (result.analytics.feasible) {
                feasibleCount += 1;
                for (const stage of TASK4_STAGES) {
                  assertPairWithinLimits(result.ssvcSettings[stage], `${label}: ${stage}`);
                }
                for (const stage of ['heads', 'late_heads']) {
                  const timer = result.ssvcSettings[`${stage}_timer`];
                  assert.ok(Number.isInteger(timer), `${label}: ${stage}_timer не целое`);
                  assert.equal(timer % 300, 0, `${label}: ${stage}_timer не кратен 300`);
                  assert.ok(timer >= 300, `${label}: ${stage}_timer=${timer} < 300`);
                  assert.ok(timer <= 86400, `${label}: ${stage}_timer=${timer} > 86400`);
                }
              } else {
                assert.ok(
                  result.analytics.issues.some((issue) => issue.severity === 'error'),
                  `${label}: feasible=false без error-кода`,
                );
              }
            }
          }
        }
      }
    }
  }

  assert.equal(total, 729, 'матрица должна покрыть все комбинации');
  // «Авто» подголовников теперь зависит от мощности, а не от клапана: при
  // 50 кВт и клапане 7000 мл/ч требуемое открытие не влезает в период 1 с,
  // поэтому 6 валидных комбинаций стали честно невыполнимыми
  // (OPEN_EXCEEDS_LIMIT) — раньше дефект «авто от клапана» их маскировал.
  assert.equal(feasibleCount, 42, 'feasible-профилей в матрице должно быть 42');
  for (const code of [
    'POWER_INVALID',
    'PERIOD_RANGE',
    'VALVE_BW_INVALID',
    'DECREMENT_RANGE',
    'HEADS_FINAL_RANGE',
    'TIMER_OUT_OF_RANGE',
    'OPEN_BELOW_RESOLUTION',
  ]) {
    assert.ok(coveredCodes.has(code), `матрица не покрыла код ${code}`);
  }
});

test('Task 4/C1: powerKw=0 — POWER_INVALID, таймеры не считаются (нет 777600 мл/ч и 13330 с)', () => {
  const profile = createDefaultProfile();
  profile.powerKw = 0;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  assert.ok(issueByCode(result, 'POWER_INVALID'), 'нет POWER_INVALID');
  const flows = Object.values(result.analytics.flows);
  const timers = Object.values(result.analytics.timers);
  const fractions = Object.values(result.analytics.fractions);
  assert.ok(flows.every((value) => value === 0), `flows не обнулены: ${flows.join(', ')}`);
  assert.ok(timers.every((value) => value === 0), `timers не обнулены: ${timers.join(', ')}`);
  assert.ok(fractions.every((value) => value === 0), `fractions не обнулены: ${fractions.join(', ')}`);
  assert.ok(!flows.includes(777600), 'остался авторасчёт голов 777600 мл/ч');
  assert.ok(!timers.includes(13330), 'остался «валидный» таймер процесса');
  // Пары и таймеры — входные, а не посчитанные по нулевой мощности.
  assert.deepEqual(result.ssvcSettings.heads, profile.ssvcSettings.heads);
  assert.equal(result.ssvcSettings.heads_timer, 0);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 4/C1: valve_bw=[0,0,0] — error и никаких Infinity в парах', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.valve_bw = [0, 0, 0];

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  assert.ok(issueByCode(result, 'VALVE_BW_INVALID'), 'нет VALVE_BW_INVALID');
  for (const stage of TASK4_STAGES) {
    const pair = result.ssvcSettings[stage];
    assert.ok(pair.every(Number.isFinite), `пара ${stage} содержит Infinity/NaN: ${pair}`);
  }
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 4/C3: release_timer=600 без release_speed не добавляет «мёртвые» 600 с', () => {
  const base = createDefaultProfile();
  base.volumeL = 10;
  base.strengthVol = 40;
  const without = model.calculateProcess(base);

  const profile = createDefaultProfile();
  profile.volumeL = 10;
  profile.strengthVol = 40;
  // Task 7/T7: сброс включён тумблером extended_heads; проверяется именно
  // «сброс без скорости», а не выключенная опция.
  profile.ssvcSettings.extended_heads = 1;
  profile.ssvcSettings.release_timer = 600;
  profile.ssvcSettings.release_speed = 0;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.equal(result.analytics.timers.heads, without.analytics.timers.heads);
  assert.equal(result.ssvcSettings.heads_timer, without.ssvcSettings.heads_timer);
  // Та же скорость/пара, что без release: иначе авторасчёт «добирает» остаток
  // за вычетом мёртвых 600 с и завышает открытие (было 116 мл/ч и 2.0 с).
  assert.equal(result.analytics.flows.heads, without.analytics.flows.heads);
  assert.deepEqual(result.ssvcSettings.heads, without.ssvcSettings.heads);
  assert.equal(result.analytics.flows.heads_release, 0);
  assert.equal(result.analytics.fractions.releaseMl, 0);
  const warning = issueByCode(result, 'RELEASE_INCOMPLETE');
  assert.ok(warning, 'нет предупреждения о сбросе без скорости');
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.field, 'ssvcSettings.release_speed');
  assert.ok(warning.message.includes('600'), warning.message);
});

test('Task 4/C3: decrement=100 допустим (контракт SSVC), 101 — ошибка', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.formula = 1;
  profile.ssvcSettings.decrement = 100;

  const result = model.calculateProcess(profile);

  // Контракт SSVC: 0…100 включительно. 100 % — предельное, но допустимое значение;
  // на план оно не влияет, поэтому результат должен остаться корректным.
  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.ok(!issueByCode(result, 'DECREMENT_RANGE'));
  assert.ok(result.analytics.fractions.heartsMl > 0);
  assert.ok(result.analytics.timers.hearts > 0, 'этап тела не должен стать 0-секундным');
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));

  const over = createDefaultProfile();
  over.ssvcSettings.formula = 1;
  over.ssvcSettings.decrement = 101;
  assertInvalid(over, 'DECREMENT_RANGE', 'ssvcSettings.decrement');
});

test('Task 4/C1: heads_final=120 — error, пара не клампится молча', () => {
  const profile = createDefaultProfile();
  profile.volumeL = 10;
  profile.heads.targetFlowMlh = 2000;
  profile.ssvcSettings.heads_final = 120;

  const result = assertInvalid(profile, 'HEADS_FINAL_RANGE', 'ssvcSettings.heads_final');

  // Входные пары возвращаются как есть (не [99.9, 120] и не [120, 120]).
  assert.deepEqual(result.ssvcSettings.heads, profile.ssvcSettings.heads);
  assert.ok(issueByCode(result, 'HEADS_FINAL_RANGE').message.includes('99.9'));
});

test('tank_mmhg: только целое 0…50 — TANK_MMHG_RANGE', () => {
  for (const bad of [-1, 50.5, 51, 10.2]) {
    const profile = createDefaultProfile();
    profile.ssvcSettings.tank_mmhg = bad;
    assertInvalid(profile, 'TANK_MMHG_RANGE', 'ssvcSettings.tank_mmhg');
  }
  for (const okValue of [0, 10, 50]) {
    const profile = createDefaultProfile();
    profile.ssvcSettings.tank_mmhg = okValue;
    const result = model.calculateProcess(profile);
    assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  }
});

test('parallel_v3: ровно 4 диапазона, лимиты и строгое открытие < период', () => {
  const valid = createDefaultProfile();
  valid.ssvcSettings.parallel_v3 = [
    [0, 0.4, 10],
    [81.1, 0.5, 50],
    [86.2, 0.6, 50],
    [96.3, 1.1, 100],
  ];
  assert.equal(
    model.calculateProcess(valid).analytics.feasible,
    true,
    JSON.stringify(model.calculateProcess(valid).analytics.issues),
  );

  // Пустой массив — «параллельный отбор не настроен», это не ошибка.
  const empty = createDefaultProfile();
  empty.ssvcSettings.parallel_v3 = [];
  assert.equal(model.calculateProcess(empty).analytics.feasible, true);

  // Меньше или больше 4 диапазонов — ошибка размера.
  const tooFew = createDefaultProfile();
  tooFew.ssvcSettings.parallel_v3 = [
    [0, 0.4, 10],
    [81.1, 0.5, 50],
  ];
  assertInvalid(tooFew, 'PARALLEL_V3_RANGE', 'ssvcSettings.parallel_v3');

  const tooMany = createDefaultProfile();
  tooMany.ssvcSettings.parallel_v3 = [
    [0, 0.4, 10],
    [80, 0.5, 20],
    [85, 0.5, 20],
    [90, 0.5, 20],
    [95, 0.5, 20],
  ];
  assertInvalid(tooMany, 'PARALLEL_V3_RANGE', 'ssvcSettings.parallel_v3');

  // Температура первого диапазона игнорируется (это всегда 0 °C).
  const ignoredFirstTemp = createDefaultProfile();
  ignoredFirstTemp.ssvcSettings.parallel_v3 = [
    [55, 0.4, 10],
    [81.1, 0.5, 50],
    [86.2, 0.6, 50],
    [96.3, 1.1, 100],
  ];
  assert.equal(model.calculateProcess(ignoredFirstTemp).analytics.feasible, true);

  const badOpen = createDefaultProfile();
  badOpen.ssvcSettings.parallel_v3 = [
    [0, 10, 10],
    [81.1, 0.5, 50],
    [86.2, 0.6, 50],
    [96.3, 1.1, 100],
  ];
  assertInvalid(badOpen, 'PARALLEL_V3_RANGE', 'ssvcSettings.parallel_v3[0][1]');

  const badTemp = createDefaultProfile();
  badTemp.ssvcSettings.parallel_v3 = [
    [0, 0.4, 10],
    [100, 0.5, 50],
    [86.2, 0.6, 50],
    [96.3, 1.1, 100],
  ];
  assertInvalid(badTemp, 'PARALLEL_V3_RANGE', 'ssvcSettings.parallel_v3[1][0]');

  const badPeriod = createDefaultProfile();
  badPeriod.ssvcSettings.parallel_v3 = [
    [0, 0.4, 10],
    [81.1, 0.5, 1000],
    [86.2, 0.6, 50],
    [96.3, 1.1, 100],
  ];
  assertInvalid(badPeriod, 'PARALLEL_V3_RANGE', 'ssvcSettings.parallel_v3[1][2]');
});

test('release_speed: > 99.9 или >= периода голов — RELEASE_SPEED_RANGE', () => {
  const over = createDefaultProfile();
  over.ssvcSettings.extended_heads = 1;
  over.ssvcSettings.release_timer = 600;
  over.ssvcSettings.release_speed = 100;
  assertInvalid(over, 'RELEASE_SPEED_RANGE', 'ssvcSettings.release_speed');

  const notLessThanPeriod = createDefaultProfile();
  notLessThanPeriod.ssvcSettings.heads = [0, 50];
  notLessThanPeriod.ssvcSettings.extended_heads = 1;
  notLessThanPeriod.ssvcSettings.release_timer = 600;
  notLessThanPeriod.ssvcSettings.release_speed = 50;
  assertInvalid(notLessThanPeriod, 'RELEASE_SPEED_RANGE', 'ssvcSettings.release_speed');

  // 49.9 < 50 — допустимо.
  const ok = createDefaultProfile();
  ok.ssvcSettings.heads = [0, 50];
  ok.ssvcSettings.extended_heads = 1;
  ok.ssvcSettings.release_timer = 600;
  ok.ssvcSettings.release_speed = 49.9;
  const okResult = model.calculateProcess(ok);
  assert.equal(okResult.analytics.feasible, true, JSON.stringify(okResult.analytics.issues));
});

test('release_speed: работает только при extended_heads=1', () => {
  const off = createDefaultProfile();
  off.ssvcSettings.heads = [0, 50];
  off.ssvcSettings.extended_heads = 0;
  off.ssvcSettings.release_speed = 60;
  const result = model.calculateProcess(off);
  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.ok(issueCodes(result).includes('EXTENDED_HEADS_DISABLED'));
  assert.ok(!issueCodes(result).includes('RELEASE_SPEED_RANGE'));
});

test('release_speed/heads_final: округление к 0.1 с не должно сравниваться с периодом', () => {
  const speed = createDefaultProfile();
  speed.ssvcSettings.extended_heads = 1;
  speed.ssvcSettings.release_timer = 600;
  speed.ssvcSettings.release_speed = 9.96;
  assertInvalid(speed, 'RELEASE_SPEED_RANGE', 'ssvcSettings.release_speed');

  const final = createDefaultProfile();
  final.ssvcSettings.heads = [0, 10];
  final.ssvcSettings.extended_heads = 1;
  final.ssvcSettings.heads_final = 9.96;
  assertInvalid(final, 'HEADS_FINAL_RANGE', 'ssvcSettings.heads_final');
});

test('heads_final: >= периода голов — HEADS_FINAL_RANGE', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.heads = [0, 50];
  profile.ssvcSettings.extended_heads = 1;
  profile.ssvcSettings.heads_final = 50;
  assertInvalid(profile, 'HEADS_FINAL_RANGE', 'ssvcSettings.heads_final');

  const ok = createDefaultProfile();
  ok.ssvcSettings.heads = [0, 50];
  ok.ssvcSettings.extended_heads = 1;
  ok.ssvcSettings.heads_final = 49.9;
  const okResult = model.calculateProcess(ok);
  assert.equal(okResult.analytics.feasible, true, JSON.stringify(okResult.analytics.issues));
});

test('Task 4/C1: требуемое открытие > min(period, 99.9) — OPEN_EXCEEDS_LIMIT без клампа', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.valve_bw = [7000, 7000, 7000];
  profile.ssvcSettings.hearts = [0, 10];
  profile.hearts.targetFlowMlh = 20000;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const issue = issueByCode(result, 'OPEN_EXCEEDS_LIMIT');
  assert.ok(issue, `нет OPEN_EXCEEDS_LIMIT: ${JSON.stringify(result.analytics.issues)}`);
  assert.equal(issue.severity, 'error');
  assert.equal(issue.field, 'ssvcSettings.hearts[0]');
  // 20000 / 7000 × 10 ≈ 28.57 с > min(10, 99.9) = 10 с.
  assert.ok(issue.message.includes('28.57'), issue.message);
  assert.ok(issue.message.includes('10'), issue.message);
  // Пара — входная, а не [10, 10]: молчаливое клампирование запрещено.
  assert.deepEqual(result.ssvcSettings.hearts, [0, 10]);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));

  // Головы: требуемая скорость больше клапана не клампится к bw — иначе
  // требуемое открытие 28.6 с выглядело бы как open = period (10 с).
  const headsProfile = createDefaultProfile();
  headsProfile.ssvcSettings.valve_bw = [7000, 7000, 7000];
  headsProfile.ssvcSettings.heads = [0, 10];
  headsProfile.heads.targetFlowMlh = 20000;
  const headsResult = model.calculateProcess(headsProfile);
  assert.equal(headsResult.analytics.feasible, false);
  assert.equal(headsResult.analytics.flows.heads, 20000, 'скорость голов не должна клампиться к bw');
  const headsIssue = issueByCode(headsResult, 'OPEN_EXCEEDS_LIMIT');
  assert.ok(headsIssue, `нет OPEN_EXCEEDS_LIMIT для голов: ${JSON.stringify(headsResult.analytics.issues)}`);
  assert.equal(headsIssue.field, 'ssvcSettings.heads[0]');
});

test('Task 4/C1: heads_timer/late_heads_timer — целые, ≤86400, кратны 300; start_delay ≤18000', () => {
  const profile = createDefaultProfile();
  profile.volumeL = 18;
  profile.strengthVol = 40;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  // Кратность 300 — контракт только полей heads_timer/late_heads_timer
  // (аналитика hearts/tails — фактические секунды этапов, не для устройства).
  for (const stage of ['heads', 'late_heads']) {
    const timer = result.ssvcSettings[`${stage}_timer`];
    assert.ok(Number.isInteger(timer));
    assert.equal(timer % 300, 0, `${stage}_timer=${timer} не кратен 300`);
    assert.ok(timer >= 300 && timer <= 86400, `${stage}_timer=${timer} вне 300…86400`);
  }

  // 1000 л не помещаются в сутки: ошибка, а не молчаливый кламп до 86400.
  const huge = createDefaultProfile();
  huge.volumeL = 1000;
  const hugeResult = model.calculateProcess(huge);
  assert.equal(hugeResult.analytics.feasible, false);
  const timerIssues = hugeResult.analytics.issues.filter(
    (issue) => issue.code === 'TIMER_OUT_OF_RANGE',
  );
  assert.deepEqual(
    timerIssues.map((issue) => issue.field).sort(),
    ['ssvcSettings.heads_timer', 'ssvcSettings.late_heads_timer'],
  );

  const delay = createDefaultProfile();
  delay.ssvcSettings.start_delay = 20000;
  assertInvalid(delay, 'START_DELAY_RANGE', 'ssvcSettings.start_delay');

  const delayMax = createDefaultProfile();
  delayMax.ssvcSettings.start_delay = 18000;
  assert.equal(model.calculateProcess(delayMax).analytics.feasible, true);
});

test('Task 4/C3: подголовники без клапана/потока — error, объём не вычитается', () => {
  // Клапан 3 = 0: подголовники включены, отбор невозможен.
  const noValve = createDefaultProfile();
  noValve.ssvcSettings.valve_bw = [7000, 12000, 0];
  const result = model.calculateProcess(noValve);

  assert.equal(result.analytics.feasible, false);
  assert.ok(issueByCode(result, 'VALVE_BW_INVALID'), 'нет VALVE_BW_INVALID');
  assert.equal(result.analytics.fractions.lateHeadsMl, 0, 'объём подголовников вычтен без отбора');

  // Без клапана 3, но и без подголовников/хвостов 2-клапанная схема выполнима:
  // в парах нет Infinity от деления на нулевую пропускную способность.
  const disabled = createDefaultProfile();
  disabled.ssvcSettings.valve_bw = [7000, 12000];
  disabled.late_heads.enabled = false;
  disabled.tails.enabled = false;
  const disabledResult = model.calculateProcess(disabled);
  assert.equal(disabledResult.analytics.feasible, true, JSON.stringify(disabledResult.analytics.issues));
  assert.equal(disabledResult.ssvcSettings.late_heads[0], 0);
  assert.equal(disabledResult.ssvcSettings.tails[0], 0);
  // Остаток совпадает: без отбора объём подголовников не вычитается.
  assert.equal(result.analytics.residueMl, disabledResult.analytics.residueMl);
  assert.equal(result.analytics.residualFortress, disabledResult.analytics.residualFortress);

  // Отрицательный поток — ошибка входа, а не «отбор назад».
  const badFlow = createDefaultProfile();
  badFlow.late_heads.targetFlowMlh = -100;
  const badFlowResult = model.calculateProcess(badFlow);
  assert.equal(badFlowResult.analytics.feasible, false);
  const flowIssue = issueByCode(badFlowResult, 'FLOW_INVALID');
  assert.ok(flowIssue, `нет FLOW_INVALID: ${JSON.stringify(badFlowResult.analytics.issues)}`);
  assert.equal(flowIssue.field, 'late_heads.targetFlowMlh');
  assert.equal(badFlowResult.analytics.fractions.lateHeadsMl, 0);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(badFlowResult)));
});

test('Task 4/F3: нечисловые входные ssvcSettings — фактический путь, не «вычисленные»', () => {
  const profile = createDefaultProfile();
  profile.ssvcSettings.hyst = Number.NaN;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const issue = result.analytics.issues.find(
    (item) => item.code === 'OUTPUT_NOT_FINITE' && item.field === 'ssvcSettings.hyst',
  );
  assert.ok(issue, `нет issue с полем ssvcSettings.hyst: ${JSON.stringify(result.analytics.issues)}`);
  assert.equal(issue.severity, 'error');
  // hyst — вход, а не вычисленное поле: группового «вычисленные отброшены» нет.
  assert.ok(
    !result.analytics.issues.some((item) => item.field === 'ssvcSettings'),
    'входное поле ошибочно отнесено к вычисленным настройкам',
  );
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result.ssvcSettings)));

  // F3: при уже невалидном входе независимое поле не подавляется.
  const zeroPower = createDefaultProfile();
  zeroPower.powerKw = 0;
  zeroPower.ssvcSettings.hyst = Number.NaN;
  const zeroResult = model.calculateProcess(zeroPower);
  assert.equal(zeroResult.analytics.feasible, false);
  assert.ok(issueByCode(zeroResult, 'POWER_INVALID'));
  const hystIssue = zeroResult.analytics.issues.find(
    (item) => item.code === 'OUTPUT_NOT_FINITE' && item.field === 'ssvcSettings.hyst',
  );
  assert.ok(
    hystIssue,
    `независимое ssvcSettings.hyst подавлено: ${JSON.stringify(zeroResult.analytics.issues)}`,
  );
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(zeroResult)));
});

test('Task 4/F1: выключенные хвосты + target=20000, period=2 — feasible без ложной ошибки', () => {
  const profile = createDefaultProfile();
  profile.tails.enabled = false;
  profile.tails.targetFlowMlh = 20000;
  profile.ssvcSettings.tails = [0, 2];

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.ok(
    !result.analytics.issues.some((issue) => issue.code === 'OPEN_EXCEEDS_LIMIT'),
    `ложный OPEN_EXCEEDS_LIMIT: ${JSON.stringify(result.analytics.issues)}`,
  );
  // Выключенная стадия не отбирает: пара 0/period, таймер 0.
  assert.deepEqual(result.ssvcSettings.tails, [0, 2]);
  assert.equal(result.analytics.timers.tails, 0);
});

test('Task 4/F4: period=1 — открытие округляется до 0.0, warning, feasible не меняется', () => {
  const profile = createDefaultProfile();
  for (const stage of TASK4_STAGES) {
    profile.ssvcSettings[stage] = [0, 1];
  }
  // «Авто» подголовников при 2.5 кВт даёт 763 мл/ч — при периоде 1 с это 0.1 с,
  // то есть выше разрешения пары. Явные 300 мл/ч → 0.04 с, чтобы проверить
  // округление низа для подголовников так же, как для голов.
  profile.late_heads.targetFlowMlh = 300;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  const warnings = result.analytics.issues.filter(
    (issue) => issue.code === 'OPEN_BELOW_RESOLUTION',
  );
  assert.ok(warnings.length >= 2, `нет предупреждений OPEN_BELOW_RESOLUTION: ${JSON.stringify(result.analytics.issues)}`);
  for (const warning of warnings) {
    assert.equal(warning.severity, 'warning');
    assert.ok(warning.field.startsWith('ssvcSettings.'), warning.field);
    assert.ok(warning.message.includes('0.0'), warning.message);
  }
  const headsWarning = warnings.find((issue) => issue.field === 'ssvcSettings.heads[0]');
  const lateWarning = warnings.find((issue) => issue.field === 'ssvcSettings.late_heads[0]');
  assert.ok(headsWarning, 'нет warning по головам');
  assert.ok(lateWarning, 'нет warning по подголовникам');
  // 183 мл/ч при периоде 1 с → 0.026 с → пара [0, 1], но поток ненулевой.
  assert.equal(result.ssvcSettings.heads[0], 0);
  assert.ok(result.analytics.flows.heads > 0);
  assert.equal(result.ssvcSettings.late_heads[0], 0);
  assert.ok(result.analytics.flows.late_heads > 0);
  // Тело различимо (0.2 с) — предупреждения по нему нет.
  assert.ok(result.ssvcSettings.hearts[0] > 0);
  assert.ok(!warnings.some((issue) => issue.field === 'ssvcSettings.hearts[0]'));
});

test('Task 4/F6: тексты на границах округления показывают фактическое значение', () => {
  // OPEN: 9994 / 12000 × 120 = 99.94 с > 99.9, раньше печаталось «нужно 99.9».
  const openProfile = createDefaultProfile();
  openProfile.ssvcSettings.valve_bw = [7000, 12000, 7000];
  openProfile.ssvcSettings.hearts = [0, 120];
  openProfile.hearts.targetFlowMlh = 9994;
  const openResult = model.calculateProcess(openProfile);
  const openIssue = issueByCode(openResult, 'OPEN_EXCEEDS_LIMIT');
  assert.ok(openIssue, `нет OPEN_EXCEEDS_LIMIT: ${JSON.stringify(openResult.analytics.issues)}`);
  assert.deepEqual(openIssue.field, 'ssvcSettings.hearts[0]');
  assert.ok(openIssue.message.includes('99.94'), openIssue.message);
  assert.ok(!openIssue.message.includes('нужно открытие клапана 99.9 '), openIssue.message);

  // TIMER: границы 86400/86401. Профиль без подголовников/хвостов: сырой
  // таймер отбора голов = 2·oneCycle (release=0, targetCycles=2). Task 9/D3:
  // стабилизация в `heads_timer` больше не входит, поэтому вычитать её из
  // сырого значения не нужно.
  // D1/T2: oneCycle считается по этанольному пару ВЕРХА (крепость продукта
  // 96 %), поэтому и `getVaporPhysics` вызывается для 96 %, а не для куба.
  const rawProfile = (rawSec) => {
    const profile = createDefaultProfile();
    profile.late_heads.enabled = false;
    profile.tails.enabled = false;
    const vapor = model.getVaporPhysics(PRODUCT_STRENGTH * 100, profile.powerKw * 1000);
    const alcoholVaporGPerSec =
      (profile.powerKw * 1000 / 1000 / vapor.lMix) * vapor.strengthMass * 1000;
    const oneCyclePerL = (1000 * (profile.strengthVol / 100) * model.RHO_ETHANOL) /
      alcoholVaporGPerSec;
    profile.volumeL = rawSec / (2 * oneCyclePerL);
    return profile;
  };

  const below = model.calculateProcess(rawProfile(86399.9));
  assert.equal(below.analytics.feasible, true, JSON.stringify(below.analytics.issues));
  assert.equal(below.ssvcSettings.heads_timer, 86400, '86399.9 с должно округлиться до 86400');

  const above = model.calculateProcess(rawProfile(86401));
  assert.equal(above.analytics.feasible, false);
  const aboveIssue = issueByCode(above, 'TIMER_OUT_OF_RANGE');
  assert.ok(aboveIssue, `нет TIMER_OUT_OF_RANGE: ${JSON.stringify(above.analytics.issues)}`);
  assert.equal(aboveIssue.field, 'ssvcSettings.heads_timer');
  assert.ok(aboveIssue.message.includes('86401'), aboveIssue.message);
  assert.ok(!aboveIssue.message.includes('86400 с, больше'), aboveIssue.message);

  // Ровно на границе округления текст не должен выглядеть как «86400 > 86400».
  const edge = model.calculateProcess(rawProfile(86400.2));
  const edgeIssue = issueByCode(edge, 'TIMER_OUT_OF_RANGE');
  assert.ok(edgeIssue, 'нет TIMER_OUT_OF_RANGE на 86400.2');
  assert.ok(edgeIssue.message.includes('86400.2'), edgeIssue.message);
  assert.ok(!edgeIssue.message.includes('86400 с, больше'), edgeIssue.message);
});

// ============================================================================
// Task 5 / C2 + C4: enabled-семантика стадий и баланс
// ============================================================================

/** Профиль из плана §7.1: головы/подголовники/тело в %, хвосты по желанию. */
function plannedProfile(volumeL, strengthVol, powerKw, stabilizationMin, percents) {
  const profile = createDefaultProfile();
  profile.volumeL = volumeL;
  profile.strengthVol = strengthVol;
  profile.powerKw = powerKw;
  profile.stabilizationMin = stabilizationMin;
  profile.heads.percent = percents.heads;
  profile.heads.enabled = true;
  profile.late_heads.enabled = percents.late_heads !== null;
  if (percents.late_heads !== null) {
    profile.late_heads.percent = percents.late_heads;
  }
  profile.hearts.percent = percents.hearts;
  profile.hearts.enabled = true;
  profile.tails.enabled = (percents.tails ?? 0) > 0;
  if (percents.tails) {
    profile.tails.percent = percents.tails;
  }
  return profile;
}

/** P1 — дефолт (18 л / 40 %, 3/7/75, хвосты выкл). */
const P1_PROFILE = () => plannedProfile(18, 40, 2.5, 20, { heads: 3, late_heads: 7, hearts: 75, tails: 0 });
/** P2 — 20 л / 30 %, 2/5/80, хвосты 5 %. */
const P2_PROFILE = () => plannedProfile(20, 30, 2.0, 15, { heads: 2, late_heads: 5, hearts: 80, tails: 5 });
/** P3 — 10 л / 20 %, 5/выкл/85, хвосты 10 %. */
const P3_PROFILE = () => plannedProfile(10, 20, 1.5, 10, { heads: 5, late_heads: null, hearts: 85, tails: 10 });

test('Task 5/C2: heads.enabled=false — стадия пропущена, куб сохранил крепость', () => {
  const enabled = model.calculateProcess(P1_PROFILE());

  const profile = P1_PROFILE();
  profile.heads.enabled = false;
  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.fractions.headsMl, 0);
  assert.equal(a.fractions.releaseMl, 0);
  // Task 9/D3: `analytics.timers.heads` — отображаемый таймер, он включает
  // стабилизацию независимо от того, включены ли головы. Таймер УСТРОЙСТВА
  // (`ssvcSettings.heads_timer`) — только отбор, поэтому здесь 0.
  assert.equal(a.stabilizationSec, 1200);
  assert.equal(a.timers.heads, 1200, 'выключенные головы: остаётся только стабилизация');
  assert.equal(result.ssvcSettings.heads_timer, 0, 'таймер выключенной стадии — 0');
  assert.deepEqual(result.ssvcSettings.heads, [0, 120], 'пара голов — 0/период');
  assert.equal(result.ssvcSettings.start_delay, 1200, 'start_delay не зависит от голов');
  assert.equal(a.flows.heads, 0, 'выключенная стадия не отбирает');
  assert.equal(a.flows.heads_final, 0);
  assert.notEqual(a.fractions.headsMl, 225, 'вернулись прежние 225 мл голов');
  assert.notEqual(a.timers.heads, 8400, 'вернулся прежний таймер голов');

  // total_process = сумма отображаемых этапов; стабилизация входит один раз и
  // независимо от heads.enabled (Task 9/D3).
  assert.equal(
    a.timers.total_process,
    a.timers.heads + a.timers.late_heads + a.timers.hearts + a.timers.tails,
    'total_process ≠ сумме отображаемых этапов',
  );
  // Подголовники — 525 мл 96 %-продукта; при «Авто» скорость 763 мл/ч (2.5 кВт,
  // R=15) это 2400 с, при 150 мл/ч было бы 12600. Тело — 5625 мл: 8100 с при
  // 2500 мл/ч; плюс стабилизация 1200 с.
  assert.equal(a.timers.total_process, 11700);

  // Куб сохранил неотобранный АС: остаток больше ровно на объём продукта голов
  // (225 мл при 96 % — это 216 мл АС).
  close(a.residueMl, enabled.analytics.residueMl + 225, 1, 'объём остатка после пропуска голов');
  assert.ok(
    a.residualFortress > enabled.analytics.residualFortress,
    'пропуск голов должен оставить куб крепче',
  );
  // Следующие стадии считаются по новому состоянию куба, но их собственные
  // проценты/скорости не изменились (в процентном режиме объём от куба не зависит).
  assert.equal(a.fractions.lateHeadsMl, enabled.analytics.fractions.lateHeadsMl);
  assert.equal(a.fractions.heartsMl, enabled.analytics.fractions.heartsMl);
});

test('Task 5/C2: все стадии выключены — куб не тронут, пары нулевые', () => {
  const profile = P1_PROFILE();
  for (const stage of TASK4_STAGES) {
    profile[stage].enabled = false;
  }

  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.residueMl, 18000, 'куб должен остаться полным');
  assert.equal(a.residualFortress, 40, 'куб должен сохранить исходную крепость');
  // Task 9/D3: стабилизация — отдельный этап перед процессом; даже при всех
  // выключенных фракциях она входит в total_process, иначе время процесса
  // «исчезало» бы из плана.
  assert.equal(a.stabilizationSec, 1200);
  assert.equal(a.timers.heads, 1200, 'отображаемые головы — только стабилизация');
  assert.equal(a.timers.total_process, 1200);
  assert.equal(a.fractions.headsMl + a.fractions.lateHeadsMl + a.fractions.heartsMl + a.fractions.tailsMl, 0);
  for (const stage of TASK4_STAGES) {
    assert.deepEqual(
      result.ssvcSettings[stage],
      [0, profile.ssvcSettings[stage][1]],
      `${stage}: выключенная стадия — пара 0/период`,
    );
  }
});

test('Task 5/C2: после пропуска голов тело видит куб с исходной крепостью', () => {
  const enabled = P1_PROFILE();
  enabled.ssvcSettings.hearts_finish_temp = 90;
  const enabledResult = model.calculateProcess(enabled);

  const profile = P1_PROFILE();
  profile.ssvcSettings.hearts_finish_temp = 90;
  profile.heads.enabled = false;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  // Тело по температуре считает объём из состояния куба: без отбора голов
  // спирта больше, поэтому и тело длиннее при той же конечной T.
  assert.ok(
    result.analytics.fractions.heartsMl > enabledResult.analytics.fractions.heartsMl,
    `тело не увидело пропуск голов: ${result.analytics.fractions.heartsMl} ≤ ${enabledResult.analytics.fractions.heartsMl}`,
  );
  close(result.analytics.residualFortress, model.findStrengthByTemp(90), 0.05, 'T остатка тела');
});

test('Task 5/C2: hearts.enabled=false — тело пропущено, АС уходит в остаток/хвосты', () => {
  const profile = P1_PROFILE();
  profile.tails.enabled = true;
  profile.tails.percent = 5;
  profile.tails.targetFlowMlh = 1500;

  const enabledResult = model.calculateProcess(profile);

  const disabled = P1_PROFILE();
  disabled.tails.enabled = true;
  disabled.tails.percent = 5;
  disabled.tails.targetFlowMlh = 1500;
  disabled.hearts.enabled = false;
  const result = model.calculateProcess(disabled);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.fractions.heartsMl, 0);
  assert.equal(a.timers.hearts, 0);
  assert.equal(a.flows.hearts, 0);
  assert.equal(a.flows.hearts_avg, 0);
  assert.deepEqual(result.ssvcSettings.hearts, [0, 10], 'пара тела — 0/период');
  // Хвосты остаются отдельной стадией и всё так же отбирают спирт.
  assert.ok(a.fractions.tailsMl > 0);
  assert.ok(a.timers.tails > 0);
  assert.equal(
    a.fractions.tailsMl,
    enabledResult.analytics.fractions.tailsMl,
    'выключение тела не должно менять объём хвостов',
  );
  assert.equal(
    result.hearts.percent,
    disabled.hearts.percent,
    'процент выключенного тела — входной, а не пересчитанный 0',
  );

  // Баланс АС без тела: остаток = totalAS − AS голов/подголовников (96 %-продукт)
  // − AS хвостов (Task 6/D9: 45 %-продукт, ровно 5 % от АС).
  const residualAS = (a.residueMl * a.residualFortress) / 100;
  const tailsAS = a.totalAS * (profile.tails.percent / 100);
  const expectedAS =
    a.totalAS - PRODUCT_STRENGTH * (a.fractions.headsMl + a.fractions.lateHeadsMl) - tailsAS;
  close(residualAS, expectedAS, a.totalAS * 0.01, 'АС остатка без тела');
  // Неотобранный объём тела остался в кубе: ровно на его объём больше.
  close(a.residueMl, enabledResult.analytics.residueMl + 5625, 1, 'объём остатка без тела');
  // И его АС тоже: разница остатков ≈ 0.96·5625 = 5400 мл (допуск на округление
  // residualFortress до 0.1 %).
  const enabledResidualAS =
    (enabledResult.analytics.residueMl * enabledResult.analytics.residualFortress) / 100;
  close(residualAS - enabledResidualAS, 0.96 * 5625, 20, 'АС тела остался в кубе');
  assert.ok(a.residualFortress > enabledResult.analytics.residualFortress);
});

test('Task 5/C2: выключенные головы/тело не дают ложных ошибок лимитов', () => {
  const profile = P1_PROFILE();
  profile.heads.enabled = false;
  profile.hearts.enabled = false;
  // Включённая стадия с такими скоростями получила бы OPEN_EXCEEDS_LIMIT:
  // головы 20000/7000×120 ≈ 342 с > 99.9; тело 20000/12000×10 ≈ 16.7 с > 10.
  profile.heads.targetFlowMlh = 20000;
  profile.hearts.targetFlowMlh = 20000;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.ok(
    !result.analytics.issues.some((issue) => issue.code === 'OPEN_EXCEEDS_LIMIT'),
    `ложный OPEN_EXCEEDS_LIMIT: ${JSON.stringify(result.analytics.issues)}`,
  );
  assert.deepEqual(result.ssvcSettings.heads, [0, 120]);
  assert.deepEqual(result.ssvcSettings.hearts, [0, 10]);
});

test('Task 5/C2: выключенная стадия не требует клапана и не проверяет T тела', () => {
  // Клапаны голов и тела — 0, но обе стадии выключены: план исполним.
  const profile = P1_PROFILE();
  profile.heads.enabled = false;
  profile.hearts.enabled = false;
  profile.ssvcSettings.valve_bw = [0, 0, 7000];
  // hearts_finish_temp=78.2 для включённого тела — HEARTS_TARGET_UNREACHABLE.
  profile.ssvcSettings.hearts_finish_temp = 78.2;

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.ok(!issueCodes(result).includes('VALVE_BW_INVALID'), 'клапан выключенной стадии не требуется');
  assert.ok(
    !issueCodes(result).includes('HEARTS_TARGET_UNREACHABLE'),
    'выключенное тело не проверяет температуру завершения',
  );
  assert.equal(result.analytics.fractions.heartsMl, 0);
});

test('Task 5/C4: сумма включённых фракций 118 % — error, отрицательного АС нет', () => {
  const profile = createDefaultProfile();
  profile.heads.percent = 3;
  profile.late_heads.percent = 10;
  profile.hearts.percent = 10;
  profile.tails.enabled = true;
  profile.tails.percent = 95; // 3 + 10 + 10 + 95 = 118
  // Заведомо не расчётная пара: при feasible=false на устройство уходит вход.
  profile.ssvcSettings.heads = [5, 120];

  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, false);
  const issue = issueByCode(result, 'FRACTION_SUM_EXCEEDS_100');
  assert.ok(issue, `нет FRACTION_SUM_EXCEEDS_100: ${JSON.stringify(a.issues)}`);
  assert.equal(issue.severity, 'error');
  assert.ok(issue.message.includes('118'), issue.message);
  // Перебор объяснён явно: производного RESIDUAL_NEGATIVE и отрицательного АС нет.
  assert.ok(!issueCodes(result).includes('RESIDUAL_NEGATIVE'));
  assert.ok(a.residualFortress >= 0, `остаток ${a.residualFortress}`);
  assert.notEqual(a.residualFortress, 0.1, 'остаток не должен подменяться на 0.1 %');
  assert.ok(a.residueMl > 0);
  // Пары не отдаются: при feasible=false в ssvcSettings остаются входные.
  assert.deepEqual(result.ssvcSettings.heads, profile.ssvcSettings.heads);
  assert.deepEqual(result.ssvcSettings.tails, profile.ssvcSettings.tails);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 5/C4: ровно 100 % — выполнимо, граница не перебор', () => {
  const profile = createDefaultProfile();
  profile.heads.percent = 3;
  profile.late_heads.percent = 7;
  profile.hearts.percent = 90; // ровно 100

  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.ok(result.analytics.residualFortress >= 0);
  assert.ok(result.analytics.residueMl > 0);
});

test('Task 5/C4: выключенные фракции не входят в сумму процентов', () => {
  const profile = createDefaultProfile();
  profile.heads.enabled = false;
  profile.heads.percent = 95; // 95 + 7 + 75 = 177, но головы выключены
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.equal(result.analytics.fractions.headsMl, 0);
});

test('Task 5/6: масс-баланс P1/P2/P3 — Σ АС фракций + остаток = totalAS, объём сходится ±1 %', () => {
  for (const [label, makeProfile] of [
    ['P1', P1_PROFILE],
    ['P2', P2_PROFILE],
    ['P3', P3_PROFILE],
  ]) {
    const profile = makeProfile();
    const result = model.calculateProcess(profile);
    const a = result.analytics;

    assert.equal(a.feasible, true, `${label}: ${JSON.stringify(a.issues)}`);
    assert.ok(a.residueMl > 0, `${label}: пустой куб`);

    // Task 6/D9: `%` — всегда доля АС, поэтому AS фракции = totalAS·percent/100
    // для голов/подголовников/тела/хвостов (в процентном режиме тела; здесь
    // hearts_finish_temp не задан). Выключенная стадия не отбирает АС.
    const asOf = (stage) =>
      profile[stage].enabled ? a.totalAS * (profile[stage].percent / 100) : 0;
    const productsAS = asOf('heads') + asOf('late_heads') + asOf('hearts') + asOf('tails');
    const residualAS = (a.residueMl * a.residualFortress) / 100;
    close(residualAS + productsAS, a.totalAS, a.totalAS * 0.01, `${label}: баланс АС`);

    // Объём: остаток + объёмы ПРОДУКТОВ (при своей крепости) = заливка.
    const productsMl = a.fractions.headsMl + a.fractions.lateHeadsMl + a.fractions.heartsMl + a.fractions.tailsMl;
    close(a.residueMl + productsMl, profile.volumeL * 1000, profile.volumeL * 1000 * 0.01, `${label}: баланс объёма`);
  }
});

test('Task 5/F1: невалидные volumeL/strengthVol не дают дубля RESIDUAL_NEGATIVE', () => {
  // Отрицательный объём: ошибка входа VOLUME_INVALID уже объясняет отрицательные
  // числа баланса. Второй код RESIDUAL_NEGATIVE дублировал бы её (F1).
  const negativeVolume = createDefaultProfile();
  negativeVolume.volumeL = -5;
  const volumeResult = model.calculateProcess(negativeVolume);
  assert.deepEqual(issueCodes(volumeResult), ['VOLUME_INVALID'], JSON.stringify(volumeResult.analytics.issues));
  assert.ok(!issueCodes(volumeResult).includes('RESIDUAL_NEGATIVE'));

  // Отрицательная крепость: та же логика для STRENGTH_RANGE.
  const negativeStrength = createDefaultProfile();
  negativeStrength.strengthVol = -10;
  const strengthResult = model.calculateProcess(negativeStrength);
  assert.deepEqual(
    issueCodes(strengthResult),
    ['STRENGTH_RANGE'],
    JSON.stringify(strengthResult.analytics.issues),
  );
  assert.ok(!issueCodes(strengthResult).includes('RESIDUAL_NEGATIVE'));

  // Контракт конечности результата при этом сохраняется.
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(volumeResult)));
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(strengthResult)));
});

test('Task 5/F2: текст суммы фракций показывает фактический перебор (100.04 %)', () => {
  const profile = createDefaultProfile();
  profile.heads.percent = 3;
  profile.late_heads.percent = 7.04;
  profile.hearts.percent = 90; // 3 + 7.04 + 90 = 100.04

  const result = model.calculateProcess(profile);
  assert.equal(result.analytics.feasible, false);
  const issue = issueByCode(result, 'FRACTION_SUM_EXCEEDS_100');
  assert.ok(issue, `нет FRACTION_SUM_EXCEEDS_100: ${JSON.stringify(result.analytics.issues)}`);
  // Округление до одного знака печатало «100.0 % … больше 100 %» — это читается
  // как ошибка самого сообщения, а не плана.
  assert.ok(issue.message.includes('100.04'), issue.message);
  assert.ok(!issue.message.includes('100.0 %'), issue.message);
});

test('Task 5/F1: гейт не скрывает настоящий перебор валидного входа', () => {
  // Гейт не должен скрывать настоящий перебор: сумма ≤100 %, но тело по
  // температуре + хвосты уводят АС ниже нуля (см. Task 3).
  const profile = createDefaultProfile();
  profile.ssvcSettings.hearts_finish_temp = 90;
  profile.hearts.percent = 0;
  profile.tails.enabled = true;
  profile.tails.percent = 40;
  const result = model.calculateProcess(profile);
  assert.ok(issueCodes(result).includes('RESIDUAL_NEGATIVE'), JSON.stringify(result.analytics.issues));
});

test('Task 5/C2: total_process — сумма отображаемых таймеров при любой комбинации enabled', () => {
  const stages = ['heads', 'late_heads', 'hearts', 'tails'];
  for (let mask = 0; mask < 16; mask += 1) {
    const profile = P1_PROFILE();
    stages.forEach((stage, index) => {
      profile[stage].enabled = Boolean(mask & (1 << index));
    });

    const result = model.calculateProcess(profile);
    const t = result.analytics.timers;
    const label = stages.filter((_, index) => mask & (1 << index)).join('+') || 'все выключены';

    assert.equal(t.total_process, t.heads + t.late_heads + t.hearts + t.tails, `${label}: total_process`);
    stages.forEach((stage, index) => {
      if (!(mask & (1 << index))) {
        // Task 9/D3: выключенные головы не отбирают, но отображаемый таймер
        // голов остаётся равен стабилизации — она не зависит от стадии.
        const expected = stage === 'heads' ? result.analytics.stabilizationSec : 0;
        assert.equal(t[stage], expected, `${label}: таймер выключенной стадии ${stage}`);
      }
    });
  }
});

// ============================================================================
// Task 6 / T3: проценты фракций (% от АС) и крепость хвостов (D9, D4)
// ============================================================================

test('Task 6/D9: 18 л / 40 % — головы 3 % = 216 АС / 225 продукта, подголовники 7 % = 504/525, тело 75 % = 5400/5625', () => {
  const profile = createDefaultProfile(); // 18 л, 40 %, 3/7/75, хвосты выкл.
  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.totalAS, 7200);

  // `fractions.*Ml` — объём ПРОДУКТА при 96 %: AS / 0.96.
  assert.equal(a.fractions.headsMl, 225, 'головы: 216 АС / 0.96');
  assert.equal(a.fractions.lateHeadsMl, 525, 'подголовники: 504 АС / 0.96');
  assert.equal(a.fractions.heartsMl, 5625, 'тело: 5400 АС / 0.96');

  // AS фракции — ровно percent от totalAS (а не 0.96 объёма продукта).
  close(PRODUCT_STRENGTH * a.fractions.headsMl, 216, 1e-6, 'АС голов');
  close(PRODUCT_STRENGTH * a.fractions.lateHeadsMl, 504, 1e-6, 'АС подголовников');
  close(PRODUCT_STRENGTH * a.fractions.heartsMl, 5400, 1e-6, 'АС тела');

  // Остаток — то, что не отобрали: 7200 − 216 − 504 − 5400 = 1080 мл АС.
  const residualAS = (a.residueMl * a.residualFortress) / 100;
  close(residualAS, 1080, 10, 'АС остатка');
});

test('Task 6/D4: хвосты 5 % при 45 % — 800 мл продукта (не 360), таймер по фактической скорости', () => {
  const profile = createDefaultProfile(); // tails.strengthPct = 45, targetFlowMlh = 2500
  profile.tails.enabled = true;
  profile.tails.percent = 5;
  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(profile.tails.strengthPct, 45, 'default крепости хвостов');
  // 5 % от 7200 = 360 мл АС; при 45 % это 800 мл продукта (было 360 при 96 %).
  assert.equal(a.fractions.tailsMl, 800);
  close(0.45 * a.fractions.tailsMl, 360, 1e-6, 'АС хвостов');
  // Таймер — по объёму продукта и фактической скорости: 800 / 2500 × 3600.
  assert.equal(a.flows.tails, 2500);
  assert.equal(a.timers.tails, 1152, '19.2 мин при 2500 мл/ч');

  // При 1500 мл/ч тот же объём отбирается дольше: 800 / 1500 × 3600 = 32 мин.
  profile.tails.targetFlowMlh = 1500;
  const slow = model.calculateProcess(profile).analytics;
  assert.equal(slow.fractions.tailsMl, 800);
  assert.equal(slow.flows.tails, 1500);
  assert.equal(slow.timers.tails, 1920, '32 мин при 1500 мл/ч');
});

test('Task 6/D4: старый профиль без tails.strengthPct — 45 %; tails_temp перекрывает strengthPct', () => {
  // Профиль без нового поля (совместимость): модель берёт 45 %.
  const legacy = createDefaultProfile();
  legacy.tails.enabled = true;
  const legacyTails = { ...legacy.tails };
  delete legacyTails.strengthPct;
  legacy.tails = legacyTails;
  assert.equal(model.calculateProcess(legacy).analytics.fractions.tailsMl, 800);

  // Явная крепость: 360 мл АС / 60 % = 600 мл.
  const profile = createDefaultProfile();
  profile.tails.enabled = true;
  profile.tails.strengthPct = 60;
  assert.equal(model.calculateProcess(profile).analytics.fractions.tailsMl, 600);

  // tails_temp > 0 имеет приоритет: крепость по кривой кипения куба.
  profile.ssvcSettings.tails_temp = 92;
  const byTemp = model.calculateProcess(profile).analytics;
  close(byTemp.fractions.tailsMl, 3175, 1, 'объём при tails_temp=92');
  // findStrengthByTemp(92) ≈ 11.34 % — это не заданные 60 %.
  close(byTemp.fractions.tailsMl, 360 / (model.findStrengthByTemp(92) / 100), 1);
});

test('Task 6/D4: tails_temp ≥ 100 °C — warning и крепость из tails.strengthPct, без Infinity', () => {
  // Документация SSVC допускает tails_temp до 110 °C (например, 109.9).
  // При такой температуре спирта в паре нет: крепость 0 дала бы Infinity.
  const profile = createDefaultProfile();
  profile.tails.enabled = true;
  profile.ssvcSettings.tails_temp = 109.9;

  const result = model.calculateProcess(profile);
  const a = result.analytics;

  // План остаётся выполнимым с явным предупреждением, а не бесконечным объёмом.
  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  const warning = a.issues.find((issue) => issue.code === 'TAILS_STRENGTH_RANGE');
  assert.ok(warning, `нет warning по tails_temp: ${JSON.stringify(a.issues)}`);
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.field, 'ssvcSettings.tails_temp');
  assert.ok(warning.message.includes('109.9'), warning.message);
  // 45 % по умолчанию: 360 мл АС → 800 мл продукта.
  assert.equal(a.fractions.tailsMl, 800);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 6/F1: выключенные хвосты не валидируют tails.strengthPct — feasible=true', () => {
  // Выключенная стадия не отбирает (C2): невалидное неиспользуемое поле не
  // должно делать план невыполнимым. Включённая — ошибка, как и раньше.
  const profile = createDefaultProfile(); // хвосты по умолчанию выключены
  profile.tails.strengthPct = 0;

  const disabled = model.calculateProcess(profile);
  assert.equal(disabled.analytics.feasible, true, JSON.stringify(disabled.analytics.issues));
  assert.ok(
    !issueCodes(disabled).includes('TAILS_STRENGTH_RANGE'),
    `выключенная стадия дала ошибку поля: ${JSON.stringify(disabled.analytics.issues)}`,
  );
  assert.equal(disabled.analytics.fractions.tailsMl, 0);
  assert.equal(disabled.analytics.timers.tails, 0);

  profile.tails.enabled = true;
  const enabled = model.calculateProcess(profile);
  assert.equal(enabled.analytics.feasible, false);
  const issue = enabled.analytics.issues.find((item) => item.code === 'TAILS_STRENGTH_RANGE');
  assert.ok(issue, `включённая стадия не проверила крепость: ${JSON.stringify(enabled.analytics.issues)}`);
  assert.equal(issue.severity, 'error');
  assert.equal(issue.field, 'tails.strengthPct');
});

test('Task 6/F3: выключенные хвосты не дают скорость, ФЧ и КПН (как и объём/таймер)', () => {
  const profile = createDefaultProfile(); // хвосты по умолчанию выключены
  const off = model.calculateProcess(profile).analytics;

  assert.equal(off.fractions.tailsMl, 0);
  assert.equal(off.timers.tails, 0);
  assert.equal(off.flows.tails, 0, 'UI не должен показывать скорость выключенной стадии');
  assert.equal(off.refluxRatio.tails, 0);
  assert.equal(off.kpn.tails, 0);

  // Включённая стадия по-прежнему считается: скорость по target, ФЧ/КПН > 0.
  profile.tails.enabled = true;
  const on = model.calculateProcess(profile).analytics;
  assert.equal(on.feasible, true, JSON.stringify(on.issues));
  assert.equal(on.flows.tails, 2500);
  assert.ok(on.fractions.tailsMl > 0);
  assert.ok(on.refluxRatio.tails > 0);
  assert.ok(on.kpn.tails > 0);
});

test('Task 6/F4: tails_temp=70 °C вне диапазона — warning TAILS_TEMP_RANGE и fallback на strengthPct', () => {
  // 70 °C ниже температуры азеотропа (78.15): findStrengthByTemp молча клампит
  // крепость к 97.17 %, то есть хвосты «крепче продукта» (370 мл вместо 800).
  const profile = createDefaultProfile();
  profile.tails.enabled = true;
  profile.ssvcSettings.tails_temp = 70;

  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  const warning = a.issues.find((issue) => issue.code === 'TAILS_TEMP_RANGE');
  assert.ok(warning, `нет warning TAILS_TEMP_RANGE: ${JSON.stringify(a.issues)}`);
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.field, 'ssvcSettings.tails_temp');
  assert.ok(warning.message.includes('70'), warning.message);
  assert.ok(warning.message.includes('78.15'), warning.message);
  // Fallback на 45 %: 360 мл АС → 800 мл, а не клампнутые ~370 мл.
  assert.equal(a.fractions.tailsMl, 800);
  const clampedMl = Math.round(360 / (model.findStrengthByTemp(70) / 100));
  assert.equal(clampedMl, 370, 'кламп к азеотропу дал бы ~370 мл');
  assert.notEqual(a.fractions.tailsMl, clampedMl);
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 6/D4: невалидная tails.strengthPct — TAILS_STRENGTH_RANGE, пары не отдаются, JSON конечен', () => {
  for (const value of [0, -5, 120, Number.NaN]) {
    const profile = createDefaultProfile();
    profile.tails.enabled = true;
    profile.tails.strengthPct = value;

    const result = model.calculateProcess(profile);
    assert.equal(result.analytics.feasible, false, `strengthPct=${value} должно быть невалидно`);
    const issue = result.analytics.issues.find((item) => item.code === 'TAILS_STRENGTH_RANGE');
    assert.ok(issue, `нет TAILS_STRENGTH_RANGE для ${value}: ${JSON.stringify(result.analytics.issues)}`);
    assert.equal(issue.severity, 'error');
    assert.equal(issue.field, 'tails.strengthPct');
    // При невалидном входе вычисленные пары не уходят на устройство.
    assert.deepEqual(result.ssvcSettings.tails, profile.ssvcSettings.tails);
    assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)), `strengthPct=${value}: Infinity/NaN`);
  }
});

test('Task 6/D9: масс-баланс 18 л / 40 % + хвосты 5 % — Σ AS фракций + остаток = totalAS ±1 %', () => {
  const profile = createDefaultProfile();
  profile.tails.enabled = true;
  profile.tails.percent = 5;
  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  const asOf = (stage) => a.totalAS * (profile[stage].percent / 100);
  const productsAS = asOf('heads') + asOf('late_heads') + asOf('hearts') + asOf('tails');
  const residualAS = (a.residueMl * a.residualFortress) / 100;
  assert.equal(productsAS, 216 + 504 + 5400 + 360, 'Σ AS фракций');
  close(residualAS + productsAS, a.totalAS, a.totalAS * 0.01, 'баланс АС');

  // Объём сходится по продуктам при их крепостях, а не по 96 % у всех.
  const productsMl =
    a.fractions.headsMl + a.fractions.lateHeadsMl + a.fractions.heartsMl + a.fractions.tailsMl;
  assert.equal(productsMl, 225 + 525 + 5625 + 800);
  close(a.residueMl + productsMl, profile.volumeL * 1000, 1, 'баланс объёма');
});

// ============================================================================
// Task 7 / T4 + T5 + T7: формула, авто-тело, heads_final, extended_heads
// ============================================================================

/** Профиль для Task 7/main: тело по T/проценту, формула, предекремент, ручная скорость тела. */
function formulaProfile({
  startTemp,
  finishTemp,
  hyst,
  formula = 1,
  decrement = 0,
  predec = 0,
  firstPredecTd2,
} = {}) {
  const profile = createDefaultProfile();
  profile.hearts.targetFlowMlh = 2500;
  profile.ssvcSettings.formula = formula;
  profile.ssvcSettings.decrement = decrement;
  profile.ssvcSettings.predec = predec;
  if (finishTemp !== undefined) {
    profile.ssvcSettings.hearts_finish_temp = finishTemp;
  }
  if (startTemp !== undefined) {
    profile.ssvcSettings.formula_start_temp = startTemp;
  }
  if (hyst !== undefined) {
    profile.ssvcSettings.hyst = hyst;
  }
  if (firstPredecTd2 !== undefined) {
    profile.planning.firstPredecTd2 = firstPredecTd2;
  }
  return profile;
}

test('main: normalizeFormulaStartTemp(0) → 84 °C, режим 2 → 92 °C', () => {
  // Сознательное отклонение от main: прошивка клампит 0 в 84…100 °C
  // (`SvcSettings.cpp`, setFormulaStartTemp), поэтому 0 — это 84, а не 92.
  assert.equal(normalizeFormulaStartTemp(0), 84);
  assert.equal(normalizeFormulaStartTemp(undefined), 84);
  assert.equal(normalizeFormulaStartTemp(null), 84);
  assert.equal(normalizeFormulaStartTemp(-5), 84);
  assert.equal(normalizeFormulaStartTemp(80), 84, 'ниже контракта — кламп к 84');
  assert.equal(normalizeFormulaStartTemp(92), 92);
  assert.equal(normalizeFormulaStartTemp(120), 100, 'выше контракта — кламп к 100');
  // «Авто 92+» фиксирован производителем: значение поля (включая 0) не участвует.
  assert.equal(formulaStartTempForMode(2, 0), 92);
  assert.equal(formulaStartTempForMode(2, 84), 92);
  // Обычная формула честно наследует 84 для незаданного поля.
  assert.equal(formulaStartTempForMode(1, 0), 84);
  assert.equal(formulaStartTempForMode(1, 92), 92);
});

test('main: formula=1 — линейное снижение 92→99 °C и analytics.formula', () => {
  const result = model.calculateProcess(formulaProfile({ startTemp: 92, finishTemp: 93 }));
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  // Явное приближение зафиксировано в аналитике, а не только в комментарии.
  assert.deepEqual(a.formula, {
    start: 92,
    end: 99,
    firstPredec: null,
    initialDropPct: 0,
    avgFactor: 0.996,
    assumption: 'linear',
  });
  // Линейное снижение: финальная и средняя скорости ниже начальной.
  assert.ok(a.flows.hearts_final < a.flows.hearts);
  assert.ok(a.flows.hearts_avg < a.flows.hearts);
  assert.ok(a.flows.hearts_avg > a.flows.hearts_final);
  // Таймер — интегрирование по объёму, а не деление на среднюю скорость:
  // hearts_avg уже округлён, поэтому сверяем с полным отобранным объёмом.
  close(a.timers.hearts, (a.fractions.heartsMl / a.flows.hearts_avg) * 3600, 2, 'таймер тела по симуляции');
  assert.equal(a.fractions.heartsMl, 5598, 'тело отобрано полностью');
  assert.ok(!issueCodes(result).includes('FORMULA_AUTO_MODE'));
  assert.ok(!issueCodes(result).includes('FORMULA_TEMP_ORDER'));
});

test('main: чем выше начало формулы, тем меньше снижение (84 < 88 < 92)', () => {
  const at = (startTemp) =>
    model.calculateProcess(formulaProfile({ startTemp, finishTemp: 93 })).analytics;
  const a84 = at(84);
  const a88 = at(88);
  const a92 = at(92);

  close(a84.flows.hearts_avg, 1856, 1, 'avg 84');
  close(a88.flows.hearts_avg, 2291, 1, 'avg 88');
  close(a92.flows.hearts_avg, 2491, 1, 'avg 92');
  assert.ok(a84.flows.hearts_final < a88.flows.hearts_final, 'меньше начало — глубже снижение');
  assert.ok(a88.flows.hearts_final < a92.flows.hearts_final);
  assert.ok(a84.timers.hearts > a88.timers.hearts);
  assert.ok(a88.timers.hearts > a92.timers.hearts);
  // Один и тот же конец тела: количество отобранного не зависит от начала формулы.
  assert.equal(a84.fractions.heartsMl, a88.fractions.heartsMl);
  assert.equal(a88.fractions.heartsMl, a92.fractions.heartsMl);
});

test('main: формула не зависит от decrement — скорость задаёт линия до 99 °C', () => {
  const at = (decrement) =>
    model.calculateProcess(
      formulaProfile({ startTemp: 92, finishTemp: 97, decrement }),
    ).analytics;
  const without = at(0);
  const withDecrement = at(10);

  assert.deepEqual(withDecrement.flows, without.flows);
  assert.deepEqual(withDecrement.timers, without.timers);
  assert.deepEqual(withDecrement.formula, without.formula);
});


test('Task 7/T4: formula_start_temp вне 84…100 — error, не кламп', () => {
  for (const bad of [80, 83.9, 100.1, 120, -5]) {
    const profile = formulaProfile({ startTemp: bad, finishTemp: 93 });
    const result = assertInvalid(
      profile,
      'FORMULA_START_RANGE',
      'ssvcSettings.formula_start_temp',
    );
    assert.ok(issueByCode(result, 'FORMULA_START_RANGE').message.includes('84…100'));
  }

  // 84 и 100 — границы контракта, ошибки диапазона нет.
  for (const good of [84, 100]) {
    const result = model.calculateProcess(formulaProfile({ startTemp: good, finishTemp: 93 }));
    assert.ok(
      !issueCodes(result).includes('FORMULA_START_RANGE'),
      `start=${good}: ${JSON.stringify(result.analytics.issues)}`,
    );
  }
});

test('main: formula_start_temp=0 — принято 84 °C по контракту, warning', () => {
  const assumed = formulaProfile({ finishTemp: 93 });
  assumed.ssvcSettings.formula_start_temp = 0;
  const result = model.calculateProcess(assumed);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  const warning = issueByCode(result, 'FORMULA_START_ASSUMED');
  assert.ok(warning, `нет FORMULA_START_ASSUMED: ${JSON.stringify(a.issues)}`);
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.field, 'ssvcSettings.formula_start_temp');
  assert.ok(warning.message.includes('84'), warning.message);
  assert.ok(warning.message.includes('контракт'), warning.message);
  assert.equal(a.formula.start, 84, 'ноль ассюмируется как 84 °C, а не как 92');

  // Явные 84 °C дают те же числа, но без warning.
  const explicit = model.calculateProcess(formulaProfile({ startTemp: 84, finishTemp: 93 }));
  assert.deepEqual(a.flows, explicit.analytics.flows);
  assert.deepEqual(a.timers, explicit.analytics.timers);
  assert.deepEqual(a.formula, explicit.analytics.formula);
  assert.ok(!issueCodes(explicit).includes('FORMULA_START_ASSUMED'));

  // В «Авто 92+» начало формулы фиксировано на 92 °C: ноль поля — не ассюмпция.
  const auto92 = formulaProfile({ formula: 2, predec: 13, hyst: 0.25, finishTemp: 93 });
  auto92.ssvcSettings.formula_start_temp = 0;
  const auto = model.calculateProcess(auto92);
  assert.equal(auto.analytics.formula.start, 92);
  assert.ok(!issueCodes(auto).includes('FORMULA_START_ASSUMED'));
});

test('main: «Авто 92+» — полная скорость до первого предекремента, затем 92→99', () => {
  const auto = model.calculateProcess(
    formulaProfile({
      formula: 2,
      predec: 13,
      hyst: 0.25,
      firstPredecTd2: 96,
      finishTemp: 97,
    }),
  ).analytics;
  const one = model.calculateProcess(
    formulaProfile({ startTemp: 92, finishTemp: 97 }),
  ).analytics;

  assert.equal(auto.feasible, true, JSON.stringify(auto.issues));
  assert.deepEqual(auto.formula, {
    start: 92,
    end: 99,
    firstPredec: 96,
    initialDropPct: 57.1,
    avgFactor: 0.956,
    assumption: 'linear',
  });
  // Ступенька: до 96 °C скорость полная, поэтому средняя выше, а таймер короче,
  // чем у обычной формулы с тем же концом.
  assert.ok(auto.flows.hearts_avg > one.flows.hearts_avg);
  assert.ok(auto.timers.hearts < one.timers.hearts);
  assert.ok(auto.flows.hearts_final < auto.flows.hearts);
  assert.equal(auto.fractions.heartsMl, 6354);
  close(auto.timers.hearts, (auto.fractions.heartsMl / auto.flows.hearts_avg) * 3600, 5, 'таймер авто');
  assert.ok(!issueCodes(model.calculateProcess(
    formulaProfile({ formula: 2, predec: 13, hyst: 0.25, firstPredecTd2: 96, finishTemp: 97 }),
  )).includes('FORMULA_AUTO_MODE'));
});

test('main: «Авто 92+» без предекремента работает, но без упреждения', () => {
  // SmartModule не требует предекремента для «Авто 92+»: условие одно — ТД1
  // подошла к гистерезису. Без предекремента нет только упреждения: скорость
  // снижается линейно от начала формулы, без полки до первой ступеньки.
  const noPredec = model.calculateProcess(
    formulaProfile({ formula: 2, predec: 0, hyst: 0.25, firstPredecTd2: 96, finishTemp: 97 }),
  );
  const a = noPredec.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  // Снижение есть: конечная скорость ниже начальной.
  assert.ok(a.flows.hearts_final < a.flows.hearts, 'скорость должна снижаться');
  // Ступеньки «на предекременте» нет — обещать её нельзя.
  assert.deepEqual(a.formula, {
    start: 92,
    end: 99,
    firstPredec: null,
    initialDropPct: 0,
    avgFactor: a.formula.avgFactor,
    assumption: 'linear',
  });

  const warning = issueByCode(noPredec, 'FORMULA_AUTO_MODE');
  assert.ok(warning, `нет FORMULA_AUTO_MODE: ${JSON.stringify(a.issues)}`);
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.field, 'ssvcSettings.formula');
  // Формулировка — про отсутствие упреждения, а не про нерабочий режим.
  assert.ok(!/не активируется/.test(warning.message), warning.message);
  assert.ok(/упрежден/.test(warning.message), warning.message);

  // Без предекремента «Авто 92+» ведёт себя как обычная формула от 92 °C.
  const asOne = model.calculateProcess(
    formulaProfile({ startTemp: 92, finishTemp: 97 }),
  );
  assert.deepEqual(a.flows, asOne.analytics.flows);
  assert.equal(a.timers.hearts, asOne.analytics.timers.hearts);

  // Предекремент 0,07 °C при гистерезисе 0,06 °C не сработает — тоже без упреждения.
  const tooSmall = model.calculateProcess(
    formulaProfile({ formula: 2, predec: 7, hyst: 0.06, finishTemp: 97 }),
  );
  assert.ok(issueByCode(tooSmall, 'FORMULA_AUTO_MODE'), 'малый гистерезис — без упреждения');
  // А при 0,12 °C предекремент работает: появляется полка до первой ступеньки.
  const works = model.calculateProcess(
    formulaProfile({ formula: 2, predec: 7, hyst: 0.12, firstPredecTd2: 93, finishTemp: 97 }),
  );
  assert.ok(!issueCodes(works).includes('FORMULA_AUTO_MODE'));
  assert.ok(works.analytics.flows.hearts_final < works.analytics.flows.hearts);
  assert.ok(works.analytics.formula.firstPredec !== null, 'при работающем предекременте ступенька есть');
});

test('main: firstPredecTd2 клампится к [formula_start, 99]', () => {
  // Значение поля клампится независимо от того, дошло ли тело до ступеньки.
  assert.equal(clampFirstPredecTd2(90, 92), 92);
  assert.equal(clampFirstPredecTd2(105, 92), 99);
  assert.equal(clampFirstPredecTd2(undefined, 92), 93);
  assert.equal(clampFirstPredecTd2(93, 92), 93);

  const at = (firstPredecTd2) =>
    model.calculateProcess(
      formulaProfile({ formula: 2, predec: 13, hyst: 0.25, firstPredecTd2, finishTemp: 97 }),
    ).analytics.formula;

  assert.equal(at(90).firstPredec, 92, 'ниже начала формулы — кламп к 92');
  assert.equal(at(90).initialDropPct, 0);
  assert.equal(at(96).firstPredec, 96);
  assert.equal(at(96).initialDropPct, 57.1);

  // Ступенька выше стопа не достигается: обещать её нельзя.
  assert.equal(at(105).firstPredec, null);
  assert.equal(at(105).initialDropPct, 0);
  assert.equal(at(105).avgFactor, 1);

  // Поле отсутствует — дефолт 93 °C (середина 92…94 °C).
  const without = formulaProfile({ formula: 2, predec: 13, hyst: 0.25, finishTemp: 97 });
  delete without.planning;
  const a = model.calculateProcess(without).analytics;
  assert.equal(a.formula.firstPredec, 93);
  assert.equal(a.formula.initialDropPct, 14.3);
});

test('main: ступенька «Авто 92+» не обещается, если стоп наступил до неё', () => {
  // finish=95 < holdUntil=96: тело останавливается раньше первого предекремента.
  const profile = formulaProfile({
    formula: 2,
    predec: 13,
    hyst: 0.25,
    firstPredecTd2: 96,
    finishTemp: 95,
  });
  const a = model.calculateProcess(profile).analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.formula.start, 92);
  assert.equal(a.formula.firstPredec, null, 'ступенька не достигнута');
  assert.equal(a.formula.initialDropPct, 0);
  assert.equal(a.formula.avgFactor, 1);
  assert.equal(a.flows.hearts_avg, a.flows.hearts);
  assert.equal(a.flows.hearts_final, a.flows.hearts);
  assert.ok(!issueCodes(model.calculateProcess(profile)).includes('FORMULA_AUTO_MODE'));
});

test('main: formula=2 не проверяет formula_start_temp (поле не участвует)', () => {
  for (const bad of [50, 80, 120]) {
    const profile = formulaProfile({
      formula: 2,
      predec: 13,
      hyst: 0.25,
      startTemp: bad,
      finishTemp: 97,
    });
    const result = model.calculateProcess(profile);
    const a = result.analytics;

    assert.equal(a.feasible, true, `start=${bad}: ${JSON.stringify(a.issues)}`);
    assert.ok(
      !issueCodes(result).includes('FORMULA_START_RANGE'),
      `start=${bad}: ложный FORMULA_START_RANGE`,
    );
    assert.equal(a.formula.start, 92, 'в режиме 2 начало всегда 92');
    assert.equal(a.formula.firstPredec, 93);
  }

  // В обычной формуле диапазон по-прежнему проверяется.
  const asOne = model.calculateProcess(
    formulaProfile({ formula: 1, startTemp: 50, finishTemp: 97 }),
  );
  assert.ok(issueCodes(asOne).includes('FORMULA_START_RANGE'));
  assert.equal(asOne.analytics.feasible, false);
});


test('Task 7/F1: formula_start_temp=0 на крепком сырье (18 л / 90 %) — 84 °C, не T куба', () => {
  const make = (startTemp) => {
    const profile = createDefaultProfile();
    profile.volumeL = 18;
    profile.strengthVol = 90;
    profile.hearts.targetFlowMlh = 2500;
    profile.ssvcSettings.formula = 1;
    profile.ssvcSettings.hearts_finish_temp = 93;
    profile.ssvcSettings.formula_start_temp = startTemp;
    return profile;
  };

  const assumed = model.calculateProcess(make(0));
  const explicit = model.calculateProcess(make(84));
  const a = assumed.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  // Устройство клампит 0→84 °C (`SvcSettings.cpp`), поэтому линия формулы
  // начинается на 84 °C, а не на фактической T куба в начале тела (~80,5 °C).
  assert.equal(a.formula.start, 84);
  close(a.flows.hearts_avg, 2466, 1, 'hearts_avg 18 л/90 %');
  close(a.flows.hearts_final, 1189, 1, 'hearts_final 18 л/90 %');
  assert.equal(a.timers.hearts, 21991);
  assert.deepEqual(a.flows, explicit.analytics.flows);
  assert.deepEqual(a.timers, explicit.analytics.timers);
  assert.ok(issueCodes(assumed).includes('FORMULA_START_ASSUMED'));
  assert.ok(!issueCodes(explicit).includes('FORMULA_START_ASSUMED'));
});

test('main: formula_start_temp ≥ 99 — линейная оценка не применяется, полка', () => {
  const result = model.calculateProcess(formulaProfile({ startTemp: 99, finishTemp: 93 }));
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  // FORMULA_TEMP_ORDER удалён: старт на конце кривой — не «декремент вверх»,
  // а полка до 99 °C. Линейная аппроксимация такой режим не описывает.
  assert.ok(!issueCodes(result).includes('FORMULA_TEMP_ORDER'));
  assert.equal(a.formula.start, 99);
  assert.equal(a.formula.avgFactor, 1);
  assert.equal(a.flows.hearts_final, a.flows.hearts);
  assert.equal(a.flows.hearts_avg, a.flows.hearts);
  assert.ok(a.timers.hearts > 0);
});

test('main: formula=0 — analytics.formula отсутствует, скорость постоянна', () => {
  const result = model.calculateProcess(formulaProfile({ formula: 0, finishTemp: 93 }));
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.formula, undefined, 'для выключенной формулы оценки нет');
  assert.equal(a.flows.hearts_final, a.flows.hearts);
  assert.equal(a.flows.hearts_avg, a.flows.hearts);
  close(a.timers.hearts, (a.fractions.heartsMl / a.flows.hearts) * 3600, 1, 'таймер без формулы');
  assert.ok(!issueCodes(result).includes('FORMULA_AUTO_MODE'));
});

test('main: гистерезис влияет только на предекремент, не на линию формулы', () => {
  const at = (hyst) =>
    model.calculateProcess(formulaProfile({ startTemp: 84, finishTemp: 93, hyst })).analytics;
  const tight = at(0.06);
  const wide = at(0.25);

  // Без предекремента гистерезис — не параметр формулы: числа совпадают.
  assert.deepEqual(tight.flows, wide.flows);
  assert.deepEqual(tight.timers, wide.timers);
  assert.deepEqual(tight.formula, wide.formula);
  close(tight.flows.hearts_avg, 1856, 1, 'avg hyst=0.06');

  // Отсутствующее поле не подменяет валидный гистерезис: формула та же.
  const without = formulaProfile({ startTemp: 84, finishTemp: 93 });
  delete without.ssvcSettings.hyst;
  const resultDefault = model.calculateProcess(without);
  assert.deepEqual(resultDefault.analytics.flows, tight.flows);
  assert.deepEqual(resultDefault.analytics.timers, tight.timers);
});

test('Task 7/T4: в %-режиме симуляция идёт по объёму тела, а не до 90 °C', () => {
  const profile = formulaProfile({ startTemp: 84 }); // hearts_finish_temp=0
  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  // Конец тела — равновесная T куба после отбора целевого объёма (≈93,1 °C
  // для дефолта 18 л/40 %, а не магические 90 °C).
  const endTemp = model.calculateBoilingTemp(a.residualFortress);
  assert.ok(Math.abs(endTemp - 90) > 1, `endTemp=${endTemp} looks like magic 90`);
  // Продукт отобран полностью: без стопа по T симуляция упирается в объём.
  assert.equal(a.fractions.heartsMl, 5625, 'весь плановый объём тела');
  close(a.flows.hearts_avg, 1848, 1, 'hearts_avg %-режим');
  close(a.flows.hearts_final, 989, 1, 'hearts_final %-режим');
  close(a.timers.hearts, (a.fractions.heartsMl / a.flows.hearts_avg) * 3600, 6, 'таймер %-режим');
  assert.equal(a.formula.start, 84);
  assert.equal(a.formula.firstPredec, null);
  assert.ok(a.timers.hearts > 0);
});

test('Task 7/T5: targetFlowMlh=0 — целевое ФЧ 3.5, а не весь пар', () => {
  const profile = createDefaultProfile();
  profile.hearts.targetFlowMlh = 0;
  // D1/T2: «весь пар» для верха 96 % — это ~12.2 л/ч (было ~8.9 л/ч при 79 %).
  const allVaporMlh = Math.round(
    model.getVaporPhysics(PRODUCT_STRENGTH * 100, profile.powerKw * 1000).volVaporPerHour * 1000,
  );

  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(profile.hearts.targetRefluxRatio, 3.5, 'default targetRefluxRatio');
  assert.equal(result.hearts.targetRefluxRatio, 3.5);
  close(a.refluxRatio.hearts, 3.5, 0.01, 'ФЧ тела в режиме Авто');
  assert.ok(a.flows.hearts > 0, 'нулевая скорость тела');
  assert.ok(a.timers.hearts > 0, 'нулевой таймер тела');
  assert.notEqual(a.flows.hearts, allVaporMlh, 'вернулась авто-скорость «весь пар»');
  assert.ok(a.flows.hearts < allVaporMlh);

  // R настраивается: больше ФЧ — меньше отбор и длиннее этап.
  const slower = createDefaultProfile();
  slower.hearts.targetFlowMlh = 0;
  slower.hearts.targetRefluxRatio = 5;
  const slowerResult = model.calculateProcess(slower).analytics;
  close(slowerResult.refluxRatio.hearts, 5, 0.01, 'ФЧ=5');
  assert.ok(slowerResult.flows.hearts < a.flows.hearts);
  assert.ok(slowerResult.timers.hearts > a.timers.hearts);

  // Явная скорость важнее targetRefluxRatio.
  // D1/T2: по пару верха 96 % объём пара ≈12.2 л/ч; отбор 2.5 л/ч → R≈3.88
  // (по прежней модели «пар 79 %» было 2.57). Допуск ±10 % от ориентира 3.8.
  const manual = createDefaultProfile();
  manual.hearts.targetFlowMlh = 2500;
  manual.hearts.targetRefluxRatio = 10;
  const manualResult = model.calculateProcess(manual).analytics;
  assert.equal(manualResult.flows.hearts, 2500);
  close(manualResult.refluxRatio.hearts, 3.8, 0.38, 'КПН тела по явной скорости');

  // F4: R=0 в «Авто» — снова «весь пар» (исходный дефект T5), поэтому это
  // ошибка, как и отрицательное/нечисловое ФЧ.
  for (const invalidR of [0, -1, Number.NaN]) {
    const invalid = createDefaultProfile();
    invalid.hearts.targetFlowMlh = 0;
    invalid.hearts.targetRefluxRatio = invalidR;
    const invalidResult = assertInvalid(
      invalid,
      'HEARTS_TARGET_R_RANGE',
      'hearts.targetRefluxRatio',
    );
    if (invalidR === 0) {
      assert.notEqual(
        invalidResult.analytics.flows.hearts,
        allVaporMlh,
        'R=0 не должен возвращать отбор «весь пар»',
      );
    }
  }

  // При явной скорости targetRefluxRatio не используется — ошибки нет.
  const explicit = createDefaultProfile();
  explicit.hearts.targetFlowMlh = 2500;
  explicit.hearts.targetRefluxRatio = 0;
  const explicitResult = model.calculateProcess(explicit);
  assert.equal(explicitResult.analytics.feasible, true, JSON.stringify(explicitResult.analytics.issues));
  assert.ok(!issueCodes(explicitResult).includes('HEARTS_TARGET_R_RANGE'));
});

test('Task 7/T7: heads_final=30 — снижение вниз; 120 — error', () => {
  const profile = createDefaultProfile();
  profile.heads.targetFlowMlh = 2000;
  profile.ssvcSettings.extended_heads = 1;
  profile.ssvcSettings.heads_final = 30;

  const result = model.calculateProcess(profile);
  const a = result.analytics;
  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.flows.heads, 2000);
  // 30 с / 120 с × 7000 мл/ч = 1750 мл/ч; меньше стартовых 2000 и < headsOpen.
  assert.equal(a.flows.heads_final, 1750);
  assert.ok(a.flows.heads_final < a.flows.heads);
  assert.ok(profile.ssvcSettings.heads_final < result.ssvcSettings.heads[0]);
  assert.ok(
    !issueCodes(result).includes('HEADS_FINAL_RANGE'),
    'ложное предупреждение о снижении',
  );

  // 120 с > OPEN_MAX (99.9) — error, пара не клампится.
  const bad = createDefaultProfile();
  bad.heads.targetFlowMlh = 2000;
  bad.ssvcSettings.extended_heads = 1;
  bad.ssvcSettings.heads_final = 120;
  const badResult = assertInvalid(bad, 'HEADS_FINAL_RANGE', 'ssvcSettings.heads_final');
  const error = badResult.analytics.issues.find(
    (issue) => issue.code === 'HEADS_FINAL_RANGE' && issue.severity === 'error',
  );
  assert.ok(error, 'нет error HEADS_FINAL_RANGE для 120');
  assert.ok(error.message.includes('99.9'), error.message);
});

test('Task 7/T7: heads_final не «снижает» вверх — warning, скорость не растёт', () => {
  const profile = createDefaultProfile(); // авто-головы: открытие ~1.9 с
  profile.ssvcSettings.extended_heads = 1;
  profile.ssvcSettings.heads_final = 30;

  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  const warning = issueByCode(result, 'HEADS_FINAL_RANGE');
  assert.ok(warning, `нет предупреждения о росте: ${JSON.stringify(a.issues)}`);
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.field, 'ssvcSettings.heads_final');
  assert.ok(warning.message.includes('не меньше'), warning.message);
  // Финальная скорость не выше стартовой: «снижение вверх» не применяется.
  assert.equal(a.flows.heads_final, a.flows.heads);
  assert.ok(a.flows.heads_final <= a.flows.heads);
});

test('Task 7/T7: extended_heads=0 — release/heads_final не считаются + warning', () => {
  const off = createDefaultProfile();
  off.volumeL = 10;
  off.heads.targetFlowMlh = 2000;
  off.ssvcSettings.extended_heads = 0;
  off.ssvcSettings.release_timer = 3600;
  off.ssvcSettings.release_speed = 60;
  off.ssvcSettings.heads_final = 30;
  const offResult = model.calculateProcess(off);
  const offA = offResult.analytics;

  assert.equal(offA.feasible, true, JSON.stringify(offA.issues));
  assert.equal(offA.flows.heads_release, 0, 'release посчитан при выключенной опции');
  assert.equal(offA.fractions.releaseMl, 0);
  assert.equal(
    offA.flows.heads_final,
    offA.flows.heads,
    'heads_final применён при выключенной опции',
  );
  const warning = issueByCode(offResult, 'EXTENDED_HEADS_DISABLED');
  assert.ok(warning, `нет EXTENDED_HEADS_DISABLED: ${JSON.stringify(offA.issues)}`);
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.field, 'ssvcSettings.extended_heads');

  // extended_heads=1: тот же профиль считает сброс и снижение.
  const on = createDefaultProfile();
  on.volumeL = 10;
  on.heads.targetFlowMlh = 2000;
  on.ssvcSettings.extended_heads = 1;
  on.ssvcSettings.release_timer = 3600;
  on.ssvcSettings.release_speed = 60;
  on.ssvcSettings.heads_final = 30;
  const onResult = model.calculateProcess(on);
  const onA = onResult.analytics;

  assert.equal(onA.feasible, true, JSON.stringify(onA.issues));
  assert.equal(onA.flows.heads_release, 3500);
  close(onA.fractions.releaseMl, 3500, 0.5);
  assert.equal(onA.flows.heads_final, 1750);
  assert.ok(onA.flows.heads_final < onA.flows.heads);
  assert.ok(!issueCodes(onResult).includes('EXTENDED_HEADS_DISABLED'));
  assert.ok(onA.timers.heads > offA.timers.heads, 'release не добавлен в таймер голов');
});

// ============================================================================
// Task 8 / T2 + A2 + D1: одна модель пара (верх 96 %), один КПН
// ============================================================================

test('Task 8/D1: getVaporPhysics — состав пара задаётся крепостью продукта, а не равновесием над кубом', () => {
  const product = model.getVaporPhysics(PRODUCT_STRENGTH * 100, 2500);

  // Пар верха имеет крепость ПРОДУКТА 96 %: массовая доля ≈ 0.95, T ≈ 78.2 °C.
  close(product.strengthVol, 0.96, 1e-9, 'крепость пара верха');
  close(product.vaporTempC, 78.25, 0.2, 'температура пара 96 %');
  close(product.strengthMass, 0.94986, 1e-4, 'массовая доля этанола в паре 96 %');
  close(product.lMix, 925.7, 1, 'теплота испарения смеси 96 %');
  close(product.volVaporPerHour, 12.21, 0.05, 'объём конденсата 96 %');

  // Равновесие над 40 %-кубом дало бы ~79 % пара и другой объём — именно это
  // допущение удалено (T2). Кривая остаётся публичной, но для стадий не нужна.
  const equilibrium79 = model.calculateVaporStrength(40);
  assert.ok(equilibrium79 > 78 && equilibrium79 < 80, `равновесие 40 %: ${equilibrium79}`);
  assert.ok(equilibrium79 < product.strengthVol * 100, 'пар 96 % не должен быть равновесием');

  // Хвосты — единственная стадия с другим составом (D4): 45 %.
  const tails = model.getVaporPhysics(45, 2500);
  close(tails.strengthVol, 0.45, 1e-9, 'крепость пара хвостов');
  assert.ok(tails.lMix > product.lMix, 'пар 45 % несёт больше воды на кг');
  assert.ok(tails.volVaporPerHour < product.volVaporPerHour, 'объём пара хвостов меньше');

  // Границы: вне 0…азеотроп состав клампится, результат конечен (не Infinity).
  for (const bad of [-10, 0, 120, Number.NaN]) {
    const physics = model.getVaporPhysics(bad, 2500);
    assert.ok(Number.isFinite(physics.volVaporPerHour), `getVaporPhysics(${bad}) не конечен`);
    assert.ok(physics.strengthMass >= 0 && physics.strengthMass <= 1, `доля для ${bad}`);
  }
});

test('Task 8/A2: analytics.kpn = analytics.refluxRatio; phlegmatic и calculatePhlegmatic удалены', () => {
  const a = model.calculateProcess(P1_PROFILE()).analytics;

  assert.deepEqual(a.kpn, a.refluxRatio, 'kpn и refluxRatio должны быть одним числом');
  for (const stage of TASK4_STAGES) {
    assert.equal(a.kpn[stage], a.refluxRatio[stage], `${stage}: kpn ≠ refluxRatio`);
  }
  assert.equal('phlegmatic' in a, false, 'analytics.phlegmatic ещё существует');
  assert.equal(
    typeof model.calculatePhlegmatic,
    'undefined',
    'вторая формула КПН (calculatePhlegmatic) ещё существует',
  );

  // Непосчитанный план (power=0) отдаёт ту же форму: kpn нулевой, без phlegmatic.
  const unplanned = createDefaultProfile();
  unplanned.powerKw = 0;
  const u = model.calculateProcess(unplanned).analytics;
  assert.deepEqual(u.kpn, { heads: 0, late_heads: 0, hearts: 0, tails: 0 });
  assert.equal('phlegmatic' in u, false, 'phlegmatic в непосчитанном плане');
});

test('Task 8/D1: P1 (18 л/40 %, 2.5 кВт) — oneCycle ≈2270 с, авто-головы ≈170 мл/ч, R тела ≈3.8', () => {
  const profile = createDefaultProfile(); // P1
  const a = model.calculateProcess(profile).analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  // Допуск ±10 % от ориентиров D1 (см. отчёт: расхождение — температура
  // пара/теплота испарения и 225 мл продукта голов после Task 6).
  close(a.oneCycleTime, 2270, 227, 'oneCycle (D1: 96 % верх)');
  close(a.flows.heads, 170, 17, 'авто-скорость голов');
  close(a.refluxRatio.hearts, 3.8, 0.38, 'КПН тела (D1)');

  // Прежние значения (пар 79 %) не вернулись.
  assert.notEqual(a.oneCycleTime, 3660, 'вернулся oneCycle по пару 79 %');
  assert.notEqual(a.flows.heads, 106, 'вернулась авто-скорость голов по пару 79 %');
  assert.ok(a.oneCycleTime < 3660, `oneCycle=${a.oneCycleTime} не уменьшился`);
});

test('Task 15/D6: analytics.fullEvaporationTime — аддитивный alias oneCycleTime', () => {
  const planned = model.calculateProcess(P1_PROFILE()).analytics;
  assert.equal(planned.fullEvaporationTime, planned.oneCycleTime, 'alias расходится с oneCycleTime');
  assert.ok(planned.fullEvaporationTime > 0);

  // Непосчитанный план сохраняет ту же форму: alias есть и равен нулю.
  const unplanned = createDefaultProfile();
  unplanned.powerKw = 0;
  const u = model.calculateProcess(unplanned).analytics;
  assert.equal(u.fullEvaporationTime, 0);
  assert.equal(u.fullEvaporationTime, u.oneCycleTime);
});

test('Task 8/D1: стадии считаются одним паром верха, хвосты — своим (D4)', () => {
  const profile = createDefaultProfile();
  profile.tails.enabled = true; // 5 %; tails.strengthPct = 45
  const a = model.calculateProcess(profile).analytics;
  const top = model.getVaporPhysics(PRODUCT_STRENGTH * 100, profile.powerKw * 1000);
  const tails = model.getVaporPhysics(profile.tails.strengthPct, profile.powerKw * 1000);

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  // Подголовники и тело (явные скорости) — ровно из пара 96 %.
  close(a.kpn.late_heads, Math.round((top.volVaporPerHour / (a.flows.late_heads / 1000) - 1) * 100) / 100, 1e-6, 'КПН подголовников');
  close(a.kpn.hearts, Math.round((top.volVaporPerHour / (a.flows.hearts / 1000) - 1) * 100) / 100, 1e-6, 'КПН тела');
  // Головы: скорость в аналитике округлена, поэтому сравнение с допуском.
  close(a.kpn.heads, top.volVaporPerHour / (a.flows.heads / 1000) - 1, 0.15, 'КПН голов');
  // Хвосты — пар 45 %, а не 96 %: иначе КПН был бы как у тела (~3.9).
  close(a.kpn.tails, Math.round((tails.volVaporPerHour / (a.flows.tails / 1000) - 1) * 100) / 100, 1e-6, 'КПН хвостов');
  assert.notEqual(a.kpn.tails, a.kpn.hearts, 'хвосты посчитаны паром верха 96 %');
});

test('Task 8/T8-2: КПН = V_конд/Q − 1 — объём конденсата, не объём газа', () => {
  const profile = createDefaultProfile(); // тело: явные 2500 мл/ч
  const a = model.calculateProcess(profile).analytics;
  const vapor = model.getVaporPhysics(PRODUCT_STRENGTH * 100, profile.powerKw * 1000);

  // V_конд собирается из массового расхода и состава при тех же плотностях,
  // что в getVaporPhysics: этанол 20 °C (RHO_ETHANOL), вода при кипении
  // (RHO_WATER_HOT). Это жидкостный эквивалент, а не физический объём газа.
  const massVaporKgH = (profile.powerKw * 1000 * 3600) / (vapor.lMix * 1000);
  const condensateLh =
    (massVaporKgH * vapor.strengthMass) / model.RHO_ETHANOL +
    (massVaporKgH * (1 - vapor.strengthMass)) / RHO_WATER_HOT;
  close(condensateLh, vapor.volVaporPerHour, 1e-9, 'V_конд из массы и плотностей');

  const expectedR = Math.round((condensateLh / (a.flows.hearts / 1000) - 1) * 100) / 100;
  assert.equal(a.kpn.hearts, expectedR, 'КПН = V_конд/Q − 1');
  // R > 1 при парe 96 % объясняет, почему «объём газа» в подписи был неверен:
  // единицы КПН — литры конденсата на литры отбора в час.
  assert.ok(a.kpn.hearts > 1 && a.kpn.hearts < 10, `КПН тела ${a.kpn.hearts}`);
});

test('Task 8/T8-5: tails.strengthPct=100 клампится к азеотропу — объём и КПН по одной крепости', () => {
  const profile = createDefaultProfile();
  profile.tails.enabled = true;
  profile.tails.percent = 5;
  profile.tails.strengthPct = 100;
  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  const azeotropePct = model.findStrengthByTemp(78.15); // 97.17 % — предел смеси
  close(azeotropePct, 97.17, 1e-9, 'крепость азеотропа');
  // 5 % от 7200 = 360 мл АС; при азеотропе 97.17 % это 370.5 → 370 мл.
  // До T8-5 объём считался при 100 % (360 мл), а КПН — при 97.17 %.
  assert.equal(a.fractions.tailsMl, 370, 'объём хвостов при 100 %');
  close(a.fractions.tailsMl, 360 / (azeotropePct / 100), 1, 'объём при крепости азеотропа');
  assert.notEqual(a.fractions.tailsMl, 360, 'объём посчитан при 100 %, а пар — при 97.17 %');

  // КПН хвостов — по тому же азеотропному пару (одна крепость на стадию).
  const tailsVapor = model.getVaporPhysics(azeotropePct, profile.powerKw * 1000);
  const expectedR = Math.round((tailsVapor.volVaporPerHour / (a.flows.tails / 1000) - 1) * 100) / 100;
  assert.equal(a.kpn.tails, expectedR, 'КПН хвостов при 100 %');
  assert.notEqual(a.kpn.tails, a.kpn.hearts, 'хвосты посчитаны паром верха 96 %');
});

test('Task 8/T2: golden P1/P2/P3 после D1 — фракции, таймеры, скорости, КПН (предварительно)', () => {
  // Числа пересняты после D1 (пар верха 96 %). Подпись технолога — отдельный
  // открытый шаг Task 8/16; до неё это ПРЕДВАРИТЕЛЬНЫЕ golden-значения, а не
  // подтверждённый эталон. Task 9/D3 изменил только таймер голов: `timers.heads`
  // остался отображаемым (отбор + стабилизация), а `heads_timer` устройства
  // стал чистым отбором (P1: 5700 − 1200 = 4500; P2: 5400 − 900 = 4500;
  // P3: 2700 − 600 = 2100).
  const golden = {
    P1: {
      oneCycle: 2215,
      stabilizationSec: 1200,
      fractions: { releaseMl: 0, headsMl: 225, lateHeadsMl: 525, heartsMl: 5625, tailsMl: 0 },
      timers: { heads: 5700, late_heads: 2400, hearts: 8100, tails: 0, total_process: 16200 },
      deviceTimers: { heads: 4500, late_heads: 2400 },
      flows: { heads: 183, late_heads: 763, hearts: 2500, tails: 0 },
      kpn: { heads: 65.78, late_heads: 15, hearts: 3.88, tails: 0 },
      residueMl: 11625,
      residualFortress: 9.3,
    },
    P2: {
      oneCycle: 2308,
      stabilizationSec: 900,
      fractions: { releaseMl: 0, headsMl: 125, lateHeadsMl: 313, heartsMl: 5000, tailsMl: 667 },
      timers: { heads: 5400, late_heads: 1800, hearts: 7200, tails: 960, total_process: 15360 },
      deviceTimers: { heads: 4500, late_heads: 1800 },
      flows: { heads: 98, late_heads: 610, hearts: 2500, tails: 2500 },
      kpn: { heads: 99.17, late_heads: 15, hearts: 2.91, tails: 0.88 },
      residueMl: 13896,
      residualFortress: 3.5,
    },
    P3: {
      oneCycle: 1026,
      stabilizationSec: 600,
      fractions: { releaseMl: 0, headsMl: 104, lateHeadsMl: 0, heartsMl: 1771, tailsMl: 444 },
      timers: { heads: 2700, late_heads: 0, hearts: 2550, tails: 640, total_process: 5890 },
      deviceTimers: { heads: 2100, late_heads: 0 },
      flows: { heads: 183, late_heads: 0, hearts: 2500, tails: 2500 },
      kpn: { heads: 39.07, late_heads: 0, hearts: 1.93, tails: 0.41 },
      residueMl: 7681,
      residualFortress: 0,
    },
  };

  for (const [label, makeProfile] of [
    ['P1', P1_PROFILE],
    ['P2', P2_PROFILE],
    ['P3', P3_PROFILE],
  ]) {
    const result = model.calculateProcess(makeProfile());
    const a = result.analytics;
    const expected = golden[label];

    assert.equal(a.feasible, true, `${label}: ${JSON.stringify(a.issues)}`);
    assert.equal(a.oneCycleTime, expected.oneCycle, `${label}: oneCycleTime`);
    assert.equal(a.stabilizationSec, expected.stabilizationSec, `${label}: stabilizationSec`);
    assert.deepEqual(a.fractions, expected.fractions, `${label}: фракции`);
    assert.deepEqual(a.timers, expected.timers, `${label}: таймеры`);
    for (const stage of TASK4_STAGES) {
      assert.equal(a.flows[stage], expected.flows[stage], `${label}: flows.${stage}`);
      assert.equal(a.kpn[stage], expected.kpn[stage], `${label}: kpn.${stage}`);
      assert.equal(a.refluxRatio[stage], expected.kpn[stage], `${label}: refluxRatio.${stage}`);
    }
    assert.equal(a.residueMl, expected.residueMl, `${label}: residueMl`);
    assert.equal(a.residualFortress, expected.residualFortress, `${label}: residualFortress`);
    // Task 9/D3: таймер устройства — чистый отбор, отображаемый — с
    // стабилизацией. Разница — ровно stabilizationSec, учтённая один раз.
    assert.equal(
      result.ssvcSettings.heads_timer,
      expected.deviceTimers.heads,
      `${label}: heads_timer`,
    );
    assert.equal(
      result.ssvcSettings.heads_timer,
      expected.timers.heads - expected.stabilizationSec,
      `${label}: heads_timer = отображаемые головы − стабилизация`,
    );
    assert.equal(result.ssvcSettings.heads_timer % 300, 0, `${label}: heads_timer кратен 300`);
    assert.equal(
      result.ssvcSettings.start_delay,
      expected.stabilizationSec,
      `${label}: start_delay = stabilizationSec, всегда ≤18000`,
    );
    assert.equal(
      result.ssvcSettings.late_heads_timer,
      expected.deviceTimers.late_heads,
      `${label}: late_heads_timer`,
    );
  }
});

// ============================================================================
// Task 9 / A4 + D3: стабилизация — отдельный этап; heads_timer — чистый отбор
// ============================================================================

test('Task 9/D3: heads_timer — чистый отбор, timers.heads — с стабилизацией, start_delay', () => {
  const profile = createDefaultProfile(); // 18 л, 40 %, стабилизация 20 мин
  const result = model.calculateProcess(profile);
  const a = result.analytics;

  assert.equal(a.feasible, true, JSON.stringify(a.issues));
  assert.equal(a.stabilizationSec, 1200);
  assert.equal(result.ssvcSettings.heads_timer, 4500, 'таймер устройства без стабилизации');
  assert.equal(result.ssvcSettings.heads_timer % 300, 0, 'heads_timer кратен 300');
  assert.equal(a.timers.heads, 5700, 'отображаемый таймер голов = 4500 + 1200');
  assert.equal(
    a.timers.heads,
    result.ssvcSettings.heads_timer + a.stabilizationSec,
    'стабилизация входит в отображение ровно один раз',
  );
  assert.equal(result.ssvcSettings.start_delay, 1200, 'start_delay = stabilizationSec');
  // D3-A: start_delay — вычисляемое поле, а не независимый вход (вариант C
  // отклонён): ручное значение перекрывается стабилизацией.
  const customDelay = createDefaultProfile();
  customDelay.ssvcSettings.start_delay = 500;
  const customResult = model.calculateProcess(customDelay);
  assert.equal(
    customResult.ssvcSettings.start_delay,
    1200,
    'start_delay должен выводиться из стабилизации, а не сохраняться вручную',
  );
  assert.equal(
    a.timers.total_process,
    a.timers.heads + a.timers.late_heads + a.timers.hearts + a.timers.tails,
    'total_process = сумма отображаемых этапов',
  );
  // Старое поведение (heads_timer включал стабилизацию) не вернулось.
  assert.notEqual(result.ssvcSettings.heads_timer, a.timers.heads);
  assert.notEqual(result.ssvcSettings.heads_timer, 5700);
});

test('Task 9/D3: стабилизация не зависит от heads.enabled (входит в total один раз)', () => {
  const enabled = createDefaultProfile();
  enabled.volumeL = 18;
  enabled.strengthVol = 40;
  const on = model.calculateProcess(enabled);

  const offProfile = createDefaultProfile();
  offProfile.volumeL = 18;
  offProfile.strengthVol = 40;
  offProfile.heads.enabled = false;
  const off = model.calculateProcess(offProfile);

  // Стабилизация есть в обоих планах, таймер устройства голов — только при
  // включённой стадии.
  assert.equal(on.analytics.stabilizationSec, off.analytics.stabilizationSec);
  assert.equal(on.ssvcSettings.start_delay, off.ssvcSettings.start_delay);
  assert.equal(off.ssvcSettings.heads_timer, 0);
  assert.equal(off.analytics.timers.heads, off.analytics.stabilizationSec);
  assert.equal(
    off.analytics.timers.total_process,
    off.analytics.stabilizationSec +
      off.analytics.timers.late_heads +
      off.analytics.timers.hearts +
      off.analytics.timers.tails,
  );
  // Пропуск голов уменьшает total ровно на отбор голов (стабилизация остаётся).
  assert.equal(
    off.analytics.timers.total_process,
    on.analytics.timers.total_process - on.ssvcSettings.heads_timer,
  );
});

test('Task 9/D3: некруглая стабилизация — heads_timer всё равно кратен 300', () => {
  const profile = createDefaultProfile();
  profile.stabilizationMin = 7; // 420 с — не кратно 300
  // Подголовники с «некруглым» таймером: 525 мл / 200 мл/ч × 3600 = 9450 с.
  profile.late_heads.targetFlowMlh = 200;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.equal(result.analytics.stabilizationSec, 420);
  assert.equal(result.ssvcSettings.heads_timer, 4500);
  assert.equal(result.ssvcSettings.heads_timer % 300, 0);
  assert.equal(result.ssvcSettings.start_delay, 420);
  assert.equal(result.analytics.timers.heads, 4920, 'отображение = 4500 + 420');
  // Task 4 + Task 9: late_heads_timer — тоже целое, кратное 300, ≤ суток.
  assert.ok(Number.isInteger(result.ssvcSettings.late_heads_timer));
  assert.equal(result.ssvcSettings.late_heads_timer % 300, 0);
  assert.ok(result.ssvcSettings.late_heads_timer <= 86400);
  assert.equal(result.analytics.timers.late_heads, result.ssvcSettings.late_heads_timer);
});

test('Task 9/D3: stabilizationMin=300 (максимум) — start_delay=18000, ровно лимит устройства', () => {
  const profile = createDefaultProfile();
  profile.stabilizationMin = 300;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.equal(result.analytics.stabilizationSec, 18000);
  // Контракт 0…300 мин гарантирует start_delay ≤ 18000: кламп не нужен.
  assert.equal(result.ssvcSettings.start_delay, 18000);
  assert.equal(result.analytics.timers.heads, 4500 + 18000);
  assert.deepEqual(result.analytics.issues, []);
});

test('Task 9/D3: stabilizationMin=600 — STABILIZATION_RANGE, feasible=false, start_delay не выставляется', () => {
  // 600 мин вне контракта модели (0…300): это error входа, а не «кламп» —
  // вычисленный start_delay отбрасывается вместе с остальными настройками,
  // поэтому в результате остаётся входное значение (0 по умолчанию).
  const profile = createDefaultProfile();
  profile.stabilizationMin = 600;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  assert.equal(result.analytics.stabilizationSec, 36000, 'фактическая стабилизация в аналитике');
  const range = result.analytics.issues.find((issue) => issue.code === 'STABILIZATION_RANGE');
  assert.ok(range, JSON.stringify(result.analytics.issues));
  assert.equal(range.severity, 'error');
  assert.equal(range.field, 'stabilizationMin');
  // План невыполним — настройки не отдаются: start_delay не выставлен в 18000.
  assert.equal(result.ssvcSettings.start_delay, 0);
  assert.notEqual(result.ssvcSettings.start_delay, 18000);
  // Ровно одна проблема — ошибка диапазона; никакого «кламп-warning» нет.
  assert.deepEqual(
    result.analytics.issues.map((issue) => issue.code),
    ['STABILIZATION_RANGE'],
  );
  assert.ok(!/Infinity|NaN/.test(JSON.stringify(result)));
});

test('Task 9/D3: stabilizationSec — точные секунды, приоритет над stabilizationMin', () => {
  const profile = createDefaultProfile();
  profile.stabilizationMin = 20;
  profile.stabilizationSec = 1230; // 20:30
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, true, JSON.stringify(result.analytics.issues));
  assert.equal(result.analytics.stabilizationSec, 1230);
  assert.equal(result.ssvcSettings.start_delay, 1230);
  assert.equal(result.stabilizationSec, 1230);
  assert.equal(result.stabilizationMin, 20.5);
});

test('Task 9/D3: старый профиль без stabilizationSec — fallback из stabilizationMin', () => {
  const profile = createDefaultProfile();
  delete profile.stabilizationSec;
  profile.stabilizationMin = 7;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.stabilizationSec, 420);
  assert.equal(result.ssvcSettings.start_delay, 420);
  assert.equal(result.stabilizationSec, 420);
});

test('Task 9/D3: stabilizationSec вне 0…18000 — STABILIZATION_RANGE', () => {
  const profile = createDefaultProfile();
  profile.stabilizationMin = 20;
  profile.stabilizationSec = 18001;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const range = result.analytics.issues.find((issue) => issue.code === 'STABILIZATION_RANGE');
  assert.ok(range, JSON.stringify(result.analytics.issues));
  assert.equal(range.field, 'stabilizationSec');
});

test('Task 9/D3: дробный stabilizationSec — STABILIZATION_RANGE', () => {
  const profile = createDefaultProfile();
  profile.stabilizationSec = 1230.5;
  const result = model.calculateProcess(profile);

  assert.equal(result.analytics.feasible, false);
  const range = result.analytics.issues.find(
    (issue) => issue.code === 'STABILIZATION_RANGE' && issue.field === 'stabilizationSec',
  );
  assert.ok(range, JSON.stringify(result.analytics.issues));
});
