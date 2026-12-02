/**
 * Слой формулы и предекремента единой модели ректификации.
 *
 * Семантика — из руководства изготовителя «Предекремент и Формула авто 92+»
 * и UART API SSVC0059_V2:
 *
 *  - `formula = 1` — линейное снижение скорости от `formula_start_temp` до
 *    `FORMULA_END_TEMP` (99 °C); на 99 °C скорость стремится к нулю;
 *  - `formula = 2` («Авто 92+») — полная скорость до первого предекремента,
 *    затем та же линия 92 → 99 °C. Режим активируется только при реально
 *    работающем предекременте: firmware иначе отключит предекремент и снижения
 *    не будет (`predecState(...) === 'ok'`);
 *  - предекремент 7 (0,07 °C) требует гистерезиса ≥ 0,12 °C, 13 (0,13 °C) —
 *    ≥ 0,18 °C.
 *
 * Модуль — чистый ESM без зависимостей от интерфейса. Те же константы и
 * правила для Svelte-экранов продублированы в
 * `interface/src/lib/actions/rectificationRules.ts` (TS-модуль не может быть
 * импортирован Node без сборки); значения обязаны совпадать.
 */

import {
    FIRST_PREDEC_TD2_DEFAULT,
    FORMULA_END_TEMP,
    FORMULA_START_TEMP_DEFAULT,
    FORMULA_START_TEMP_MAX,
    FORMULA_START_TEMP_MIN,
    PRODUCT_STRENGTH
} from './constants.js';
import { calculateBoilingTemp } from './physics.js';

/** Минимальный гистерезис для выбранного предекремента, °C. */
const PREDEC_MIN_HYSTERESIS = { 7: 0.12, 13: 0.18 };

/** Погрешность сравнения температур: 0,12 должно считаться достаточным. */
const EPSILON = 1e-9;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Минимальный гистерезис для предекремента; `null` — предекремент выключен. */
export function minHysteresisFor(predec) {
    if (predec === 7 || predec === 13) {
        return PREDEC_MIN_HYSTERESIS[predec];
    }
    return null;
}

/**
 * Состояние пары «предекремент + гистерезис».
 *
 * `unknown` — гистерезис не прочитан/нечисловой: активировать «Авто 92+» на
 * догадке нельзя. `hysteresis-too-small` — контроллер отключит предекремент.
 */
export function predecState(predec, hyst) {
    if (predec !== 7 && predec !== 13) {
        return 'off';
    }
    if (typeof hyst !== 'number' || !Number.isFinite(hyst)) {
        return 'unknown';
    }
    return hyst + EPSILON >= PREDEC_MIN_HYSTERESIS[predec] ? 'ok' : 'hysteresis-too-small';
}

/** `true`, только если предекремент включён и гистерезиса достаточно. */
export function predecWillWork(predec, hyst) {
    return predecState(predec, hyst) === 'ok';
}

/**
 * Нормализует температуру начала формулы: 0/пусто → 84 °C, кламп 84…100 °C.
 *
 * Сознательное отклонение от main: там `normalizeFormulaStartTemp(0)` возвращал
 * 92 °C. Прошивка (`SvcSettings.cpp`, `setFormulaStartTemp`) клампит значение в
 * 84…100 °C, то есть отправленный 0 реально станет 84 °C. Модель не должна
 * обещать 92 там, где устройство начнёт формулу с 84.
 *
 * 92 °C — это дефолт НОВОГО профиля (`FORMULA_START_TEMP_DEFAULT`), а не результат
 * нормализации нуля: у старого профиля с 0 честный ответ — 84 °C + warning
 * `FORMULA_START_ASSUMED`.
 */
export function normalizeFormulaStartTemp(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return FORMULA_START_TEMP_MIN;
    }
    return clamp(value, FORMULA_START_TEMP_MIN, FORMULA_START_TEMP_MAX);
}

/**
 * Начало формулы для конкретного режима.
 *
 * В «Авто 92+» (formula = 2) руководство называет фиксированный порог 92 °C, а
 * UART-документ говорит, что `formula_start_temp` актуальна при `formula = 1`.
 * Поэтому режим 2 всегда считает от 92 °C, независимо от сохранённого значения
 * (включая 0).
 */
export function formulaStartTempForMode(mode, value) {
    if (mode === 2) {
        return FORMULA_START_TEMP_DEFAULT;
    }
    return normalizeFormulaStartTemp(value);
}

/** Ожидаемая ТД2 первого предекремента: по умолчанию 93 °C, в диапазоне [start, 99]. */
export function clampFirstPredecTd2(value, formulaStart) {
    const raw = typeof value === 'number' && Number.isFinite(value)
        ? value
        : FIRST_PREDEC_TD2_DEFAULT;
    return clamp(raw, formulaStart, FORMULA_END_TEMP);
}

/**
 * Множитель скорости по формуле, 0…1.
 *
 * Линейное снижение от `formulaStart` до 99 °C — явное приближение: точная
 * кривая контроллера неизвестна. Для `formula = 2` до первого предекремента
 * держим полную скорость, затем прыгаем на линию.
 */
export function formulaSpeedFactor(td2, mode, formulaStart, firstPredecTd2, predecWorks) {
    if (mode !== 1 && mode !== 2) {
        return 1;
    }
    // «Авто 92+» без предекремента работает, но без упреждения: снижение
    // начинается в момент срабатывания защиты, а не заранее. SmartModule не
    // требует предекремента для этого режима — условие одно: ТД1 подошла к
    // гистерезису. Поэтому полку до первого предекремента держим только когда
    // предекремент реально срабатывает; иначе снижение идёт от начала формулы.
    if (mode === 2 && !predecWorks && formulaStart >= FORMULA_END_TEMP) {
        return 1;
    }
    // Старт на конце кривой (≥99 °C) линейная оценка не описывает.
    if (formulaStart >= FORMULA_END_TEMP) {
        return 1;
    }

    const holdUntil = mode === 2 && predecWorks
        ? Math.max(formulaStart, firstPredecTd2)
        : formulaStart;
    if (td2 <= holdUntil) {
        return 1;
    }

    const factor = (FORMULA_END_TEMP - td2) / (FORMULA_END_TEMP - formulaStart);
    return clamp(factor, 0, 1);
}

/**
 * Время тела при формуле/авто 92+: интегрирование по объёму с шагом 1/240.
 *
 * Баланс спирта в кубе повторяет расчёт после этапа тела: отбирается продукт
 * `PRODUCT_STRENGTH`, объём куба уменьшается на отобранный объём. Поэтому
 * середина шага — единственное место, где обновляются АС и объём.
 *
 * Возвращает фактически отобранный объём `drawnMl`: при формуле скорость может
 * упасть до нуля (99 °C) раньше планового объёма, и баланс обязан считать по
 * факту, а не по плану. `holdReached` — пересекла ли симуляция `holdUntil`
 * (первый предекремент у «Авто 92+»): если стоп по температуре наступил раньше,
 * ступеньки в плане нет, и аналитика не должна её обещать.
 */
export function simulateHearts({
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
            timerSec: (plannedMl / initialSpeed) * 3600,
            averageSpeed: initialSpeed,
            finalSpeed: initialSpeed,
            drawnMl: plannedMl,
            holdReached: false
        };
    }

    const steps = 240;
    const stepMl = plannedMl / steps;
    // Полка «до первого предекремента» есть только если предекремент сработает.
    // Без него снижение идёт от начала формулы, как в обычном режиме 1.
    const holdUntil = formulaMode === 2 && predecWorks
        ? Math.max(formulaStart, firstPredecTd2)
        : formulaStart;
    let totalASml = startTotalASml;
    let volumeL = startVolumeL;
    let drawnMl = 0;
    let timerSec = 0;
    let finalSpeed = initialSpeed;
    let holdReached = false;

    for (let step = 0; step < steps; step += 1) {
        // Считаем по середине шага: так разрыв на первом предекременте виден.
        const asMid = totalASml - (stepMl * PRODUCT_STRENGTH) / 2;
        const volumeMid = volumeL - stepMl / 2000;
        const strength = volumeMid > 0
            ? Math.max(0.1, (asMid / (volumeMid * 1000)) * 100)
            : 0;
        const td2 = calculateBoilingTemp(strength);
        // Ступенька «Авто 92+» начинается строго выше holdUntil; ровно на нём
        // множитель ещё равен 1 (полка). Без предекремента ступеньки нет:
        // снижение идёт с начала формулы, как в режиме 1.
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

        timerSec += (stepMl / speed) * 3600;
        drawnMl += stepMl;
        totalASml -= stepMl * PRODUCT_STRENGTH;
        volumeL -= stepMl / 1000;
        finalSpeed = speed;

        if (finishTd2 > 0 && td2 >= finishTd2) {
            break;
        }
    }

    const averageSpeed = timerSec > 0 ? (drawnMl / timerSec) * 3600 : initialSpeed;
    return { timerSec, averageSpeed, finalSpeed, drawnMl, holdReached };
}

/**
 * `analytics.formula` — оценка работы формулы/«Авто 92+».
 *
 * `assumption: 'linear'` фиксирует приближение явно, чтобы потребитель не
 * принимал числа за точную кривую контроллера. `firstPredec` — только у
 * активного «Авто 92+»; `initialDropPct` — снижение сразу после первого
 * предекремента (0 % для обычной формулы: там линия начинается с начала).
 *
 * `holdReached` — симуляция действительно пересекла `holdUntil`. Если стоп по
 * температуре наступил раньше (например, `hearts_finish_temp=95` при первом
 * предекременте 96), ступеньки в плане нет: `firstPredec=null`,
 * `initialDropPct=0`, `avgFactor=1`. Иначе аналитика обещала бы снижение,
 * которого в этом плане не будет.
 */
export function buildFormulaAnalytics({
    mode,
    formulaStart,
    firstPredecTd2,
    initialSpeed,
    averageSpeed,
    predecWorks,
    holdReached = false
}) {
    if (mode !== 1 && mode !== 2) {
        return undefined;
    }

    // «Авто 92+» без предекремента работает, но ступеньки не даёт: скорость
    // снижается линейно от начала формулы, как в режиме 1. Ступеньку (и
    // обещание снижения «на предекременте») показываем только когда
    // предекремент реально срабатывает.
    const active = mode === 1 || (mode === 2 && predecWorks);
    // Ступенька реальна, только если тело дошло до неё, а не остановилось раньше.
    const stepActual = mode === 2 && active && holdReached === true;
    const holdUntil = mode === 2 && predecWorks
        ? Math.max(formulaStart, firstPredecTd2)
        : formulaStart;
    // Фактор сразу после события: при первом предекременте 99 °C он равен нулю,
    // то есть снижение 100 %, а не 0 %.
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
        assumption: 'linear'
    };
}
