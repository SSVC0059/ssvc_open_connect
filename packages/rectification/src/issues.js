/**
 * Контракт ошибок и предупреждений модели ректификации.
 *
 * Модель никогда не «молча подставляет» число вместо некорректного входа и не
 * роняет исключение: она возвращает стабильные коды в `analytics.issues`, а
 * `analytics.feasible` говорит, можно ли отдавать рассчитанные пары настроек.
 *
 * Коды стабильны: на них опираются интерфейс, MCP и тесты. Добавлять новые
 * коды можно, переименовывать существующие — нет.
 */

import {
    AZEOTROPE,
    FORMULA_START_TEMP_MAX,
    FORMULA_START_TEMP_MIN,
    OPEN_MAX,
    PARALLEL_V3_RANGES,
    PERIOD_MAX,
    STABILIZATION_MAX_MIN,
    STABILIZATION_MAX_SEC,
    START_DELAY_MAX,
    TANK_MMHG_MAX
} from './constants.js';
import {
    asObject,
    getStagePeriod,
    isValidPeriod,
    resolveValveCapacities,
    SSVC_STAGE_KEYS,
    SSVC_STAGE_LABELS
} from './ssvc.js';

/** Стабильные коды проблем расчёта. */
export const ISSUE_CODES = Object.freeze({
    /** Объём заливки не положительное конечное число. */
    VOLUME_INVALID: 'VOLUME_INVALID',
    /** Крепость сырца вне диапазона 0…97.17 % об. */
    STRENGTH_RANGE: 'STRENGTH_RANGE',
    /** Мощность нагрева не положительное конечное число. */
    POWER_INVALID: 'POWER_INVALID',
    /** Стабилизация вне диапазона 0…300 мин. */
    STABILIZATION_RANGE: 'STABILIZATION_RANGE',
    /** Пропускная способность клапана включённой стадии ≤ 0 или не число. */
    VALVE_BW_INVALID: 'VALVE_BW_INVALID',
    /** Период пары вне диапазона 1…999 с. */
    PERIOD_RANGE: 'PERIOD_RANGE',
    /** Выход расчёта не является конечным числом (Infinity/NaN). */
    OUTPUT_NOT_FINITE: 'OUTPUT_NOT_FINITE',
    /**
     * Температура завершения тела не даёт корректного объёма: крепость куба
     * при этой температуре не меньше крепости продукта (0.96 − s ≤ 0) или
     * требуемый объём тела отрицателен.
     */
    HEARTS_TARGET_UNREACHABLE: 'HEARTS_TARGET_UNREACHABLE',
    /** Остаток АС или объёма в кубе после стадий отрицательный. */
    RESIDUAL_NEGATIVE: 'RESIDUAL_NEGATIVE',
    /**
     * Сумма процентов включённых фракций больше 100 % от АС.
     *
     * План отобрал бы больше спирта, чем есть в кубе, поэтому он не считается:
     * отрицательного остатка и «0.1 %» больше не бывает (Task 5 / C4).
     */
    FRACTION_SUM_EXCEEDS_100: 'FRACTION_SUM_EXCEEDS_100',
    /**
     * Требуемое открытие клапана больше `min(period, OPEN_MAX)`.
     *
     * Пара не клампится молча: при клампинге фактический отбор отличался бы от
     * рассчитанного, поэтому план помечается невыполнимым (Task 4 / C1).
     */
    OPEN_EXCEEDS_LIMIT: 'OPEN_EXCEEDS_LIMIT',
    /**
     * Требуемое открытие положительно, но округляется до 0.0 с при шаге 0.1 с:
     * устройство фактически не откроет клапан. Warning: план формально
     * выполним, но отбор будет нулевым (Task 4 / F4).
     */
    OPEN_BELOW_RESOLUTION: 'OPEN_BELOW_RESOLUTION',
    /** Рассчитанный таймер включённой стадии больше суток (`TIMER_MAX`). */
    TIMER_OUT_OF_RANGE: 'TIMER_OUT_OF_RANGE',
    /** `start_delay` вне контракта устройства: 0…18000 с. */
    START_DELAY_RANGE: 'START_DELAY_RANGE',
    /**
     * `release_timer > 0` без `release_speed > 0`: сброс не может произойти,
     * «мёртвые» секунды в таймер голов не добавляются.
     */
    RELEASE_INCOMPLETE: 'RELEASE_INCOMPLETE',
    /**
     * `release_speed` вне контракта: больше `OPEN_MAX` или не меньше периода
     * голов. Документация SSVC возлагает контроль «меньше периода» на
     * передающую сторону, поэтому это ошибка, а не предупреждение.
     */
    RELEASE_SPEED_RANGE: 'RELEASE_SPEED_RANGE',
    /** Декремент вне диапазона 0…100 % (контракт SSVC: 100 допустим, 101 — ошибка). */
    DECREMENT_RANGE: 'DECREMENT_RANGE',
    /** `formula_start_temp` вне контракта SSVC 84…100 °C при включённой формуле. */
    FORMULA_START_RANGE: 'FORMULA_START_RANGE',
    /**
     * `formula_start_temp` не задана (0), а формула включена: firmware клампит
     * 0 к 84 °C, поэтому модель ассюмирует 84 °C и предупреждает. Новый профиль
     * получает 92 °C, так что предупреждение — про старые профили. В «Авто 92+»
     * начало фиксировано на 92 °C и ноль поля не ассюмируется.
     */
    FORMULA_START_ASSUMED: 'FORMULA_START_ASSUMED',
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
    FORMULA_AUTO_MODE: 'FORMULA_AUTO_MODE',
    /** `heads_final` больше `min(периода голов, OPEN_MAX)` или не число. */
    HEADS_FINAL_RANGE: 'HEADS_FINAL_RANGE',
    /** `tank_mmhg` вне контракта SSVC: целое 0…50 мм рт. ст. */
    TANK_MMHG_RANGE: 'TANK_MMHG_RANGE',
    /** `parallel_v3` вне контракта SSVC: размер, температура или пара открытие/период. */
    PARALLEL_V3_RANGE: 'PARALLEL_V3_RANGE',
    /**
     * `ssvcSettings.extended_heads = 0`, но в профиле заданы release/heads_final:
     * «Сброс и снижение» выключено, поэтому модель их не считает (warning).
     */
    EXTENDED_HEADS_DISABLED: 'EXTENDED_HEADS_DISABLED',
    /** Целевая скорость фракции отрицательна или не число. */
    FLOW_INVALID: 'FLOW_INVALID',
    /**
     * Целевое ФЧ тела (`hearts.targetRefluxRatio`) для режима «Авто» —
     * `≤ 0` или нечисловое. R=0 означал бы «весь пар» (исходный дефект T5).
     * При явной `targetFlowMlh` поле не используется и не проверяется.
     */
    HEARTS_TARGET_R_RANGE: 'HEARTS_TARGET_R_RANGE',
    /**
     * Целевое ФЧ подголовников (`late_heads.targetRefluxRatio`) для режима
     * «Авто» — `≤ 0` или нечисловое. При явной `targetFlowMlh` поле не
     * используется и не проверяется. Отдельный код от тела: поля разных стадий.
     */
    LATE_HEADS_TARGET_R_RANGE: 'LATE_HEADS_TARGET_R_RANGE',
    /**
     * Крепость хвостов не может быть получена: `tails.strengthPct` вне диапазона
     * 0…100 % об. (error) или `ssvcSettings.tails_temp` в рабочем диапазоне, но
     * при 100 °C и выше не даёт положительной крепости (warning).
     *
     * Ноль нельзя превращать в объём (деление на 0 дало бы Infinity), а больше
     * 100 % об. — не объёмная доля. Не заданное поле — не ошибка: модель берёт
     * `TAILS_STRENGTH_DEFAULT` (45 %) или `tails_temp` (Task 6 / D4).
     */
    TAILS_STRENGTH_RANGE: 'TAILS_STRENGTH_RANGE',
    /**
     * `ssvcSettings.tails_temp` вне рабочего диапазона
     * `T_AZEOTROPE…TAILS_TEMP_MAX` (78.15…110 °C) у включённых хвостов.
     *
     * Кривая кипения клампит крепость (ниже 78.15 °C — к азеотропу 97.17 %,
     * «хвосты крепче продукта»), поэтому значение не используется: warning, а
     * крепость берётся из `tails.strengthPct` (Task 6 / D4).
     */
    TAILS_TEMP_RANGE: 'TAILS_TEMP_RANGE'
});

/** Округление к шагу 0.1 с — так значение печатается в SET. */
function roundTenth(value) {
    return Math.round(value * 10) / 10;
}

/** Значение укладывается в сетку 0.1 с (спецификация SET: одна десятичная). */
function isTenth(value) {
    return Number.isFinite(value) && Math.abs(Math.round(value * 10) - value * 10) < 1e-6;
}

/**
 * Создаёт объект проблемы контракта.
 * @param {string} code Стабильный код из `ISSUE_CODES`.
 * @param {string} message Человекочитаемое описание.
 * @param {{ field?: string, severity?: 'error'|'warning' }} [options]
 */
export function createIssue(code, message, options = {}) {
    const issue = {
        code,
        severity: options.severity === 'warning' ? 'warning' : 'error'
    };
    if (options.field) {
        issue.field = options.field;
    }
    issue.message = message;
    return issue;
}

/**
 * Есть ли среди проблем хотя бы одна ошибка (warning не блокирует план).
 */
export function hasErrors(issues) {
    return issues.some((issue) => issue.severity === 'error');
}

/** Убирает повторяющиеся проблемы (тот же код, поле и текст), сохраняя порядок. */
export function dedupeIssues(issues) {
    const seen = new Set();
    const result = [];
    for (const issue of issues) {
        // Текст входит в ключ: две стадии могут делить один клапан (поздние
        // фракции — valve_bw[2]), и это разные проблемы, а не дубли.
        const key = `${issue.code}|${issue.field ?? ''}|${issue.message}`;
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        result.push(issue);
    }
    return result;
}

/**
 * Печатает значение в сообщении, не вынося в текст NaN/Infinity:
 * `JSON.stringify(result)` не должен содержать этих подстрок (C7).
 *
 * Единый форматтер для `issues.js` и `index.js` (Task 3, F8): без `digits` —
 * обычное `String`, с `digits` — фиксированное число знаков после запятой.
 */
export function formatValue(value, digits) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
        return 'не число';
    }
    return typeof value === 'number' && digits !== undefined ? value.toFixed(digits) : String(value);
}

/**
 * Валидирует вход модели и добавляет проблемы в `issues`.
 *
 * Проверяются только те входы, которые модель обещает проверять (Task 1):
 * сырьё, мощность, стабилизация, пропускные способности включённых стадий,
 * периоды всех стадий, лимиты полей SSVC (Task 4) и крепость хвостов (Task 6).
 * Баланс фракций (`FRACTION_SUM_EXCEEDS_100`, `RESIDUAL_NEGATIVE`) считается
 * в `index.js` по результату плана, а не по отдельным полям формы.
 */
export function validateProfileInput(profile, issues = []) {
    const source = asObject(profile);
    const settings = asObject(source.ssvcSettings);
    const push = (code, field, message) => {
        issues.push(createIssue(code, message, { field }));
    };

    if (!Number.isFinite(source.volumeL) || source.volumeL <= 0) {
        push(
            ISSUE_CODES.VOLUME_INVALID,
            'volumeL',
            `Объём заливки должен быть положительным конечным числом, л; получено ${formatValue(source.volumeL)}`
        );
    }

    if (
        !Number.isFinite(source.strengthVol) ||
        source.strengthVol < 0 ||
        source.strengthVol > AZEOTROPE
    ) {
        push(
            ISSUE_CODES.STRENGTH_RANGE,
            'strengthVol',
            `Крепость сырца должна быть в диапазоне 0…${AZEOTROPE} % об.; получено ${formatValue(source.strengthVol)}`
        );
    }

    if (!Number.isFinite(source.powerKw) || source.powerKw <= 0) {
        push(
            ISSUE_CODES.POWER_INVALID,
            'powerKw',
            `Мощность нагрева должна быть больше 0 кВт; получено ${formatValue(source.powerKw)}`
        );
    }

    const hasStabilizationSec =
        source.stabilizationSec !== undefined && source.stabilizationSec !== null;
    if (hasStabilizationSec) {
        if (
            !Number.isInteger(source.stabilizationSec) ||
            source.stabilizationSec < 0 ||
            source.stabilizationSec > STABILIZATION_MAX_SEC
        ) {
            push(
                ISSUE_CODES.STABILIZATION_RANGE,
                'stabilizationSec',
                `Стабилизация должна быть целым числом 0…${STABILIZATION_MAX_SEC} с; получено ${formatValue(source.stabilizationSec)}`
            );
        }
    } else if (
        !Number.isFinite(source.stabilizationMin) ||
        source.stabilizationMin < 0 ||
        source.stabilizationMin > STABILIZATION_MAX_MIN
    ) {
        push(
            ISSUE_CODES.STABILIZATION_RANGE,
            'stabilizationMin',
            `Стабилизация должна быть в диапазоне 0…${STABILIZATION_MAX_MIN} мин; получено ${formatValue(source.stabilizationMin)}`
        );
    }

    // Клапаны нужны только ВКЛЮЧЁННЫМ стадиям (Task 5 / C2): выключенная стадия
    // не отбирает, поэтому нулевая пропускная способность её клапана — не ошибка
    // плана (она бы заблокировала расчёт, который стадию не использует).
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
            // Поле — фактический источник значения (конкретный valve_bw[i]),
            // а не индекс стадии (Task 1, F4).
            const field = capacities.sources[stage];
            push(
                ISSUE_CODES.VALVE_BW_INVALID,
                field,
                `Пропускная способность клапана ${SSVC_STAGE_LABELS[stage]} (${field}) должна быть больше 0 мл/ч; получено ${formatValue(capacity)}`
            );
        }
    }

    // Период есть в каждой паре настроек, поэтому проверяются все стадии,
    // даже отключённые: пара всё равно уходит в payload профиля.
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

    // --- Task 4 (C1/C3): лимиты полей, из которых считается план ------------

    // Декремент: контракт SSVC — целое 0…100 включительно (`SET decrement=101`
    // в документации помечен как ошибочный, а 100 — допустимый). На расчёт
    // плана декремент не влияет: это параметр контроллера, у модели нет
    // динамики колонны, поэтому 100 % не даёт ни логарифма нуля, ни
    // 0-секундного этапа.
    const decrement = settings.decrement;
    if (decrement !== undefined && decrement !== null) {
        if (!Number.isFinite(decrement) || decrement < 0 || decrement > 100) {
            push(
                ISSUE_CODES.DECREMENT_RANGE,
                'ssvcSettings.decrement',
                `Декремент должен быть числом 0…100 %; получено ${formatValue(decrement)}`
            );
        }
    }

    // Давление в кубе: контракт SSVC — целое число 0…50 мм рт. ст.
    const tankMmhg = settings.tank_mmhg;
    if (tankMmhg !== undefined && tankMmhg !== null) {
        if (
            !Number.isFinite(tankMmhg) ||
            !Number.isInteger(tankMmhg) ||
            tankMmhg < 0 ||
            tankMmhg > TANK_MMHG_MAX
        ) {
            push(
                ISSUE_CODES.TANK_MMHG_RANGE,
                'ssvcSettings.tank_mmhg',
                `Давление в кубе должно быть целым числом 0…${TANK_MMHG_MAX} мм рт. ст.; получено ${formatValue(tankMmhg)}`
            );
        }
    }

    // parallel_v3: по контракту SSVC 2.2.* SET задаёт ровно 4 диапазона
    // [температура, открытие, период]; температура и открытие ≤ 99.9, период
    // 1…999, открытие строго меньше периода. Пустой массив в профиле —
    // «параллельный отбор не настроен» (не ошибка).
    const parallelV3 = settings.parallel_v3;
    if (parallelV3 !== undefined && parallelV3 !== null) {
        if (!Array.isArray(parallelV3)) {
            push(
                ISSUE_CODES.PARALLEL_V3_RANGE,
                'ssvcSettings.parallel_v3',
                'Параллельный отбор клапаном №3 должен быть массивом диапазонов'
            );
        }
        else if (parallelV3.length !== 0 && parallelV3.length !== PARALLEL_V3_RANGES) {
            push(
                ISSUE_CODES.PARALLEL_V3_RANGE,
                'ssvcSettings.parallel_v3',
                `Параллельный отбор клапаном №3 должен состоять ровно из ${PARALLEL_V3_RANGES} диапазонов (или быть пустым)`
            );
        }
        else {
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
                // Температура первого диапазона игнорируется (он всегда 0 °C):
                // ни его значение, ни сетка не проверяются. Для остальных
                // требуется число 0…99.9 с сеткой 0.1 °C.
                if (
                    index > 0 &&
                    (!Number.isFinite(temperature) ||
                        temperature < 0 ||
                        temperature > OPEN_MAX ||
                        !isTenth(temperature))
                ) {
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
                }
                else if (Number.isFinite(open) && roundTenth(open) >= period) {
                    push(
                        ISSUE_CODES.PARALLEL_V3_RANGE,
                        `ssvcSettings.parallel_v3[${index}][1]`,
                        `Открытие диапазона ${index + 1} должно быть меньше периода (${period} с); получено ${formatValue(open)}`
                    );
                }
            });
        }
    }

    // Task 7/T4: formula_start_temp — контракт SSVC 84…100 °C. Проверяется
    // только при formula=1 и явно заданном (ненулевом) значении: 0/отсутствие —
    // «не задано», прошивка клампит 0 к 84 °C, поэтому модель ассюмирует 84 °C
    // и предупреждает (FORMULA_START_ASSUMED), а не падает. В «Авто 92+»
    // (formula=2) начало формулы фиксировано на 92 °C, сохранённое значение поля
    // не участвует — его диапазон не проверяем (иначе 50/120 дают ложный
    // FORMULA_START_RANGE и feasible=false).
    // Значение вне диапазона при formula=1 firmware клампит молча — не повторяем.
    const formula = settings.formula;
    const formulaEnabled = Number.isFinite(formula) && formula > 0;
    const formulaUsesStartTemp = formulaEnabled && formula !== 2;
    const formulaStartTemp = settings.formula_start_temp;
    if (
        formulaUsesStartTemp &&
        formulaStartTemp !== undefined &&
        formulaStartTemp !== null &&
        formulaStartTemp !== 0 &&
        (!Number.isFinite(formulaStartTemp) ||
            formulaStartTemp < FORMULA_START_TEMP_MIN ||
            formulaStartTemp > FORMULA_START_TEMP_MAX)
    ) {
        push(
            ISSUE_CODES.FORMULA_START_RANGE,
            'ssvcSettings.formula_start_temp',
            `Начальная температура формулы должна быть числом ${FORMULA_START_TEMP_MIN}…${FORMULA_START_TEMP_MAX} °C; ` +
                `получено ${formatValue(formulaStartTemp)}`
        );
    }

    // heads_final — время открытия клапана внутри периода голов. Значение
    // больше периода или OPEN_MAX устройство исполнить не может; отрицательное
    // и нулевое означают «снижение выключено» (совместимость со старыми профилями).
    const headsFinal = settings.heads_final;
    if (headsFinal !== undefined && headsFinal !== null) {
        if (!Number.isFinite(headsFinal)) {
            push(
                ISSUE_CODES.HEADS_FINAL_RANGE,
                'ssvcSettings.heads_final',
                `Открытие голов при снижении (heads_final) должно быть конечным числом, с; получено ${formatValue(headsFinal)}`
            );
        }
        else if (headsFinal > 0) {
            const headsPeriod = getStagePeriod(settings, 'heads');
            if (!isTenth(headsFinal)) {
                push(
                    ISSUE_CODES.HEADS_FINAL_RANGE,
                    'ssvcSettings.heads_final',
                    `Открытие голов при снижении (heads_final) должно быть кратно 0.1 с; получено ${formatValue(headsFinal)}`
                );
            }
            else if (headsFinal > OPEN_MAX) {
                push(
                    ISSUE_CODES.HEADS_FINAL_RANGE,
                    'ssvcSettings.heads_final',
                    `Открытие голов при снижении (heads_final) не может превышать ${OPEN_MAX} с; ` +
                        `получено ${formatValue(headsFinal, 1)}`
                );
            }
            else if (isValidPeriod(headsPeriod) && roundTenth(headsFinal) >= headsPeriod) {
                // Документация SSVC: heads_final должен быть меньше периода
                // голов — иначе «снижение» занимает весь период.
                push(
                    ISSUE_CODES.HEADS_FINAL_RANGE,
                    'ssvcSettings.heads_final',
                    `Открытие голов при снижении (heads_final) должно быть меньше периода голов ` +
                        `(${formatValue(headsPeriod)} с); получено ${formatValue(headsFinal, 1)}`
                );
            }
        }
    }

    // Задержка старта — контракт устройства, даже если модель её пока не считает.
    const startDelay = settings.start_delay;
    if (startDelay !== undefined && startDelay !== null) {
        if (!Number.isFinite(startDelay) || startDelay < 0 || startDelay > START_DELAY_MAX) {
            push(
                ISSUE_CODES.START_DELAY_RANGE,
                'ssvcSettings.start_delay',
                `Задержка старта должна быть числом 0…${START_DELAY_MAX} с; получено ${formatValue(startDelay)}`
            );
        }
    }

    // Сброс без скорости не может произойти: не превращаем release_timer
    // в «мёртвые» секунды таймера голов. Это предупреждение, а не ошибка:
    // остальной план исполним. При `extended_heads=0` сам сброс выключен, и
    // отдельное предупреждение о нём не нужно (см. EXTENDED_HEADS_DISABLED).
    const releaseTimer = settings.release_timer;
    const releaseSpeed = settings.release_speed;
    if (
        settings.extended_heads === 1 &&
        Number.isFinite(releaseTimer) &&
        releaseTimer > 0 &&
        !(Number.isFinite(releaseSpeed) && releaseSpeed > 0)
    ) {
        issues.push(createIssue(
            ISSUE_CODES.RELEASE_INCOMPLETE,
            `Сброс голов (release_timer=${formatValue(releaseTimer)} с) задан без скорости ` +
                `(release_speed=${formatValue(releaseSpeed)}): сброс не будет выполнен, ` +
                `и время сброса не добавлено в таймер голов`,
            { severity: 'warning', field: 'ssvcSettings.release_speed' }
        ));
    }

    // release_speed — время открытия клапана сброса внутри периода голов.
    // По контракту SSVC: не больше OPEN_MAX и строго меньше периода голов;
    // отрицательное/нулевое означает «сброс выключен» (совместимость профилей).
    // При extended_heads=0 поля сброса не участвуют в расчёте.
    if (settings.extended_heads === 1 && releaseSpeed !== undefined && releaseSpeed !== null) {
        if (!Number.isFinite(releaseSpeed)) {
            push(
                ISSUE_CODES.RELEASE_SPEED_RANGE,
                'ssvcSettings.release_speed',
                `Скорость сброса (release_speed) должна быть конечным числом, с; получено ${formatValue(releaseSpeed)}`
            );
        }
        else if (releaseSpeed > 0) {
            const headsPeriod = getStagePeriod(settings, 'heads');
            if (!isTenth(releaseSpeed)) {
                push(
                    ISSUE_CODES.RELEASE_SPEED_RANGE,
                    'ssvcSettings.release_speed',
                    `Скорость сброса (release_speed) должна быть кратна 0.1 с; получено ${formatValue(releaseSpeed)}`
                );
            }
            else if (releaseSpeed > OPEN_MAX) {
                push(
                    ISSUE_CODES.RELEASE_SPEED_RANGE,
                    'ssvcSettings.release_speed',
                    `Скорость сброса (release_speed) не может превышать ${OPEN_MAX} с; ` +
                        `получено ${formatValue(releaseSpeed, 1)}`
                );
            }
            else if (isValidPeriod(headsPeriod) && roundTenth(releaseSpeed) >= headsPeriod) {
                push(
                    ISSUE_CODES.RELEASE_SPEED_RANGE,
                    'ssvcSettings.release_speed',
                    `Скорость сброса (release_speed) должна быть меньше периода голов ` +
                        `(${formatValue(headsPeriod)} с); получено ${formatValue(releaseSpeed, 1)}`
                );
            }
        }
    }

    // Целевые скорости: отрицательное или нечисловое значение нельзя превращать
    // в отбор — иначе пара/таймер считаются по мусору.
    for (const stage of SSVC_STAGE_KEYS) {
        const fraction = asObject(source[stage]);
        const flow = fraction.targetFlowMlh;
        if (flow !== undefined && flow !== null && (!Number.isFinite(flow) || flow < 0)) {
            push(
                ISSUE_CODES.FLOW_INVALID,
                `${stage}.targetFlowMlh`,
                `Целевая скорость стадии ${SSVC_STAGE_LABELS[stage]} должна быть числом ≥ 0 мл/ч; получено ${formatValue(flow)}`
            );
        }
    }

    // Task 7/T5: целевое ФЧ тела нужно только в режиме «Авто» (нет явной
    // скорости). Отрицательное/нечисловое ФЧ нельзя молча превращать в 3.5:
    // это ошибка, а не «значение по умолчанию».
    const heartsFraction = asObject(source.hearts);
    const manualHeartsFlow = heartsFraction.targetFlowMlh;
    const heartsAuto = !(Number.isFinite(manualHeartsFlow) && manualHeartsFlow > 0);
    if (heartsFraction.enabled && heartsAuto) {
        const targetR = heartsFraction.targetRefluxRatio;
        if (
            targetR !== undefined &&
            targetR !== null &&
            (!Number.isFinite(targetR) || targetR <= 0)
        ) {
            push(
                ISSUE_CODES.HEARTS_TARGET_R_RANGE,
                'hearts.targetRefluxRatio',
                `Целевое ФЧ тела для режима «Авто» должно быть числом > 0; получено ${formatValue(targetR)}`
            );
        }
    }

    // То же для подголовников: «Авто» выводит скорость из мощности и целевого
    // ФЧ, поэтому невалидное ФЧ не должно подменяться дефолтом молча.
    const lateHeadsFraction = asObject(source.late_heads);
    const manualLateHeadsFlow = lateHeadsFraction.targetFlowMlh;
    const lateHeadsAuto = !(Number.isFinite(manualLateHeadsFlow) && manualLateHeadsFlow > 0);
    if (lateHeadsFraction.enabled && lateHeadsAuto) {
        const targetR = lateHeadsFraction.targetRefluxRatio;
        if (
            targetR !== undefined &&
            targetR !== null &&
            (!Number.isFinite(targetR) || targetR <= 0)
        ) {
            push(
                ISSUE_CODES.LATE_HEADS_TARGET_R_RANGE,
                'late_heads.targetRefluxRatio',
                `Целевое ФЧ подголовников для режима «Авто» должно быть числом > 0; получено ${formatValue(targetR)}`
            );
        }
    }

    // Крепость хвостов (Task 6/D4): новый вход модели. Проверяется только у
    // ВКЛЮЧЁННОЙ стадии — как клапаны (C2): выключенная стадия не отбирает, и
    // невалидное неиспользуемое поле не должно делать план невыполнимым.
    // 0/отрицательное/нечисловое значение нельзя превращать в объём продукта
    // (деление на 0 → Infinity), больше 100 % об. — не объёмная доля. Поле может
    // отсутствовать (старые профили): тогда модель берёт default 45 % или
    // `tails_temp`.
    if (asObject(source.tails).enabled) {
        const tailsStrength = asObject(source.tails).strengthPct;
        if (
            tailsStrength !== undefined &&
            tailsStrength !== null &&
            (!Number.isFinite(tailsStrength) || tailsStrength <= 0 || tailsStrength > 100)
        ) {
            push(
                ISSUE_CODES.TAILS_STRENGTH_RANGE,
                'tails.strengthPct',
                `Крепость хвостов должна быть числом больше 0 и не больше 100 % об.; получено ${formatValue(tailsStrength)}`
            );
        }
    }

    return issues;
}

/**
 * Рекурсивно заменяет нечисловые значения (Infinity/NaN) на 0, возвращая копию.
 *
 * Модель обещает, что `JSON.stringify(result)` не содержит Infinity/NaN:
 * иначе `JSON.stringify` молча превращает их в `null` и ломает payload.
 * Исходный объект не мутируется.
 *
 * @param {unknown} value Значение результата.
 * @param {(path: string, value: number) => void} [onInvalid] Колбэк для каждой замены.
 * @param {string} [path] Путь до значения для сообщения.
 */
export function sanitizeFiniteNumbers(value, onInvalid, path = '') {
    if (typeof value === 'number') {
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
    if (value !== null && typeof value === 'object') {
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
