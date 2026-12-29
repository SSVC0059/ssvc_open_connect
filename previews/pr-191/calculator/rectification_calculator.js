var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
const PRODUCT_STRENGTH = 0.96;
const TAILS_STRENGTH_DEFAULT = 45;
const TAILS_TEMP_MAX = 110;
const RHO_ETHANOL = 0.7893;
const RHO_WATER = 1;
const RHO_WATER_HOT = 0.96;
const L_ETHANOL = 940;
const L_ETHANOL_TEMP_COEFF = 1.12;
const L_WATER = 2501;
const L_WATER_TEMP_COEFF = 2.384;
const AZEOTROPE = 97.17;
const T_WATER = 99.97;
const T_AZEOTROPE = 78.15;
const OPEN_MAX = 99.9;
const OPEN_STEP = 0.1;
const PERIOD_MIN = 1;
const PERIOD_MAX = 999;
const TIMER_MAX = 86400;
const TIMER_STEP = 300;
const START_DELAY_MAX = 18e3;
const STABILIZATION_MAX_SEC = START_DELAY_MAX;
const TANK_MMHG_MAX = 50;
const PARALLEL_V3_RANGES = 4;
const STABILIZATION_MAX_MIN = START_DELAY_MAX / 60;
function resolveStabilizationSeconds(profile) {
  const source = profile !== null && typeof profile === "object" ? profile : {};
  const sec = source.stabilizationSec;
  if (typeof sec === "number" && Number.isFinite(sec)) {
    return Math.round(sec);
  }
  const min = source.stabilizationMin;
  if (typeof min === "number" && Number.isFinite(min)) {
    return Math.round(min * 60);
  }
  return 0;
}
const FORMULA_START_TEMP_MIN = 84;
const FORMULA_START_TEMP_MAX = 100;
const FORMULA_START_TEMP_DEFAULT = 92;
const FORMULA_END_TEMP = 99;
const FIRST_PREDEC_TD2_DEFAULT = 93;
const HEARTS_TARGET_REFLUX_DEFAULT = 3.5;
const LATE_HEADS_TARGET_REFLUX_DEFAULT = 15;
function calculateVaporStrength(b) {
  if (b <= 0)
    return 0;
  if (b >= AZEOTROPE)
    return AZEOTROPE;
  const part1 = 1.04749494522173 * b;
  const part2 = 0.018725730342732 * Math.pow(b, 2);
  const part3 = 11082005414225e-17 * Math.pow(b, 3);
  const expPart1 = 43.670453012901 * (1 - Math.exp(-0.246196276366746 * Math.pow(b, 0.966659341971092)));
  const expPart2 = Math.exp(0.0638669100921283 * Math.pow(b, 0.437695537197651));
  return part1 - part2 + part3 + expPart1 * expPart2;
}
function calculateBoilingTemp(b) {
  if (b <= 0)
    return T_WATER;
  if (b >= AZEOTROPE)
    return T_AZEOTROPE;
  const term1 = 99.974;
  const term2 = 0.93136 * b;
  const term3 = 0.02395 * Math.pow(b, 2);
  const term4 = 365956e-9 * Math.pow(b, 3);
  const term5 = 293273e-11 * Math.pow(b, 4);
  const term6 = 961e-11 * Math.pow(b, 5);
  return term1 - term2 + term3 - term4 + term5 - term6;
}
function getLWater(temp) {
  return L_WATER - L_WATER_TEMP_COEFF * temp;
}
function getLEthanol(temp) {
  return L_ETHANOL - L_ETHANOL_TEMP_COEFF * temp;
}
function volToMassFraction(volFraction) {
  if (volFraction <= 0)
    return 0;
  const mEth = volFraction * RHO_ETHANOL;
  const mWater = (1 - volFraction) * RHO_WATER;
  return mEth / (mEth + mWater);
}
function getVaporPhysics(vaporStrengthPct, powerWatts) {
  const strengthPct = Number.isFinite(vaporStrengthPct) ? Math.min(Math.max(vaporStrengthPct, 0), AZEOTROPE) : 0;
  const vaporTempC = calculateBoilingTemp(strengthPct);
  const strengthVol = strengthPct / 100;
  const strengthMass = volToMassFraction(strengthVol);
  const lMix = strengthMass * getLEthanol(vaporTempC) + (1 - strengthMass) * getLWater(vaporTempC);
  const massVaporPerHour = powerWatts * 3600 / (lMix * 1e3);
  const volVaporPerHour = massVaporPerHour * strengthMass / RHO_ETHANOL + massVaporPerHour * (1 - strengthMass) / RHO_WATER_HOT;
  return { strengthVol, vaporTempC, strengthMass, lMix, volVaporPerHour };
}
function calculateRefluxRatio(volVaporPerHour, drawRateMlH) {
  if (drawRateMlH <= 0)
    return 999;
  const drawRateLH = drawRateMlH / 1e3;
  const refluxRatio = volVaporPerHour / drawRateLH - 1;
  return Math.max(0, refluxRatio);
}
function findStrengthByTemp(targetTemp) {
  if (targetTemp >= 100)
    return 0;
  if (targetTemp <= T_AZEOTROPE)
    return AZEOTROPE;
  let min = 0;
  let max = AZEOTROPE;
  let iterations = 0;
  while (iterations < 20) {
    let mid = (min + max) / 2;
    let temp = calculateBoilingTemp(mid);
    if (Math.abs(temp - targetTemp) < 0.01)
      return mid;
    if (temp > targetTemp) {
      min = mid;
    } else {
      max = mid;
    }
    iterations++;
  }
  return min;
}
const PREDEC_MIN_HYSTERESIS$1 = { 7: 0.12, 13: 0.18 };
const EPSILON$1 = 1e-9;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
function predecState$1(predec, hyst) {
  if (predec !== 7 && predec !== 13) {
    return "off";
  }
  if (typeof hyst !== "number" || !Number.isFinite(hyst)) {
    return "unknown";
  }
  return hyst + EPSILON$1 >= PREDEC_MIN_HYSTERESIS$1[predec] ? "ok" : "hysteresis-too-small";
}
function normalizeFormulaStartTemp(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return FORMULA_START_TEMP_MIN;
  }
  return clamp(value, FORMULA_START_TEMP_MIN, FORMULA_START_TEMP_MAX);
}
function formulaStartTempForMode(mode, value) {
  if (mode === 2) {
    return FORMULA_START_TEMP_DEFAULT;
  }
  return normalizeFormulaStartTemp(value);
}
function clampFirstPredecTd2(value, formulaStart) {
  const raw = typeof value === "number" && Number.isFinite(value) ? value : FIRST_PREDEC_TD2_DEFAULT;
  return clamp(raw, formulaStart, FORMULA_END_TEMP);
}
function formulaSpeedFactor(td2, mode, formulaStart, firstPredecTd2, predecWorks) {
  if (mode !== 1 && mode !== 2) {
    return 1;
  }
  if (mode === 2 && !predecWorks && formulaStart >= FORMULA_END_TEMP) {
    return 1;
  }
  if (formulaStart >= FORMULA_END_TEMP) {
    return 1;
  }
  const holdUntil = mode === 2 && predecWorks ? Math.max(formulaStart, firstPredecTd2) : formulaStart;
  if (td2 <= holdUntil) {
    return 1;
  }
  const factor = (FORMULA_END_TEMP - td2) / (FORMULA_END_TEMP - formulaStart);
  return clamp(factor, 0, 1);
}
function simulateHearts({
  productMl,
  startVolumeL,
  startTotalASml,
  initialSpeedMlh,
  formulaMode,
  formulaStart,
  firstPredecTd2,
  predecWorks,
  finishTd2
}) {
  const plannedMl = Math.max(0, productMl);
  const initialSpeed = Math.max(0, initialSpeedMlh);
  const noFormula = formulaMode !== 1 && formulaMode !== 2;
  if (plannedMl <= 0 || initialSpeed <= 0) {
    return {
      timerSec: 0,
      averageSpeed: initialSpeed,
      finalSpeed: initialSpeed,
      drawnMl: 0,
      holdReached: false
    };
  }
  if (noFormula) {
    return {
      timerSec: plannedMl / initialSpeed * 3600,
      averageSpeed: initialSpeed,
      finalSpeed: initialSpeed,
      drawnMl: plannedMl,
      holdReached: false
    };
  }
  const steps = 240;
  const stepMl = plannedMl / steps;
  const holdUntil = formulaMode === 2 && predecWorks ? Math.max(formulaStart, firstPredecTd2) : formulaStart;
  let totalASml = startTotalASml;
  let volumeL = startVolumeL;
  let drawnMl = 0;
  let timerSec = 0;
  let finalSpeed = initialSpeed;
  let holdReached = false;
  for (let step = 0; step < steps; step += 1) {
    const asMid = totalASml - stepMl * PRODUCT_STRENGTH / 2;
    const volumeMid = volumeL - stepMl / 2e3;
    const strength = volumeMid > 0 ? Math.max(0.1, asMid / (volumeMid * 1e3) * 100) : 0;
    const td2 = calculateBoilingTemp(strength);
    if (formulaMode === 2 && predecWorks && td2 > holdUntil) {
      holdReached = true;
    }
    const factor = formulaSpeedFactor(
      td2,
      formulaMode,
      formulaStart,
      firstPredecTd2,
      predecWorks
    );
    const speed = initialSpeed * factor;
    if (speed <= 0) {
      break;
    }
    timerSec += stepMl / speed * 3600;
    drawnMl += stepMl;
    totalASml -= stepMl * PRODUCT_STRENGTH;
    volumeL -= stepMl / 1e3;
    finalSpeed = speed;
    if (finishTd2 > 0 && td2 >= finishTd2) {
      break;
    }
  }
  const averageSpeed = timerSec > 0 ? drawnMl / timerSec * 3600 : initialSpeed;
  return { timerSec, averageSpeed, finalSpeed, drawnMl, holdReached };
}
function buildFormulaAnalytics({
  mode,
  formulaStart,
  firstPredecTd2,
  initialSpeed,
  averageSpeed,
  predecWorks,
  holdReached = false
}) {
  if (mode !== 1 && mode !== 2) {
    return void 0;
  }
  const active = mode === 1 || mode === 2 && predecWorks;
  const stepActual = mode === 2 && active && holdReached === true;
  const holdUntil = mode === 2 && predecWorks ? Math.max(formulaStart, firstPredecTd2) : formulaStart;
  let initialDropPct = 0;
  if (stepActual && formulaStart < FORMULA_END_TEMP) {
    const factorAtHold = clamp(
      (FORMULA_END_TEMP - holdUntil) / (FORMULA_END_TEMP - formulaStart),
      0,
      1
    );
    initialDropPct = Number(((1 - factorAtHold) * 100).toFixed(1));
  }
  const avgFactor = initialSpeed > 0 ? averageSpeed / initialSpeed : 1;
  return {
    start: formulaStart,
    end: FORMULA_END_TEMP,
    firstPredec: stepActual ? firstPredecTd2 : null,
    initialDropPct,
    avgFactor: Number(clamp(avgFactor, 0, 1).toFixed(3)),
    assumption: "linear"
  };
}
const SSVC_STAGE_KEYS = Object.freeze(["heads", "late_heads", "hearts", "tails"]);
const VALVE_INDEX = Object.freeze({
  heads: 0,
  body: 1,
  third: 2
});
function valveBwField(index) {
  return `ssvcSettings.valve_bw[${index}]`;
}
const SSVC_STAGE_LABELS = Object.freeze({
  heads: "голов",
  late_heads: "подголовников",
  hearts: "тела",
  tails: "хвостов"
});
function asObject(value) {
  return value !== null && typeof value === "object" ? value : {};
}
function resolveValveCapacities(settings) {
  const ssvc = asObject(settings);
  const valveBw = Array.isArray(ssvc.valve_bw) ? ssvc.valve_bw : [];
  const headsField = valveBwField(VALVE_INDEX.heads);
  const bodyField = valveBwField(VALVE_INDEX.body);
  const thirdField = valveBwField(VALVE_INDEX.third);
  return {
    // Головы — клапан 0.
    heads: valveBw[VALVE_INDEX.heads] || 0,
    // Подголовники — клапан 3.
    late_heads: valveBw[VALVE_INDEX.third] || 0,
    // Тело — клапан 1 (основной клапан отбора).
    hearts: valveBw[VALVE_INDEX.body] || 0,
    // Хвосты — клапан 3. Fallback на клапан тела убран: иначе 2-клапанная
    // конфигурация молча считала бы хвосты по клапану 1.
    tails: valveBw[VALVE_INDEX.third] || 0,
    // Фактический источник каждого значения — для `issue.field`.
    sources: {
      heads: headsField,
      late_heads: thirdField,
      hearts: bodyField,
      tails: thirdField
    }
  };
}
function getStagePeriod(settings, stage) {
  const tuple = asObject(settings)[stage];
  return Array.isArray(tuple) ? tuple[1] : void 0;
}
function isValidPeriod(period) {
  return Number.isFinite(period) && period >= PERIOD_MIN && period <= PERIOD_MAX;
}
function encodePair(openSeconds, periodSeconds) {
  return [Number(openSeconds.toFixed(1)), periodSeconds];
}
const ISSUE_CODES = Object.freeze({
  /** Объём заливки не положительное конечное число. */
  VOLUME_INVALID: "VOLUME_INVALID",
  /** Крепость сырца вне диапазона 0…97.17 % об. */
  STRENGTH_RANGE: "STRENGTH_RANGE",
  /** Мощность нагрева не положительное конечное число. */
  POWER_INVALID: "POWER_INVALID",
  /** Стабилизация вне диапазона 0…300 мин. */
  STABILIZATION_RANGE: "STABILIZATION_RANGE",
  /** Пропускная способность клапана включённой стадии ≤ 0 или не число. */
  VALVE_BW_INVALID: "VALVE_BW_INVALID",
  /** Период пары вне диапазона 1…999 с. */
  PERIOD_RANGE: "PERIOD_RANGE",
  /** Выход расчёта не является конечным числом (Infinity/NaN). */
  OUTPUT_NOT_FINITE: "OUTPUT_NOT_FINITE",
  /**
   * Температура завершения тела не даёт корректного объёма: крепость куба
   * при этой температуре не меньше крепости продукта (0.96 − s ≤ 0) или
   * требуемый объём тела отрицателен.
   */
  HEARTS_TARGET_UNREACHABLE: "HEARTS_TARGET_UNREACHABLE",
  /** Остаток АС или объёма в кубе после стадий отрицательный. */
  RESIDUAL_NEGATIVE: "RESIDUAL_NEGATIVE",
  /**
   * Сумма процентов включённых фракций больше 100 % от АС.
   *
   * План отобрал бы больше спирта, чем есть в кубе, поэтому он не считается:
   * отрицательного остатка и «0.1 %» больше не бывает (Task 5 / C4).
   */
  FRACTION_SUM_EXCEEDS_100: "FRACTION_SUM_EXCEEDS_100",
  /**
   * Требуемое открытие клапана больше `min(period, OPEN_MAX)`.
   *
   * Пара не клампится молча: при клампинге фактический отбор отличался бы от
   * рассчитанного, поэтому план помечается невыполнимым (Task 4 / C1).
   */
  OPEN_EXCEEDS_LIMIT: "OPEN_EXCEEDS_LIMIT",
  /**
   * Требуемое открытие положительно, но округляется до 0.0 с при шаге 0.1 с:
   * устройство фактически не откроет клапан. Warning: план формально
   * выполним, но отбор будет нулевым (Task 4 / F4).
   */
  OPEN_BELOW_RESOLUTION: "OPEN_BELOW_RESOLUTION",
  /** Рассчитанный таймер включённой стадии больше суток (`TIMER_MAX`). */
  TIMER_OUT_OF_RANGE: "TIMER_OUT_OF_RANGE",
  /** `start_delay` вне контракта устройства: 0…18000 с. */
  START_DELAY_RANGE: "START_DELAY_RANGE",
  /**
   * `release_timer > 0` без `release_speed > 0`: сброс не может произойти,
   * «мёртвые» секунды в таймер голов не добавляются.
   */
  RELEASE_INCOMPLETE: "RELEASE_INCOMPLETE",
  /**
   * `release_speed` вне контракта: больше `OPEN_MAX` или не меньше периода
   * голов. Документация SSVC возлагает контроль «меньше периода» на
   * передающую сторону, поэтому это ошибка, а не предупреждение.
   */
  RELEASE_SPEED_RANGE: "RELEASE_SPEED_RANGE",
  /** Декремент вне диапазона 0…100 % (контракт SSVC: 100 допустим, 101 — ошибка). */
  DECREMENT_RANGE: "DECREMENT_RANGE",
  /** `formula_start_temp` вне контракта SSVC 84…100 °C при включённой формуле. */
  FORMULA_START_RANGE: "FORMULA_START_RANGE",
  /**
   * `formula_start_temp` не задана (0), а формула включена: firmware клампит
   * 0 к 84 °C, поэтому модель ассюмирует 84 °C и предупреждает. Новый профиль
   * получает 92 °C, так что предупреждение — про старые профили. В «Авто 92+»
   * начало фиксировано на 92 °C и ноль поля не ассюмируется.
   */
  FORMULA_START_ASSUMED: "FORMULA_START_ASSUMED",
  /**
   * `formula = 2` («авто 92+») включена, но предекремент не сработает:
   * выключен или гистерезис меньше минимального.
   *
   * Режим при этом работает — SmartModule не требует предекремента для
   * «Авто 92+» (на странице режима условие одно: ТД1 приблизилась к
   * гистерезису). Но без предекремента нет упреждения: снижение начнётся
   * не заранее, а в момент срабатывания защиты. Предупреждение об этом,
   * а не о нерабочем режиме.
   */
  FORMULA_AUTO_MODE: "FORMULA_AUTO_MODE",
  /** `heads_final` больше `min(периода голов, OPEN_MAX)` или не число. */
  HEADS_FINAL_RANGE: "HEADS_FINAL_RANGE",
  /** `tank_mmhg` вне контракта SSVC: целое 0…50 мм рт. ст. */
  TANK_MMHG_RANGE: "TANK_MMHG_RANGE",
  /** `parallel_v3` вне контракта SSVC: размер, температура или пара открытие/период. */
  PARALLEL_V3_RANGE: "PARALLEL_V3_RANGE",
  /**
   * `ssvcSettings.extended_heads = 0`, но в профиле заданы release/heads_final:
   * «Сброс и снижение» выключено, поэтому модель их не считает (warning).
   */
  EXTENDED_HEADS_DISABLED: "EXTENDED_HEADS_DISABLED",
  /** Целевая скорость фракции отрицательна или не число. */
  FLOW_INVALID: "FLOW_INVALID",
  /**
   * Целевое ФЧ тела (`hearts.targetRefluxRatio`) для режима «Авто» —
   * `≤ 0` или нечисловое. R=0 означал бы «весь пар» (исходный дефект T5).
   * При явной `targetFlowMlh` поле не используется и не проверяется.
   */
  HEARTS_TARGET_R_RANGE: "HEARTS_TARGET_R_RANGE",
  /**
   * Целевое ФЧ подголовников (`late_heads.targetRefluxRatio`) для режима
   * «Авто» — `≤ 0` или нечисловое. При явной `targetFlowMlh` поле не
   * используется и не проверяется. Отдельный код от тела: поля разных стадий.
   */
  LATE_HEADS_TARGET_R_RANGE: "LATE_HEADS_TARGET_R_RANGE",
  /**
   * Крепость хвостов не может быть получена: `tails.strengthPct` вне диапазона
   * 0…100 % об. (error) или `ssvcSettings.tails_temp` в рабочем диапазоне, но
   * при 100 °C и выше не даёт положительной крепости (warning).
   *
   * Ноль нельзя превращать в объём (деление на 0 дало бы Infinity), а больше
   * 100 % об. — не объёмная доля. Не заданное поле — не ошибка: модель берёт
   * `TAILS_STRENGTH_DEFAULT` (45 %) или `tails_temp` (Task 6 / D4).
   */
  TAILS_STRENGTH_RANGE: "TAILS_STRENGTH_RANGE",
  /**
   * `ssvcSettings.tails_temp` вне рабочего диапазона
   * `T_AZEOTROPE…TAILS_TEMP_MAX` (78.15…110 °C) у включённых хвостов.
   *
   * Кривая кипения клампит крепость (ниже 78.15 °C — к азеотропу 97.17 %,
   * «хвосты крепче продукта»), поэтому значение не используется: warning, а
   * крепость берётся из `tails.strengthPct` (Task 6 / D4).
   */
  TAILS_TEMP_RANGE: "TAILS_TEMP_RANGE"
});
function roundTenth(value) {
  return Math.round(value * 10) / 10;
}
function isTenth(value) {
  return Number.isFinite(value) && Math.abs(Math.round(value * 10) - value * 10) < 1e-6;
}
function createIssue(code, message, options = {}) {
  const issue = {
    code,
    severity: options.severity === "warning" ? "warning" : "error"
  };
  if (options.field) {
    issue.field = options.field;
  }
  issue.message = message;
  return issue;
}
function hasErrors(issues) {
  return issues.some((issue) => issue.severity === "error");
}
function dedupeIssues(issues) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const issue of issues) {
    const key = `${issue.code}|${issue.field ?? ""}|${issue.message}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(issue);
  }
  return result;
}
function formatValue(value, digits) {
  if (typeof value === "number" && !Number.isFinite(value)) {
    return "не число";
  }
  return typeof value === "number" && digits !== void 0 ? value.toFixed(digits) : String(value);
}
function validateProfileInput(profile, issues = []) {
  const source = asObject(profile);
  const settings = asObject(source.ssvcSettings);
  const push = (code, field, message) => {
    issues.push(createIssue(code, message, { field }));
  };
  if (!Number.isFinite(source.volumeL) || source.volumeL <= 0) {
    push(
      ISSUE_CODES.VOLUME_INVALID,
      "volumeL",
      `Объём заливки должен быть положительным конечным числом, л; получено ${formatValue(source.volumeL)}`
    );
  }
  if (!Number.isFinite(source.strengthVol) || source.strengthVol < 0 || source.strengthVol > AZEOTROPE) {
    push(
      ISSUE_CODES.STRENGTH_RANGE,
      "strengthVol",
      `Крепость сырца должна быть в диапазоне 0…${AZEOTROPE} % об.; получено ${formatValue(source.strengthVol)}`
    );
  }
  if (!Number.isFinite(source.powerKw) || source.powerKw <= 0) {
    push(
      ISSUE_CODES.POWER_INVALID,
      "powerKw",
      `Мощность нагрева должна быть больше 0 кВт; получено ${formatValue(source.powerKw)}`
    );
  }
  const hasStabilizationSec = source.stabilizationSec !== void 0 && source.stabilizationSec !== null;
  if (hasStabilizationSec) {
    if (!Number.isInteger(source.stabilizationSec) || source.stabilizationSec < 0 || source.stabilizationSec > STABILIZATION_MAX_SEC) {
      push(
        ISSUE_CODES.STABILIZATION_RANGE,
        "stabilizationSec",
        `Стабилизация должна быть целым числом 0…${STABILIZATION_MAX_SEC} с; получено ${formatValue(source.stabilizationSec)}`
      );
    }
  } else if (!Number.isFinite(source.stabilizationMin) || source.stabilizationMin < 0 || source.stabilizationMin > STABILIZATION_MAX_MIN) {
    push(
      ISSUE_CODES.STABILIZATION_RANGE,
      "stabilizationMin",
      `Стабилизация должна быть в диапазоне 0…${STABILIZATION_MAX_MIN} мин; получено ${formatValue(source.stabilizationMin)}`
    );
  }
  const requiredValves = {
    heads: Boolean(asObject(source.heads).enabled),
    late_heads: Boolean(asObject(source.late_heads).enabled),
    hearts: Boolean(asObject(source.hearts).enabled),
    tails: Boolean(asObject(source.tails).enabled)
  };
  const capacities = resolveValveCapacities(settings);
  for (const stage of SSVC_STAGE_KEYS) {
    if (!requiredValves[stage]) {
      continue;
    }
    const capacity = capacities[stage];
    if (!Number.isFinite(capacity) || capacity <= 0) {
      const field = capacities.sources[stage];
      push(
        ISSUE_CODES.VALVE_BW_INVALID,
        field,
        `Пропускная способность клапана ${SSVC_STAGE_LABELS[stage]} (${field}) должна быть больше 0 мл/ч; получено ${formatValue(capacity)}`
      );
    }
  }
  for (const stage of SSVC_STAGE_KEYS) {
    const period = getStagePeriod(settings, stage);
    if (!isValidPeriod(period)) {
      push(
        ISSUE_CODES.PERIOD_RANGE,
        `ssvcSettings.${stage}[1]`,
        `Период стадии ${SSVC_STAGE_LABELS[stage]} должен быть числом 1…999 с; получено ${formatValue(period)}`
      );
    }
  }
  const decrement = settings.decrement;
  if (decrement !== void 0 && decrement !== null) {
    if (!Number.isFinite(decrement) || decrement < 0 || decrement > 100) {
      push(
        ISSUE_CODES.DECREMENT_RANGE,
        "ssvcSettings.decrement",
        `Декремент должен быть числом 0…100 %; получено ${formatValue(decrement)}`
      );
    }
  }
  const tankMmhg = settings.tank_mmhg;
  if (tankMmhg !== void 0 && tankMmhg !== null) {
    if (!Number.isFinite(tankMmhg) || !Number.isInteger(tankMmhg) || tankMmhg < 0 || tankMmhg > TANK_MMHG_MAX) {
      push(
        ISSUE_CODES.TANK_MMHG_RANGE,
        "ssvcSettings.tank_mmhg",
        `Давление в кубе должно быть целым числом 0…${TANK_MMHG_MAX} мм рт. ст.; получено ${formatValue(tankMmhg)}`
      );
    }
  }
  const parallelV3 = settings.parallel_v3;
  if (parallelV3 !== void 0 && parallelV3 !== null) {
    if (!Array.isArray(parallelV3)) {
      push(
        ISSUE_CODES.PARALLEL_V3_RANGE,
        "ssvcSettings.parallel_v3",
        "Параллельный отбор клапаном №3 должен быть массивом диапазонов"
      );
    } else if (parallelV3.length !== 0 && parallelV3.length !== PARALLEL_V3_RANGES) {
      push(
        ISSUE_CODES.PARALLEL_V3_RANGE,
        "ssvcSettings.parallel_v3",
        `Параллельный отбор клапаном №3 должен состоять ровно из ${PARALLEL_V3_RANGES} диапазонов (или быть пустым)`
      );
    } else {
      parallelV3.forEach((point, index) => {
        if (!Array.isArray(point) || point.length !== 3) {
          push(
            ISSUE_CODES.PARALLEL_V3_RANGE,
            `ssvcSettings.parallel_v3[${index}]`,
            `Диапазон ${index + 1} должен содержать [температура, открытие, период]`
          );
          return;
        }
        const [temperature, open, period] = point;
        if (index > 0 && (!Number.isFinite(temperature) || temperature < 0 || temperature > OPEN_MAX || !isTenth(temperature))) {
          push(
            ISSUE_CODES.PARALLEL_V3_RANGE,
            `ssvcSettings.parallel_v3[${index}][0]`,
            `Температура диапазона ${index + 1} должна быть числом 0…${OPEN_MAX} °C с шагом 0.1; получено ${formatValue(temperature)}`
          );
        }
        if (!Number.isFinite(open) || !isTenth(open) || open < 0 || open > OPEN_MAX) {
          push(
            ISSUE_CODES.PARALLEL_V3_RANGE,
            `ssvcSettings.parallel_v3[${index}][1]`,
            `Открытие диапазона ${index + 1} должно быть числом 0…${OPEN_MAX} с с шагом 0.1; получено ${formatValue(open)}`
          );
        }
        if (!Number.isInteger(period) || period < 1 || period > PERIOD_MAX) {
          push(
            ISSUE_CODES.PARALLEL_V3_RANGE,
            `ssvcSettings.parallel_v3[${index}][2]`,
            `Период диапазона ${index + 1} должен быть целым числом 1…${PERIOD_MAX} с; получено ${formatValue(period)}`
          );
        } else if (Number.isFinite(open) && roundTenth(open) >= period) {
          push(
            ISSUE_CODES.PARALLEL_V3_RANGE,
            `ssvcSettings.parallel_v3[${index}][1]`,
            `Открытие диапазона ${index + 1} должно быть меньше периода (${period} с); получено ${formatValue(open)}`
          );
        }
      });
    }
  }
  const formula = settings.formula;
  const formulaEnabled = Number.isFinite(formula) && formula > 0;
  const formulaUsesStartTemp = formulaEnabled && formula !== 2;
  const formulaStartTemp = settings.formula_start_temp;
  if (formulaUsesStartTemp && formulaStartTemp !== void 0 && formulaStartTemp !== null && formulaStartTemp !== 0 && (!Number.isFinite(formulaStartTemp) || formulaStartTemp < FORMULA_START_TEMP_MIN || formulaStartTemp > FORMULA_START_TEMP_MAX)) {
    push(
      ISSUE_CODES.FORMULA_START_RANGE,
      "ssvcSettings.formula_start_temp",
      `Начальная температура формулы должна быть числом ${FORMULA_START_TEMP_MIN}…${FORMULA_START_TEMP_MAX} °C; получено ${formatValue(formulaStartTemp)}`
    );
  }
  const headsFinal = settings.heads_final;
  if (headsFinal !== void 0 && headsFinal !== null) {
    if (!Number.isFinite(headsFinal)) {
      push(
        ISSUE_CODES.HEADS_FINAL_RANGE,
        "ssvcSettings.heads_final",
        `Открытие голов при снижении (heads_final) должно быть конечным числом, с; получено ${formatValue(headsFinal)}`
      );
    } else if (headsFinal > 0) {
      const headsPeriod = getStagePeriod(settings, "heads");
      if (!isTenth(headsFinal)) {
        push(
          ISSUE_CODES.HEADS_FINAL_RANGE,
          "ssvcSettings.heads_final",
          `Открытие голов при снижении (heads_final) должно быть кратно 0.1 с; получено ${formatValue(headsFinal)}`
        );
      } else if (headsFinal > OPEN_MAX) {
        push(
          ISSUE_CODES.HEADS_FINAL_RANGE,
          "ssvcSettings.heads_final",
          `Открытие голов при снижении (heads_final) не может превышать ${OPEN_MAX} с; получено ${formatValue(headsFinal, 1)}`
        );
      } else if (isValidPeriod(headsPeriod) && roundTenth(headsFinal) >= headsPeriod) {
        push(
          ISSUE_CODES.HEADS_FINAL_RANGE,
          "ssvcSettings.heads_final",
          `Открытие голов при снижении (heads_final) должно быть меньше периода голов (${formatValue(headsPeriod)} с); получено ${formatValue(headsFinal, 1)}`
        );
      }
    }
  }
  const startDelay = settings.start_delay;
  if (startDelay !== void 0 && startDelay !== null) {
    if (!Number.isFinite(startDelay) || startDelay < 0 || startDelay > START_DELAY_MAX) {
      push(
        ISSUE_CODES.START_DELAY_RANGE,
        "ssvcSettings.start_delay",
        `Задержка старта должна быть числом 0…${START_DELAY_MAX} с; получено ${formatValue(startDelay)}`
      );
    }
  }
  const releaseTimer = settings.release_timer;
  const releaseSpeed = settings.release_speed;
  if (settings.extended_heads === 1 && Number.isFinite(releaseTimer) && releaseTimer > 0 && !(Number.isFinite(releaseSpeed) && releaseSpeed > 0)) {
    issues.push(createIssue(
      ISSUE_CODES.RELEASE_INCOMPLETE,
      `Сброс голов (release_timer=${formatValue(releaseTimer)} с) задан без скорости (release_speed=${formatValue(releaseSpeed)}): сброс не будет выполнен, и время сброса не добавлено в таймер голов`,
      { severity: "warning", field: "ssvcSettings.release_speed" }
    ));
  }
  if (settings.extended_heads === 1 && releaseSpeed !== void 0 && releaseSpeed !== null) {
    if (!Number.isFinite(releaseSpeed)) {
      push(
        ISSUE_CODES.RELEASE_SPEED_RANGE,
        "ssvcSettings.release_speed",
        `Скорость сброса (release_speed) должна быть конечным числом, с; получено ${formatValue(releaseSpeed)}`
      );
    } else if (releaseSpeed > 0) {
      const headsPeriod = getStagePeriod(settings, "heads");
      if (!isTenth(releaseSpeed)) {
        push(
          ISSUE_CODES.RELEASE_SPEED_RANGE,
          "ssvcSettings.release_speed",
          `Скорость сброса (release_speed) должна быть кратна 0.1 с; получено ${formatValue(releaseSpeed)}`
        );
      } else if (releaseSpeed > OPEN_MAX) {
        push(
          ISSUE_CODES.RELEASE_SPEED_RANGE,
          "ssvcSettings.release_speed",
          `Скорость сброса (release_speed) не может превышать ${OPEN_MAX} с; получено ${formatValue(releaseSpeed, 1)}`
        );
      } else if (isValidPeriod(headsPeriod) && roundTenth(releaseSpeed) >= headsPeriod) {
        push(
          ISSUE_CODES.RELEASE_SPEED_RANGE,
          "ssvcSettings.release_speed",
          `Скорость сброса (release_speed) должна быть меньше периода голов (${formatValue(headsPeriod)} с); получено ${formatValue(releaseSpeed, 1)}`
        );
      }
    }
  }
  for (const stage of SSVC_STAGE_KEYS) {
    const fraction = asObject(source[stage]);
    const flow = fraction.targetFlowMlh;
    if (flow !== void 0 && flow !== null && (!Number.isFinite(flow) || flow < 0)) {
      push(
        ISSUE_CODES.FLOW_INVALID,
        `${stage}.targetFlowMlh`,
        `Целевая скорость стадии ${SSVC_STAGE_LABELS[stage]} должна быть числом ≥ 0 мл/ч; получено ${formatValue(flow)}`
      );
    }
  }
  const heartsFraction = asObject(source.hearts);
  const manualHeartsFlow = heartsFraction.targetFlowMlh;
  const heartsAuto = !(Number.isFinite(manualHeartsFlow) && manualHeartsFlow > 0);
  if (heartsFraction.enabled && heartsAuto) {
    const targetR = heartsFraction.targetRefluxRatio;
    if (targetR !== void 0 && targetR !== null && (!Number.isFinite(targetR) || targetR <= 0)) {
      push(
        ISSUE_CODES.HEARTS_TARGET_R_RANGE,
        "hearts.targetRefluxRatio",
        `Целевое ФЧ тела для режима «Авто» должно быть числом > 0; получено ${formatValue(targetR)}`
      );
    }
  }
  const lateHeadsFraction = asObject(source.late_heads);
  const manualLateHeadsFlow = lateHeadsFraction.targetFlowMlh;
  const lateHeadsAuto = !(Number.isFinite(manualLateHeadsFlow) && manualLateHeadsFlow > 0);
  if (lateHeadsFraction.enabled && lateHeadsAuto) {
    const targetR = lateHeadsFraction.targetRefluxRatio;
    if (targetR !== void 0 && targetR !== null && (!Number.isFinite(targetR) || targetR <= 0)) {
      push(
        ISSUE_CODES.LATE_HEADS_TARGET_R_RANGE,
        "late_heads.targetRefluxRatio",
        `Целевое ФЧ подголовников для режима «Авто» должно быть числом > 0; получено ${formatValue(targetR)}`
      );
    }
  }
  if (asObject(source.tails).enabled) {
    const tailsStrength = asObject(source.tails).strengthPct;
    if (tailsStrength !== void 0 && tailsStrength !== null && (!Number.isFinite(tailsStrength) || tailsStrength <= 0 || tailsStrength > 100)) {
      push(
        ISSUE_CODES.TAILS_STRENGTH_RANGE,
        "tails.strengthPct",
        `Крепость хвостов должна быть числом больше 0 и не больше 100 % об.; получено ${formatValue(tailsStrength)}`
      );
    }
  }
  return issues;
}
function sanitizeFiniteNumbers(value, onInvalid, path = "") {
  if (typeof value === "number") {
    if (Number.isFinite(value)) {
      return value;
    }
    if (onInvalid) {
      onInvalid(path, value);
    }
    return 0;
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => sanitizeFiniteNumbers(item, onInvalid, `${path}[${index}]`));
  }
  if (value !== null && typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      return value;
    }
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = sanitizeFiniteNumbers(item, onInvalid, path ? `${path}.${key}` : key);
    }
    return result;
  }
  return value;
}
const COMPUTED_SSVC_SETTING_PATHS = /* @__PURE__ */ new Set([
  "ssvcSettings.heads",
  "ssvcSettings.heads[0]",
  "ssvcSettings.late_heads",
  "ssvcSettings.late_heads[0]",
  "ssvcSettings.hearts",
  "ssvcSettings.hearts[0]",
  "ssvcSettings.tails",
  "ssvcSettings.tails[0]",
  "ssvcSettings.heads_timer",
  "ssvcSettings.late_heads_timer",
  // Task 9/D3: `start_delay` модель выводит из стабилизации, это не вход
  // профиля (входное значение по-прежнему проверяется `START_DELAY_RANGE`).
  "ssvcSettings.start_delay"
]);
function stripFractionPeriod(profileRoot) {
  const out = { ...profileRoot };
  for (const stage of SSVC_STAGE_KEYS) {
    const fraction = out[stage];
    if (fraction !== null && typeof fraction === "object" && !Array.isArray(fraction)) {
      const rest = { ...fraction };
      delete rest.period;
      out[stage] = rest;
    }
  }
  return out;
}
function defaultSsvcSettingsForProfile() {
  return {
    valve_bw: [7e3, 12e3, 7e3],
    heads: [0, 120],
    late_heads: [0, 60],
    hearts: [0, 10],
    tails: [0, 2],
    hyst: 0.06,
    decrement: 0,
    sound: 0,
    pressure: 0,
    relay_inverted: 0,
    relay_autostart: 0,
    autoresume: 0,
    auto_mode: 0,
    heads_timer: 0,
    late_heads_timer: 0,
    hearts_timer: 0,
    tails_temp: 0,
    start_delay: 0,
    hearts_finish_temp: 0,
    parallel_v3: [],
    parallel_v1: [0, 0],
    parallel: [0, 0],
    hearts_temp_shift: false,
    hearts_pause: false,
    formula: 0,
    formula_start_temp: FORMULA_START_TEMP_DEFAULT,
    tank_mmhg: 0,
    predec: 0,
    extended_heads: 0,
    tp2_shift: 0,
    tp_filter: false,
    signal_tp1_control: 0,
    signal_inverted: 0,
    tp1_control_temp: 0,
    tp1_control_start: 0,
    stab_limit_time: 0,
    stab_limit_finish: 0,
    backlight: "off",
    release_speed: 0,
    release_timer: 0,
    heads_final: 0
  };
}
function createDefaultProfile() {
  return {
    powerKw: 2.5,
    volumeL: 18,
    strengthVol: 40,
    stabilizationMin: 20,
    heads: {
      percent: 3,
      enabled: true,
      targetCycles: 2,
      targetFlowMlh: 0
    },
    late_heads: {
      percent: 7,
      enabled: true,
      // «Авто»: скорость из мощности, а не фиксированные 150 мл/ч —
      // привязка к нагреву, как у тела (см. LATE_HEADS_TARGET_REFLUX_DEFAULT).
      targetFlowMlh: 0,
      targetRefluxRatio: LATE_HEADS_TARGET_REFLUX_DEFAULT
    },
    hearts: {
      percent: 75,
      enabled: true,
      targetFlowMlh: 2500,
      // D5: «Авто» (targetFlowMlh=0) — целевое ФЧ 3.5, а не весь пар (R=0).
      targetRefluxRatio: HEARTS_TARGET_REFLUX_DEFAULT
    },
    tails: {
      percent: 5,
      enabled: false,
      targetFlowMlh: 2500,
      // D4/Task 6: хвосты — не 96 %-продукт. Явная крепость по умолчанию;
      // `ssvcSettings.tails_temp > 0` перекрывает её кривой кипения куба.
      strengthPct: TAILS_STRENGTH_DEFAULT
    },
    ssvcSettings: defaultSsvcSettingsForProfile(),
    /**
     * Планирование «Авто 92+»: ожидаемая ТД2 первого предекремента.
     * Не настройка контроллера — только вход оценки калькулятора.
     * 93 °C — середина рекомендуемого руководством диапазона 92…94 °C.
     */
    planning: {
      firstPredecTd2: FIRST_PREDEC_TD2_DEFAULT
    },
    openConnectRelayRules: {
      schemaVersion: 1,
      rules: []
    }
  };
}
class DistillationCycleModel {
  constructor() {
    // Греческие «rho» и удельные теплоты — в constants.js/physics.js.
    __publicField(this, "RHO_ETHANOL", RHO_ETHANOL);
  }
  // --- Физика пара и кипения: тонкие обёртки над physics.js ---
  calculateVaporStrength(b) {
    return calculateVaporStrength(b);
  }
  calculateBoilingTemp(b) {
    return calculateBoilingTemp(b);
  }
  // Теплоты испарения зависят от температуры — свободные члены в constants.js
  getLWater(temp) {
    return getLWater(temp);
  }
  getLEthanol(temp) {
    return getLEthanol(temp);
  }
  /**
   * Перевод объемной доли (0.0-1.0) в массовую.
   * Используется для расчета теплоты испарения смеси.
   */
  volToMassFraction(volFraction) {
    return volToMassFraction(volFraction);
  }
  /**
   * Расчет КПН (коэффициент паровой нагрузки) — отношение объёма КОНДЕНСАТА
   * (жидкостного эквивалента пара) к скорости отбора, то же число, что
   * `refluxRatio` (A2/T2, T8-2).
   */
  calculateRefluxRatio(volVaporPerHour, drawRateMlH) {
    return calculateRefluxRatio(volVaporPerHour, drawRateMlH);
  }
  /**
   * Вычисляет физические свойства пара заданной крепости (для стадий плана —
   * крепость продукта 96 %, для хвостов — их крепость; D1/T2).
   * `volVaporPerHour` — объём КОНДЕНСАТА (жидкостный эквивалент пара), см.
   * physics.getVaporPhysics (T8-2). Централизованное место для физических
   * расчетов.
   */
  getVaporPhysics(vaporStrengthPct, powerWatts) {
    return getVaporPhysics(vaporStrengthPct, powerWatts);
  }
  /**
   * Находит спиртуозность в кубе (vol %) для заданной температуры кипения.
   * Использует итерационный поиск (метод бисекции).
   */
  findStrengthByTemp(targetTemp) {
    return findStrengthByTemp(targetTemp);
  }
  /**
   * Полный расчёт процесса.
   *
   * Композиция: валидация входа → расчёт плана → сборка результата → проверка
   * конечности чисел. Пары `[open, period]` и таймеры отдаются только тогда,
   * когда весь результат конечен и ошибок нет; иначе в `ssvcSettings` остаются
   * санитизированные входные значения, а причина — в `analytics.issues`.
   * Входной профиль не мутируется.
   *
   * Политика issues при нечисловом выходе (F3/F5/F6): ошибки входа сообщаются
   * всегда. Производные числа (`analytics.*` и вычисленные `ssvcSettings.*`)
   * при уже невалидном входе санитизируются молча — это следствия, а не
   * отдельные поля формы. Поля входа, не покрытые валидацией Task 1 (например
   * `heads.percent`: проверяется только сумма включённых фракций), всё равно
   * сообщаются. При валидном входе
   * `analytics` агрегируются в одну issue, а вычисленные настройки — в одну
   * с текстом «отброшены, возвращены входные настройки» (их и правда
   * отбрасывают при `feasible=false`).
   */
  calculateProcess(profile) {
    const source = asObject(profile);
    const issues = [];
    validateProfileInput(source, issues);
    const inputInvalid = hasErrors(issues);
    const plan = buildPlan(source);
    issues.push(...plan.issues);
    const profileRoot = stripFractionPeriod({ ...source });
    const inputSettings = asObject(profileRoot.ssvcSettings);
    const draft = {
      ...profileRoot,
      // Канонические секунды стабилизации и синхронные минуты для старых
      // потребителей: `stabilizationSec` — точный источник, минуты —
      // совместимое представление (может быть дробным, например 20.5).
      stabilizationSec: plan.analytics.stabilizationSec,
      stabilizationMin: plan.analytics.stabilizationSec / 60,
      hearts: {
        ...asObject(profileRoot.hearts),
        percent: plan.heartsPercent
      },
      ssvcSettings: { ...inputSettings, ...plan.settingsOverrides },
      analytics: plan.analytics
    };
    const invalidFields = [];
    const sanitized = sanitizeFiniteNumbers(draft, (field) => invalidFields.push(field));
    const isAnalyticsField = (field) => field === "analytics" || field.startsWith("analytics.");
    const isComputedSettingsField = (field) => field === "ssvcSettings" || COMPUTED_SSVC_SETTING_PATHS.has(field);
    const inputErrorFields = new Set(issues.map((issue) => issue.field).filter(Boolean));
    for (const field of invalidFields) {
      if (isAnalyticsField(field) || isComputedSettingsField(field)) {
        continue;
      }
      if (inputInvalid && inputErrorFields.has(field)) {
        continue;
      }
      issues.push(createIssue(
        ISSUE_CODES.OUTPUT_NOT_FINITE,
        `Расчёт дал нечисловое значение в ${field}; заменено на 0`,
        { field }
      ));
    }
    const analyticsFields = invalidFields.filter(isAnalyticsField);
    const computedSettingsFields = invalidFields.filter(isComputedSettingsField);
    if (!inputInvalid) {
      if (analyticsFields.length > 0) {
        issues.push(createIssue(
          ISSUE_CODES.OUTPUT_NOT_FINITE,
          `Расчёт дал нечисловые значения в analytics (полей: ${analyticsFields.length}); заменены на 0`,
          { field: "analytics" }
        ));
      }
      if (computedSettingsFields.length > 0) {
        issues.push(createIssue(
          ISSUE_CODES.OUTPUT_NOT_FINITE,
          `Вычисленные настройки содержат нечисловые значения (полей: ${computedSettingsFields.length}); они отброшены, возвращены входные настройки`,
          { field: "ssvcSettings" }
        ));
      }
    }
    const allIssues = dedupeIssues(issues);
    const feasible = !hasErrors(allIssues);
    if (!feasible) {
      sanitized.ssvcSettings = sanitizeFiniteNumbers(inputSettings);
    }
    sanitized.analytics.issues = allIssues;
    sanitized.analytics.feasible = feasible;
    return sanitized;
  }
}
function periodOr(settings, stage, fallback) {
  const period = getStagePeriod(settings, stage);
  return Number.isFinite(period) && period > 0 ? period : fallback;
}
function requiredOpenSeconds(flowMlh, bwMlh, periodSec) {
  if (!(bwMlh > 0) || !(periodSec > 0)) {
    return 0;
  }
  return flowMlh / bwMlh * periodSec;
}
function quantizeTimer(rawSec, enabled) {
  if (!enabled) {
    return 0;
  }
  if (!Number.isFinite(rawSec)) {
    return rawSec;
  }
  if (rawSec <= 0) {
    return 0;
  }
  return Math.max(TIMER_STEP, Math.round(rawSec / TIMER_STEP) * TIMER_STEP);
}
function checkPairOpen(issues, stage, requiredOpen, periodSec, bwMlh) {
  if (!(bwMlh > 0) || !isValidPeriod(periodSec) || !Number.isFinite(requiredOpen)) {
    return;
  }
  const field = `ssvcSettings.${stage}[0]`;
  const limit = Math.min(periodSec, OPEN_MAX);
  const open = Number(requiredOpen.toFixed(1));
  if (requiredOpen > 0 && open === 0) {
    issues.push(createIssue(
      ISSUE_CODES.OPEN_BELOW_RESOLUTION,
      `Для стадии ${SSVC_STAGE_LABELS[stage]} требуется открытие ${formatValue(requiredOpen, 2)} с, но пара кодируется с шагом ${OPEN_STEP} с и округляется до 0.0 с — клапан не откроется, фактический отбор будет нулевым`,
      { severity: "warning", field }
    ));
  }
  if (requiredOpen > limit + 1e-9) {
    issues.push(createIssue(
      ISSUE_CODES.OPEN_EXCEEDS_LIMIT,
      `Для стадии ${SSVC_STAGE_LABELS[stage]} нужно открытие клапана ${formatValue(requiredOpen, 2)} с, а пара [open, period] допускает не больше min(${formatValue(periodSec)}, ${OPEN_MAX}) = ${formatValue(limit)} с; фактический отбор будет другим — пара не может быть исполнена`,
      { field }
    ));
  }
}
function checkTimerRange(issues, stage, rawSec, enabled) {
  if (enabled && Number.isFinite(rawSec) && rawSec > TIMER_MAX) {
    issues.push(createIssue(
      ISSUE_CODES.TIMER_OUT_OF_RANGE,
      // F6: фактическое значение, а не округлённое до 86400 в тексте.
      `Таймер стадии ${SSVC_STAGE_LABELS[stage]} — ${formatValue(rawSec, 2)} с, больше допустимых ${TIMER_MAX} с (сутки); этап не помещается в контракт устройства`,
      { field: `ssvcSettings.${stage}_timer` }
    ));
  }
}
function cubeStrengthPercent(alcoholMl, volumeL) {
  return alcoholMl / (volumeL * 1e3) * 100;
}
const FRACTION_SUM_EPSILON = 1e-9;
function enabledFractionPercentSum(profile) {
  let sum = 0;
  for (const stage of SSVC_STAGE_KEYS) {
    const fraction = asObject(profile[stage]);
    if (fraction.enabled && Number.isFinite(fraction.percent)) {
      sum += fraction.percent;
    }
  }
  return sum;
}
function unplannedAnalytics(profile, stabSec) {
  return {
    totalAS: Math.round(profile.volumeL * 1e3 * (profile.strengthVol / 100)),
    boilingTemp: Number(calculateBoilingTemp(profile.strengthVol).toFixed(2)),
    stabilizationSec: Math.round(stabSec),
    residueMl: Math.round(profile.volumeL * 1e3),
    residualFortress: Number(Number(profile.strengthVol).toFixed(1)),
    oneCycleTime: 0,
    // D6: аддитивный alias `oneCycleTime` (совместимость внешних потребителей).
    fullEvaporationTime: 0,
    flows: {
      heads: 0,
      heads_release: 0,
      heads_final: 0,
      late_heads: 0,
      hearts: 0,
      hearts_avg: 0,
      hearts_final: 0,
      tails: 0
    },
    fractions: {
      releaseMl: 0,
      headsMl: 0,
      lateHeadsMl: 0,
      heartsMl: 0,
      tailsMl: 0
    },
    timers: {
      heads: 0,
      late_heads: 0,
      hearts: 0,
      tails: 0,
      total_process: 0
    },
    refluxRatio: {
      heads: 0,
      late_heads: 0,
      hearts: 0,
      tails: 0
    },
    // A2/T2: единственное публичное имя КПН — `kpn`; `refluxRatio` оставлен
    // как совместимый синоним с теми же значениями.
    kpn: {
      heads: 0,
      late_heads: 0,
      hearts: 0,
      tails: 0
    }
  };
}
function unplannedResult(profile, hearts, stabSec, issues) {
  return {
    issues,
    heartsPercent: Number.isFinite(hearts.percent) ? hearts.percent : 0,
    settingsOverrides: {},
    analytics: unplannedAnalytics(profile, stabSec)
  };
}
function productVolumeFromAS(asMl, strengthFraction) {
  return asMl / strengthFraction;
}
function resolveTailsStrengthFraction(tails, settings) {
  const tailsTemp = settings.tails_temp;
  if (Number.isFinite(tailsTemp) && tailsTemp >= T_AZEOTROPE && tailsTemp <= TAILS_TEMP_MAX && findStrengthByTemp(tailsTemp) > 0) {
    return findStrengthByTemp(tailsTemp) / 100;
  }
  const strengthPct = tails.strengthPct;
  if (Number.isFinite(strengthPct) && strengthPct > 0 && strengthPct <= 100) {
    return Math.min(strengthPct, AZEOTROPE) / 100;
  }
  return TAILS_STRENGTH_DEFAULT / 100;
}
function buildPlan(source) {
  const profile = asObject(source);
  const settings = asObject(profile.ssvcSettings);
  const planIssues = [];
  const heads = asObject(profile.heads);
  const lateHeads = asObject(profile.late_heads);
  const hearts = asObject(profile.hearts);
  const tails = asObject(profile.tails);
  const lateHeadsEnabled = Boolean(lateHeads.enabled);
  const tailsEnabled = Boolean(tails.enabled);
  const headsEnabled = Boolean(heads.enabled);
  const heartsEnabled = Boolean(hearts.enabled);
  const extendedHeads = settings.extended_heads === 1;
  const netPowerWatts = profile.powerKw * 1e3;
  const stabSec = resolveStabilizationSeconds(profile);
  const stabilizationSec = Math.round(stabSec);
  const enabledPercentSum = enabledFractionPercentSum(profile);
  if (enabledPercentSum > 100 + FRACTION_SUM_EPSILON) {
    planIssues.push(createIssue(
      ISSUE_CODES.FRACTION_SUM_EXCEEDS_100,
      `Сумма процентов включённых фракций ${formatValue(enabledPercentSum, 2)} % от АС больше 100 %: план отобрал бы больше спирта, чем есть в кубе. Уменьшите проценты или выключите лишние фракции`,
      { field: "fractions" }
    ));
    return unplannedResult(profile, hearts, stabSec, planIssues);
  }
  if (!(netPowerWatts > 0)) {
    return unplannedResult(profile, hearts, stabSec, planIssues);
  }
  let currentStrengthVol = profile.strengthVol;
  let currentVolumeL = profile.volumeL;
  let totalAS_ml = currentVolumeL * 1e3 * (currentStrengthVol / 100);
  const initialTotalAS = totalAS_ml;
  const physicsTop = getVaporPhysics(PRODUCT_STRENGTH * 100, netPowerWatts);
  const capacities = resolveValveCapacities(settings);
  const bw_heads = capacities.heads;
  const bw_late = capacities.late_heads;
  const bw_tails = capacities.tails;
  const bw_body = capacities.hearts;
  const headsCyclePeriod = periodOr(settings, "heads", 10);
  const lateHeadsPeriod = periodOr(settings, "late_heads", 0);
  const heartsPeriod = periodOr(settings, "hearts", 0);
  const tailsPeriod = periodOr(settings, "tails", 0);
  let totalHeadsAS = 0;
  let totalHeadsProductMl = 0;
  let releaseMl = 0;
  let releaseFlowMlh = 0;
  let headsStartFlowMlh = 0;
  let headsFinalFlowMlh = 0;
  let headsTimerSec = 0;
  let headsOpenTime = 0;
  let headRefluxRatio = 0;
  let oneCycleSec_heads = 0;
  if (headsEnabled) {
    totalHeadsAS = initialTotalAS * heads.percent / 100;
    totalHeadsProductMl = productVolumeFromAS(totalHeadsAS, PRODUCT_STRENGTH);
    const rawReleaseTimer = settings.release_timer;
    const releaseTimerSec = Number.isFinite(rawReleaseTimer) && rawReleaseTimer > 0 ? rawReleaseTimer : 0;
    const rawReleaseSpeed = settings.release_speed;
    const releaseOpenSec = Number.isFinite(rawReleaseSpeed) && rawReleaseSpeed > 0 ? rawReleaseSpeed : 0;
    const rawHeadsFinal = settings.heads_final;
    const headsFinalRequested = Number.isFinite(rawHeadsFinal) && rawHeadsFinal > 0 ? rawHeadsFinal : 0;
    if (!extendedHeads && (releaseTimerSec > 0 || releaseOpenSec > 0 || headsFinalRequested > 0)) {
      planIssues.push(createIssue(
        ISSUE_CODES.EXTENDED_HEADS_DISABLED,
        `«Сброс и снижение» выключено (extended_heads=0): release_timer/release_speed/heads_final не учитываются в расчёте голов. Включите extended_heads=1 или очистите эти поля`,
        { severity: "warning", field: "ssvcSettings.extended_heads" }
      ));
    }
    const releaseActive = extendedHeads && releaseTimerSec > 0 && releaseOpenSec > 0;
    const rTimer = releaseActive ? releaseTimerSec : 0;
    const rOpen = releaseActive ? releaseOpenSec : 0;
    const hFinal = extendedHeads ? headsFinalRequested : 0;
    const alcoholMassG = initialTotalAS * RHO_ETHANOL;
    const totalVaporMassPerSec = netPowerWatts > 0 ? netPowerWatts / 1e3 / physicsTop.lMix : 0;
    const alcoholVaporMassPerSecG = totalVaporMassPerSec * physicsTop.strengthMass * 1e3;
    oneCycleSec_heads = alcoholVaporMassPerSecG > 0 ? alcoholMassG / alcoholVaporMassPerSecG : 0;
    releaseFlowMlh = rOpen / headsCyclePeriod * bw_heads;
    releaseMl = releaseFlowMlh * rTimer / 3600;
    if (heads.targetFlowMlh && heads.targetFlowMlh > 0) {
      headsStartFlowMlh = heads.targetFlowMlh;
    } else {
      const cycles = heads.targetCycles || 2;
      const targetTotalTimeSec = Math.max(1, oneCycleSec_heads * cycles);
      const remainingToCollect = Math.max(0, totalHeadsProductMl - releaseMl);
      headsStartFlowMlh = remainingToCollect * 3600 / Math.max(1, targetTotalTimeSec - rTimer);
    }
    headsOpenTime = requiredOpenSeconds(headsStartFlowMlh, bw_heads, headsCyclePeriod);
    checkPairOpen(planIssues, "heads", headsOpenTime, getStagePeriod(settings, "heads"), bw_heads);
    headsFinalFlowMlh = hFinal > 0 ? hFinal / headsCyclePeriod * bw_heads : headsStartFlowMlh;
    const headsPeriod = getStagePeriod(settings, "heads");
    const headsFinalStaticallyInvalid = hFinal > OPEN_MAX || isValidPeriod(headsPeriod) && hFinal >= headsPeriod;
    if (headsFinalStaticallyInvalid) {
      headsFinalFlowMlh = headsStartFlowMlh;
    } else if (hFinal > 0 && headsStartFlowMlh > 0 && headsOpenTime > 0 && hFinal >= headsOpenTime) {
      planIssues.push(createIssue(
        ISSUE_CODES.HEADS_FINAL_RANGE,
        `Открытие голов при снижении (heads_final=${formatValue(hFinal, 1)} с) не меньше требуемого открытия в начале отбора (${formatValue(headsOpenTime, 2)} с): это не снижение, а рост скорости. Снижение не применяется — финальная скорость равна стартовой`,
        { severity: "warning", field: "ssvcSettings.heads_final" }
      ));
      headsFinalFlowMlh = headsStartFlowMlh;
    }
    let mainHeadsTimerSec = 0;
    const remainingVolMl = Math.max(0, totalHeadsProductMl - releaseMl);
    if (remainingVolMl > 0) {
      if (hFinal > 0 && headsFinalFlowMlh < headsStartFlowMlh) {
        const avgFlowMlh = (headsStartFlowMlh + headsFinalFlowMlh) / 2;
        mainHeadsTimerSec = remainingVolMl / avgFlowMlh * 3600;
      } else {
        mainHeadsTimerSec = remainingVolMl / headsStartFlowMlh * 3600;
      }
    }
    headsTimerSec = rTimer + mainHeadsTimerSec;
    headRefluxRatio = calculateRefluxRatio(physicsTop.volVaporPerHour, headsStartFlowMlh);
    totalAS_ml -= totalHeadsAS;
    currentVolumeL -= totalHeadsProductMl / 1e3;
    currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
  }
  let lateHeadsTimerSec = 0, lateHeadsOpenTime = 0, lateHeadsFlow = 0;
  let lateHeadsAS = 0, lateHeadsProductMl = 0, lateHeadsRefluxRatio = 0;
  if (lateHeadsEnabled) {
    const lateTargetFlow = lateHeads.targetFlowMlh;
    const targetInvalid = lateTargetFlow !== void 0 && lateTargetFlow !== null && (!Number.isFinite(lateTargetFlow) || lateTargetFlow < 0);
    const rawLateTargetR = lateHeads.targetRefluxRatio;
    const lateTargetR = Number.isFinite(rawLateTargetR) && rawLateTargetR > 0 ? rawLateTargetR : LATE_HEADS_TARGET_REFLUX_DEFAULT;
    const autoFlow = physicsTop.volVaporPerHour * 1e3 / (lateTargetR + 1);
    const candidateFlow = Number.isFinite(lateTargetFlow) && lateTargetFlow > 0 ? lateTargetFlow : autoFlow;
    const canDraw = !targetInvalid && candidateFlow > 0 && bw_late > 0;
    if (canDraw) {
      lateHeadsAS = initialTotalAS * (lateHeads.percent / 100);
      lateHeadsProductMl = productVolumeFromAS(lateHeadsAS, PRODUCT_STRENGTH);
      lateHeadsFlow = candidateFlow;
      lateHeadsTimerSec = lateHeadsFlow > 0 ? lateHeadsProductMl / lateHeadsFlow * 3600 : 0;
      lateHeadsOpenTime = requiredOpenSeconds(lateHeadsFlow, bw_late, lateHeadsPeriod);
      checkPairOpen(planIssues, "late_heads", lateHeadsOpenTime, getStagePeriod(settings, "late_heads"), bw_late);
      lateHeadsRefluxRatio = calculateRefluxRatio(physicsTop.volVaporPerHour, lateHeadsFlow);
      totalAS_ml -= lateHeadsAS;
      currentVolumeL -= lateHeadsProductMl / 1e3;
      currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
    }
  }
  let heartsProductMl = 0;
  let heartsDrawnMl = 0;
  let formulaAnalytics;
  let calculatedHeartsPercent = Number.isFinite(hearts.percent) ? hearts.percent : 0;
  let heartsInitialSpeed = 0;
  let heartsAverageSpeed = 0;
  let heartsFinalSpeed = 0;
  let heartsTimerSec = 0;
  let heartsOpenTime = 0;
  let heartsRefluxRatio = 0;
  const finishTemp = settings.hearts_finish_temp;
  const hasFinishTemp = Number.isFinite(finishTemp) && finishTemp > 0;
  if (heartsEnabled) {
    if (hasFinishTemp) {
      const targetCubeStrength = findStrengthByTemp(finishTemp) / 100;
      const targetResidualAS = currentVolumeL * 1e3 * targetCubeStrength;
      const targetDenominator = PRODUCT_STRENGTH - targetCubeStrength;
      const targetAvailableAS = totalAS_ml - targetResidualAS;
      if (!(targetDenominator > 0)) {
        planIssues.push(createIssue(
          ISSUE_CODES.HEARTS_TARGET_UNREACHABLE,
          `Температура завершения тела ${finishTemp} °C соответствует крепости куба ${formatValue(targetCubeStrength * 100, 1)} % — не меньше крепости продукта ${PRODUCT_STRENGTH * 100} %; объём тела не определён`,
          { field: "ssvcSettings.hearts_finish_temp" }
        ));
      } else if (targetAvailableAS < 0) {
        planIssues.push(createIssue(
          ISSUE_CODES.HEARTS_TARGET_UNREACHABLE,
          `Крепость при T=${finishTemp} °C (${formatValue(targetCubeStrength * 100, 1)} %) выше крепости куба к началу тела (${formatValue(currentStrengthVol, 1)} %); тело не может её достичь — объём тела не определён`,
          { field: "ssvcSettings.hearts_finish_temp" }
        ));
      } else {
        heartsProductMl = targetAvailableAS / targetDenominator;
        calculatedHeartsPercent = Number((heartsProductMl * PRODUCT_STRENGTH / initialTotalAS * 100).toFixed(1));
      }
    } else {
      const heartsAS = initialTotalAS * hearts.percent / 100;
      heartsProductMl = productVolumeFromAS(heartsAS, PRODUCT_STRENGTH);
    }
    const formula = settings.formula;
    const isFormulaEnabled = Number.isFinite(formula) && formula > 0;
    const rawFormulaStart = settings.formula_start_temp;
    const formulaStartUnset = rawFormulaStart === void 0 || rawFormulaStart === null || rawFormulaStart === 0;
    let formulaStart = 0;
    if (isFormulaEnabled) {
      formulaStart = formulaStartTempForMode(formula, rawFormulaStart);
      if (formula !== 2 && formulaStartUnset) {
        planIssues.push(createIssue(
          ISSUE_CODES.FORMULA_START_ASSUMED,
          `formula_start_temp не задана (0): принято ${FORMULA_START_TEMP_MIN} °C по контракту устройства`,
          { severity: "warning", field: "ssvcSettings.formula_start_temp" }
        ));
      }
    }
    const firstPredecTd2 = clampFirstPredecTd2(
      asObject(profile.planning).firstPredecTd2,
      formulaStart
    );
    const predecWorks = predecState$1(settings.predec, settings.hyst) === "ok";
    if (formula === 2 && !predecWorks) {
      planIssues.push(createIssue(
        ISSUE_CODES.FORMULA_AUTO_MODE,
        "«Авто 92+» без предекремента: скорость не снижается заранее — первая ступенька сработает в момент остановки и будет резкой. Для упреждения включите предекремент (0,07 °C при гистерезисе ≥ 0,12 °C, 0,13 °C — ≥ 0,18 °C)",
        { severity: "warning", field: "ssvcSettings.formula" }
      ));
    }
    const heartsTargetFlow = hearts.targetFlowMlh;
    const rawTargetR = hearts.targetRefluxRatio;
    const targetR = Number.isFinite(rawTargetR) && rawTargetR > 0 ? rawTargetR : HEARTS_TARGET_REFLUX_DEFAULT;
    heartsInitialSpeed = Number.isFinite(heartsTargetFlow) && heartsTargetFlow > 0 ? heartsTargetFlow : physicsTop.volVaporPerHour * 1e3 / (targetR + 1);
    heartsAverageSpeed = heartsInitialSpeed;
    heartsFinalSpeed = heartsInitialSpeed;
    const heartsSimulation = simulateHearts({
      productMl: heartsProductMl,
      startVolumeL: currentVolumeL,
      startTotalASml: totalAS_ml,
      initialSpeedMlh: heartsInitialSpeed,
      formulaMode: isFormulaEnabled ? formula : 0,
      formulaStart,
      firstPredecTd2,
      predecWorks,
      finishTd2: hasFinishTemp ? finishTemp : 0
    });
    heartsDrawnMl = heartsSimulation.drawnMl;
    heartsAverageSpeed = heartsSimulation.averageSpeed;
    heartsFinalSpeed = heartsSimulation.finalSpeed;
    heartsTimerSec = heartsSimulation.timerSec;
    if (hasFinishTemp && heartsProductMl > 0) {
      calculatedHeartsPercent = Number(
        (heartsDrawnMl * PRODUCT_STRENGTH / initialTotalAS * 100).toFixed(1)
      );
    }
    formulaAnalytics = buildFormulaAnalytics({
      mode: isFormulaEnabled ? formula : 0,
      formulaStart,
      firstPredecTd2,
      initialSpeed: heartsInitialSpeed,
      averageSpeed: heartsAverageSpeed,
      predecWorks,
      // Ступеньку обещаем только если тело реально до неё дошло.
      holdReached: heartsSimulation.holdReached
    });
    heartsOpenTime = requiredOpenSeconds(heartsInitialSpeed, bw_body, heartsPeriod);
    checkPairOpen(planIssues, "hearts", heartsOpenTime, getStagePeriod(settings, "hearts"), bw_body);
    heartsRefluxRatio = calculateRefluxRatio(physicsTop.volVaporPerHour, heartsInitialSpeed);
    totalAS_ml -= heartsDrawnMl * PRODUCT_STRENGTH;
    currentVolumeL -= heartsDrawnMl / 1e3;
    currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
  }
  const tailsStrength = resolveTailsStrengthFraction(tails, settings);
  const physicsTails = getVaporPhysics(tailsStrength * 100, netPowerWatts);
  const tailsTemp = settings.tails_temp;
  if (tailsEnabled && Number.isFinite(tailsTemp) && tailsTemp > 0) {
    const effectivePct = formatValue(tailsStrength * 100, 1);
    const inTemperatureRange = tailsTemp >= T_AZEOTROPE && tailsTemp <= TAILS_TEMP_MAX;
    if (!inTemperatureRange) {
      planIssues.push(createIssue(
        ISSUE_CODES.TAILS_TEMP_RANGE,
        `Температура завершения хвостов ${formatValue(tailsTemp, 1)} °C вне рабочего диапазона ${T_AZEOTROPE}…${TAILS_TEMP_MAX} °C: кривая кипения клампит крепость (ниже ${T_AZEOTROPE} °C — к азеотропу 97.17 %, при 100 °C и выше — к 0). Крепость хвостов взята из tails.strengthPct (по умолчанию 45 %): ${effectivePct} %`,
        { severity: "warning", field: "ssvcSettings.tails_temp" }
      ));
    } else if (!(findStrengthByTemp(tailsTemp) > 0)) {
      planIssues.push(createIssue(
        ISSUE_CODES.TAILS_STRENGTH_RANGE,
        `Температура завершения хвостов ${formatValue(tailsTemp, 1)} °C не даёт крепости продукта: при 100 °C и выше спирта в паре нет, объём был бы бесконечным. Крепость хвостов взята из tails.strengthPct (по умолчанию 45 %): ${effectivePct} %`,
        { severity: "warning", field: "ssvcSettings.tails_temp" }
      ));
    }
  }
  const tailsAS = tailsEnabled ? initialTotalAS * tails.percent / 100 : 0;
  const tailsProductMl = tailsEnabled ? productVolumeFromAS(tailsAS, tailsStrength) : 0;
  const tailsTargetFlow = tails.targetFlowMlh;
  const tailsCandidateFlow = Number.isFinite(tailsTargetFlow) && tailsTargetFlow > 0 ? tailsTargetFlow : bw_tails;
  const tailsCanDraw = tailsCandidateFlow > 0 && bw_tails > 0;
  const tailsActive = tailsEnabled && tailsCanDraw;
  const tailsFlow = tailsActive ? tailsCandidateFlow : 0;
  const tailsTimerSec = tailsActive ? tailsProductMl / tailsFlow * 3600 : 0;
  const tailsOpenTime = tailsEnabled ? requiredOpenSeconds(tailsCandidateFlow, bw_tails, tailsPeriod) : 0;
  if (tailsActive) {
    checkPairOpen(planIssues, "tails", tailsOpenTime, getStagePeriod(settings, "tails"), bw_tails);
  }
  const tailsRefluxRatio = tailsActive ? calculateRefluxRatio(physicsTails.volVaporPerHour, tailsFlow) : 0;
  if (tailsActive) {
    totalAS_ml -= tailsAS;
    currentVolumeL -= tailsProductMl / 1e3;
  }
  currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
  const inputVolumeValid = Number.isFinite(profile.volumeL) && profile.volumeL > 0;
  const inputStrengthValid = Number.isFinite(profile.strengthVol) && profile.strengthVol >= 0 && profile.strengthVol <= AZEOTROPE;
  const asBelowZero = inputVolumeValid && inputStrengthValid && Number.isFinite(totalAS_ml) && totalAS_ml < -1e-6;
  const volumeNotPositive = inputVolumeValid && Number.isFinite(currentVolumeL) && currentVolumeL <= 0;
  if (asBelowZero || volumeNotPositive) {
    planIssues.push(createIssue(
      ISSUE_CODES.RESIDUAL_NEGATIVE,
      `Остаток в кубе отрицательный или пустой: АС ${formatValue(totalAS_ml, 1)} мл, объём ${formatValue(currentVolumeL * 1e3, 1)} мл — план отбирает больше, чем есть`,
      { field: "analytics.residualFortress" }
    ));
  }
  const headsTimerValue = quantizeTimer(headsTimerSec, headsEnabled);
  checkTimerRange(planIssues, "heads", headsTimerSec, headsEnabled);
  const lateHeadsTimerValue = quantizeTimer(lateHeadsTimerSec, lateHeadsEnabled);
  checkTimerRange(planIssues, "late_heads", lateHeadsTimerSec, lateHeadsEnabled);
  const headsDisplaySec = headsTimerValue + stabilizationSec;
  const heartsTimerDisplay = heartsEnabled ? Math.round(heartsTimerSec) : 0;
  const tailsTimerDisplay = tailsEnabled ? Math.round(tailsTimerSec) : 0;
  const totalProcessSec = headsDisplaySec + lateHeadsTimerValue + heartsTimerDisplay + tailsTimerDisplay;
  const roundReflux = (value) => Math.round(value * 100) / 100;
  const refluxValues = {
    heads: roundReflux(headRefluxRatio),
    late_heads: roundReflux(lateHeadsRefluxRatio),
    hearts: roundReflux(heartsRefluxRatio),
    // C2/T6-F3: выключенная (или неотбирающая) стадия хвостов даёт 0, а не
    // «отбор выключен» 999: аналитика не показывает КПН этапа, которого нет.
    tails: roundReflux(tailsRefluxRatio)
  };
  return {
    issues: planIssues,
    // Выключенное тело не пересчитывается: возвращаем вход, а не 0
    // (0 означал бы «тело 0 %» вместо «стадия выключена»).
    heartsPercent: heartsEnabled && hasFinishTemp ? calculatedHeartsPercent : hearts.percent,
    settingsOverrides: {
      heads: encodePair(headsOpenTime, headsCyclePeriod),
      late_heads: encodePair(lateHeadsOpenTime, lateHeadsPeriod),
      hearts: encodePair(heartsOpenTime, heartsPeriod),
      tails: encodePair(tailsOpenTime, tailsPeriod),
      heads_timer: headsTimerValue,
      late_heads_timer: lateHeadsTimerValue,
      // D3-A: стабилизация на устройстве — это `start_delay`, отдельно
      // от `heads_timer`. Валидация гарантирует `stabilizationSec ≤ 18000`,
      // поэтому значение всегда влезает в лимит устройства; вычисляется
      // в одном месте, чтобы редактор и MCP не разошлись.
      start_delay: stabilizationSec
    },
    analytics: {
      totalAS: Math.round(initialTotalAS),
      boilingTemp: Number(calculateBoilingTemp(profile.strengthVol).toFixed(2)),
      stabilizationSec,
      residueMl: Math.round(currentVolumeL * 1e3),
      residualFortress: Number(currentStrengthVol.toFixed(1)),
      oneCycleTime: Math.round(oneCycleSec_heads),
      // D6: аддитивный alias `oneCycleTime` — не переименование (совместимость).
      fullEvaporationTime: Math.round(oneCycleSec_heads),
      flows: {
        heads: Math.round(headsStartFlowMlh),
        heads_release: Math.round(releaseFlowMlh),
        heads_final: Math.round(headsFinalFlowMlh),
        late_heads: Math.round(lateHeadsFlow),
        hearts: Math.round(heartsInitialSpeed),
        hearts_avg: Math.round(heartsAverageSpeed),
        hearts_final: Math.round(heartsFinalSpeed),
        tails: Math.round(tailsFlow)
      },
      fractions: {
        releaseMl: Number(releaseMl.toFixed(2)),
        headsMl: Math.round(totalHeadsProductMl),
        lateHeadsMl: Math.round(lateHeadsProductMl),
        heartsMl: Math.round(heartsDrawnMl),
        tailsMl: Math.round(tailsProductMl)
      },
      timers: {
        heads: headsDisplaySec,
        late_heads: lateHeadsTimerValue,
        hearts: heartsTimerDisplay,
        tails: tailsTimerDisplay,
        total_process: totalProcessSec
      },
      refluxRatio: refluxValues,
      kpn: { ...refluxValues },
      // Оценка формулы/«Авто 92+»: только когда режим реально влияет на
      // скорость. Для formula=0 поля нет — нечего оценивать.
      ...formulaAnalytics ? { formula: formulaAnalytics } : {}
    }
  };
}
function deepClone(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (obj instanceof Date) {
    return new Date(obj.getTime());
  }
  if (Array.isArray(obj)) {
    const arrCopy = [];
    for (const item of obj) {
      arrCopy.push(deepClone(item));
    }
    return arrCopy;
  }
  const objCopy = {};
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      objCopy[key] = deepClone(obj[key]);
    }
  }
  return objCopy;
}
const PREDEC_MIN_HYSTERESIS = {
  7: 0.12,
  13: 0.18
};
const EPSILON = 1e-9;
function minHysteresisFor(predec) {
  if (predec === 7 || predec === 13) return PREDEC_MIN_HYSTERESIS[predec];
  return null;
}
function predecState(predec, hyst) {
  if (predec !== 7 && predec !== 13) return "off";
  if (typeof hyst !== "number" || !Number.isFinite(hyst)) return "unknown";
  const min = PREDEC_MIN_HYSTERESIS[predec];
  return hyst + EPSILON >= min ? "ok" : "hysteresis-too-small";
}
function predecWillWork(predec, hyst) {
  return predecState(predec, hyst) === "ok";
}
function predecLabel(predec) {
  if (predec === 7) return "0,07 °C";
  if (predec === 13) return "0,13 °C";
  return "Выкл";
}
const CALC_ROOT_SELECTOR = ".calculator-page#app";
const model = new DistillationCycleModel();
let activeDefaultParams = null;
let runUpdate = () => {
};
function getCalcRoot() {
  return document.querySelector(CALC_ROOT_SELECTOR);
}
const CALC_STEP_IDS = ["step-1", "step-2", "step-3", "step-4"];
const CALC_STEP_TITLES = ["Сырьё", "Оборудование", "Фракции", "Проверка"];
function showCalcStep(index) {
  const root = getCalcRoot();
  if (!root) return;
  const clamped = Math.max(0, Math.min(CALC_STEP_IDS.length - 1, index));
  CALC_STEP_IDS.forEach((id, i) => {
    const section = root.querySelector(`#${id}`);
    if (section) section.hidden = i !== clamped;
  });
  root.querySelectorAll("[data-step-link]").forEach((link, i) => {
    const active = i === clamped;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "step");
    else link.removeAttribute("aria-current");
  });
  const progress = root.querySelector("[data-step-progress]");
  if (progress) {
    progress.textContent = `Шаг ${clamped + 1} из ${CALC_STEP_IDS.length}: ${CALC_STEP_TITLES[clamped]}`;
  }
  const prev = root.querySelector("[data-step-prev]");
  if (prev) prev.disabled = clamped === 0;
  const next = root.querySelector("[data-step-next]");
  if (next) {
    const last = clamped === CALC_STEP_IDS.length - 1;
    next.textContent = last ? "К началу ↑" : "Далее →";
    next.dataset.stepTarget = last ? "first" : "next";
  }
  root.dataset.calcStep = String(clamped + 1);
}
function currentCalcStep() {
  const root = getCalcRoot();
  if (!root) return 0;
  const visible = CALC_STEP_IDS.findIndex((id) => {
    const section = root.querySelector(`#${id}`);
    return section && !section.hidden;
  });
  return visible < 0 ? 0 : visible;
}
function getValueByPath(obj, path) {
  return path.split(/[.\[\]]+/).filter(Boolean).reduce((acc, key) => acc == null ? void 0 : acc[key], obj);
}
function setValueByPath(obj, path, value) {
  const keys = path.split(/[.\[\]]+/).filter(Boolean);
  const lastKey = keys.pop();
  const lastObj = keys.reduce((acc, key) => {
    if (acc[key] == null || typeof acc[key] !== "object") acc[key] = {};
    return acc[key];
  }, obj);
  lastObj[lastKey] = value;
}
function setFieldValue(root, path, value) {
  const el = root.querySelector(`[data-path="${path}"]`);
  if (!el) return;
  if (el.type === "checkbox") el.checked = !!value;
  else el.value = String(value);
  if (activeDefaultParams) setValueByPath(activeDefaultParams, path, value);
}
const formatTime = (s) => {
  if (!s || s < 0 || isNaN(s)) return "00:00:00";
  return new Date(s * 1e3).toISOString().substring(11, 19);
};
const formatMinutesSeconds = (s) => {
  if (!Number.isFinite(s) || s < 0) return "00:00";
  const total = Math.round(s);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};
function buildFreshDefaults() {
  const p = deepClone(createDefaultProfile());
  return p;
}
function isCalculatorRoute() {
  return /\/calculator(\/|$)/i.test(location.pathname);
}
function deferredInit() {
  if (getCalcRoot()) {
    initCalculator();
    return;
  }
  if (!isCalculatorRoute()) return;
  let frames = 0;
  const maxFrames = 40;
  const tick = () => {
    requestAnimationFrame(() => {
      if (getCalcRoot()) {
        initCalculator();
        return;
      }
      if (++frames < maxFrames) tick();
    });
  };
  tick();
}
function renderIssues(profile) {
  var _a;
  const issues = Array.isArray((_a = profile == null ? void 0 : profile.analytics) == null ? void 0 : _a.issues) ? profile.analytics.issues : [];
  const list = document.getElementById("calc-issues");
  if (list) {
    list.replaceChildren();
    issues.forEach((issue) => {
      const item = document.createElement("li");
      const severity = issue.severity === "error" ? "error" : "warning";
      item.className = `calc-issue calc-issue--${severity}`;
      item.textContent = issue.message;
      list.appendChild(item);
    });
  }
  document.querySelectorAll("[data-issue-for]").forEach((slot) => {
    const field = slot.dataset.issueFor;
    const matched = issues.filter((issue) => {
      const issueField = issue.field === "stabilizationSec" ? "stabilizationMin" : issue.field;
      return issueField === field || issueField && (issueField.startsWith(`${field}.`) || issueField.startsWith(`${field}[`));
    });
    slot.textContent = matched.map((issue) => issue.message).join(" ");
  });
  const summary = document.getElementById("calc-issues-summary");
  if (summary) {
    const errors = issues.filter((issue) => issue.severity === "error").length;
    const warnings = issues.length - errors;
    if (!issues.length) {
      summary.textContent = "Без предупреждений";
    } else {
      const parts = [];
      if (errors) parts.push(`ошибок: ${errors}`);
      if (warnings) parts.push(`предупреждений: ${warnings}`);
      const link = document.createElement("a");
      link.href = "#calc-issues";
      link.className = "calc-summary-link";
      link.textContent = "показать";
      summary.textContent = `Внимание — ${parts.join(", ")} `;
      summary.appendChild(link);
      link.addEventListener("click", (event) => {
        var _a2, _b;
        event.preventDefault();
        showCalcStep(CALC_STEP_IDS.length - 1);
        const first = document.querySelector("#calc-issues .calc-issue");
        if (first) first.scrollIntoView({ block: "nearest" });
        (_b = (_a2 = document.getElementById("calc-issues")) == null ? void 0 : _a2.focus) == null ? void 0 : _b.call(_a2);
      });
    }
    summary.classList.toggle("calc-summary-note--alert", errors > 0);
  }
}
function initCalculator() {
  const root = getCalcRoot();
  if (!root) return;
  delete root.dataset.calcReady;
  activeDefaultParams = buildFreshDefaults();
  const resetFormulaStart = root.querySelector('[data-path="ssvcSettings.formula_start_temp"]');
  if (resetFormulaStart) delete resetFormulaStart.dataset.auto92;
  const formatResultText = (path, value) => {
    if (path.startsWith("analytics.formula")) {
      if (path.endsWith("initialDropPct")) return `${Math.round(value)} %`;
      if (path.endsWith("avgFactor")) return `${Math.round(value * 100)} %`;
      return `${value.toFixed(1)} °C`;
    }
    if (path === "ssvcSettings.start_delay" || path === "analytics.stabilizationSec") {
      return formatMinutesSeconds(value);
    }
    if (/^ssvcSettings\.(heads|late_heads|hearts|tails)\.0$/.test(path)) {
      return `${Number(value).toFixed(2)} с`;
    }
    if (path.includes("timer") || path.includes("Time") || path.includes("process")) {
      return formatTime(value);
    }
    if (path.includes("Ratio") || path.includes("Temp") || path.includes("kpn")) {
      return value.toFixed(2) + (path.includes("Temp") ? " °C" : "");
    }
    const unit = path.includes("Ml") || path.includes("AS") ? " мл" : path.includes("flows") ? " мл/ч" : path.includes("Fortress") ? " %" : "";
    return Math.round(value) + unit;
  };
  function updateUI() {
    var _a, _b;
    const r = getCalcRoot();
    if (!r || !activeDefaultParams) return;
    const formulaSelect = r.querySelector('[data-path="ssvcSettings.formula"]');
    const formulaStartInput = r.querySelector('[data-path="ssvcSettings.formula_start_temp"]');
    const auto92 = formulaSelect ? Number(formulaSelect.value) === 2 : false;
    if (formulaStartInput) {
      if (auto92) {
        if (formulaStartInput.dataset.auto92 === void 0) {
          formulaStartInput.dataset.auto92 = formulaStartInput.value;
        }
        formulaStartInput.value = "92";
      } else if (formulaStartInput.dataset.auto92 !== void 0) {
        formulaStartInput.value = formulaStartInput.dataset.auto92;
        delete formulaStartInput.dataset.auto92;
      }
    }
    const currentParams = deepClone(activeDefaultParams);
    r.querySelectorAll("[data-path]").forEach((el) => {
      let val = el.type === "checkbox" ? el.checked : parseFloat(el.value);
      if (el.type !== "checkbox" && isNaN(val)) {
        val = getValueByPath(activeDefaultParams, el.dataset.path);
      }
      setValueByPath(currentParams, el.dataset.path, val);
    });
    const stabMinEl = r.querySelector('[data-path="stabilizationMin"]');
    const stabSecEl = r.querySelector("#calc-stabilization-sec");
    if (stabMinEl && stabSecEl) {
      const minRaw = parseFloat(stabMinEl.value);
      const secRaw = parseFloat(stabSecEl.value);
      const minutes = Number.isFinite(minRaw) ? Math.max(0, Math.trunc(minRaw)) : 0;
      const seconds = Number.isFinite(secRaw) ? Math.max(0, Math.trunc(secRaw)) : 0;
      const total = Math.min(18e3, minutes * 60 + seconds);
      delete currentParams.stabilizationSec;
      currentParams.stabilizationMin = total / 60;
      stabMinEl.value = String(Math.floor(total / 60));
      stabSecEl.value = String(total % 60).padStart(2, "0");
    }
    try {
      if (auto92) {
        currentParams.ssvcSettings.formula_start_temp = 92;
      }
      const profile = model.calculateProcess(currentParams);
      if (formulaStartInput) {
        formulaStartInput.disabled = auto92;
        formulaStartInput.title = auto92 ? "В режиме «Авто 92+» начало формулы — 92 °C" : "";
      }
      const firstPredecInput = r.querySelector('[data-path="planning.firstPredecTd2"]');
      if (firstPredecInput) {
        firstPredecInput.disabled = currentParams.ssvcSettings.formula !== 2;
      }
      const dropRow = r.querySelector("#an-formula-drop");
      if (dropRow) {
        const firstPredec = (_b = (_a = profile.analytics) == null ? void 0 : _a.formula) == null ? void 0 : _b.firstPredec;
        dropRow.style.display = firstPredec == null ? "none" : "";
      }
      r.querySelectorAll("[data-result]").forEach((el) => {
        const path = el.dataset.result;
        const value = getValueByPath(profile, path);
        if (value !== null && value !== void 0 && !isNaN(value)) {
          el.textContent = formatResultText(path, value);
        } else if (path.startsWith("analytics.formula")) {
          el.textContent = "—";
        } else {
          el.textContent = "";
        }
      });
      r.querySelectorAll(".calc-strike").forEach((el) => {
        const row = el.closest("dd");
        const base = row ? row.querySelector("[data-result]:not(.calc-strike)") : null;
        const same = base && base.textContent.trim() === el.textContent.trim();
        el.hidden = !el.textContent.trim() || same;
      });
      r.querySelectorAll("[data-hide-if-same]").forEach((row) => {
        const [a, b] = String(row.dataset.hideIfSame).split("|").map((p) => getValueByPath(profile, p));
        row.hidden = a !== void 0 && a !== null && Math.round(Number(a)) === Math.round(Number(b));
      });
      r.querySelectorAll("[data-fraction-percent]").forEach((el) => {
        var _a2, _b2, _c;
        const key = el.dataset.fractionPercent;
        const enabled = ((_a2 = currentParams[key]) == null ? void 0 : _a2.enabled) !== false;
        const percent = (_b2 = currentParams[key]) == null ? void 0 : _b2.percent;
        el.textContent = enabled ? `${(Number(percent) || 0).toFixed(1).replace(".", ",")} %` : "выкл.";
        (_c = el.closest("[data-fraction-tab]")) == null ? void 0 : _c.classList.toggle("is-off", !enabled);
      });
      renderIssues(profile);
      const totalPercent = (currentParams.heads.enabled ? currentParams.heads.percent : 0) + (currentParams.late_heads.enabled ? currentParams.late_heads.percent : 0) + (currentParams.tails.enabled ? currentParams.tails.percent : 0) + currentParams.hearts.percent;
      const warningDiv = document.getElementById("fraction-warning");
      if (warningDiv) {
        warningDiv.style.display = totalPercent > 100 ? "block" : "none";
        warningDiv.textContent = `Сумма фракций: ${totalPercent.toFixed(1)}% > 100%`;
      }
      const protectionWarning = document.getElementById("protection-warning");
      if (protectionWarning) {
        const predec = currentParams.ssvcSettings.predec;
        const hyst = currentParams.ssvcSettings.hyst;
        const state = predecState(predec, hyst);
        let message = "";
        if (state === "hysteresis-too-small") {
          const min = minHysteresisFor(predec);
          const minText = min === null ? "—" : min.toFixed(2).replace(".", ",");
          message = `Предекремент не сработает: при ${predecLabel(predec)} нужен гистерезис не меньше ${minText} °C.`;
        } else if (currentParams.ssvcSettings.formula === 2 && predec === 0) {
          message = "«Авто 92+» без предекремента: скорость не снижается заранее, первая ступенька будет резкой.";
        }
        protectionWarning.textContent = message;
      }
      const predecWarning = document.getElementById("calc-predec-warning");
      if (predecWarning) {
        const predec = Number(currentParams.ssvcSettings.predec) || 0;
        const hyst = Number(currentParams.ssvcSettings.hyst) || 0;
        const formula = Number(currentParams.ssvcSettings.formula) || 0;
        const works = predecWillWork(predec, hyst);
        const minHyst = minHysteresisFor(predec);
        let text = "";
        const fixes = [];
        if (formula === 2 && !works) {
          text = predec === 0 ? "«Авто 92+» без предекремента: скорость не снижается заранее, первая ступенька будет резкой." : "Предекремент не сработает при таком гистерезисе — авто-снижение начнётся только у самой остановки.";
          if (predec === 0) {
            fixes.push({ id: "enable-predec", label: `Включить предекремент ${predecLabel(7)}` });
          } else if (minHyst !== null) {
            fixes.push({
              id: "raise-hyst",
              label: `Поднять гистерезис до ${minHyst.toFixed(2).replace(".", ",")} °C`
            });
          }
        } else if (predec > 0 && !works && minHyst !== null) {
          text = `Предекремент не сработает: при ${predecLabel(predec)} нужен гистерезис не меньше ${minHyst.toFixed(2).replace(".", ",")} °C.`;
          fixes.push({
            id: "raise-hyst",
            label: `Поднять гистерезис до ${minHyst.toFixed(2).replace(".", ",")} °C`
          });
        }
        predecWarning.replaceChildren();
        if (text) {
          const msg = document.createElement("span");
          msg.textContent = text;
          predecWarning.appendChild(msg);
          fixes.forEach((fix) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "calc-fix-btn";
            btn.dataset.fix = fix.id;
            btn.textContent = fix.label;
            predecWarning.appendChild(btn);
          });
        }
      }
    } catch (e) {
      console.error("Ошибка расчета:", e);
    }
  }
  runUpdate = updateUI;
  root.querySelectorAll("[data-path]").forEach((el) => {
    const val = getValueByPath(activeDefaultParams, el.dataset.path);
    if (val !== void 0 && val !== null && !(typeof val === "number" && Number.isNaN(val))) {
      if (el.type === "checkbox") el.checked = !!val;
      else el.value = val;
    }
  });
  const stabMinInit = root.querySelector('[data-path="stabilizationMin"]');
  const stabSecInit = root.querySelector("#calc-stabilization-sec");
  if (stabMinInit && stabSecInit) {
    const total = Math.round((Number(stabMinInit.value) || 0) * 60);
    stabMinInit.value = String(Math.floor(total / 60));
    stabSecInit.value = String(total % 60).padStart(2, "0");
  }
  updateUI();
  showCalcStep(0);
  root.dataset.calcReady = "1";
}
let delegatedInputBound = false;
function bindDelegatedInputOnce() {
  if (delegatedInputBound) return;
  delegatedInputBound = true;
  document.addEventListener("input", (e) => {
    var _a;
    const t = e.target;
    if (!((_a = t == null ? void 0 : t.dataset) == null ? void 0 : _a.path) && (t == null ? void 0 : t.id) !== "calc-stabilization-sec") return;
    const root = getCalcRoot();
    if (!(root == null ? void 0 : root.contains(t))) return;
    if (e.isTrusted && t.dataset.path) {
      if (t.dataset.path === "heads.targetFlowMlh") {
        const c = root.querySelector('[data-path="heads.targetCycles"]');
        if (c) c.value = "";
      }
      if (t.dataset.path === "heads.targetCycles") {
        const f = root.querySelector('[data-path="heads.targetFlowMlh"]');
        if (f) f.value = "";
      }
      if (t.dataset.path === "hearts.percent") {
        const h = root.querySelector('[data-path="ssvcSettings.hearts_finish_temp"]');
        if (h) h.value = "";
      }
      if (t.dataset.path === "ssvcSettings.hearts_finish_temp") {
        const hp = root.querySelector('[data-path="hearts.percent"]');
        if (hp) hp.value = "";
      }
    }
    runUpdate();
  });
}
let resetClickBound = false;
function bindResetButtonOnce() {
  if (resetClickBound) return;
  resetClickBound = true;
  document.addEventListener("click", (e) => {
    var _a, _b;
    const btn = (_b = (_a = e.target) == null ? void 0 : _a.closest) == null ? void 0 : _b.call(_a, "#reset-all-btn");
    if (!btn) return;
    const root = getCalcRoot();
    if (!(root == null ? void 0 : root.contains(btn))) return;
    e.preventDefault();
    initCalculator();
  });
}
function activateFractionTab(root, key) {
  root.querySelectorAll("[data-fraction-tab]").forEach((tab) => {
    const active = tab.dataset.fractionTab === key;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
    tab.tabIndex = active ? 0 : -1;
  });
  root.querySelectorAll("[data-fraction-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.fractionPanel !== key;
  });
}
let fractionTabsBound = false;
function bindFractionTabsOnce() {
  if (fractionTabsBound) return;
  fractionTabsBound = true;
  document.addEventListener("click", (e) => {
    var _a, _b;
    const tab = (_b = (_a = e.target) == null ? void 0 : _a.closest) == null ? void 0 : _b.call(_a, "[data-fraction-tab]");
    if (!tab) return;
    const root = getCalcRoot();
    if (!(root == null ? void 0 : root.contains(tab))) return;
    e.preventDefault();
    activateFractionTab(root, tab.dataset.fractionTab);
  });
  document.addEventListener("keydown", (e) => {
    var _a, _b;
    const tab = (_b = (_a = e.target) == null ? void 0 : _a.closest) == null ? void 0 : _b.call(_a, "[data-fraction-tab]");
    if (!tab) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const root = getCalcRoot();
    if (!(root == null ? void 0 : root.contains(tab))) return;
    const tabs = [...root.querySelectorAll("[data-fraction-tab]")];
    const index = tabs.indexOf(tab);
    const next = e.key === "ArrowRight" ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
    e.preventDefault();
    activateFractionTab(root, tabs[next].dataset.fractionTab);
    tabs[next].focus();
  });
}
let stepNavBound = false;
function bindStepNavOnce() {
  if (stepNavBound) return;
  stepNavBound = true;
  document.addEventListener("click", (e) => {
    var _a, _b, _c, _d, _e, _f;
    const link = (_b = (_a = e.target) == null ? void 0 : _a.closest) == null ? void 0 : _b.call(_a, "[data-step-link]");
    const prev = (_d = (_c = e.target) == null ? void 0 : _c.closest) == null ? void 0 : _d.call(_c, "[data-step-prev]");
    const next = (_f = (_e = e.target) == null ? void 0 : _e.closest) == null ? void 0 : _f.call(_e, "[data-step-next]");
    if (!link && !prev && !next) return;
    const root = getCalcRoot();
    if (!root) return;
    if (link) {
      if (!root.contains(link)) return;
      e.preventDefault();
      const index = CALC_STEP_IDS.indexOf(link.dataset.stepLink);
      if (index >= 0) showCalcStep(index);
      const section = root.querySelector(`#${CALC_STEP_IDS[Math.max(index, 0)]}`);
      if (section) section.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if (prev) {
      if (!root.contains(prev)) return;
      e.preventDefault();
      showCalcStep(currentCalcStep() - 1);
      scrollToCalcTop(root);
      return;
    }
    if (next) {
      if (!root.contains(next)) return;
      e.preventDefault();
      if (next.dataset.stepTarget === "first") {
        showCalcStep(0);
      } else {
        showCalcStep(currentCalcStep() + 1);
      }
      scrollToCalcTop(root);
    }
  });
  document.addEventListener("keydown", (e) => {
    var _a, _b, _c;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const tag = (_a = document.activeElement) == null ? void 0 : _a.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const root = getCalcRoot();
    if (!root || !root.contains(document.activeElement)) return;
    if ((_c = (_b = document.activeElement) == null ? void 0 : _b.closest) == null ? void 0 : _c.call(_b, "[data-fraction-tab]")) return;
    e.preventDefault();
    showCalcStep(currentCalcStep() + (e.key === "ArrowRight" ? 1 : -1));
  });
}
function scrollToCalcTop(root) {
  const steps = root.querySelector(".calc-rail") || root;
  steps.scrollIntoView({ block: "start", behavior: "smooth" });
}
let quickFixBound = false;
function bindQuickFixOnce() {
  if (quickFixBound) return;
  quickFixBound = true;
  document.addEventListener("click", (e) => {
    var _a, _b, _c, _d;
    const btn = (_b = (_a = e.target) == null ? void 0 : _a.closest) == null ? void 0 : _b.call(_a, ".calc-fix-btn");
    if (!btn) return;
    const root = getCalcRoot();
    if (!(root == null ? void 0 : root.contains(btn))) return;
    e.preventDefault();
    if (btn.dataset.fix === "enable-predec") {
      setFieldValue(root, "ssvcSettings.predec", 7);
      const min = minHysteresisFor(7);
      const current = Number((_c = root.querySelector('[data-path="ssvcSettings.hyst"]')) == null ? void 0 : _c.value) || 0;
      if (min !== null && current < min) {
        setFieldValue(root, "ssvcSettings.hyst", min);
      }
    } else if (btn.dataset.fix === "raise-hyst") {
      const predec = Number((_d = root.querySelector('[data-path="ssvcSettings.predec"]')) == null ? void 0 : _d.value) || 0;
      const min = minHysteresisFor(predec);
      if (min !== null) setFieldValue(root, "ssvcSettings.hyst", min);
    }
    runUpdate();
  });
}
function scheduleBoot() {
  bindDelegatedInputOnce();
  bindResetButtonOnce();
  bindFractionTabsOnce();
  bindStepNavOnce();
  bindQuickFixOnce();
  if (typeof document$ !== "undefined" && document$.subscribe) {
    document$.subscribe(() => {
      deferredInit();
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", deferredInit);
  } else {
    deferredInit();
  }
}
scheduleBoot();
