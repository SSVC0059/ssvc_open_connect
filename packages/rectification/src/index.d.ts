/**
 * Типы единой модели расчёта ректификации OpenConnect.
 *
 * Реализация — `src/index.js` (чистый ESM, без сборки). Этот файл описывает
 * только публичный контракт, чтобы модель одинаково типизировалась в интерфейсе
 * (SvelteKit) и в MCP-сервере (Node + TypeScript).
 */

/**
 * Параметры фракции в профиле: доля от АС, скорость, включённость.
 *
 * Периода ШИМ здесь нет: единственный источник — `ssvcSettings.<stage>[1]`
 * (головы/подголовники/тело/хвосты). Дубль `fraction.period` удалён в Task 2.
 */
export interface FractionSettings {
  /**
   * Доля фракции, **% от абсолютного спирта** (D9).
   *
   * Одинаково для всех фракций: `AS = totalAS · percent/100`, а объём продукта
   * считается из АС и крепости (`productVolumeFromAS`): 96 % для голов,
   * подголовников и тела; для хвостов — `strengthPct`/`tails_temp`.
   * Поэтому 3 % голов при 7200 мл АС — это 216 мл АС и 225 мл продукта.
   */
  percent: number;
  /**
   * Включён ли отбор фракции.
   *
   * Выключенная стадия не участвует в плане: 0 объёма/АС/таймера, её АС
   * остаётся в кубе и уходит в следующие стадии/остаток, а её процент не
   * входит в проверку суммы фракций (C2/C4).
   */
  enabled: boolean;
  /** Желаемая скорость отбора, мл/ч (0 — авторасчёт для голов/подголовников). */
  targetFlowMlh: number;
  /** Целевое число циклов полного испарения АС (только головы). */
  targetCycles?: number;
  /**
   * Целевое флегмовое число стадии для режима «Авто».
   *
   * Используется, только когда `targetFlowMlh` не задан/равен 0:
   * `скорость = объём конденсата / (targetRefluxRatio + 1)`.
   *
   * Тело (`hearts`): по умолчанию 3.5 (`HEARTS_TARGET_REFLUX_DEFAULT`); `0` или
   * отрицательное в «Авто» — ошибка `HEARTS_TARGET_R_RANGE` (R=0 — прямоток
   * «весь пар»).
   *
   * Подголовники (`late_heads`): по умолчанию 15
   * (`LATE_HEADS_TARGET_REFLUX_DEFAULT`); `0`/отрицательное — ошибка
   * `LATE_HEADS_TARGET_R_RANGE`. Скорость подголовников выводится из мощности
   * так же, как у тела: «промывка насадки» идёт медленнее тела, но быстрее голов.
   *
   * При явной скорости поле не используется.
   */
  targetRefluxRatio?: number;
  /**
   * Крепость продукта фракции, % об. (Task 6 / D4).
   *
   * Модель использует поле только у хвостов: головы, подголовники и тело — это
   * 96 %-продукт (`PRODUCT_STRENGTH`). Хвосты: >0…100, по умолчанию 45.
   * Значения выше азеотропа (97.17 % об.) клампятся к нему (T8-5): объём
   * продукта, таймер и КПН хвостов считаются по одной крепости.
   * Приоритет источников: `ssvcSettings.tails_temp > 0` перекрывает это поле
   * (крепость считается по кривой кипения куба); иначе берётся `strengthPct`.
   */
  strengthPct?: number;
}

/** Кортеж SSVC: [время открытия клапана, период], секунды. */
export type SsvcTuple = [number, number];

/**
 * Индексы пропускных способностей клапанов в `ssvcSettings.valve_bw`.
 *
 * Головы — клапан 0, тело — клапан 1, клапан 3 (подголовники и хвосты) — 2.
 */
export const VALVE_INDEX: Readonly<{ heads: 0; body: 1; third: 2 }>;

/** Настройки SSVC, которые читает и пересчитывает модель. */
export interface RectificationSsvcSettings {
  /** Пары `[открытие, период]`, с; период — единственный источник периода стадии. */
  heads: SsvcTuple;
  late_heads: SsvcTuple;
  hearts: SsvcTuple;
  tails: SsvcTuple;
  /** Пропускная способность клапанов [головы, тело, клапан 3], мл/ч при 100% открытии. */
  valve_bw: [number, number, number];
  /** Гистерезис, °C. */
  hyst: number;
  /**
   * Декремент, %: шаг снижения скорости отбора на устройстве при стопах и
   * повторных предекрементах.
   *
   * ВАЖНО: модель не моделирует стопы и повторные предекременты — у неё нет
   * динамики колонны по ТД1. Поэтому `decrement` НЕ влияет на
   * `analytics.timers.hearts`: время тела считается симуляцией формулы/«Авто 92+»
   * и является нижней оценкой (реальное время ≥ расчётного). Поле — настройка
   * контроллера, а не вход времени тела.
   */
  decrement: number;
  /** `0` — формула выключена, `1` — линейное снижение до 99 °C, `2` — «Авто 92+». */
  formula: number;
  /**
   * Начальная температура формулы, °C: контракт SSVC — 84…100.
   *
   * `formula = 1` — линейное снижение скорости от `formula_start_temp` до
   * `FORMULA_END_TEMP` (99 °C). `formula = 2` («Авто 92+») всегда считает от
   * 92 °C, значение поля не участвует. `0`/отсутствие — «не задано»: firmware
   * клампит 0 к нижней границе 84 °C, поэтому модель ассюмирует 84 °C и
   * добавляет warning (`FORMULA_START_ASSUMED`) — только для режима 1. Новый
   * профиль получает `FORMULA_START_TEMP_DEFAULT` (92 °C). Значение вне 84…100
   * при включённой формуле — ошибка `FORMULA_START_RANGE` (firmware клампит).
   */
  formula_start_temp: number;
  /**
   * Предекремент UART API: `0` — выключен, `7` — 0,07 °C, `13` — 0,13 °C.
   *
   * Для 0,07 °C прошивка требует гистерезиса ≥ 0,12 °C, для 0,13 °C — ≥ 0,18 °C,
   * иначе отключает предекремент. «Авто 92+» активируется только при работающем
   * предекременте; иначе модель предупреждает `FORMULA_AUTO_MODE` и считает
   * скорость постоянной.
   */
  predec?: number;
  /**
   * Температура куба (датчик ТД2 в кубе), °C, при которой завершается тело.
   * 0 — считать тело по проценту `hearts.percent` (D2).
   */
  hearts_finish_temp: number;
  /**
   * Таймер отбора голов, с, БЕЗ стабилизации (D3/Task 9). Контракт
   * устройства: целое, кратно `TIMER_STEP` (300 с), не больше `TIMER_MAX`
   * (86400 с), минимум 300 с для непустого включённого этапа. Округление
   * выполняет модель (Task 4). Стабилизация живёт в `analytics.stabilizationSec`
   * и в `start_delay`; для отображения она прибавлена к `timers.heads`.
   */
  heads_timer: number;
  /** Таймер подголовников, с; те же ограничения, что у `heads_timer`. */
  late_heads_timer: number;
  /**
   * Температура завершения отбора хвостов, °C (Task 6 / D4). Контракт SSVC
   * допускает 0…110.
   *
   * `> 0` в рабочем диапазоне 78.15…110 °C (`T_AZEOTROPE…TAILS_TEMP_MAX`) —
   * крепость хвостов берётся по кривой кипения куба (`findStrengthByTemp`,
   * приближение: это крепость на конце стадии) и перекрывает
   * `tails.strengthPct`. `0`/не задано — используется `tails.strengthPct`
   * (по умолчанию 45 %).
   *
   * Вне диапазона кривая кипения клампит крепость: ниже 78.15 °C — к азеотропу
   * 97.17 % (хвосты «крепче продукта»), при 100 °C и выше — к 0 (бесконечный
   * объём). Такое значение не используется молча: модель добавляет warning
   * (`TAILS_TEMP_RANGE`; в диапазоне, но при ≥100 °C — `TAILS_STRENGTH_RANGE`) и
   * берёт `tails.strengthPct`.
   */
  tails_temp?: number;
  /** «Сброс и снижение» голов. */
  release_timer: number;
  release_speed: number;
  /**
   * Время открытия клапана голов при снижении, с: 0…min(период голов, 99.9).
   * Отрицательное/нулевое — снижение выключено. «Снижение» обязано быть меньше
   * требуемого открытия в начале отбора (`headsOpen`), иначе модель предупреждает
   * и не применяет его (T7).
   */
  heads_final: number;
  /**
   * «Сброс и снижение» (SSVC): `1` — включено, `0` — выключено.
   *
   * При `0` поля `release_timer`, `release_speed`, `heads_final` не участвуют в
   * расчёте; если они заданы, модель добавляет warning `EXTENDED_HEADS_DISABLED`.
   */
  extended_heads?: number;
  /**
   * Задержка старта, с: 0…18000. D3-A/Task 9: на устройстве это стабилизация,
   * поэтому модель выводит её сама: `start_delay = stabilizationSec`.
   * Вход `stabilizationMin` ограничен 0…300 мин (`STABILIZATION_RANGE`), значит
   * `stabilizationSec ≤ 18000` и значение ВСЕГДА влезает в лимит устройства —
   * кламп не нужен. Входное `start_delay` по-прежнему проверяется
   * (`START_DELAY_RANGE`), но в результате стоит вычисленное значение.
   *
   * Семантика «start_delay = стабилизация» следует из документации SSVC
   * (D3-A) и ещё НЕ подтверждена тестом на устройстве: план §3.3 требует
   * выставить `start_delay=60` и посмотреть, пауза это или стабилизация
   * (Task 15/16). До проверки не трактовать это как аппаратно подтверждённое.
   */
  start_delay?: number;
  [key: string]: unknown;
}

/** Минимальный профиль, достаточный модели (совместим с Profile интерфейса). */
export interface RectificationProfile {
  powerKw: number;
  volumeL: number;
  strengthVol: number;
  /**
   * Планируемая стабилизация, мин: 0…300 (`STABILIZATION_MAX_MIN`).
   *
   * Оставлено для совместимости со старыми профилями и потребителями.
   * Для новых профилей канонический источник секунд — `stabilizationSec`;
   * `stabilizationMin` хранится синхронно (`stabilizationSec / 60`).
   */
  stabilizationMin: number;
  /**
   * Стабилизация, с: 0…18000 (`STABILIZATION_MAX_SEC`).
   *
   * На устройстве это `ssvcSettings.start_delay` (целое число секунд).
   * Если поле отсутствует (старый профиль), модель берёт
   * `Math.round(stabilizationMin * 60)`.
   */
  stabilizationSec?: number;
  heads: FractionSettings;
  late_heads: FractionSettings;
  hearts: FractionSettings;
  tails: FractionSettings;
  ssvcSettings: RectificationSsvcSettings;
  /**
   * Параметры планирования калькулятора: не настройки контроллера и не
   * сохраняются в `ssvcSettings`. Нужны только для оценки «Авто 92+».
   */
  planning?: {
    /**
     * Ожидаемая ТД2 первого предекремента, °C (по руководству 92…94).
     * Клампится моделью к `[formula_start, 99]`, по умолчанию 93.
     */
    firstPredecTd2?: number;
  };
  [key: string]: unknown;
}

/** Стабильные коды проблем расчёта (см. `ISSUE_CODES`). */
export type CalcIssueCode =
  | 'VOLUME_INVALID'
  | 'STRENGTH_RANGE'
  | 'POWER_INVALID'
  | 'STABILIZATION_RANGE'
  | 'VALVE_BW_INVALID'
  | 'PERIOD_RANGE'
  | 'OUTPUT_NOT_FINITE'
  | 'HEARTS_TARGET_UNREACHABLE'
  | 'RESIDUAL_NEGATIVE'
  | 'FRACTION_SUM_EXCEEDS_100'
  | 'OPEN_EXCEEDS_LIMIT'
  | 'OPEN_BELOW_RESOLUTION'
  | 'TIMER_OUT_OF_RANGE'
  | 'START_DELAY_RANGE'
  | 'RELEASE_INCOMPLETE'
  | 'RELEASE_SPEED_RANGE'
  | 'DECREMENT_RANGE'
  | 'FORMULA_START_RANGE'
  | 'FORMULA_START_ASSUMED'
  | 'FORMULA_AUTO_MODE'
  | 'HEADS_FINAL_RANGE'
  | 'TANK_MMHG_RANGE'
  | 'PARALLEL_V3_RANGE'
  | 'EXTENDED_HEADS_DISABLED'
  | 'FLOW_INVALID'
  | 'HEARTS_TARGET_R_RANGE'
  | 'LATE_HEADS_TARGET_R_RANGE'
  | 'TAILS_STRENGTH_RANGE'
  | 'TAILS_TEMP_RANGE';

/** Одна проблема расчёта: стабильный код, важность, поле и описание. */
export interface CalcIssue {
  /** Стабильный код для программной обработки (UI/MCP/тесты). */
  code: CalcIssueCode | string;
  /** `error` делает план невыполнимым, `warning` — только предупреждает. */
  severity: 'error' | 'warning';
  /** Путь к полю профиля/результата, например `ssvcSettings.heads[1]`. */
  field?: string;
  /** Человекочитаемое описание для интерфейса и логов. */
  message: string;
}

/** Результаты расчёта, которые добавляются к профилю. */
export interface RectificationAnalytics {
  totalAS: number;
  boilingTemp: number;
  residueMl: number;
  /**
   * Крепость остатка ПОСЛЕ всех включённых стадий (включая хвосты), % об.
   *
   * Критерий `calculateBoilingTemp(residualFortress) ≈ hearts_finish_temp`
   * действует только для профилей с выключенными хвостами. Если хвосты включены,
   * критерий относится к концу стадии тела, а не к финальному остатку; отдельного
   * `heartsEndFortress` пока нет (Task 6/15).
   */
  residualFortress: number;
  oneCycleTime: number;
  /**
   * D6: аддитивный alias `oneCycleTime` — время полного испарения АС в кубе, с.
   *
   * `oneCycleTime` не переименован: оба поля всегда равны, alias добавлен для
   * внешних потребителей с новым именем. Планируемый источник — то же число.
   */
  fullEvaporationTime: number;
  /** Длительность стабилизации, с; отдельный этап перед отбором (D3/Task 9). */
  stabilizationSec: number;
  /** Проблемы входа и результата; у валидного профиля пусто. */
  issues: CalcIssue[];
  /** true, если ошибок нет и рассчитанные пары можно отдавать устройству. */
  feasible: boolean;
  flows: {
    heads: number;
    heads_release: number;
    heads_final: number;
    late_heads: number;
    hearts: number;
    hearts_avg: number;
    hearts_final: number;
    tails: number;
  };
  /**
   * Объёмы ПРОДУКТА, мл (не АС), при своей крепости: головы, подголовники и
   * тело — 96 % об.; хвосты — `tails.strengthPct`/`tails_temp` (45 % по
   * умолчанию). АС фракции — `totalAS · percent/100` (Task 6 / D9).
   * `releaseMl` — часть объёма голов, отобранная во время сброса.
   */
  fractions: {
    releaseMl: number;
    headsMl: number;
    lateHeadsMl: number;
    heartsMl: number;
    tailsMl: number;
  };
  timers: {
    /**
     * Время этапа голов ДЛЯ ОТОБРАЖЕНИЯ: чистый отбор + стабилизация.
     * Таймер устройства — `ssvcSettings.heads_timer` — стабилизацию не
     * содержит (D3/Task 9).
     */
    heads: number;
    late_heads: number;
    hearts: number;
    tails: number;
    /**
     * Сумма отображаемых таймеров включённых этапов; выключенная стадия даёт 0,
     * кроме стабилизации: она входит в `heads` один раз и НЕ зависит от
     * `heads.enabled` — при выключенных головах `heads` равен стабилизации
     * (D3/Task 9).
     */
    total_process: number;
  };
  /**
   * ФЧ/КПН по объёму КОНДЕНСАТА (жидкостному эквиваленту пара) и скорости
   * отбора. То же число, что `kpn`; поле оставлено для совместимости
   * потребителей (A2/T2, T8-2).
   */
  refluxRatio: {
    heads: number;
    late_heads: number;
    hearts: number;
    tails: number;
  };
  /**
   * КПН (коэффициент паровой нагрузки) — единственное публичное имя отношения
   * объёма конденсата к отбору, `V_конд/Q − 1`. Значения совпадают с
   * `refluxRatio` (A2/T2): две разные формулы ФЧ удалены, второе число больше
   * не существует.
   */
  kpn: {
    heads: number;
    late_heads: number;
    hearts: number;
    tails: number;
  };
  /**
   * Оценка работы формулы/«Авто 92+». Поля нет для `formula = 0`.
   *
   * `assumption: 'linear'` — явно зафиксированное приближение: точная кривая
   * контроллера неизвестна. `avgFactor` — средняя скорость тела относительно
   * начальной (0…1), посчитанная по симуляции отбора.
   */
  formula?: {
    /** Начало линии формулы, °C (92 для «Авто 92+»). */
    start: number;
    /** Конец линии формулы, °C (`FORMULA_END_TEMP` = 99). */
    end: number;
    /**
     * ТД2 первого предекремента у активного «Авто 92+»; `null`, если режим не
     * активирован или стоп по температуре наступил раньше ступеньки
     * (`hearts_finish_temp ≤ max(formula_start, firstPredecTd2)`).
     */
    firstPredec: number | null;
    /**
     * Снижение скорости сразу после первого предекремента, %. `0`, если
     * ступенька не достигнута (её не будет и в реальном плане).
     */
    initialDropPct: number;
    /** Средняя скорость тела относительно начальной, 0…1. */
    avgFactor: number;
    assumption: 'linear';
  };
}

/** Профиль с результатами расчёта. */
export type CalculatedProfile<T extends RectificationProfile> = T & {
  analytics: RectificationAnalytics;
};

/**
 * Физические свойства пара заданной крепости (D1/T2).
 *
 * Для стадий плана — крепость продукта 96 % (хвосты — своя крепость), а не
 * равновесие над кубом: пар и продукт — один и тот же поток.
 *
 * `volVaporPerHour` — объём КОНДЕНСАТА (жидкостный эквивалент пара, T8-2):
 * этанол считается при ρ≈0.789 кг/л (20 °C), вода — при ρ≈0.96 кг/л
 * (кипение). Это осознанное допущение исторической формулы: с отбором
 * сравнивается жидкостный эквивалент, а не физический объём газа. Поэтому
 * `КПН = volVaporPerHour/Q − 1` имеет согласованные единицы (л/ч на л/ч).
 */
export interface VaporPhysics {
  /** Крепость пара, доли объёма (0…1). */
  strengthVol: number;
  /** Температура кипения смеси этой крепости (температура пара), °C. */
  vaporTempC: number;
  /** Массовая доля этанола в паре, 0…1. */
  strengthMass: number;
  /** Удельная теплота испарения смеси, кДж/кг. */
  lMix: number;
  /**
   * Объём конденсата (жидкостный эквивалент пара), л/ч — не объём газа.
   * Плотности: этанол 20 °C, вода при кипении (см. комментарий к интерфейсу).
   */
  volVaporPerHour: number;
}

/**
 * Единая модель ректификации.
 *
 * Все методы — чистые: ни сети, ни устройства, ни побочных эффектов.
 * `calculateProcess` не мутирует входной профиль.
 */
export class DistillationCycleModel {
  /** Плотность этанола, кг/л (совместимое поле; значение из constants.js). */
  readonly RHO_ETHANOL: number;
  /**
   * Крепость пара над кубом (равновесие), % об. Для стадий плана НЕ
   * используется: они считаются по крепости продукта (`getVaporPhysics`, D1).
   */
  calculateVaporStrength(strengthPct: number): number;
  /** Температура кипения водно-спиртовой смеси, °C. */
  calculateBoilingTemp(strengthPct: number): number;
  /** Удельная теплота испарения воды при температуре `temp`, кДж/кг. */
  getLWater(temp: number): number;
  /** Удельная теплота испарения этанола при температуре `temp`, кДж/кг. */
  getLEthanol(temp: number): number;
  /** Перевод объёмной доли (0…1) в массовую. */
  volToMassFraction(volFraction: number): number;
  /**
   * КПН по объёму конденсата и скорости отбора: `V_конд/Q − 1`
   * (999 — отбор выключен). Поле результата — `analytics.kpn`;
   * `analytics.refluxRatio` — его синоним.
   */
  calculateRefluxRatio(volVaporPerHour: number, drawRateMlH: number): number;
  /**
   * Физические свойства пара заданной крепости и мощности (D1/T2): для
   * голов/подголовников/тела — 96 % (крепость продукта), для хвостов — их
   * крепость (не выше азеотропа). Не является равновесием над кубом.
   * `volVaporPerHour` возвращается как объём конденсата (T8-2).
   */
  getVaporPhysics(strengthPct: number, powerWatts: number): VaporPhysics;
  /** Спиртуозность в кубе по температуре кипения (бисекция). */
  findStrengthByTemp(targetTemp: number): number;
  /** Полный расчёт процесса: фракции, скорости, таймеры, КПН, остаток. */
  calculateProcess<T extends RectificationProfile>(profile: T): CalculatedProfile<T>;
}

/** Профиль по умолчанию для калькулятора и редактора (без id/name/createdAt). */
export function createDefaultProfile(): RectificationProfile;

// ============================================================================
// Константы модели: физика и лимиты контракта SSVC
// ============================================================================

/** Крепость продукта (тело), объёмная доля. */
export const PRODUCT_STRENGTH: number;
/**
 * Крепость хвостов по умолчанию, % об. (45 %): используется, если в профиле нет
 * `tails.strengthPct` и не задан `ssvcSettings.tails_temp` (Task 6 / D4).
 */
export const TAILS_STRENGTH_DEFAULT: number;
/**
 * Максимальная температура завершения хвостов, °C (110, контракт SSVC).
 * Рабочий диапазон крепости — `T_AZEOTROPE…TAILS_TEMP_MAX` (78.15…110 °C).
 */
export const TAILS_TEMP_MAX: number;
/** Плотность этанола, кг/л. */
export const RHO_ETHANOL: number;
/** Плотность воды, кг/л. */
export const RHO_WATER: number;
/** Плотность воды при температуре кипения, кг/л. */
export const RHO_WATER_HOT: number;
/** Теплота испарения этанола при 0 °C, кДж/кг. */
export const L_ETHANOL: number;
/** Температурный коэффициент теплоты испарения этанола, кДж/(кг·°C). */
export const L_ETHANOL_TEMP_COEFF: number;
/** Теплота испарения воды при 0 °C, кДж/кг. */
export const L_WATER: number;
/** Температурный коэффициент теплоты испарения воды, кДж/(кг·°C). */
export const L_WATER_TEMP_COEFF: number;
/** Спиртуозность азеотропа, % об. */
export const AZEOTROPE: number;
/** Температура кипения воды, °C. */
export const T_WATER: number;
/** Температура кипения азеотропа, °C. */
export const T_AZEOTROPE: number;
/** Максимальное «время открытия клапана» в паре, с. */
export const OPEN_MAX: number;
/** Шаг «времени открытия клапана» в паре, с. */
export const OPEN_STEP: number;
/** Минимальный период пары, с. */
export const PERIOD_MIN: number;
/** Максимальный период пары, с. */
export const PERIOD_MAX: number;
/** Максимальный таймер этапа, с. */
export const TIMER_MAX: number;
/** Шаг таймера этапа, с. */
export const TIMER_STEP: number;
/** Максимальная задержка старта, с. */
export const START_DELAY_MAX: number;
/** Максимальная пропускная способность клапана, мл/ч. */
export const VALVE_BW_MAX: number;
/** Максимальное давление в кубе (`tank_mmhg`), мм рт. ст.: целое 0…50. */
export const TANK_MMHG_MAX: number;
/** Число диапазонов `parallel_v3` по контракту SSVC 2.2.*: ровно 4. */
export const PARALLEL_V3_RANGES: number;
/** Максимальная стабилизация, мин. */
export const STABILIZATION_MAX_MIN: number;
export const STABILIZATION_MAX_SEC: number;
export function resolveStabilizationSeconds(profile: Record<string, unknown>): number;
/** Гистерезис формулы по умолчанию, °C (0.06). */
export const HYST_DEFAULT: number;
/** Минимальная начальная температура формулы, °C (84). */
export const FORMULA_START_TEMP_MIN: number;
/** Максимальная начальная температура формулы, °C (100). */
export const FORMULA_START_TEMP_MAX: number;
/** Начальная температура формулы по умолчанию, °C (92): новые профили. */
export const FORMULA_START_TEMP_DEFAULT: number;
/** Конец линии формулы, °C (99): на этой ТД2 множитель скорости равен 0. */
export const FORMULA_END_TEMP: number;
/** Ожидаемая ТД2 первого предекремента по умолчанию, °C (93). */
export const FIRST_PREDEC_TD2_DEFAULT: number;
/** Целевое ФЧ тела для режима «Авто», по умолчанию 3.5 (D5). */
export const HEARTS_TARGET_REFLUX_DEFAULT: number;
/** Целевое ФЧ подголовников для режима «Авто», по умолчанию 15. */
export const LATE_HEADS_TARGET_REFLUX_DEFAULT: number;

// ============================================================================
// Правила формулы и предекремента (зеркало interface/.../rectificationRules.ts)
// ============================================================================

/** Минимальный гистерезис для предекремента; `null` — предекремент выключен. */
export function minHysteresisFor(predec: number | null | undefined): number | null;
/**
 * Состояние пары «предекремент + гистерезис»: `off` — выключен, `ok` — сработает,
 * `unknown` — гистерезис не прочитан, `hysteresis-too-small` — firmware отключит.
 */
export function predecState(
  predec: number | null | undefined,
  hyst: number | null | undefined,
): 'off' | 'ok' | 'unknown' | 'hysteresis-too-small';
/** `true`, только если предекремент включён и гистерезиса достаточно. */
export function predecWillWork(
  predec: number | null | undefined,
  hyst: number | null | undefined,
): boolean;
/** Нормализует `formula_start_temp`: 0/пусто → 84 (прошивка), кламп 84…100. */
export function normalizeFormulaStartTemp(value: number | null | undefined): number;
/** Начало формулы для режима: `formula = 2` всегда 92 °C. */
export function formulaStartTempForMode(mode: number, value: number | null | undefined): number;
/** Ожидаемая ТД2 первого предекремента: по умолчанию 93, кламп к [start, 99]. */
export function clampFirstPredecTd2(
  value: number | null | undefined,
  formulaStart: number,
): number;
/** Множитель скорости формулы/«Авто 92+» в точке ТД2, 0…1. */
export function formulaSpeedFactor(
  td2: number,
  mode: number,
  formulaStart: number,
  firstPredecTd2: number,
  predecWorks: boolean,
): number;

/** Стабильные коды проблем расчёта. */
export const ISSUE_CODES: Readonly<Record<string, CalcIssueCode>>;
