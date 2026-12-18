/**
 * Инструмент расчёта плана ректификации (риск 0, без обращения к контроллеру).
 *
 * Математика — в общем пакете `@ssvc/rectification`, том же, что используют
 * интерфейс и сборка калькулятора для документации. Здесь только адаптер:
 * плоские аргументы MCP → профиль модели → компактный план.
 *
 * Инструмент ничего не применяет и не читает с устройства: это чистый расчёт.
 */

import {
  DistillationCycleModel,
  createDefaultProfile,
} from '@ssvc/rectification';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getSettings, FLOW_METHOD } from '../domain/settings.js';
import { registerTools } from '../mcp/registry.js';
import { defineTool, type ToolContext, type ToolDef, type ToolResult } from '../mcp/types.js';
import { annotationsForRisk } from '../policy/risk.js';

const RISK = 0 as const;

const percent = z.number().min(0).max(100);
const flow = z.number().min(0).max(20000);
const valveBw = z.number().min(0).max(20000);

/** Собирает профиль модели из плоских аргументов, не мутируя дефолт. */
function buildProfile(args: Record<string, any>): any {
  const profile = createDefaultProfile();

  profile.powerKw = args.power_kw ?? profile.powerKw;
  profile.volumeL = args.volume_l;
  profile.strengthVol = args.strength_pct;
  profile.stabilizationMin = args.stabilization_min ?? profile.stabilizationMin;
  if (args.stabilization_sec !== undefined) {
    profile.stabilizationSec = args.stabilization_sec;
  }

  profile.heads.enabled = args.heads_enabled ?? profile.heads.enabled;
  profile.heads.percent = args.heads_percent ?? profile.heads.percent;
  profile.heads.targetFlowMlh = args.heads_target_flow_mlh ?? profile.heads.targetFlowMlh;

  profile.late_heads.enabled = args.late_heads_enabled ?? profile.late_heads.enabled;
  profile.late_heads.percent = args.late_heads_percent ?? profile.late_heads.percent;
  profile.late_heads.targetFlowMlh =
    args.late_heads_target_flow_mlh ?? profile.late_heads.targetFlowMlh;
  // «Авто» подголовников (targetFlowMlh=0): скорость от мощности и целевого
  // ФЧ, по умолчанию 15 (медленнее тела, быстрее голов).
  profile.late_heads.targetRefluxRatio =
    args.late_heads_target_r ?? profile.late_heads.targetRefluxRatio;

  profile.hearts.enabled = args.hearts_enabled ?? profile.hearts.enabled;
  profile.hearts.percent = args.hearts_percent ?? profile.hearts.percent;
  profile.hearts.targetFlowMlh = args.hearts_target_flow_mlh ?? profile.hearts.targetFlowMlh;
  // D5/T5: целевое ФЧ тела для режима «Авто» (targetFlowMlh=0), по умолчанию 3.5.
  profile.hearts.targetRefluxRatio =
    args.hearts_target_r ?? profile.hearts.targetRefluxRatio;

  profile.tails.enabled = args.tails_enabled ?? profile.tails.enabled;
  profile.tails.percent = args.tails_percent ?? profile.tails.percent;
  profile.tails.targetFlowMlh = args.tails_target_flow_mlh ?? profile.tails.targetFlowMlh;

  // Расширенные настройки — до явных аргументов, чтобы конкретные поля их перекрывали.
  if (args.ssvc_settings !== undefined) {
    for (const [key, value] of Object.entries(args.ssvc_settings)) {
      if (value !== undefined) profile.ssvcSettings[key] = value;
    }
  }

  if (args.valve_bw_mlh !== undefined) {
    profile.ssvcSettings.valve_bw = [...args.valve_bw_mlh] as [number, number, number];
  }

  profile.ssvcSettings.hearts_finish_temp =
    args.hearts_finish_temp ?? profile.ssvcSettings.hearts_finish_temp;
  profile.ssvcSettings.hyst = args.hyst ?? profile.ssvcSettings.hyst;
  profile.ssvcSettings.decrement = args.decrement ?? profile.ssvcSettings.decrement;
  profile.ssvcSettings.formula = args.formula ?? profile.ssvcSettings.formula;
  profile.ssvcSettings.formula_start_temp =
    args.formula_start_temp ?? profile.ssvcSettings.formula_start_temp;
  // Task 7/main: предекремент работает только при достаточном гистерезисе;
  // «Авто 92+» без него не активируется, а ожидаемая Т первого предекремента
  // задаётся в planning (не настройка контроллера).
  profile.ssvcSettings.predec = args.predec ?? profile.ssvcSettings.predec;
  if (args.first_predec_td2 !== undefined) {
    profile.planning = { ...(profile.planning ?? {}), firstPredecTd2: args.first_predec_td2 };
  }
  // T7: без этого плоские release/heads_final в MCP были бы инертны.
  profile.ssvcSettings.extended_heads =
    args.extended_heads ?? profile.ssvcSettings.extended_heads;
  profile.ssvcSettings.release_timer = args.release_timer ?? profile.ssvcSettings.release_timer;
  profile.ssvcSettings.release_speed = args.release_speed ?? profile.ssvcSettings.release_speed;
  profile.ssvcSettings.heads_final = args.heads_final ?? profile.ssvcSettings.heads_final;

  return profile;
}

/**
 * Предупреждения адаптера — только то, чего модель не знает: допущения
 * MCP-инструмента и ограничения прошивки. Состояние плана (power=0, нулевой
 * клапан, сумма фракций > 100 % и т.п.) отдаёт модель в `issues`: дублировать
 * её вывод здесь нельзя — предупреждения разъедутся с расчётом (Task 15).
 */
function warningsFor(args: Record<string, any>, profile: Record<string, any>): string[] {
  const warnings: string[] = [];

  // `hearts_percent` игнорируется температурой только у ВКЛЮЧЁННОГО тела:
  // выключенная стадия его и так не использует (C2). Это допущение адаптера:
  // модель молча считает по температуре.
  if (
    profile.hearts.enabled &&
    profile.ssvcSettings.hearts_finish_temp > 0 &&
    args.hearts_percent !== undefined
  ) {
    warnings.push(
      'hearts_finish_temp > 0: объём тела считается по температуре, hearts_percent игнорируется.',
    );
  }
  if (profile.tails.enabled) {
    warnings.push(
      'Хвосты учитываются как отдельная стадия; в прошивках 2.3.x отдельной стадии хвостов нет — проверьте режим контроллера.',
    );
  }
  return warnings;
}

/** Ключи, по которым сравнивается рассчитанный план с действующими настройками. */
const DIFF_KEYS = [
  'heads',
  'late_heads',
  'hearts',
  'tails',
  'heads_timer',
  'late_heads_timer',
  // Task 9/D3: start_delay теперь вычисляется планом (стабилизация), поэтому
  // он тоже участвует в diff «план ↔ контроллер».
  'start_delay',
] as const;

/** Период стадии — канонический источник `ssvcSettings.<stage>[1]`, с. */
function periodOf(settings: Record<string, any>, stage: string): number | undefined {
  const pair = settings?.[stage];
  return Array.isArray(pair) && typeof pair[1] === 'number' ? pair[1] : undefined;
}

/**
 * Рецепт фракции: входные доли и канонический период из `ssvcSettings.<stage>[1]`.
 * Поля `fraction.period` больше нет — иначе рецепт показывал бы мёртвое значение
 * (например, 360 с у хвостов при фактических 2 с).
 */
function recipeOf(
  stageKey: string,
  stage: Record<string, any>,
  settings: Record<string, any>,
): Record<string, unknown> {
  return {
    percent: stage.percent,
    period_s: periodOf(settings, stageKey),
    enabled: stage.enabled,
    target_flow_mlh: stage.targetFlowMlh,
  };
}

/** Дифф «план ↔ контроллер»: только ключи, которые план действительно задаёт. */
function compareWithDevice(
  planned: Record<string, unknown>,
  current: Record<string, unknown>,
): { changed: string[]; unchanged: string[] } {
  const changed: string[] = [];
  const unchanged: string[] = [];
  for (const key of DIFF_KEYS) {
    const same = JSON.stringify(planned[key]) === JSON.stringify(current[key]);
    (same ? unchanged : changed).push(key);
  }
  return { changed, unchanged };
}

export const ocCalculatePlan = defineTool({
  name: 'oc_calculate_plan',
  title: 'Рассчитать план ректификации',
  description:
    'Чистый расчёт по входным данным: АС, фракции, скорости, таймеры, КПН и остаток. ' +
    'Возвращает готовые к записи пары настроек (settings), рецепт фракций (recipe), ' +
    'допущения и issues модели; feasible=false — план невыполним. По умолчанию устройство ' +
    'не читает; compare:true добавляет diff с действующими настройками контроллера.',
  inputSchema: {
    volume_l: z.number().positive().max(1000).describe('Объём сырца в кубе, л'),
    strength_pct: z.number().min(0).max(97.17).describe('Крепость сырца, % об.'),
    power_kw: z.number().min(0).max(50).optional().describe('Мощность нагрева, кВт'),
    stabilization_min: z
      .number()
      .min(0)
      .max(300)
      .optional()
      .describe(
        'Стабилизация, мин: 0…300 (как в модели). Верхняя граница = start_delay ≤ 18000 с, ' +
          'поэтому кламп не нужен; больше 300 — ошибка STABILIZATION_RANGE модели',
      ),
    stabilization_sec: z
      .number()
      .int()
      .min(0)
      .max(18000)
      .optional()
      .describe('Стабилизация, с: 0…18000 (точный формат API start_delay; приоритетнее stabilization_min)'),
    heads_percent: percent.optional().describe('Головы, % от АС'),
    late_heads_percent: percent.optional().describe('Подголовники, % от АС'),
    hearts_percent: percent.optional().describe('Тело, % от АС (если не задана температура)'),
    tails_percent: percent.optional().describe('Хвосты, % от АС'),
    heads_enabled: z.boolean().optional(),
    late_heads_enabled: z.boolean().optional(),
    hearts_enabled: z.boolean().optional(),
    tails_enabled: z.boolean().optional(),
    heads_target_flow_mlh: flow.optional().describe('Скорость голов, мл/ч; 0 — авторасчёт'),
    late_heads_target_flow_mlh: flow
      .optional()
      .describe(
        'Скорость подголовников, мл/ч. 0 — авто: скорость = объём конденсата / ' +
          '(late_heads_target_r + 1), то есть зависит от power_kw',
      ),
    hearts_target_flow_mlh: flow.optional().describe('Скорость тела, мл/ч'),
    late_heads_target_r: z
      .number()
      .positive()
      .max(100)
      .optional()
      .describe(
        'Целевой КПН подголовников (> 0) для режима «Авто» (late_heads_target_flow_mlh=0): ' +
          'скорость = объём конденсата / (R + 1), по умолчанию 15; больше R — медленнее отбор',
      ),
    hearts_target_r: z
      .number()
      .positive()
      .max(20)
      .optional()
      .describe(
        'Целевое ФЧ тела (> 0) для режима «Авто» (hearts_target_flow_mlh=0): ' +
          'скорость = объём конденсата / (R + 1), по умолчанию 3.5; R=0 — прямоток «весь пар»',
      ),
    tails_target_flow_mlh: flow.optional().describe('Скорость хвостов, мл/ч'),
    valve_bw_mlh: z
      .array(valveBw)
      .length(3)
      .optional()
      .describe(
        'Пропускная способность клапанов [головы, тело, клапан 3], мл/ч. ' +
          'Подголовники и хвосты используют клапан 3 (индекс 2); отдельного клапана хвостов нет.',
      ),
    hearts_finish_temp: z
      .number()
      .min(0)
      .max(110)
      .optional()
      .describe('Температура куба (датчик ТД2) окончания тела, °C; 0 — считать по проценту'),
    hyst: z.number().min(0.06).max(5).optional().describe('Гистерезис, °C'),
    decrement: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe('Декремент, %: 0…<100; 100 → error (логарифм нуля)'),
    formula: z
      .number()
      .int()
      .min(0)
      .max(2)
      .optional()
      .describe(
        'Формула: 0 — выключена, 1 — линейное снижение до 99 °C, 2 — «Авто 92+» ' +
          '(нужен работающий предекремент, иначе warning FORMULA_AUTO_MODE и постоянная скорость)',
      ),
    formula_start_temp: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe(
        'Начало формулы, °C: 84…100 при formula=1; 0 — не задано (принято 84 °C ' +
          'по контракту устройства, warning FORMULA_START_ASSUMED). В «Авто 92+» ' +
          'начало всегда 92 °C, поле не участвует',
      ),
    predec: z
      .number()
      .int()
      .refine((value) => value === 0 || value === 7 || value === 13, {
        message: 'predec: 0 — выкл, 7 — 0,07 °C, 13 — 0,13 °C',
      })
      .optional()
      .describe(
        'Предекремент: 0 — выкл, 7 — 0,07 °C (нужен гистерезис ≥ 0,12), ' +
          '13 — 0,13 °C (≥ 0,18); без него «Авто 92+» не активируется',
      ),
    first_predec_td2: z
      .number()
      .min(92)
      .max(99)
      .optional()
      .describe(
        'Ожидаемая ТД2 первого предекремента, °C (92…99, дефолт 93): только для «Авто 92+»',
      ),
    extended_heads: z
      .number()
      .int()
      .min(0)
      .max(1)
      .optional()
      .describe(
        '«Сброс и снижение»: 0 — release_timer/release_speed/heads_final не считаются, ' +
          '1 — считаются',
      ),
    release_timer: z.number().min(0).max(1200).optional().describe('Сброс голов, с (нужен extended_heads=1)'),
    release_speed: z.number().min(0).max(99.9).optional().describe('Скорость сброса голов, с (extended_heads=1)'),
    heads_final: z
      .number()
      .min(0)
      .max(99.9)
      .optional()
      .describe('Снижение голов, с (extended_heads=1); должно быть меньше открытия начала отбора'),
    ssvc_settings: z
      .record(z.unknown())
      .optional()
      .describe('Расширенные настройки SSVC поверх рассчитанных; массивы заменяются целиком'),
    compare: z
      .boolean()
      .optional()
      .describe(
        'Сравнить рассчитанные пары с действующими настройками контроллера (GET /rest/settings) ' +
          'и вернуть diff; по умолчанию устройство не читается',
      ),
  },
  annotations: annotationsForRisk(RISK),
  handler: async (args: Record<string, any>, ctx: ToolContext) => {
    const profile = buildProfile(args);
    const result = new DistillationCycleModel().calculateProcess(profile);
    const a = result.analytics;
    const powerFromInput = args.power_kw !== undefined;

    // Единственное представление настроек для записи: пары, таймеры и
    // `start_delay` уже пересчитаны моделью, поэтому отдельного `plan.ssvc` и
    // зеркала в профиле больше нет (дефект D3). `heads_timer` — чистый отбор
    // (без стабилизации), `start_delay` = стабилизация (D3-A): модель считает
    // их в одном месте, MCP ничего не вычитает и не клампит повторно.
    const settings = {
      heads: result.ssvcSettings.heads,
      late_heads: result.ssvcSettings.late_heads,
      hearts: result.ssvcSettings.hearts,
      tails: result.ssvcSettings.tails,
      heads_timer: result.ssvcSettings.heads_timer,
      late_heads_timer: result.ssvcSettings.late_heads_timer,
      start_delay: result.ssvcSettings.start_delay,
    };

    // Устройство читается только по явной просьбе: по умолчанию расчёт остаётся чистым.
    let diff: { changed: string[]; unchanged: string[] } | null = null;
    let diffError: string | null = null;
    if (args.compare === true) {
      try {
        const current = await getSettings(ctx.client);
        diff = compareWithDevice(settings, current.settings);
      } catch (error) {
        diffError = error instanceof Error ? error.message : String(error);
      }
    }

    return {
      ok: true,
      // Состояние плана — из модели: MCP не придумывает свои предупреждения о
      // выключенных стадиях/сумме фракций (Task 5/C2+C4), а отдаёт issues как есть.
      feasible: a.feasible,
      issues: a.issues,
      plan: {
        total_as_ml: a.totalAS,
        boiling_temp_c: a.boilingTemp,
        residue_ml: a.residueMl,
        residual_strength_pct: a.residualFortress,
        fractions: {
          release_ml: a.fractions.releaseMl,
          heads_ml: a.fractions.headsMl,
          late_heads_ml: a.fractions.lateHeadsMl,
          hearts_ml: a.fractions.heartsMl,
          tails_ml: a.fractions.tailsMl,
        },
        flows_mlh: {
          heads: a.flows.heads,
          heads_release: a.flows.heads_release,
          heads_final: a.flows.heads_final,
          late_heads: a.flows.late_heads,
          hearts: a.flows.hearts,
          hearts_avg: a.flows.hearts_avg,
          hearts_final: a.flows.hearts_final,
          tails: a.flows.tails,
        },
        timers_sec: {
          heads: a.timers.heads,
          late_heads: a.timers.late_heads,
          hearts: a.timers.hearts,
          tails: a.timers.tails,
          total_process: a.timers.total_process,
        },
        // A2/T2: КПН — одно число, равное reflux_ratio (в модели `kpn`).
        reflux_ratio: a.refluxRatio,
        kpn: a.kpn,
        // Оценка формулы/«Авто 92+»; null, когда формула выключена.
        formula: a.formula ?? null,
      },
      settings,
      recipe: {
        heads: recipeOf('heads', result.heads, result.ssvcSettings),
        late_heads: recipeOf('late_heads', result.late_heads, result.ssvcSettings),
        hearts: recipeOf('hearts', result.hearts, result.ssvcSettings),
        tails: recipeOf('tails', result.tails, result.ssvcSettings),
      },
      assumptions: {
        power_kw: profile.powerKw,
        power_kw_source: powerFromInput ? 'input' : 'default',
        warning: powerFromInput
          ? null
          : `Мощность не передана — взят default ${profile.powerKw} кВт: скорости тела и ` +
            'таймеры могут не совпасть с реальной колонной. Передайте power_kw.',
        notes: [
          'Расчёт идеализирован: не учитывает теплопотери, качество насадки и реальную мощность.',
          // D3/Task 9: иначе пользователь ждёт стабилизацию внутри таймера голов.
          'Стабилизация — отдельный этап: `start_delay = stabilizationSec`, а `heads_timer` — только отбор (время голов в плане показано вместе со стабилизацией).',
          // План §3.3: семантика start_delay взята из docs SSVC и ещё не проверена на устройстве.
          '`start_delay` как стабилизация (D3-A) подтверждён документацией SSVC, но не тестом на устройстве: план §3.3 требует проверить `start_delay=60` (Task 15/16).',
          'Объём тела при hearts_finish_temp считается по температуре куба и крепости отбора 96 %.',
          'Формула: линейное снижение скорости от formula_start_temp до 99 °C (approximation; точная кривая контроллера неизвестна); в «Авто 92+» после первого работающего предекремента — линия 92→99 °C.',
          'Тело «Авто» (hearts_target_flow_mlh=0): скорость = объём конденсата / (hearts_target_r + 1), по умолчанию R=3.5.',
          'Подголовники «Авто» (late_heads_target_flow_mlh=0): скорость = объём конденсата / (late_heads_target_r + 1), по умолчанию R=15; диаметр колонны не моделируется — он ограничивает мощность по захлёбу, а не отбор.',
          // D1/T2: одно число КПН и один состав пара стадии.
          'КПН — отношение объёма конденсата (жидкостный эквивалент пара) к отбору (то же, что reflux_ratio), по пару верха с крепостью продукта 96 %; хвосты — по своей крепости (tails.strengthPct), не выше азеотропа 97.17 %; не по равновесию над кубом.',
          'Хвосты: объём продукта считается при их крепости (tails.strengthPct, по умолчанию 45 %, или tails_temp), а не как 96 %-продукт; крепость выше азеотропа 97.17 % клампится к нему.',
          'Результат — порядок величин и согласованность параметров, а не гарантия процесса.',
          `Скорости: ${FLOW_METHOD} (valve_bw в мл/ч, пара — секунды; множителя 60 нет).`,
        ],
      },
      warnings: warningsFor(args, profile),
      ...(diff !== null ? { diff } : {}),
      ...(diffError !== null ? { diff_error: diffError } : {}),
    } as ToolResult;
  },
});

/** Инструменты домена расчёта. */
export function calcTools(): ToolDef[] {
  return [ocCalculatePlan];
}

/** Регистрирует инструмент в MCP-сервере сессии. */
export function registerCalcTools(server: McpServer, ctx: ToolContext): void {
  registerTools(server, ctx, calcTools());
}
