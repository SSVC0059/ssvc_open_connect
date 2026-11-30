/**
 * Физика пара и кипения водно-спиртовой смеси — чистые функции без состояния.
 *
 * Модуль вынесен из `index.js`, чтобы формулы равновесия имели одну границу
 * и не зависели от класса модели. Числа здесь — эмпирические аппроксимации
 * (те же, что были в модели); менять их можно только синхронно с тестами.
 */

import {
    AZEOTROPE,
    L_ETHANOL,
    L_ETHANOL_TEMP_COEFF,
    L_WATER,
    L_WATER_TEMP_COEFF,
    RHO_ETHANOL,
    RHO_WATER,
    RHO_WATER_HOT,
    T_AZEOTROPE,
    T_WATER
} from './constants.js';

/**
 * Крепость пара над кубом с крепостью `b`, % об.
 * Кривая выходит на азеотроп `AZEOTROPE`.
 *
 * Это РАВНОВЕСИЕ над кубом. Стадии плана считаются не по нему, а по крепости
 * продукта (`getVaporPhysics`) — см. D1/T2. Функция остаётся публичной: это
 * физическая кривая для диагностики/будущих моделей, а не состав пара стадии.
 */
export function calculateVaporStrength(b) {
    if (b <= 0)
        return 0;
    if (b >= AZEOTROPE)
        return AZEOTROPE; // Предел азеотропа
    const part1 = 1.04749494522173 * b;
    const part2 = 0.018725730342732 * Math.pow(b, 2);
    const part3 = 0.00011082005414225 * Math.pow(b, 3);
    const expPart1 = 43.670453012901 * (1 - Math.exp(-0.246196276366746 * Math.pow(b, 0.966659341971092)));
    const expPart2 = Math.exp(0.0638669100921283 * Math.pow(b, 0.437695537197651));
    return part1 - part2 + part3 + expPart1 * expPart2;
}

/** Температура кипения смеси с крепостью `b`, °C. */
export function calculateBoilingTemp(b) {
    if (b <= 0)
        return T_WATER;
    if (b >= AZEOTROPE)
        return T_AZEOTROPE;
    const term1 = 99.974;
    const term2 = 0.93136 * b;
    const term3 = 0.02395 * Math.pow(b, 2);
    const term4 = 0.000365956 * Math.pow(b, 3);
    const term5 = 0.00000293273 * Math.pow(b, 4);
    const term6 = 0.00000000961 * Math.pow(b, 5);
    return term1 - term2 + term3 - term4 + term5 - term6;
}

/** Удельная теплота испарения воды при температуре `temp`, кДж/кг. */
export function getLWater(temp) {
    return L_WATER - L_WATER_TEMP_COEFF * temp;
}

/** Удельная теплота испарения этанола при температуре `temp`, кДж/кг. */
export function getLEthanol(temp) {
    return L_ETHANOL - L_ETHANOL_TEMP_COEFF * temp;
}

/**
 * Перевод объёмной доли (0.0-1.0) в массовую.
 * Используется для расчёта теплоты испарения смеси.
 */
export function volToMassFraction(volFraction) {
    if (volFraction <= 0)
        return 0;
    const mEth = volFraction * RHO_ETHANOL;
    const mWater = (1 - volFraction) * RHO_WATER;
    return mEth / (mEth + mWater);
}

/**
 * Физические свойства пара заданной крепости при заданной мощности нагрева.
 *
 * D1/T2: пар наверху колонны имеет крепость ПРОДУКТА, а не равновесие над
 * кубом. Поэтому состав пара — вход функции, а не `calculateVaporStrength(b)`:
 * для голов/подголовников/тела это 96 % об., для хвостов — их крепость (D4).
 * Модель «пар 79 % при продукте 96 %» была внутренне противоречивой: один и
 * тот же поток не может одновременно конденсироваться в 96 % и иметь состав
 * равновесия над 40 %-кубом.
 *
 * Температура для теплоты испарения — температура кипения смеси той же
 * крепости (для 96 % ≈ 78.2 °C): это температура пара наверху, а не куба.
 *
 * @param {number} vaporStrengthPct Крепость пара, % об. (0…азеотроп).
 * @param {number} powerWatts Мощность нагрева, Вт.
 * @returns {{strengthVol: number, vaporTempC: number, strengthMass: number, lMix: number, volVaporPerHour: number}}
 *   `strengthVol` — крепость пара, доли объёма; `vaporTempC` — её температура
 *   кипения, °C; `strengthMass` — массовая доля этанола; `lMix` — удельная
 *   теплота испарения смеси, кДж/кг; `volVaporPerHour` — объём КОНДЕНСАТА
 *   (жидкостный эквивалент пара), л/ч.
 *
 * ВАЖНО про `volVaporPerHour` (T8-2): это не физический объём газа, а объём
 * жидкости после полной конденсации — именно он сопоставим со скоростью
 * отбора в мл/ч. Плотности взяты при разных температурах (историческая
 * формула): этанол — при 20 °C (`RHO_ETHANOL`), вода — при кипении
 * (`RHO_WATER_HOT`). Для КПН это осознанное допущение: смешение плотностей
 * разных температур даёт жидкостный эквивалент с точностью порядка процентов
 * и не меняет формулу `КПН = V_конд/Q − 1`. Менять плотности — только вместе
 * с пересмотром golden-планов (Task 16).
 */
export function getVaporPhysics(vaporStrengthPct, powerWatts) {
    // Крепость выше азеотропа физически не существует, ниже нуля — не спирт:
    // клампим (как и `calculateBoilingTemp`), чтобы массовая доля не вышла за
    // 0…1 и объём конденсата остался конечным. Валидация профиля — отдельный слой.
    const strengthPct = Number.isFinite(vaporStrengthPct)
        ? Math.min(Math.max(vaporStrengthPct, 0), AZEOTROPE)
        : 0;
    const vaporTempC = calculateBoilingTemp(strengthPct);
    const strengthVol = strengthPct / 100;
    const strengthMass = volToMassFraction(strengthVol);
    // Используем динамические коэффициенты на основе температуры пара
    const lMix = strengthMass * getLEthanol(vaporTempC) + (1 - strengthMass) * getLWater(vaporTempC);
    // Масса пара в час (кг/ч)
    const massVaporPerHour = (powerWatts * 3600) / (lMix * 1000);
    // Объём КОНДЕНСАТА в час (л/ч) — жидкостный эквивалент пара, а не объём
    // газа: этанол при 20 °C, вода при температуре кипения (см. JSDoc/T8-2).
    const volVaporPerHour = (massVaporPerHour * strengthMass) / RHO_ETHANOL + (massVaporPerHour * (1 - strengthMass)) / RHO_WATER_HOT;
    return { strengthVol, vaporTempC, strengthMass, lMix, volVaporPerHour };
}

/**
 * КПН (коэффициент паровой нагрузки) по объёму КОНДЕНСАТА (жидкостному
 * эквиваленту пара) и скорости отбора.
 *
 * `КПН = V_конд / Q − 1`: сколько частей конденсата возвращается в колонну на
 * одну часть отбора. Объём конденсата — из `getVaporPhysics` (T8-2), поэтому
 * единицы совпадают с отбором (л/ч против л/ч), а не «объём газа против
 * жидкости».
 * 999 — режим работы «на себя» (отбор выключен).
 */
export function calculateRefluxRatio(volVaporPerHour, drawRateMlH) {
    if (drawRateMlH <= 0)
        return 999; // Режим работы "на себя"
    const drawRateLH = drawRateMlH / 1000;
    // ФЧ = (Весь пар / Отбор) - 1. Например: пара 10л, отбор 2л -> ФЧ = 4 (1 часть в отбор, 4 в колонну)
    const refluxRatio = volVaporPerHour / drawRateLH - 1;
    return Math.max(0, refluxRatio);
}

/**
 * Находит спиртуозность в кубе (vol %) для заданной температуры кипения.
 * Использует итерационный поиск (метод бисекции).
 */
export function findStrengthByTemp(targetTemp) {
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
        // Чем выше спиртуозность, тем ниже температура
        if (temp > targetTemp) {
            min = mid;
        }
        else {
            max = mid;
        }
        iterations++;
    }
    return min;
}
