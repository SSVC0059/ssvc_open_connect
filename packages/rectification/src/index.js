/**
 * Единая модель расчёта ректификации OpenConnect.
 *
 * Один и тот же файл используют:
 *  - интерфейс (калькулятор и редактор профилей) через Vite;
 *  - MCP-сервер (инструмент oc_calculate_plan);
 *  - документация (docs/calculator) — через сборку калькулятора интерфейса.
 *
 * Поэтому здесь нет внешних зависимостей и сборки: чистый ESM, который
 * одинаково исполняется в браузере и Node. Локальные модули (`physics.js`,
 * `ssvc.js`, `issues.js`, `constants.js`) — тот же ESM без зависимостей.
 * Типы — в index.d.ts.
 * * ============================================================================
 * [RU] ОПИСАНИЕ, ЛИЦЕНЗИЯ И ОТКАЗ ОТ ОТВЕТСТВЕННОСТИ
 * ============================================================================
 * Данный файл является частью проекта "SSVC Open Connect" и содержит модель
 * расчета технологического процесса дистилляции и ректификации.
 * * ВАЖНО: Исходный код данного проекта является открытым.
 * Оригинальные и изменённые части этого проекта лицензированы на условиях
 * Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0).
 * * ВЫ МОЖЕТЕ СВОБОДНО:
 * - Копировать и распространять материал на любом носителе и в любом формате.
 * - Адаптировать материал для создания производных произведений, даже в
 * коммерческих целях.
 * * ПРИ СОБЛЮДЕНИИ СЛЕДУЮЩИХ УСЛОВИЙ:
 * - Указание авторства: Необходимо указать автора и ссылку на лицензию.
 * - Сохранение открытости кода: Производные работы ДОЛЖНЫ распространяться
 * на тех же условиях и оставаться открытыми (CC BY-SA 4.0).
 * * СНЯТИЕ ОТВЕТСТВЕННОСТИ:
 * Этот проект предоставляется "как есть", без каких-либо гарантий. Использование
 * осуществляется на ваш собственный риск.
 * Авторы не несут ответственности за любые убытки или ущерб, возникшие
 * в результате использования данного ПО.
 * Работа с оборудованием и высоким напряжением требует специальных навыков
 * и соблюдения мер безопасности.
 * * Полный текст лицензии: https://creativecommons.org/licenses/by-sa/4.0/deed.ru
 * * ============================================================================
 * [EN] DESCRIPTION, LICENSE AND DISCLAIMER
 * ============================================================================
 * This file is part of the "SSVC Open Connect" project and contains the
 * distillation and rectification process calculation model.
 * * IMPORTANT: The source code of this project must remain open.
 * Original and modified parts are licensed under CC BY-SA 4.0.
 * * YOU ARE FREE TO:
 * - Share: copy and redistribute the material in any medium or format.
 * - Adapt: remix, transform, and build upon the material for any purpose,
 * even commercially.
 * * UNDER THE FOLLOWING TERMS:
 * - Attribution: You must give appropriate credit and provide a link to the license.
 * - ShareAlike: If you remix, transform, or build upon the material, you must
 * distribute your contributions under the same license and keep the source code open.
 * * DISCLAIMER:
 * This project is provided "as is" without any warranties. Use at your own risk.
 * The authors and participants are not liable for any losses or damages
 * arising from the use of this software.
 * * Full license text: https://creativecommons.org/licenses/by-sa/4.0/
 * ============================================================================
 */
import {
    AZEOTROPE,
    FIRST_PREDEC_TD2_DEFAULT,
    FORMULA_START_TEMP_DEFAULT,
    FORMULA_START_TEMP_MIN,
    HEARTS_TARGET_REFLUX_DEFAULT,
    LATE_HEADS_TARGET_REFLUX_DEFAULT,
    OPEN_MAX,
    OPEN_STEP,
    PRODUCT_STRENGTH,
    RHO_ETHANOL as RHO_ETHANOL_CONST,
    T_AZEOTROPE,
    TAILS_STRENGTH_DEFAULT,
    TAILS_TEMP_MAX,
    TIMER_MAX,
    TIMER_STEP,
    resolveStabilizationSeconds
} from './constants.js';
import {
    buildFormulaAnalytics,
    clampFirstPredecTd2,
    formulaStartTempForMode,
    predecState,
    simulateHearts
} from './formula.js';
import {
    createIssue,
    dedupeIssues,
    formatValue,
    hasErrors,
    ISSUE_CODES,
    sanitizeFiniteNumbers,
    validateProfileInput
} from './issues.js';
import * as physics from './physics.js';
import {
    asObject,
    encodePair,
    getStagePeriod,
    isValidPeriod,
    resolveValveCapacities,
    SSVC_STAGE_KEYS,
    SSVC_STAGE_LABELS
} from './ssvc.js';

// Константы — часть публичного контракта модели: лимиты и физика в одном месте.
export * from './constants.js';
// Правила формулы/предекремента — тоже контракт: те же значения нужны UI и MCP.
export {
    clampFirstPredecTd2,
    formulaSpeedFactor,
    formulaStartTempForMode,
    minHysteresisFor,
    normalizeFormulaStartTemp,
    predecState,
    predecWillWork
} from './formula.js';
// Коды проблем — тоже контракт: потребители сравнивают их со строками.
export { ISSUE_CODES } from './issues.js';
// Соответствие «стадия → индекс клапана» — часть контракта: UI/MCP не должны
// заводить свои литералы индексов.
export { VALVE_INDEX } from './ssvc.js';

/**
 * Поля `ssvcSettings`, которые `calculateProcess` пересчитывает сам.
 *
 * Только для них нечисловой результат — производная проблема (и при
 * `feasible=false` вычисленные настройки отбрасываются). Все остальные
 * `ssvcSettings.*` — вход профиля: о нечисловом значении сообщается его
 * фактическим путём (`ssvcSettings.hyst`), даже если вход уже невалиден.
 */
const COMPUTED_SSVC_SETTING_PATHS = new Set([
    'ssvcSettings.heads',
    'ssvcSettings.heads[0]',
    'ssvcSettings.late_heads',
    'ssvcSettings.late_heads[0]',
    'ssvcSettings.hearts',
    'ssvcSettings.hearts[0]',
    'ssvcSettings.tails',
    'ssvcSettings.tails[0]',
    'ssvcSettings.heads_timer',
    'ssvcSettings.late_heads_timer',
    // Task 9/D3: `start_delay` модель выводит из стабилизации, это не вход
    // профиля (входное значение по-прежнему проверяется `START_DELAY_RANGE`).
    'ssvcSettings.start_delay'
]);

/**
 * Убирает вышедший из контракта `period` из фракций результата, не мутируя вход.
 *
 * Единственный источник периода — `ssvcSettings.<stage>[1]`. Если вернуть старое
 * поле в результате, интерфейс снова сохранит его в профиль, и мёртвый ключ
 * останется в payload устройства.
 */
function stripFractionPeriod(profileRoot) {
    const out = { ...profileRoot };
    for (const stage of SSVC_STAGE_KEYS) {
        const fraction = out[stage];
        if (fraction !== null && typeof fraction === 'object' && !Array.isArray(fraction)) {
            const rest = { ...fraction };
            delete rest.period;
            out[stage] = rest;
        }
    }
    return out;
}
/** Полный объект SSVC по умолчанию для редактора профилей и normalizeProfile (без «дыр» в ключах). */
function defaultSsvcSettingsForProfile() {
    return {
        valve_bw: [7000, 12000, 7000],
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
        backlight: 'off',
        release_speed: 0,
        release_timer: 0,
        heads_final: 0
    };
}
/**
 * Создает конфигурацию UI со значениями по умолчанию.
 *
 * Период ШИМ у фракций не дублируется: единственный источник — пара
 * `ssvcSettings.<stage>[1]` (см. `VALVE_INDEX` и `resolveValveCapacities`).
 */
export function createDefaultProfile() {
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
export class DistillationCycleModel {
    // Греческие «rho» и удельные теплоты — в constants.js/physics.js.
    RHO_ETHANOL = RHO_ETHANOL_CONST;
    // --- Физика пара и кипения: тонкие обёртки над physics.js ---
    calculateVaporStrength(b) {
        return physics.calculateVaporStrength(b);
    }
    calculateBoilingTemp(b) {
        return physics.calculateBoilingTemp(b);
    }
    // Теплоты испарения зависят от температуры — свободные члены в constants.js
    getLWater(temp) {
        return physics.getLWater(temp);
    }
    getLEthanol(temp) {
        return physics.getLEthanol(temp);
    }
    /**
     * Перевод объемной доли (0.0-1.0) в массовую.
     * Используется для расчета теплоты испарения смеси.
     */
    volToMassFraction(volFraction) {
        return physics.volToMassFraction(volFraction);
    }
    /**
     * Расчет КПН (коэффициент паровой нагрузки) — отношение объёма КОНДЕНСАТА
     * (жидкостного эквивалента пара) к скорости отбора, то же число, что
     * `refluxRatio` (A2/T2, T8-2).
     */
    calculateRefluxRatio(volVaporPerHour, drawRateMlH) {
        return physics.calculateRefluxRatio(volVaporPerHour, drawRateMlH);
    }
    /**
     * Вычисляет физические свойства пара заданной крепости (для стадий плана —
     * крепость продукта 96 %, для хвостов — их крепость; D1/T2).
     * `volVaporPerHour` — объём КОНДЕНСАТА (жидкостный эквивалент пара), см.
     * physics.getVaporPhysics (T8-2). Централизованное место для физических
     * расчетов.
     */
    getVaporPhysics(vaporStrengthPct, powerWatts) {
        return physics.getVaporPhysics(vaporStrengthPct, powerWatts);
    }
    /**
     * Находит спиртуозность в кубе (vol %) для заданной температуры кипения.
     * Использует итерационный поиск (метод бисекции).
     */
    findStrengthByTemp(targetTemp) {
        return physics.findStrengthByTemp(targetTemp);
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
        // Ошибки входа уже объясняют, почему план невыполним. Производные
        // OUTPUT_NOT_FINITE по analytics были бы ложными ошибками в полях формы.
        const inputInvalid = hasErrors(issues);

        const plan = buildPlan(source);
        // Ошибки расчёта (недостижимая температура тела, отрицательный остаток)
        // дополняют ошибки входа: `feasible` считается по объединённому списку.
        issues.push(...plan.issues);
        // Числовые ключи корня («0», «1», …) — артефакт spread массива в объект —
        // снимает loader профиля (`profileSanitize`), а не модель: расчёт не
        // обязан чистить чужой payload.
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

        // Сначала собираем нечисловые поля молча: какие issues добавить, зависит
        // от того, был ли уже невалиден вход.
        // JSON.stringify молча превращает Infinity/NaN в null, поэтому модель
        // обязуется отдавать только конечные числа (C7).
        const invalidFields = [];
        const sanitized = sanitizeFiniteNumbers(draft, (field) => invalidFields.push(field));

        const isAnalyticsField = (field) => field === 'analytics' || field.startsWith('analytics.');
        // F3: нечисловое значение — «вычисленное» только для полей, которые
        // модель действительно пересчитывает. Остальные `ssvcSettings.*`
        // (hyst, release_speed, valve_bw[i], …) — входные: о них сообщается
        // фактическим путём, даже если вход уже невалиден по другой причине.
        const isComputedSettingsField = (field) => field === 'ssvcSettings' ||
            COMPUTED_SSVC_SETTING_PATHS.has(field);

        // Поля, которые уже объяснены ошибкой входа: повторять по ним
        // OUTPUT_NOT_FINITE (и «заменено на 0») — шум, значение и так невалидно.
        const inputErrorFields = new Set(issues.map((issue) => issue.field).filter(Boolean));

        for (const field of invalidFields) {
            if (isAnalyticsField(field) || isComputedSettingsField(field)) {
                // Производные значения: analytics остаются санитизированными,
                // вычисленные настройки при !feasible отбрасываются (см. ниже).
                continue;
            }
            if (inputInvalid && inputErrorFields.has(field)) {
                // F6: не дублируем ошибку входа отдельной записью про поле.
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
            // При уже невалидном входе производные числа санитизируются молча:
            // это следствия, а не отдельные поля формы (F3/F6).
            if (analyticsFields.length > 0) {
                issues.push(createIssue(
                    ISSUE_CODES.OUTPUT_NOT_FINITE,
                    `Расчёт дал нечисловые значения в analytics (полей: ${analyticsFields.length}); заменены на 0`,
                    { field: 'analytics' }
                ));
            }
            if (computedSettingsFields.length > 0) {
                // F5: вычисленные пары/таймеры при !feasible отбрасываются, поэтому
                // не обещаем «заменено на 0» — сообщаем, что возвращены входные.
                issues.push(createIssue(
                    ISSUE_CODES.OUTPUT_NOT_FINITE,
                    `Вычисленные настройки содержат нечисловые значения (полей: ${computedSettingsFields.length}); они отброшены, возвращены входные настройки`,
                    { field: 'ssvcSettings' }
                ));
            }
        }

        const allIssues = dedupeIssues(issues);
        const feasible = !hasErrors(allIssues);
        if (!feasible) {
            // Ошибка входа или нечисловой выход: вычисленные пары и таймеры не
            // отдаём. Возвращаем санитизированные ВХОДНЫЕ пары, иначе на
            // устройство уйдёт план, посчитанный по невозможным значениям.
            sanitized.ssvcSettings = sanitizeFiniteNumbers(inputSettings);
        }

        sanitized.analytics.issues = allIssues;
        sanitized.analytics.feasible = feasible;
        return sanitized;
    }
}

/** Период пары с fallback: нужен только чтобы некорректный вход не давал Infinity. */
function periodOr(settings, stage, fallback) {
    const period = getStagePeriod(settings, stage);
    return Number.isFinite(period) && period > 0 ? period : fallback;
}

/**
 * Требуемое время открытия клапана для пары `[open, period]`, с.
 *
 * Считается ДО любых ограничений: это фактическое открытие, которое нужно,
 * чтобы обеспечить `flowMlh` при пропускной способности `bwMlh`. Если клапан
 * или период не заданы (ошибка входа объясняется отдельно), возвращается 0 —
 * пара не должна содержать Infinity. Нечисловой поток не подменяется нулём:
 * такой результат отметит OUTPUT_NOT_FINITE.
 */
function requiredOpenSeconds(flowMlh, bwMlh, periodSec) {
    if (!(bwMlh > 0) || !(periodSec > 0)) {
        return 0;
    }
    // Нечисловой/переполненный поток не превращаем в 0: результат должен быть
    // помечен OUTPUT_NOT_FINITE, а не выглядеть как «клапан закрыт».
    return (flowMlh / bwMlh) * periodSec;
}

/**
 * Округляет таймер этапа до шага прошивки (Task 4).
 *
 * `TIMER_STEP` — требование контракта: прошивка принимает кратные значения.
 * Минимум `TIMER_STEP` — только для непустого включённого этапа: 0 означает
 * «этап не выполняется», а не «округлилось вниз до нуля».
 */
function quantizeTimer(rawSec, enabled) {
    if (!enabled) {
        return 0;
    }
    if (!Number.isFinite(rawSec)) {
        // Пусть sanitize результатов отметит OUTPUT_NOT_FINITE; 0 означал бы
        // «этап не нужен» и скрыл бы переполнение.
        return rawSec;
    }
    if (rawSec <= 0) {
        return 0;
    }
    return Math.max(TIMER_STEP, Math.round(rawSec / TIMER_STEP) * TIMER_STEP);
}

/**
 * Проверяет, что требуемое открытие помещается в пару `[open, period]`.
 *
 * Молчаливое клампирование запрещено (Task 4 / C1): фактический отбор при
 * `open = period` был бы другим, а `open > 99.9` устройство не примет. Поэтому
 * возвращается error-issue с полем пары, и план становится невыполнимым.
 * Если клапан/период невалидны, ошибка уже есть во входе — не дублируем её.
 */
function checkPairOpen(issues, stage, requiredOpen, periodSec, bwMlh) {
    if (!(bwMlh > 0) || !isValidPeriod(periodSec) || !Number.isFinite(requiredOpen)) {
        return;
    }
    const field = `ssvcSettings.${stage}[0]`;
    const limit = Math.min(periodSec, OPEN_MAX);
    const open = Number(requiredOpen.toFixed(1));
    // F4: положительный поток, но открытие меньше шага пары — устройство
    // фактически не откроет клапан. Это warning, а не ошибка входа.
    if (requiredOpen > 0 && open === 0) {
        issues.push(createIssue(
            ISSUE_CODES.OPEN_BELOW_RESOLUTION,
            `Для стадии ${SSVC_STAGE_LABELS[stage]} требуется открытие ` +
                `${formatValue(requiredOpen, 2)} с, но пара кодируется с шагом ${OPEN_STEP} с ` +
                `и округляется до 0.0 с — клапан не откроется, фактический отбор будет нулевым`,
            { severity: 'warning', field }
        ));
    }
    // F6: печатаем фактическое (неокруглённое) открытие, иначе текст
    // «нужно 99.9 … не больше 99.9» противоречит причине ошибки.
    if (requiredOpen > limit + 1e-9) {
        issues.push(createIssue(
            ISSUE_CODES.OPEN_EXCEEDS_LIMIT,
            `Для стадии ${SSVC_STAGE_LABELS[stage]} нужно открытие клапана ` +
                `${formatValue(requiredOpen, 2)} с, а пара [open, period] допускает не больше ` +
                `min(${formatValue(periodSec)}, ${OPEN_MAX}) = ${formatValue(limit)} с; ` +
                `фактический отбор будет другим — пара не может быть исполнена`,
            { field }
        ));
    }
}

/** Проверяет, что таймер включённой стадии помещается в сутки (`TIMER_MAX`). */
function checkTimerRange(issues, stage, rawSec, enabled) {
    if (enabled && Number.isFinite(rawSec) && rawSec > TIMER_MAX) {
        issues.push(createIssue(
            ISSUE_CODES.TIMER_OUT_OF_RANGE,
            // F6: фактическое значение, а не округлённое до 86400 в тексте.
            `Таймер стадии ${SSVC_STAGE_LABELS[stage]} — ${formatValue(rawSec, 2)} с, ` +
                `больше допустимых ${TIMER_MAX} с (сутки); этап не помещается в контракт устройства`,
            { field: `ssvcSettings.${stage}_timer` }
        ));
    }
}

/**
 * Крепость в кубе из фактического остатка, % об.
 *
 * Раньше здесь стоял `Math.max(0.1, ...)`: отрицательный остаток превращался
 * в «0.1 %» и ошибка баланса АС/объёма становилась невидимой. Теперь модель
 * отдаёт фактическое значение, а отрицательный остаток — error-issue
 * (`RESIDUAL_NEGATIVE`, Task 3).
 */
function cubeStrengthPercent(alcoholMl, volumeL) {
    return (alcoholMl / (volumeL * 1000)) * 100;
}

/** Допуск суммы фракций: 100.000000001 % — это ещё ровно 100 %, а не перебор. */
const FRACTION_SUM_EPSILON = 1e-9;

/** Допуск баланса АС после стадий, мл: отрицательный остаток больше него — ошибка. */
const BALANCE_EPSILON_AS_ML = 1e-6;

/**
 * Сумма процентов ВКЛЮЧЁННЫХ фракций (C2 + C4).
 *
 * Выключенная стадия не участвует ни в отборе, ни в проверке суммы: профиль
 * «головы 95 % выключены + тело 75 %» выполним. Нечисловой процент не суммируем —
 * о нём сообщает OUTPUT_NOT_FINITE, а не ложный перебор.
 */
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

/**
 * Аналитика плана, который нельзя посчитать (нет нагрева или сумма включённых
 * фракций > 100 % от АС).
 *
 * Куб не тронут: все стадии — нули, остаток равен заливке. Раньше сумма > 100 %
 * выяснялась только по отрицательному остатку, который `Math.max(0.1, …)`
 * маскировал под «0.1 %»; теперь план не считается вовсе, поэтому отрицательного
 * АС и подмены на 0.1 % не бывает.
 */
function unplannedAnalytics(profile, stabSec) {
    return {
        totalAS: Math.round(profile.volumeL * 1000 * (profile.strengthVol / 100)),
        boilingTemp: Number(physics.calculateBoilingTemp(profile.strengthVol).toFixed(2)),
        stabilizationSec: Math.round(stabSec),
        residueMl: Math.round(profile.volumeL * 1000),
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

/** Результат `buildPlan` для непосчитанного плана: те же поля, что у полного. */
function unplannedResult(profile, hearts, stabSec, issues) {
    return {
        issues,
        heartsPercent: Number.isFinite(hearts.percent) ? hearts.percent : 0,
        settingsOverrides: {},
        analytics: unplannedAnalytics(profile, stabSec)
    };
}

/**
 * Объём продукта заданной крепости из абсолютного спирта (Task 6 / D9).
 *
 * Единственное место пересчёта «АС → объём продукта». Процент фракции всегда
 * означает долю АС (`AS = totalAS · percent/100`), а объём зависит от крепости
 * продукта: 96 % для голов/подголовников/тела, фактическая крепость хвостов
 * для хвостов. Раньше головы/подголовники/хвосты считались 96 %-продуктом
 * «по месту», из-за чего один и тот же процент давал разный смысл.
 *
 * @param {number} asMl Абсолютный спирт фракции, мл
 * @param {number} strengthFraction Крепость продукта, доли объёма (0…1).
 *   Предусловие: `strengthFraction > 0` — все вызовы его гарантируют
 *   (`PRODUCT_STRENGTH` = 0.96 или проверенная крепость хвостов). Ноль не
 *   маскируется возвратом 0: получился бы `Infinity`, который поймает
 *   `OUTPUT_NOT_FINITE` и заблокирует пары (C7).
 * @returns {number} Объём продукта, мл
 */
function productVolumeFromAS(asMl, strengthFraction) {
    return asMl / strengthFraction;
}

/**
 * Крепость хвостов, доли объёма. Приоритет источников (D4):
 *
 *  1. `ssvcSettings.tails_temp > 0` в рабочем диапазоне `T_AZEOTROPE…TAILS_TEMP_MAX`
 *     (78.15…110 °C) — температура завершения хвостов; крепость берётся по кривой
 *     кипения куба (`physics.findStrengthByTemp`), если она положительна;
 *  2. `tails.strengthPct` — явная крепость продукта хвостов (>0…100 %);
 *     значения выше азеотропа (97.17 % об.) клампятся к нему: крепче
 *     водно-спиртовая смесь при 1 атм не бывает. Кламп здесь — единственное
 *     место, поэтому объём продукта, таймер и КПН хвостов считаются по ОДНОЙ
 *     крепости (T8-5), а не «100 % для объёма / 97.17 % для пара»;
 *  3. `TAILS_STRENGTH_DEFAULT` (45 %) — старые профили без поля.
 *
 * Вне диапазона `tails_temp` кривая кипения клампит крепость (ниже 78.15 °C —
 * к азеотропу 97.17 %, выше 100 °C — к 0), поэтому значение не используется:
 * `buildPlan` добавляет warning (`TAILS_TEMP_RANGE`/`TAILS_STRENGTH_RANGE`), а
 * расчёт берёт `tails.strengthPct`. Некорректный `tails.strengthPct` не
 * подменяется молча: его ловит `validateProfileInput` (TAILS_STRENGTH_RANGE);
 * здесь для уже невалидного входа возвращается 45 %, чтобы аналитика осталась
 * конечной (деление на 0 дало бы Infinity).
 */
function resolveTailsStrengthFraction(tails, settings) {
    const tailsTemp = settings.tails_temp;
    if (
        Number.isFinite(tailsTemp) &&
        tailsTemp >= T_AZEOTROPE &&
        tailsTemp <= TAILS_TEMP_MAX &&
        physics.findStrengthByTemp(tailsTemp) > 0
    ) {
        return physics.findStrengthByTemp(tailsTemp) / 100;
    }
    const strengthPct = tails.strengthPct;
    if (Number.isFinite(strengthPct) && strengthPct > 0 && strengthPct <= 100) {
        return Math.min(strengthPct, AZEOTROPE) / 100;
    }
    return TAILS_STRENGTH_DEFAULT / 100;
}

/**
 * Считает план процесса по профилю: фракции, скорости, таймеры, КПН, остаток.
 * Не валидирует вход и не собирает `issues` — это делает `calculateProcess`.
 * Входной профиль не мутирует.
 */
function buildPlan(source) {
    const profile = asObject(source);
    const settings = asObject(profile.ssvcSettings);
    // Ошибки самого расчёта (в отличие от ошибок входа из `validateProfileInput`):
    // недостижимая температура тела и отрицательный остаток. `calculateProcess`
    // добавляет их к issues входа и по ним же считает `feasible`.
    const planIssues = [];
    const heads = asObject(profile.heads);
    const lateHeads = asObject(profile.late_heads);
    const hearts = asObject(profile.hearts);
    const tails = asObject(profile.tails);
    const lateHeadsEnabled = Boolean(lateHeads.enabled);
    const tailsEnabled = Boolean(tails.enabled);
    // C2: головы и тело получили ту же enabled-семантику, что подголовники и
    // хвосты: выключенная стадия не отбирает и не участвует в балансе.
    const headsEnabled = Boolean(heads.enabled);
    const heartsEnabled = Boolean(hearts.enabled);
    // Task 7/T7: «Сброс и снижение» — один тумблер SSVC `extended_heads`.
    // При 0 release/heads_final не считаются вовсе, даже если поля в профиле
    // остались от старой версии; при 1 — считаются как раньше.
    const extendedHeads = settings.extended_heads === 1;
    const netPowerWatts = profile.powerKw * 1000;
    // Канонические секунды: `stabilizationSec` (новые профили), иначе старые
    // минуты `stabilizationMin`. D3/Task 9: стабилизация — отдельный этап.
    const stabSec = resolveStabilizationSeconds(profile);
    const stabilizationSec = Math.round(stabSec);
    // C4: сумма процентов включённых фракций не может превышать 100 % АС — иначе
    // план отбирает больше спирта, чем есть. Раньше это выяснялось только по
    // отрицательному остатку, который `Math.max(0.1, …)` маскировал под «0.1 %».
    // Теперь план не считается вовсе: причина названа кодом, отрицательного АС нет.
    const enabledPercentSum = enabledFractionPercentSum(profile);
    if (enabledPercentSum > 100 + FRACTION_SUM_EPSILON) {
        planIssues.push(createIssue(
            ISSUE_CODES.FRACTION_SUM_EXCEEDS_100,
            `Сумма процентов включённых фракций ${formatValue(enabledPercentSum, 2)} % от АС ` +
                `больше 100 %: план отобрал бы больше спирта, чем есть в кубе. ` +
                `Уменьшите проценты или выключите лишние фракции`,
            { field: 'fractions' }
        ));
        return unplannedResult(profile, hearts, stabSec, planIssues);
    }
    // C1: без нагрева нет пара — таймеры/скорости/пары не считаются. Раньше
    // авторасчёт голов делил на минимальное время и выдавал 777600 мл/ч, а
    // таймеры («13330 с») выглядели валидным планом при `feasible=false`.
    // Ошибку POWER_INVALID уже добавила валидация входа.
    if (!(netPowerWatts > 0)) {
        return unplannedResult(profile, hearts, stabSec, planIssues);
    }
    // Начальные параметры куба
    let currentStrengthVol = profile.strengthVol;
    let currentVolumeL = profile.volumeL;
    let totalAS_ml = currentVolumeL * 1000 * (currentStrengthVol / 100);
    const initialTotalAS = totalAS_ml;
    // D1/T2: один состав пара для верха колонны — крепость ПРОДУКТА 96 %.
    // Головы, подголовники и тело отбираются одним и тем же паром, поэтому и
    // физика у них общая; хвосты — паром своей крепости (D4). Равновесие над
    // кубом (`calculateVaporStrength`) для стадий плана не применяется: пар
    // 79 % и продукт 96 % — взаимоисключающие допущения для одного потока.
    const physicsTop = physics.getVaporPhysics(PRODUCT_STRENGTH * 100, netPowerWatts);
    // Пропускные способности клапанов: одна точка правды — ssvc.js.
    // VALVE_INDEX: головы — 0, тело — 1, клапан 3 — 2.
    // Подголовники и хвосты делят клапан 3; fallback на клапан тела убран.
    const capacities = resolveValveCapacities(settings);
    const bw_heads = capacities.heads;
    const bw_late = capacities.late_heads;
    const bw_tails = capacities.tails;
    // Основной клапан (тело) — индекс 1, не «клапан 3».
    const bw_body = capacities.hearts;
    // Периоды пар: значения уже проверены `validateProfileInput`; fallback нужен
    // только чтобы некорректный вход не давал Infinity.
    const headsCyclePeriod = periodOr(settings, 'heads', 10);
    const lateHeadsPeriod = periodOr(settings, 'late_heads', 0);
    const heartsPeriod = periodOr(settings, 'hearts', 0);
    const tailsPeriod = periodOr(settings, 'tails', 0);
    // ===========================================================================
    // --- 1. РАСЧЕТ ГОЛОВ (С учетом опции "Сброс и снижение") ------
    // C2: выключенные головы не отбирают: 0 объёма/АС/таймера, отбор (сброс)
    // не выполняется, куб сохраняет исходную крепость — следующая стадия видит
    // именно это состояние. Значения по умолчанию — для выключенной стадии.
    // Task 6/D9: `heads.percent` — доля АС (216 мл АС для 3 % от 7200), а
    // `fractions.headsMl` — объём 96 %-продукта (225 мл). Скорость/таймер
    // считаются по объёму продукта: отбирается именно он.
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
        totalHeadsAS = (initialTotalAS * heads.percent) / 100;
        totalHeadsProductMl = productVolumeFromAS(totalHeadsAS, PRODUCT_STRENGTH);
        const rawReleaseTimer = settings.release_timer;
        const releaseTimerSec = Number.isFinite(rawReleaseTimer) && rawReleaseTimer > 0 ? rawReleaseTimer : 0;
        const rawReleaseSpeed = settings.release_speed;
        const releaseOpenSec = Number.isFinite(rawReleaseSpeed) && rawReleaseSpeed > 0 ? rawReleaseSpeed : 0;
        const rawHeadsFinal = settings.heads_final;
        const headsFinalRequested = Number.isFinite(rawHeadsFinal) && rawHeadsFinal > 0 ? rawHeadsFinal : 0;
        // T7: «Сброс и снижение» — один тумблер `extended_heads`. При 0 поля
        // release/heads_final не считаются, даже если остались в профиле от
        // старой версии. Не молчим: пользователь просил сброс/снижение, а план
        // его не выполняет.
        if (
            !extendedHeads &&
            (releaseTimerSec > 0 || releaseOpenSec > 0 || headsFinalRequested > 0)
        ) {
            planIssues.push(createIssue(
                ISSUE_CODES.EXTENDED_HEADS_DISABLED,
                `«Сброс и снижение» выключено (extended_heads=0): release_timer/release_speed/heads_final ` +
                    `не учитываются в расчёте голов. Включите extended_heads=1 или очистите эти поля`,
                { severity: 'warning', field: 'ssvcSettings.extended_heads' }
            ));
        }
        // C3: сброс без скорости не может произойти — «мёртвые» секунды не
        // добавляются в таймер голов. Warning RELEASE_INCOMPLETE добавляет
        // валидация входа, только когда «Сброс и снижение» включено.
        const releaseActive = extendedHeads && releaseTimerSec > 0 && releaseOpenSec > 0;
        const rTimer = releaseActive ? releaseTimerSec : 0;
        const rOpen = releaseActive ? releaseOpenSec : 0;
        const hFinal = extendedHeads ? headsFinalRequested : 0;
        // Расчёт времени одного полного испарения АС в кубе (`oneCycleTime`).
        // D1/T2: считаем по ЭТАНОЛЬНОМУ пару верха (состав продукта 96 %), а не
        // по равновесию над кубом (79 %): смена состава — причина, по которой
        // для 18 л / 40 % / 2.5 кВт время уменьшилось с ~3660 до ~2215 с.
        const alcoholMassG = initialTotalAS * RHO_ETHANOL_CONST;
        const totalVaporMassPerSec = netPowerWatts > 0 ? netPowerWatts / 1000 / physicsTop.lMix : 0;
        const alcoholVaporMassPerSecG = totalVaporMassPerSec * physicsTop.strengthMass * 1000;
        oneCycleSec_heads = alcoholVaporMassPerSecG > 0 ? alcoholMassG / alcoholVaporMassPerSecG : 0;
        // Скорости в мл/ч
        releaseFlowMlh = (rOpen / headsCyclePeriod) * bw_heads;
        releaseMl = (releaseFlowMlh * rTimer) / 3600;
        // Определение стартовой скорости основного отбора
        if (heads.targetFlowMlh && heads.targetFlowMlh > 0) {
            // Не клампим к клапану: иначе «требуемое открытие» искусственно
            // уменьшилось бы, и пара выглядела бы исполнимой при другом отборе.
            headsStartFlowMlh = heads.targetFlowMlh;
        }
        else {
            // Если авто-расчет: используем желаемое количество циклов полного испарения АС
            const cycles = heads.targetCycles || 2;
            const targetTotalTimeSec = Math.max(1, oneCycleSec_heads * cycles);
            // Вычисляем необходимую стартовую скорость, чтобы успеть добрать остаток
            const remainingToCollect = Math.max(0, totalHeadsProductMl - releaseMl);
            headsStartFlowMlh = (remainingToCollect * 3600) / Math.max(1, targetTotalTimeSec - rTimer);
        }
        // РАСЧЕТ ВРЕМЕНИ ОТКРЫТИЯ КЛАПАНА ДЛЯ ИНТЕРФЕЙСА (в секундах)
        // Это значение, которое "пойдет" в первый элемент массива ssvcSettings.heads.
        // Сначала — требуемое открытие, потом проверка лимита (C1): не клампим.
        headsOpenTime = requiredOpenSeconds(headsStartFlowMlh, bw_heads, headsCyclePeriod);
        checkPairOpen(planIssues, 'heads', headsOpenTime, getStagePeriod(settings, 'heads'), bw_heads);
        // 1.3 Финальная скорость при снижении. T7: `heads_final` — это время
        // открытия клапана, поэтому корректное снижение обязано быть меньше
        // требуемого открытия в начале отбора (< headsOpen). Иначе «снижение»
        // разгоняло бы отбор вверх; такое значение не применяем и предупреждаем.
        headsFinalFlowMlh = hFinal > 0 ? (hFinal / headsCyclePeriod) * bw_heads : headsStartFlowMlh;
        // Если значение уже нарушает статический контракт (OPEN_MAX/период),
        // валидация входа даёт error — отдельное предупреждение не дублируем.
        const headsPeriod = getStagePeriod(settings, 'heads');
        const headsFinalStaticallyInvalid = hFinal > OPEN_MAX ||
            (isValidPeriod(headsPeriod) && hFinal >= headsPeriod);
        if (headsFinalStaticallyInvalid) {
            // Уже error (OPEN_MAX/период): не показываем «снижение вверх» даже
            // в аналитике невыполнимого плана.
            headsFinalFlowMlh = headsStartFlowMlh;
        }
        else if (
            hFinal > 0 &&
            headsStartFlowMlh > 0 &&
            headsOpenTime > 0 &&
            hFinal >= headsOpenTime
        ) {
            planIssues.push(createIssue(
                ISSUE_CODES.HEADS_FINAL_RANGE,
                `Открытие голов при снижении (heads_final=${formatValue(hFinal, 1)} с) не меньше ` +
                    `требуемого открытия в начале отбора (${formatValue(headsOpenTime, 2)} с): ` +
                    `это не снижение, а рост скорости. Снижение не применяется — финальная ` +
                    `скорость равна стартовой`,
                { severity: 'warning', field: 'ssvcSettings.heads_final' }
            ));
            headsFinalFlowMlh = headsStartFlowMlh;
        }
        // РАСЧЕТ ВРЕМЕНИ ОСНОВНОГО ЭТАПА
        let mainHeadsTimerSec = 0;
        const remainingVolMl = Math.max(0, totalHeadsProductMl - releaseMl);
        if (remainingVolMl > 0) {
            if (hFinal > 0 && headsFinalFlowMlh < headsStartFlowMlh) {
                // Учитываем среднюю скорость при снижении (декременте)
                const avgFlowMlh = (headsStartFlowMlh + headsFinalFlowMlh) / 2;
                mainHeadsTimerSec = (remainingVolMl / avgFlowMlh) * 3600;
            }
            else {
                mainHeadsTimerSec = (remainingVolMl / headsStartFlowMlh) * 3600;
            }
        }
        // Task 9/D3: таймер голов — ТОЛЬКО отбор (сброс + основной этап).
        // Стабилизация в него больше не входит: на устройстве это отдельный
        // `start_delay`, иначе головы отбирались бы лишние 20 минут. Для
        // отображения стабилизация добавляется к `analytics.timers.heads`
        // позже, один раз (см. `headsDisplaySec`).
        headsTimerSec = rTimer + mainHeadsTimerSec;
        headRefluxRatio = physics.calculateRefluxRatio(physicsTop.volVaporPerHour, headsStartFlowMlh);
        // Обновляем куб после голов: АС уходит ровно `percent` от initialTotalAS,
        // объём — по объёму продукта при 96 %.
        totalAS_ml -= totalHeadsAS;
        currentVolumeL -= totalHeadsProductMl / 1000;
        currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
    }
    // --- 2. РАСЧЕТ ПОДГОЛОВНИКОВ ---
    // Task 6/D9: подголовники, как и головы, — 96 %-продукт: `percent` — доля
    // АС, объём продукта считается через `productVolumeFromAS`, таймер — по нему.
    // D1: подголовники — тот же пар верха (96 %), что головы и тело.
    let lateHeadsTimerSec = 0, lateHeadsOpenTime = 0, lateHeadsFlow = 0;
    let lateHeadsAS = 0, lateHeadsProductMl = 0, lateHeadsRefluxRatio = 0;
    if (lateHeadsEnabled) {
        const lateTargetFlow = lateHeads.targetFlowMlh;
        // C3: отрицательный/нечисловой поток — ошибка входа (FLOW_INVALID), а не
        // «отбор»: объём подголовников без фактического отбора не вычитается.
        const targetInvalid = lateTargetFlow !== undefined && lateTargetFlow !== null &&
            (!Number.isFinite(lateTargetFlow) || lateTargetFlow < 0);
        // «Авто» подголовников привязан к мощности, как и у тела (D5): отбор
        // `объём конденсата / (R + 1)`. Раньше брался 10 % клапана 3 — это не
        // физика, а произвольный дефолт оборудования: при смене клапана менялся
        // план, а при смене мощности — нет. R настраивается
        // (`late_heads.targetRefluxRatio`), по умолчанию 15.
        const rawLateTargetR = lateHeads.targetRefluxRatio;
        const lateTargetR = Number.isFinite(rawLateTargetR) && rawLateTargetR > 0
            ? rawLateTargetR
            : LATE_HEADS_TARGET_REFLUX_DEFAULT;
        const autoFlow = (physicsTop.volVaporPerHour * 1000) / (lateTargetR + 1);
        const candidateFlow = Number.isFinite(lateTargetFlow) && lateTargetFlow > 0
            ? lateTargetFlow
            : autoFlow;
        // Нулевой/отрицательный клапан — VALVE_BW_INVALID (валидация входа);
        // без клапана отбор невозможен, поэтому и объём не вычитается.
        const canDraw = !targetInvalid && candidateFlow > 0 && bw_late > 0;
        if (canDraw) {
            lateHeadsAS = initialTotalAS * (lateHeads.percent / 100);
            lateHeadsProductMl = productVolumeFromAS(lateHeadsAS, PRODUCT_STRENGTH);
            lateHeadsFlow = candidateFlow;
            lateHeadsTimerSec = lateHeadsFlow > 0 ? (lateHeadsProductMl / lateHeadsFlow) * 3600 : 0;
            lateHeadsOpenTime = requiredOpenSeconds(lateHeadsFlow, bw_late, lateHeadsPeriod);
            checkPairOpen(planIssues, 'late_heads', lateHeadsOpenTime, getStagePeriod(settings, 'late_heads'), bw_late);
            lateHeadsRefluxRatio = physics.calculateRefluxRatio(physicsTop.volVaporPerHour, lateHeadsFlow);
            totalAS_ml -= lateHeadsAS;
            currentVolumeL -= lateHeadsProductMl / 1000;
            currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
        }
    }
    // --- 3. РАСЧЕТ ТЕЛА ---
    // C2: выключенное тело не отбирает: его АС/объём остаются в кубе и уходят
    // в хвосты/остаток; следующая стадия видит именно это состояние.
    let heartsProductMl = 0;
    // Фактически отобранный объём симуляции формулы (равен плану без формулы).
    let heartsDrawnMl = 0;
    let formulaAnalytics;
    // При ошибке недостижимой температуры поле `hearts.percent` не имеет
    // физического смысла, но контракт требует вернуть вход: не подменяем его 0.
    let calculatedHeartsPercent = Number.isFinite(hearts.percent) ? hearts.percent : 0;
    let heartsInitialSpeed = 0;
    let heartsAverageSpeed = 0;
    let heartsFinalSpeed = 0;
    let heartsTimerSec = 0;
    let heartsOpenTime = 0;
    let heartsRefluxRatio = 0;
    // D2: `hearts_finish_temp` — температура куба, поэтому целевая крепость
    // берётся по кривой кипения куба, а не по верху колонны.
    const finishTemp = settings.hearts_finish_temp;
    const hasFinishTemp = Number.isFinite(finishTemp) && finishTemp > 0;
    if (heartsEnabled) {
        if (hasFinishTemp) {
            // 1. Целевая спиртуозность в кубе при T завершения, доли.
            const targetCubeStrength = physics.findStrengthByTemp(finishTemp) / 100;
            // 2. Сколько АС должно остаться в кубе к концу тела.
            const targetResidualAS = currentVolumeL * 1000 * targetCubeStrength;
            // 3. Объём тела из баланса АС и объёма:
            //    s = (A − 0.96·P) / (V − P)  =>  P = (A − V·s) / (0.96 − s).
            //    Старая формула делила на 0.96 (как будто объём куба не меняется),
            //    поэтому остаток не выходил на заданную крепость: недобор тела
            //    16–36 % и `calculateBoilingTemp(residualFortress)` выше цели.
            const targetDenominator = PRODUCT_STRENGTH - targetCubeStrength;
            const targetAvailableAS = totalAS_ml - targetResidualAS;
            if (!(targetDenominator > 0)) {
                planIssues.push(createIssue(
                    ISSUE_CODES.HEARTS_TARGET_UNREACHABLE,
                    `Температура завершения тела ${finishTemp} °C соответствует крепости куба ` +
                        `${formatValue(targetCubeStrength * 100, 1)} % — не меньше крепости продукта ` +
                        `${PRODUCT_STRENGTH * 100} %; объём тела не определён`,
                    { field: 'ssvcSettings.hearts_finish_temp' }
                ));
            }
            else if (targetAvailableAS < 0) {
                planIssues.push(createIssue(
                    ISSUE_CODES.HEARTS_TARGET_UNREACHABLE,
                    `Крепость при T=${finishTemp} °C (${formatValue(targetCubeStrength * 100, 1)} %) ` +
                        `выше крепости куба к началу тела (${formatValue(currentStrengthVol, 1)} %); ` +
                        `тело не может её достичь — объём тела не определён`,
                    { field: 'ssvcSettings.hearts_finish_temp' }
                ));
            }
            else {
                heartsProductMl = targetAvailableAS / targetDenominator;
                // Для обратной связи обновляем процент в аналитике
                calculatedHeartsPercent = Number((((heartsProductMl * PRODUCT_STRENGTH) / initialTotalAS) * 100).toFixed(1));
            }
        }
        else {
            // D9/Task 6: `hearts.percent` — доля АС; объём тела — при 96 %.
            const heartsAS = (initialTotalAS * hearts.percent) / 100;
            heartsProductMl = productVolumeFromAS(heartsAS, PRODUCT_STRENGTH);
        }
        // Расчет скоростей и таймеров
        const formula = settings.formula;
        const isFormulaEnabled = Number.isFinite(formula) && formula > 0;
        // Task 7/F1 + main: `formula_start_temp = 0` — незаданное поле, а не «92».
        // Firmware клампит 0 к 84 °C (`SvcSettings.cpp`, `setFormulaStartTemp`:
        // 84…100), поэтому `normalizeFormulaStartTemp(0)` возвращает 84 °C, а не
        // 92 (сознательное отклонение от main). Новый профиль получает 92 °C
        // (`FORMULA_START_TEMP_DEFAULT`) через `createDefaultProfile`, а не через
        // нормализацию нуля. В «Авто 92+» начало фиксировано на 92 °C, поле не
        // участвует — предупреждать о нуле там не о чем.
        const rawFormulaStart = settings.formula_start_temp;
        const formulaStartUnset = rawFormulaStart === undefined || rawFormulaStart === null ||
            rawFormulaStart === 0;
        let formulaStart = 0;
        if (isFormulaEnabled) {
            // Для режима 1 ноль нормализуется к 84 °C — ровно то, что сделает
            // прошивка; отдельная ветка fallback больше не нужна.
            formulaStart = formulaStartTempForMode(formula, rawFormulaStart);
            if (formula !== 2 && formulaStartUnset) {
                planIssues.push(createIssue(
                    ISSUE_CODES.FORMULA_START_ASSUMED,
                    `formula_start_temp не задана (0): принято ${FORMULA_START_TEMP_MIN} °C ` +
                        `по контракту устройства`,
                    { severity: 'warning', field: 'ssvcSettings.formula_start_temp' }
                ));
            }
        }
        // Task 7/main: ожидаемая ТД2 первого предекремента (`planning.firstPredecTd2`).
        // Дефолт 93 °C, кламп к [formulaStart, FORMULA_END_TEMP]; участвует только
        // в «Авто 92+».
        const firstPredecTd2 = clampFirstPredecTd2(
            asObject(profile.planning).firstPredecTd2,
            formulaStart
        );
        // «Авто 92+» работает и без предекремента — SmartModule не требует его
        // для этого режима (условие одно: ТД1 подошла к гистерезису). Но без
        // предекремента нет упреждения: скорость падает не заранее, а в момент
        // срабатывания защиты, и первая ступенька будет резкой. Это
        // предупреждение, а не запрет.
        const predecWorks = predecState(settings.predec, settings.hyst) === 'ok';
        if (formula === 2 && !predecWorks) {
            planIssues.push(createIssue(
                ISSUE_CODES.FORMULA_AUTO_MODE,
                '«Авто 92+» без предекремента: скорость не снижается заранее — '
                    + 'первая ступенька сработает в момент остановки и будет резкой. '
                    + 'Для упреждения включите предекремент '
                    + '(0,07 °C при гистерезисе ≥ 0,12 °C, 0,13 °C — ≥ 0,18 °C)',
                { severity: 'warning', field: 'ssvcSettings.formula' }
            ));
        }
        const heartsTargetFlow = hearts.targetFlowMlh;
        // D5/T5: «Авто» (targetFlowMlh=0) — не весь пар (R=0, «6.5 л/ч»), а
        // целевое ФЧ тела: объём конденсата / (R + 1). R настраивается
        // (`hearts.targetRefluxRatio`), по умолчанию 3.5.
        const rawTargetR = hearts.targetRefluxRatio;
        // R=0 — снова «весь пар» (исходный дефект T5), поэтому в «Авто»
        // допускается только R>0; невалидное значение даёт HEARTS_TARGET_R_RANGE.
        const targetR = Number.isFinite(rawTargetR) && rawTargetR > 0
            ? rawTargetR
            : HEARTS_TARGET_REFLUX_DEFAULT;
        heartsInitialSpeed = Number.isFinite(heartsTargetFlow) && heartsTargetFlow > 0
            ? heartsTargetFlow
            : (physicsTop.volVaporPerHour * 1000) / (targetR + 1);
        heartsAverageSpeed = heartsInitialSpeed;
        heartsFinalSpeed = heartsInitialSpeed;
        // Формула и «Авто 92+» меняют скорость по мере роста ТД2, поэтому время
        // тела считается интегрированием по объёму (`simulateHearts`, шаг 1/240),
        // а не делением на среднюю скорость. Старая эвристика
        // `n = (finish − start) / (2·hyst)` удалена: она не соответствовала ни
        // формуле, ни «Авто 92+».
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
        // Фактически отобранный объём: при формуле скорость может упасть до нуля
        // (99 °C) раньше планового объёма, и баланс считаем по факту.
        heartsDrawnMl = heartsSimulation.drawnMl;
        heartsAverageSpeed = heartsSimulation.averageSpeed;
        heartsFinalSpeed = heartsSimulation.finalSpeed;
        heartsTimerSec = heartsSimulation.timerSec;
        if (hasFinishTemp && heartsProductMl > 0) {
            // Для обратной связи: `hearts.percent` отражает реально отобранное.
            calculatedHeartsPercent = Number(
                (((heartsDrawnMl * PRODUCT_STRENGTH) / initialTotalAS) * 100).toFixed(1)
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
        checkPairOpen(planIssues, 'hearts', heartsOpenTime, getStagePeriod(settings, 'hearts'), bw_body);
        heartsRefluxRatio = physics.calculateRefluxRatio(physicsTop.volVaporPerHour, heartsInitialSpeed);
        // Обновление состояния куба после тела. Считаем по фактически
        // отобранному объёму: при формуле скорость может упасть до нуля раньше
        // планового объёма тела, и остаток обязан отражать факт.
        totalAS_ml -= heartsDrawnMl * PRODUCT_STRENGTH;
        currentVolumeL -= heartsDrawnMl / 1000;
        currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
    }
    // --- 4. РАСЧЕТ ХВОСТОВ ---
    // D4/Task 6: `tails.percent` — тоже доля АС, но объём продукта хвостов
    // считается при их реальной крепости (45 % по умолчанию, `tails.strengthPct`
    // или `tails_temp`), а не как 96 %-продукт. Таймер — по этому объёму.
    const tailsStrength = resolveTailsStrengthFraction(tails, settings);
    // D1/D4: хвосты отбираются паром СВОЕЙ крепости (`tailsStrength`), а не
    // паром верха 96 %: это единственная стадия с другим составом.
    const physicsTails = physics.getVaporPhysics(tailsStrength * 100, netPowerWatts);
    // `tails_temp` вне рабочего диапазона `T_AZEOTROPE…TAILS_TEMP_MAX` кривая
    // кипения клампит: ниже 78.15 °C — к азеотропу 97.17 % («хвосты крепче
    // продукта»), при 100 °C и выше — к 0 (объём был бы бесконечным). Не
    // используем такое значение молча: предупреждаем и берём `tails.strengthPct`.
    const tailsTemp = settings.tails_temp;
    if (tailsEnabled && Number.isFinite(tailsTemp) && tailsTemp > 0) {
        const effectivePct = formatValue(tailsStrength * 100, 1);
        const inTemperatureRange = tailsTemp >= T_AZEOTROPE && tailsTemp <= TAILS_TEMP_MAX;
        if (!inTemperatureRange) {
            planIssues.push(createIssue(
                ISSUE_CODES.TAILS_TEMP_RANGE,
                `Температура завершения хвостов ${formatValue(tailsTemp, 1)} °C вне рабочего диапазона ` +
                    `${T_AZEOTROPE}…${TAILS_TEMP_MAX} °C: кривая кипения клампит крепость ` +
                    `(ниже ${T_AZEOTROPE} °C — к азеотропу 97.17 %, при 100 °C и выше — к 0). ` +
                    `Крепость хвостов взята из tails.strengthPct (по умолчанию 45 %): ${effectivePct} %`,
                { severity: 'warning', field: 'ssvcSettings.tails_temp' }
            ));
        }
        else if (!(physics.findStrengthByTemp(tailsTemp) > 0)) {
            planIssues.push(createIssue(
                ISSUE_CODES.TAILS_STRENGTH_RANGE,
                `Температура завершения хвостов ${formatValue(tailsTemp, 1)} °C не даёт крепости продукта: ` +
                    `при 100 °C и выше спирта в паре нет, объём был бы бесконечным. ` +
                    `Крепость хвостов взята из tails.strengthPct (по умолчанию 45 %): ${effectivePct} %`,
                { severity: 'warning', field: 'ssvcSettings.tails_temp' }
            ));
        }
    }
    const tailsAS = tailsEnabled ? (initialTotalAS * tails.percent) / 100 : 0;
    const tailsProductMl = tailsEnabled ? productVolumeFromAS(tailsAS, tailsStrength) : 0;
    const tailsTargetFlow = tails.targetFlowMlh;
    const tailsCandidateFlow = Number.isFinite(tailsTargetFlow) && tailsTargetFlow > 0
        ? tailsTargetFlow
        : bw_tails;
    // C1/C3: включённые хвосты без клапана/потока не могут отбирать — объём
    // не вычитается (иначе остаток «худеет» без фактического отбора).
    const tailsCanDraw = tailsCandidateFlow > 0 && bw_tails > 0;
    // C2: выключенная стадия не отбирает и не участвует в аналитике скорости:
    // раньше `flows/refluxRatio.tails` показывали скорость выключенной
    // хвостовой стадии (Task 6, T6-F3).
    const tailsActive = tailsEnabled && tailsCanDraw;
    const tailsFlow = tailsActive ? tailsCandidateFlow : 0;
    const tailsTimerSec = tailsActive ? (tailsProductMl / tailsFlow) * 3600 : 0;
    // F1: выключенная стадия не отбирает — пара 0/period, проверять лимит
    // открытия нечего. Иначе «старый» targetFlow (MCP допускает до 20000)
    // при выключенных хвостах давал ложный OPEN_EXCEEDS_LIMIT.
    const tailsOpenTime = tailsEnabled
        ? requiredOpenSeconds(tailsCandidateFlow, bw_tails, tailsPeriod)
        : 0;
    if (tailsActive) {
        checkPairOpen(planIssues, 'tails', tailsOpenTime, getStagePeriod(settings, 'tails'), bw_tails);
    }
    const tailsRefluxRatio = tailsActive
        ? physics.calculateRefluxRatio(physicsTails.volVaporPerHour, tailsFlow)
        : 0;
    if (tailsActive) {
        totalAS_ml -= tailsAS; // Вычитаем спирт хвостов из куба: ровно percent от АС
        currentVolumeL -= tailsProductMl / 1e3; // Объём продукта хвостов при их крепости
    }
    // `residualFortress` — крепость фактического остатка ПОСЛЕ всех включённых
    // стадий, включая хвосты: иначе при включённых хвостах поле расходится с
    // `residueMl`. Критерий `T(residualFortress) ≈ hearts_finish_temp` поэтому
    // действует только для профилей без хвостов; с хвостами он относится к
    // концу стадии тела (отдельного поля `heartsEndFortress` пока нет — Task 6/15).
    currentStrengthVol = cubeStrengthPercent(totalAS_ml, currentVolumeL);
    // Баланс после всех включённых стадий (C4): АС не может стать отрицательным
    // (допуск — только на погрешность сложения), а объём куба должен остаться
    // положительным: пустой куб — не «остаток 0.1 %», а ошибка плана.
    // Проверяются только валидные входы: при volumeL ≤ 0 / strengthVol вне
    // 0…97.17 % отрицательные числа — следствие VOLUME_INVALID/STRENGTH_RANGE,
    // и RESIDUAL_NEGATIVE был бы их дублем (F1, как и для NaN — см. sanitize).
    const inputVolumeValid = Number.isFinite(profile.volumeL) && profile.volumeL > 0;
    const inputStrengthValid = Number.isFinite(profile.strengthVol) &&
        profile.strengthVol >= 0 && profile.strengthVol <= AZEOTROPE;
    const asBelowZero = inputVolumeValid && inputStrengthValid &&
        Number.isFinite(totalAS_ml) && totalAS_ml < -BALANCE_EPSILON_AS_ML;
    const volumeNotPositive = inputVolumeValid && Number.isFinite(currentVolumeL) && currentVolumeL <= 0;
    if (asBelowZero || volumeNotPositive) {
        planIssues.push(createIssue(
            ISSUE_CODES.RESIDUAL_NEGATIVE,
            `Остаток в кубе отрицательный или пустой: АС ${formatValue(totalAS_ml, 1)} мл, ` +
                `объём ${formatValue(currentVolumeL * 1000, 1)} мл — план отбирает больше, чем есть`,
            { field: 'analytics.residualFortress' }
        ));
    }
    // Task 9/D3: два разных числа, и это осознанно.
    //  - `headsTimerValue` — ТАЙМЕР УСТРОЙСТВА (`ssvcSettings.heads_timer`):
    //    только отбор, без стабилизации; целый и кратный TIMER_STEP.
    //  - `headsDisplaySec` — ТАЙМЕР ДЛЯ ОТОБРАЖЕНИЯ (`analytics.timers.heads`):
    //    отбор + стабилизация. Входит в `total_process` один раз и независимо
    //    от `heads.enabled`: при выключенных головах остаётся хотя бы
    //    стабилизация, а не «скрытые» 0.
    // C1: контракт устройства — таймеры целые, кратные TIMER_STEP, не больше
    // суток. Округляем к ближайшему; для включённой стадии минимум — шаг.
    const headsTimerValue = quantizeTimer(headsTimerSec, headsEnabled);
    checkTimerRange(planIssues, 'heads', headsTimerSec, headsEnabled);
    const lateHeadsTimerValue = quantizeTimer(lateHeadsTimerSec, lateHeadsEnabled);
    checkTimerRange(planIssues, 'late_heads', lateHeadsTimerSec, lateHeadsEnabled);
    const headsDisplaySec = headsTimerValue + stabilizationSec;
    const heartsTimerDisplay = heartsEnabled ? Math.round(heartsTimerSec) : 0;
    const tailsTimerDisplay = tailsEnabled ? Math.round(tailsTimerSec) : 0;
    // `total_process` — сумма отображаемых этапов. Стабилизация уже внутри
    // `headsDisplaySec`, поэтому повторно её не добавляем (Task 3/A4 → Task 9).
    const totalProcessSec = headsDisplaySec + lateHeadsTimerValue + heartsTimerDisplay + tailsTimerDisplay;
    // A2/T2: КПН — ОДНО отношение «объём конденсата / отбор» на стадию. Раньше рядом
    // жили `refluxRatio` (по объёму конденсата верха) и второе «флегмовое число» по
    // мощности с постоянной теплотой испарения — два числа для одной величины.
    // Теперь `kpn` = `refluxRatio`; поля не алиасятся (копия), чтобы санитайз
    // результата не менял одно через другое.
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
        heartsPercent: heartsEnabled && hasFinishTemp
            ? calculatedHeartsPercent
            : hearts.percent,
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
            boilingTemp: Number(physics.calculateBoilingTemp(profile.strengthVol).toFixed(2)),
            stabilizationSec,
            residueMl: Math.round(currentVolumeL * 1000),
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
            ...(formulaAnalytics ? { formula: formulaAnalytics } : {})
        }
    };
}
