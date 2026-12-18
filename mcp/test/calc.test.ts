/**
 * Тесты `oc_calculate_plan`: чистый расчёт через общий пакет.
 *
 * Проверяем не математику (она в packages/rectification/test), а адаптер:
 * плоские аргументы → профиль → план; отсутствие сетевых вызовов; предупреждения.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { runTool } from '../src/mcp/registry.js';
import { calcTools } from '../src/tools/calc.tools.js';
import { makeTestContext, signInRoute, type FakeRoute } from './fakeHttp.js';

function payloadOf(result: CallToolResult): Record<string, any> {
  assert.ok(result.structuredContent !== undefined, 'ожидался structuredContent');
  return result.structuredContent as Record<string, any>;
}

test('oc_calculate_plan: 20 л × 40 % → 8000 мл АС, без обращений к устройству', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 20,
    strength_pct: 40,
    heads_percent: 3,
    hearts_percent: 75,
    late_heads_enabled: false,
    tails_enabled: false,
  });

  assert.equal(result.isError, undefined);
  const payload = payloadOf(result);
  assert.equal(payload.plan.total_as_ml, 8000);
  // Task 6/D9: heads_percent — % от АС. 3 % от 8000 = 240 мл АС, а
  // `fractions.heads_ml` — объём продукта при 96 %: 240 / 0.96 = 250 мл.
  assert.equal(payload.plan.fractions.heads_ml, 250);
  // Task 6/F3: выключенные хвосты не участвуют в аналитике скорости/ФЧ/КПН.
  assert.equal(payload.plan.flows_mlh.tails, 0);
  assert.equal(payload.plan.reflux_ratio.tails, 0);
  assert.equal(payload.plan.kpn.tails, 0);
  assert.equal(payload.feasible, true, 'issues модели отдаются как есть');
  assert.deepEqual(payload.issues, []);
  assert.equal(testCtx.calls.length, 0, 'расчёт не должен ходить в устройство');
});

test('oc_calculate_plan: хвосты 5 % при 45 % — 800 мл продукта и таймер по скорости', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    late_heads_enabled: false,
    tails_enabled: true,
    tails_percent: 5,
    tails_target_flow_mlh: 1500,
  });

  assert.equal(result.isError, undefined);
  const payload = payloadOf(result);
  assert.equal(payload.feasible, true, JSON.stringify(payload.issues));
  // Task 6/D4: 5 % от 7200 = 360 мл АС; при крепости хвостов 45 %
  // (tails.strengthPct по умолчанию) это 800 мл, а не 360 мл 96 %-продукта.
  assert.equal(payload.plan.fractions.tails_ml, 800);
  assert.equal(payload.plan.timers_sec.tails, 1920, '800 мл / 1500 мл/ч × 3600 = 32 мин');
  // Включённая стадия участвует в скорости/ФЧ/КПН.
  assert.equal(payload.plan.flows_mlh.tails, 1500);
  assert.ok(payload.plan.reflux_ratio.tails > 0);
  assert.ok(payload.plan.kpn.tails > 0);
  assert.ok(
    payload.assumptions.notes.some((line: string) => line.includes('tails.strengthPct')),
    'допущение о крепости хвостов должно ехать вместе с планом',
  );
});

test('oc_calculate_plan: formula=2 (авто 92+) — warning модели, без дубля в adapter', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 10,
    strength_pct: 40,
    formula: 2,
    decrement: 5,
  });

  assert.equal(result.isError, undefined, 'formula=2 должен приниматься (прошивка API ≥1.9)');
  const payload = payloadOf(result);

  // F6: предупреждение только одно — в issues модели; adapter его не дублирует.
  assert.ok(
    payload.issues.some(
      (issue: { code: string }) => issue.code === 'FORMULA_AUTO_MODE',
    ),
    JSON.stringify(payload.issues),
  );
  assert.ok(
    !payload.warnings.some((line: string) => line.includes('авто 92+')),
    'adapter больше не дублирует предупреждение модели',
  );

  // Значение вне диапазона по-прежнему отвергается схемой инструмента.
  // runTool вызывает обработчик напрямую, без валидации MCP-слоя, поэтому
  // границы проверяются zod-схемой так же, как это делает протокол.
  const schema = z.object(calcTools()[0].inputSchema);
  assert.equal(schema.safeParse({ volume_l: 10, strength_pct: 40, formula: 2 }).success, true);
  assert.equal(schema.safeParse({ volume_l: 10, strength_pct: 40, formula: 3 }).success, false);
});

test('oc_calculate_plan: hearts_target_flow_mlh=0 — Авто по ФЧ, а не весь пар', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const auto = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    hearts_target_flow_mlh: 0,
  });
  const autoPayload = payloadOf(auto);
  assert.equal(autoPayload.feasible, true, JSON.stringify(autoPayload.issues));
  // Task 7/T5: «Авто» — целевое ФЧ 3.5 (vapor / (R+1)), а не весь пар
  // (для верха 96 % это ≈12.2 л/ч, а не прежние 8.9 л/ч при паре 79 %).
  assert.ok(
    autoPayload.plan.reflux_ratio.hearts >= 3.4 &&
      autoPayload.plan.reflux_ratio.hearts <= 3.6,
    `reflux_ratio.hearts=${autoPayload.plan.reflux_ratio.hearts}`,
  );
  assert.ok(autoPayload.plan.flows_mlh.hearts > 0);
  assert.ok(autoPayload.plan.timers_sec.hearts > 0);
  assert.notEqual(autoPayload.plan.flows_mlh.hearts, 6500);

  // MCP-схема принимает настраиваемое целевое ФЧ (`hearts_target_r`).
  const schema = z.object(calcTools()[0].inputSchema);
  assert.equal(
    schema.safeParse({ volume_l: 18, strength_pct: 40, hearts_target_r: 5 }).success,
    true,
  );
  // F4: R=0 — прямоток «весь пар», схема не должна его принимать.
  assert.equal(
    schema.safeParse({ volume_l: 18, strength_pct: 40, hearts_target_r: 0 }).success,
    false,
  );
  const custom = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    hearts_target_flow_mlh: 0,
    hearts_target_r: 5,
  });
  const customPayload = payloadOf(custom);
  assert.ok(
    customPayload.plan.reflux_ratio.hearts >= 4.9 &&
      customPayload.plan.reflux_ratio.hearts <= 5.1,
    `reflux_ratio.hearts=${customPayload.plan.reflux_ratio.hearts}`,
  );
  assert.ok(
    customPayload.plan.flows_mlh.hearts < autoPayload.plan.flows_mlh.hearts,
    'больше ФЧ — меньше отбор',
  );
});

test('oc_calculate_plan: extended_heads=0 — release/heads_final не считаются + warning', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  // F5: плоские поля MCP, без обёртки ssvc_settings.
  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 10,
    strength_pct: 40,
    heads_target_flow_mlh: 2000,
    extended_heads: 0,
    release_timer: 3600,
    release_speed: 60,
    heads_final: 30,
  });
  const payload = payloadOf(result);

  assert.equal(payload.feasible, true, JSON.stringify(payload.issues));
  assert.equal(payload.plan.flows_mlh.heads_release, 0);
  assert.equal(payload.plan.fractions.release_ml, 0);
  assert.equal(payload.plan.flows_mlh.heads_final, payload.plan.flows_mlh.heads);
  assert.ok(
    payload.issues.some(
      (issue: { code: string; severity: string }) =>
        issue.code === 'EXTENDED_HEADS_DISABLED' && issue.severity === 'warning',
    ),
    JSON.stringify(payload.issues),
  );

  // Тот же профиль с extended_heads=1: сброс и снижение считаются.
  const onPayload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 10,
      strength_pct: 40,
      heads_target_flow_mlh: 2000,
      extended_heads: 1,
      release_timer: 3600,
      release_speed: 60,
      heads_final: 30,
    }),
  );
  assert.equal(onPayload.feasible, true, JSON.stringify(onPayload.issues));
  assert.equal(onPayload.plan.flows_mlh.heads_release, 3500);
  assert.equal(onPayload.plan.fractions.release_ml, 3500);
  assert.equal(onPayload.plan.flows_mlh.heads_final, 1750);
  assert.ok(
    !onPayload.issues.some(
      (issue: { code: string }) => issue.code === 'EXTENDED_HEADS_DISABLED',
    ),
  );
});

test('oc_calculate_plan: formula_start_temp — плоский аргумент, 0→84 °C + warning', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const base = {
    volume_l: 18,
    strength_pct: 90,
    formula: 1,
    decrement: 10,
    hearts_finish_temp: 93,
    hearts_target_flow_mlh: 2500,
  };
  const assumed = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, { ...base, formula_start_temp: 0 }),
  );
  const explicit = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, { ...base, formula_start_temp: 84 }),
  );

  assert.equal(assumed.feasible, true, JSON.stringify(assumed.issues));
  assert.equal(explicit.feasible, true, JSON.stringify(explicit.issues));
  // F1: 0 клампится к 84 °C, а не к T куба (79.1 °C для 18 л / 90 %).
  assert.ok(
    assumed.issues.some(
      (issue: { code: string; message: string }) =>
        issue.code === 'FORMULA_START_ASSUMED' && issue.message.includes('84'),
    ),
    JSON.stringify(assumed.issues),
  );
  assert.deepEqual(assumed.plan.flows_mlh, explicit.plan.flows_mlh);
  assert.deepEqual(assumed.plan.timers_sec, explicit.plan.timers_sec);
  // Линейная формула 84→99 °C: время тела считается симуляцией, а не старой
  // эвристикой n=(finish−start)/(2·hyst) (той давало 171477 с).
  assert.equal(assumed.plan.timers_sec.hearts, 21991);
  assert.equal(assumed.plan.formula.start, 84);
  assert.equal(assumed.plan.formula.end, 99);
  assert.equal(assumed.plan.formula.firstPredec, null);
  assert.equal(assumed.plan.formula.assumption, 'linear');

  // «Авто 92+»: первый предекремент задаётся в planning, не в ssvcSettings.
  const auto = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      formula: 2,
      predec: 13,
      hyst: 0.25,
      first_predec_td2: 96,
      hearts_finish_temp: 97,
      hearts_target_flow_mlh: 2500,
    }),
  );
  assert.equal(auto.plan.formula.start, 92);
  assert.equal(auto.plan.formula.firstPredec, 96);
  assert.equal(auto.plan.formula.initialDropPct, 57.1);
  assert.ok(
    !auto.issues.some((issue: { code: string }) => issue.code === 'FORMULA_AUTO_MODE'),
    JSON.stringify(auto.issues),
  );

  // MCP-схема принимает плоские formula_start_temp/predec/first_predec_td2
  // и отклоняет predec вне {0, 7, 13}.
  const schema = z.object(calcTools()[0].inputSchema);
  assert.equal(
    schema.safeParse({
      volume_l: 18,
      strength_pct: 40,
      formula_start_temp: 84,
      predec: 7,
      first_predec_td2: 93,
    }).success,
    true,
  );
  assert.equal(schema.safeParse({ volume_l: 18, strength_pct: 40, predec: 9 }).success, false);
});

test('oc_calculate_plan: decrement=100 допустим по контракту SSVC, 101 — ошибка', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  // Контракт SSVC: целое 0…100 включительно (`SET decrement=101` — ошибочный).
  // На план декремент не влияет, поэтому 100 не должно делать профиль невыполнимым.
  const atLimit = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 10,
      strength_pct: 40,
      formula: 1,
      decrement: 100,
      formula_start_temp: 84,
    }),
  );

  assert.equal(atLimit.feasible, true, JSON.stringify(atLimit.issues));
  assert.ok(
    !atLimit.issues.some((issue: { code: string }) => issue.code === 'DECREMENT_RANGE'),
    JSON.stringify(atLimit.issues),
  );
  assert.ok(atLimit.plan.timers_sec.hearts > 0, 'этап тела не должен стать 0-секундным');

  const overLimit = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 10,
      strength_pct: 40,
      formula: 1,
      decrement: 101,
      formula_start_temp: 84,
    }),
  );

  assert.equal(overLimit.feasible, false);
  assert.ok(
    overLimit.issues.some(
      (issue: { code: string; severity: string }) =>
        issue.code === 'DECREMENT_RANGE' && issue.severity === 'error',
    ),
    JSON.stringify(overLimit.issues),
  );
});

test('oc_calculate_plan: heads_final=120 — error HEADS_FINAL_RANGE, пара не отдаётся', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    heads_target_flow_mlh: 2000,
    extended_heads: 1,
    heads_final: 120,
  });
  const payload = payloadOf(result);

  assert.equal(payload.feasible, false);
  assert.ok(
    payload.issues.some(
      (issue: { code: string; severity: string }) =>
        issue.code === 'HEADS_FINAL_RANGE' && issue.severity === 'error',
    ),
    JSON.stringify(payload.issues),
  );
  // При feasible=false отдаются входные пары, а не [99.9, 120] и не [120, 120].
  assert.deepEqual(payload.settings.heads, [0, 120]);
});

test('oc_calculate_plan: heads_enabled=false и hearts_enabled=false выключают стадии', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 10,
    strength_pct: 40,
    heads_enabled: false,
    hearts_enabled: false,
  });

  assert.equal(result.isError, undefined);
  const payload = payloadOf(result);
  assert.equal(payload.feasible, true, JSON.stringify(payload.issues));
  assert.equal(payload.plan.fractions.heads_ml, 0, 'выключенные головы не отбирают');
  assert.equal(payload.plan.fractions.hearts_ml, 0, 'выключенное тело не отбирает');
  // Task 9/D3: в отображаемом таймере голов остаётся стабилизация (20 мин),
  // а таймер устройства — чистый отбор, т.е. 0 при выключенных головах.
  assert.equal(
    payload.plan.timers_sec.heads,
    payload.settings.start_delay,
    'стабилизация входит в отображаемый таймер голов',
  );
  assert.equal(payload.plan.timers_sec.heads, 1200);
  assert.equal(payload.plan.timers_sec.hearts, 0);
  assert.deepEqual(payload.settings.heads, [0, 120], 'пара выключенной стадии — 0/период');
  assert.deepEqual(payload.settings.hearts, [0, 10]);
  assert.equal(payload.settings.heads_timer, 0, 'таймер выключенной стадии — 0');
  // total_process — сумма отображаемых этапов; стабилизация входит один раз и
  // не зависит от heads.enabled.
  assert.equal(
    payload.plan.timers_sec.total_process,
    payload.plan.timers_sec.heads +
      payload.plan.timers_sec.late_heads +
      payload.plan.timers_sec.hearts +
      payload.plan.timers_sec.tails,
  );
  assert.ok(
    payload.plan.timers_sec.total_process >= 1200,
    'при выключенных головах стабилизация потерялась из total_process',
  );
  assert.ok(
    !payload.warnings.some((line: string) => line.includes('не выключает')),
    `адаптер всё ещё утверждает, что модель не выключает стадии: ${JSON.stringify(payload.warnings)}`,
  );
});

test('oc_calculate_plan: выключенные головы не дают ложного предупреждения о нулевом клапане', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    heads_enabled: false,
    // Клапан голов = 0, но стадия выключена: модель даёт feasible=true.
    valve_bw_mlh: [0, 12000, 7000],
  });

  const payload = payloadOf(result);
  assert.equal(payload.feasible, true, JSON.stringify(payload.issues));
  assert.equal(payload.plan.fractions.heads_ml, 0);
  assert.ok(
    !payload.warnings.some((line: string) => line.includes('равна 0')),
    `ложное предупреждение о нулевом клапане выключенной стадии: ${JSON.stringify(payload.warnings)}`,
  );
});

test('oc_calculate_plan: выключенное тело не даёт предупреждения про hearts_percent', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 10,
    strength_pct: 40,
    hearts_enabled: false,
    hearts_finish_temp: 90,
    hearts_percent: 80,
  });

  const payload = payloadOf(result);
  assert.equal(payload.feasible, true, JSON.stringify(payload.issues));
  assert.equal(payload.plan.fractions.hearts_ml, 0);
  assert.deepEqual(payload.settings.hearts, [0, 10]);
  assert.ok(
    !payload.warnings.some((line: string) => line.includes('hearts_percent игнорируется')),
    `предупреждение про hearts_percent у выключенного тела: ${JSON.stringify(payload.warnings)}`,
  );
});

test('oc_calculate_plan: hearts_finish_temp пересчитывает тело и даёт предупреждение', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 10,
    strength_pct: 40,
    hearts_finish_temp: 90,
    hearts_percent: 80,
  });

  const payload = payloadOf(result);
  assert.ok(payload.plan.fractions.hearts_ml > 0);
  assert.ok(payload.warnings.some((line: string) => line.includes('hearts_percent игнорируется')));
});

test('oc_calculate_plan: сумма фракций больше 100 % — error модели, пары не отдаются', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    heads_percent: 10,
    late_heads_percent: 20,
    hearts_percent: 80,
    tails_percent: 10,
  });

  const payload = payloadOf(result);
  assert.equal(payload.feasible, false);
  const codes = payload.issues.map((issue: { code: string }) => issue.code);
  assert.ok(codes.includes('FRACTION_SUM_EXCEEDS_100'), JSON.stringify(payload.issues));
  // Остаток не отрицательный: план не считается вовсе, пары — входные.
  assert.ok(payload.plan.residual_strength_pct >= 0);
  assert.equal(payload.plan.fractions.heads_ml, 0);
  assert.ok(
    !payload.warnings.some((line: string) => line.includes('больше 100')),
    'предупреждение о сумме дублировало error модели',
  );
});

test('oc_calculate_plan: нулевая пропускная способность — error модели, без дубля в adapter', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    valve_bw_mlh: [0, 12000, 7000],
  });

  const payload = payloadOf(result);
  // Task 15: состояние плана — только из модели; adapter не заводит своё
  // предупреждение о нулевом клапане.
  assert.equal(payload.feasible, false);
  const codes = payload.issues.map((issue: { code: string }) => issue.code);
  assert.ok(codes.includes('VALVE_BW_INVALID'), JSON.stringify(payload.issues));
  assert.ok(
    !payload.warnings.some((line: string) => line.includes('равна 0')),
    `adapter дублирует вывод модели: ${JSON.stringify(payload.warnings)}`,
  );
});

test('oc_calculate_plan: power=0 — error модели POWER_INVALID, без дубля в adapter', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      power_kw: 0,
    }),
  );

  assert.equal(payload.feasible, false);
  const codes = payload.issues.map((issue: { code: string }) => issue.code);
  assert.ok(codes.includes('POWER_INVALID'), JSON.stringify(payload.issues));
  assert.ok(
    !payload.warnings.some((line: string) => line.includes('Мощность 0')),
    `adapter дублирует вывод модели: ${JSON.stringify(payload.warnings)}`,
  );
});

test('oc_calculate_plan: без power_kw — source default и предупреждение', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, { volume_l: 18, strength_pct: 40 }),
  );

  assert.equal(payload.assumptions.power_kw, 2.5);
  assert.equal(payload.assumptions.power_kw_source, 'default');
  assert.match(String(payload.assumptions.warning), /default/);
});

test('oc_calculate_plan: с power_kw — source input и без предупреждения', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      power_kw: 2,
    }),
  );

  assert.equal(payload.assumptions.power_kw, 2);
  assert.equal(payload.assumptions.power_kw_source, 'input');
  assert.equal(payload.assumptions.warning, null);
});

test('oc_calculate_plan: settings — готовые пары, recipe — доли, без дублей (D3)', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, { volume_l: 18, strength_pct: 40 }),
  );

  assert.ok(Array.isArray(payload.settings.heads), 'пары идут массивом, как ждёт контроллер');
  assert.equal(payload.settings.heads.length, 2);
  assert.ok(payload.settings.heads[0] > 0, 'нулей в применяемом блоке быть не должно');
  assert.ok(payload.settings.hearts[0] > 0);
  assert.equal(typeof payload.settings.heads_timer, 'number');
  // Task 9/D3-A: стабилизация — отдельный start_delay, а heads_timer — чистый
  // отбор. Модель уже отдала его без стабилизации; адаптер НЕ вычитает её
  // повторно (иначе было бы 4500 − 1200 = 3300).
  assert.equal(payload.settings.start_delay, 1200, 'стабилизация — отдельным start_delay');
  assert.equal(
    payload.settings.heads_timer,
    4500,
    'heads_timer = чистый отбор: модель уже отдала его без стабилизации',
  );
  assert.equal(
    payload.settings.heads_timer % 300,
    0,
    'heads_timer кратен 300 (контракт прошивки)',
  );
  assert.equal(
    payload.plan.timers_sec.heads,
    payload.settings.heads_timer + payload.settings.start_delay,
    'отображаемый таймер голов = отбор + стабилизация; стабилизация не удваивается',
  );
  assert.notEqual(
    payload.settings.heads_timer,
    payload.plan.timers_sec.heads - 2 * 1200,
    'стабилизация вычтена дважды',
  );

  assert.equal(payload.recipe.heads.percent, 3);
  assert.equal(payload.recipe.heads.period_s, 120);
  assert.equal(payload.recipe.late_heads.period_s, 60);
  assert.equal(payload.recipe.hearts.period_s, 10);
  assert.equal(
    payload.recipe.tails.period_s,
    2,
    'период хвостов — ssvcSettings.tails[1], а не мёртвое fraction.period=360',
  );
  assert.equal(payload.recipe.hearts.percent, 75);

  assert.equal('suggested_profile' in payload, false, 'старое зеркало профиля удалено');
  assert.equal('ssvc' in payload.plan, false, 'второго представления настроек нет');
  assert.ok(
    payload.assumptions.notes.some((line: string) => line.includes('valve_bw[i]')),
    'метод пересчёта должен ехать вместе с планом',
  );
});

test('oc_calculate_plan: stabilization_sec — целые секунды, приоритет над stabilization_min', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const schema = z.object(calcTools()[0].inputSchema);

  assert.equal(
    schema.safeParse({ volume_l: 18, strength_pct: 40, stabilization_sec: 1230 }).success,
    true,
  );
  assert.equal(
    schema.safeParse({ volume_l: 18, strength_pct: 40, stabilization_sec: 1230.5 }).success,
    false,
    'дробные секунды — ошибка контракта',
  );

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      stabilization_min: 20,
      stabilization_sec: 1230,
    }),
  );
  assert.equal(payload.settings.start_delay, 1230);
  assert.equal(payload.plan.timers_sec.heads, payload.settings.heads_timer + 1230);
});

test('oc_calculate_plan: stabilization_min 0…300 — 600 отвергается, 300 → start_delay=18000', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  // Схема инструмента выровнена с контрактом модели (Task 1): 0…300 мин.
  // runTool вызывает обработчик напрямую, без валидации MCP-слоя, поэтому
  // границы проверяем zod-схемой так же, как это делает протокол.
  const schema = z.object(calcTools()[0].inputSchema);
  assert.equal(
    schema.safeParse({ volume_l: 18, strength_pct: 40, stabilization_min: 300 }).success,
    true,
  );
  assert.equal(
    schema.safeParse({ volume_l: 18, strength_pct: 40, stabilization_min: 600 }).success,
    false,
    'MCP не должен пропускать стабилизацию больше 300 мин',
  );

  // 600 мин вне контракта модели: error входа, а не кламп. Настройки не
  // отдаются, поэтому start_delay остаётся входным (0), а не 18000.
  const over = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      stabilization_min: 600,
    }),
  );
  assert.equal(over.feasible, false);
  assert.ok(
    over.issues.some(
      (issue: { code: string; severity: string }) =>
        issue.code === 'STABILIZATION_RANGE' && issue.severity === 'error',
    ),
    JSON.stringify(over.issues),
  );
  assert.equal(over.settings.start_delay, 0, 'start_delay для невыполнимого плана не выставляется');
  assert.notEqual(over.settings.start_delay, 18000);
  // Ровно одна проблема — ошибка диапазона; кламп-ветки больше не существует.
  assert.deepEqual(
    over.issues.map((issue: { code: string }) => issue.code),
    ['STABILIZATION_RANGE'],
  );

  // 300 мин — ровно верхняя граница: start_delay = 18000, план выполним.
  const max = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      stabilization_min: 300,
    }),
  );
  assert.equal(max.feasible, true, JSON.stringify(max.issues));
  assert.deepEqual(max.issues, []);
  assert.equal(max.settings.start_delay, 18000, 'start_delay = stabilizationSec, лимит 18000');
  assert.equal(max.settings.heads_timer, 4500, 'heads_timer — чистый отбор');
  assert.equal(max.plan.timers_sec.heads, 4500 + 18000, 'отображение включает стабилизацию');
  // Подголовники «Авто» считаются от мощности (2.5 кВт, R=15 → 763 мл/ч):
  // 525 мл / 763 мл/ч × 3600 = 2400 с.
  assert.equal(max.plan.timers_sec.late_heads, 2400);
  assert.equal(max.plan.timers_sec.total_process, 22500 + 2400 + 8100);
});

test('oc_calculate_plan: открытие тела считается по клапану [1] (12000), а не [0]/[2]', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const result = await runTool(calcTools()[0], testCtx.ctx, {
    volume_l: 18,
    strength_pct: 40,
    valve_bw_mlh: [7000, 12000, 3000],
    hearts_target_flow_mlh: 2500,
  });

  assert.equal(result.isError, undefined);
  const payload = payloadOf(result);
  // heartsOpen = 2500/12000 × 10 с = 2.1 с. Ошибка индекса дала бы 3.6 (по 7000)
  // или 8.3 (по клапану 3 = 3000).
  assert.equal(payload.settings.hearts[0], 2.1);
  assert.equal(payload.settings.hearts[1], 10, 'период — ssvcSettings.hearts[1]');
});

test('oc_calculate_plan: compare:true читает устройство и возвращает diff', async (t) => {
  const CURRENT: FakeRoute = {
    method: 'GET',
    path: '/rest/settings',
    reply: () => ({
      body: {
        ssvcSettings: {
          heads: [1.7, 120],
          late_heads: [1, 60],
          hearts: [1, 10],
          tails: [2, 2],
          heads_timer: 7800,
          late_heads_timer: 15600,
        },
      },
    }),
  };
  const testCtx = await makeTestContext([signInRoute(), CURRENT]);
  t.after(() => testCtx.cleanup());

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      compare: true,
    }),
  );

  assert.ok(Array.isArray(payload.diff.changed));
  assert.ok(payload.diff.changed.includes('heads'), 'пары плана отличаются от контроллера');
  // Task 9/D3: start_delay — часть плана (стабилизация), поэтому участвует в diff.
  assert.ok(payload.diff.changed.includes('start_delay'));
  assert.equal(
    testCtx.calls.some((call) => call.path === '/rest/settings'),
    true,
    'compare:true — единственный случай, когда расчёт читает устройство',
  );
});

test('oc_calculate_plan: без compare устройство не читается', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, { volume_l: 18, strength_pct: 40 }),
  );

  assert.equal('diff' in payload, false);
  assert.equal(testCtx.calls.length, 0, 'по умолчанию расчёт остаётся чистым');
});

test('oc_calculate_plan: kpn согласован с reflux_ratio (одно число на стадию)', async (t) => {
  const testCtx = await makeTestContext([]);
  t.after(() => testCtx.cleanup());

  const payload = payloadOf(
    await runTool(calcTools()[0], testCtx.ctx, {
      volume_l: 18,
      strength_pct: 40,
      power_kw: 2.5,
    }),
  );

  // A2/T2: второе «флегмовое число» удалено; kpn — то же значение, что
  // reflux_ratio, поэтому адаптер не может отдать два разных числа.
  assert.deepEqual(payload.plan.kpn, payload.plan.reflux_ratio);
  for (const stage of ['heads', 'late_heads', 'hearts', 'tails']) {
    assert.equal(payload.plan.kpn[stage], payload.plan.reflux_ratio[stage], stage);
  }
  assert.equal('phlegmatic' in payload.plan, false, 'в плане осталось phlegmatic');
  // D1: тело 2500 мл/ч при паре верха 96 % → КПН ≈3.8 (было 2.57).
  assert.ok(
    payload.plan.kpn.hearts >= 3.42 && payload.plan.kpn.hearts <= 4.18,
    `kpn.hearts=${payload.plan.kpn.hearts}`,
  );
});
