/**
 * Контракт SSVC: разрешение пропускных способностей клапанов, периоды и
 * кодирование пар `[open, period]` для контроллера.
 *
 * Модуль не знает про ошибки (`issues.js`) и про расчёт (`index.js`): он только
 * сопоставляет стадии с настройками и кодирует значения. Поэтому лимиты и
 * индексы клапанов описаны в одном месте.
 *
 * Индексы `valve_bw` — единая константа `VALVE_INDEX`: головы — 0, тело — 1,
 * клапан 3 — 2. Подголовники и хвосты делят клапан 3; отдельного «клапана
 * хвостов» и fallback на клапан тела нет (одно значение — один клапан).
 */

import { PERIOD_MAX, PERIOD_MIN } from './constants.js';

/** Стадии SSVC в порядке профиля. */
export const SSVC_STAGE_KEYS = Object.freeze(['heads', 'late_heads', 'hearts', 'tails']);

/**
 * Индексы пропускных способностей клапанов в `ssvcSettings.valve_bw`.
 *
 * Единственный источник соответствия «стадия → клапан»: головы — 0,
 * тело — 1, клапан 3 (подголовники и хвосты) — 2.
 */
export const VALVE_INDEX = Object.freeze({
    heads: 0,
    body: 1,
    third: 2
});

/** Имя поля профиля для `ssvcSettings.valve_bw[index]` — тоже без литералов. */
function valveBwField(index) {
    return `ssvcSettings.valve_bw[${index}]`;
}

/** Русские названия стадий для сообщений о проблемах. */
export const SSVC_STAGE_LABELS = Object.freeze({
    heads: 'голов',
    late_heads: 'подголовников',
    hearts: 'тела',
    tails: 'хвостов'
});

/** Приводит значение к объекту, не падая на null/undefined/примитивах. */
export function asObject(value) {
    return value !== null && typeof value === 'object' ? value : {};
}

/**
 * Пропускные способности клапанов по стадиям, мл/ч при 100 % открытии.
 *
 * Подголовники и хвосты используют клапан 3 (индекс 2); отдельных
 * «виртуальных» полей клапанов у профиля больше нет.
 *
 * `sources[stage]` — фактическое поле профиля, из которого взято значение
 * (`ssvcSettings.valve_bw[i]`). Ошибки валидации должны указывать именно на
 * него (Task 1, F4), а не на индекс стадии.
 */
export function resolveValveCapacities(settings) {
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

/** Период стадии из пары `ssvcSettings.<stage>[1]`, с; undefined, если пары нет. */
export function getStagePeriod(settings, stage) {
    const tuple = asObject(settings)[stage];
    return Array.isArray(tuple) ? tuple[1] : undefined;
}

/** Проверяет, что период попадает в контракт устройства (1…999 с). */
export function isValidPeriod(period) {
    return Number.isFinite(period) && period >= PERIOD_MIN && period <= PERIOD_MAX;
}

/** Кодирует пару для контроллера: `[open, period]`, open — с шагом 0.1 с. */
export function encodePair(openSeconds, periodSeconds) {
    return [Number(openSeconds.toFixed(1)), periodSeconds];
}
