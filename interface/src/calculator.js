// Этот файл является точкой входа для сборки автономного калькулятора.
// @ts-nocheck
import { deepClone } from '$lib/utils/deepMerge.ts';
import { DistillationCycleModel, createDefaultProfile } from '$lib/actions/DistillationCycleModel.ts';
import {
	minHysteresisFor,
	predecLabel,
	predecState,
	predecWillWork
} from '$lib/actions/rectificationRules.ts';

/**
 * Автономный калькулятор в документации (MkDocs).
 *
 * Контракт разметки (docs/calculator/index.md):
 *   - корень: `.calculator-page#app`; после инициализации на нём `data-calc-ready="1"`;
 *   - поля ввода: `data-path="<путь в профиле>"` (числа, чекбоксы, select);
 *   - вычисляемые значения: `data-result="<путь в результате модели>"`, только чтение;
 *   - предупреждения: `#protection-warning`, `#fraction-warning`, `#calc-issues`;
 *   - `[data-issue-for="<поле>"]` — слот для ошибки/предупреждения модели по полю.
 * Вычисляемые поля (`ssvcSettings.*.0` и таймеры) в разметке не редактируются.
 */
const CALC_ROOT_SELECTOR = '.calculator-page#app';

const model = new DistillationCycleModel();

/** База дефолтов для текущей страницы калькулятора (пересоздаётся при каждом init). */
let activeDefaultParams = null;

/** Текущий updateUI с замыканием на activeDefaultParams; вызывается из делегированного input. */
let runUpdate = () => {};

function getCalcRoot() {
	return document.querySelector(CALC_ROOT_SELECTOR);
}

/** Шаги расчёта: один виден за раз. Порядок совпадает с разметкой. */
const CALC_STEP_IDS = ['step-1', 'step-2', 'step-3', 'step-4'];
const CALC_STEP_TITLES = ['Сырьё', 'Оборудование', 'Фракции', 'Проверка'];

/**
 * Показать шаг `index` (0-based): остальные секции скрываются.
 *
 * Раньше все четыре секции шли подряд, и страница растягивалась на несколько
 * экранов: человек не понимал, с чего начать и куда смотреть. Пошаговый режим
 * повторяет мастер редактора профиля — там так же.
 */
function showCalcStep(index) {
	const root = getCalcRoot();
	if (!root) return;
	const clamped = Math.max(0, Math.min(CALC_STEP_IDS.length - 1, index));

	CALC_STEP_IDS.forEach((id, i) => {
		const section = root.querySelector(`#${id}`);
		if (section) section.hidden = i !== clamped;
	});

	root.querySelectorAll('[data-step-link]').forEach((link, i) => {
		const active = i === clamped;
		link.classList.toggle('is-active', active);
		if (active) link.setAttribute('aria-current', 'step');
		else link.removeAttribute('aria-current');
	});

	const progress = root.querySelector('[data-step-progress]');
	if (progress) {
		progress.textContent = `Шаг ${clamped + 1} из ${CALC_STEP_IDS.length}: ${CALC_STEP_TITLES[clamped]}`;
	}

	const prev = root.querySelector('[data-step-prev]');
	if (prev) prev.disabled = clamped === 0;

	const next = root.querySelector('[data-step-next]');
	if (next) {
		const last = clamped === CALC_STEP_IDS.length - 1;
		next.textContent = last ? 'К началу ↑' : 'Далее →';
		next.dataset.stepTarget = last ? 'first' : 'next';
	}

	root.dataset.calcStep = String(clamped + 1);
}

/** Текущий номер шага (0-based) по видимой секции. */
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
	return path.split(/[.\[\]]+/).filter(Boolean).reduce((acc, key) => acc?.[key], obj);
}

function setValueByPath(obj, path, value) {
	const keys = path.split(/[.\[\]]+/).filter(Boolean);
	const lastKey = keys.pop();
	const lastObj = keys.reduce((acc, key) => {
		if (acc[key] == null || typeof acc[key] !== 'object') acc[key] = {};
		return acc[key];
	}, obj);
	lastObj[lastKey] = value;
}

/**
 * Записать значение в поле по `data-path` и синхронизировать модель.
 *
 * Нужно кнопкам быстрого исправления: они меняют поле не вводом пользователя,
 * а программно. Событие `input` не отправляем — оно пометило бы ввод как
 * «живой» и стёрло парное поле (см. `bindDelegatedInputOnce`).
 */
function setFieldValue(root, path, value) {
	const el = root.querySelector(`[data-path="${path}"]`);
	if (!el) return;
	if (el.type === 'checkbox') el.checked = !!value;
	else el.value = String(value);
	if (activeDefaultParams) setValueByPath(activeDefaultParams, path, value);
}

const formatTime = (s) => {
	if (!s || s < 0 || isNaN(s)) return '00:00:00';
	return new Date(s * 1000).toISOString().substring(11, 19);
};

const formatMinutesSeconds = (s) => {
	if (!Number.isFinite(s) || s < 0) return '00:00';
	const total = Math.round(s);
	const m = Math.floor(total / 60);
	const sec = total % 60;
	return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

function buildFreshDefaults() {
	const p = deepClone(createDefaultProfile());
	return p;
}

function isCalculatorRoute() {
	return /\/calculator(\/|$)/i.test(location.pathname);
}

/**
 * Material instant navigation не вызывает DOMContentLoaded; инициализация идёт через document$.
 * На медленных сетях (GitHub Pages) document$ или выполнение скрипта может опережать/отставать от
 * вставки разметки — даём несколько кадров на появление .editor-layout#app.
 */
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

/**
 * Рендерит `analytics.issues`: общий список в `#calc-issues`, счётчик в сводке
 * и сообщения в слотах `[data-issue-for="<поле>"]`. Это единственный способ
 * показать пользователю причины, по которым план неисполним (C1/C4).
 */
function renderIssues(profile) {
	const issues = Array.isArray(profile?.analytics?.issues) ? profile.analytics.issues : [];

	const list = document.getElementById('calc-issues');
	if (list) {
		list.replaceChildren();
		issues.forEach((issue) => {
			const item = document.createElement('li');
			const severity = issue.severity === 'error' ? 'error' : 'warning';
			item.className = `calc-issue calc-issue--${severity}`;
			item.textContent = issue.message;
			list.appendChild(item);
		});
	}

	document.querySelectorAll('[data-issue-for]').forEach((slot) => {
		const field = slot.dataset.issueFor;
		const matched = issues.filter((issue) => {
			const issueField =
				issue.field === 'stabilizationSec' ? 'stabilizationMin' : issue.field;
			return (
				issueField === field ||
				(issueField &&
					(issueField.startsWith(`${field}.`) ||
						issueField.startsWith(`${field}[`)))
			);
		});
		slot.textContent = matched.map((issue) => issue.message).join(' ');
	});

	const summary = document.getElementById('calc-issues-summary');
	if (summary) {
		const errors = issues.filter((issue) => issue.severity === 'error').length;
		const warnings = issues.length - errors;
		if (!issues.length) {
			summary.textContent = 'Без предупреждений';
		} else {
			const parts = [];
			if (errors) parts.push(`ошибок: ${errors}`);
			if (warnings) parts.push(`предупреждений: ${warnings}`);
			// Сводка — не только число: рядом ссылка на список на шаге «Проверка»,
			// иначе по счётчику нельзя понять, что именно не так.
			const link = document.createElement('a');
			link.href = '#calc-issues';
			link.className = 'calc-summary-link';
			link.textContent = 'показать';
			summary.textContent = `Внимание — ${parts.join(', ')} `;
			summary.appendChild(link);
			link.addEventListener('click', (event) => {
				event.preventDefault();
				showCalcStep(CALC_STEP_IDS.length - 1);
				const first = document.querySelector('#calc-issues .calc-issue');
				if (first) first.scrollIntoView({ block: 'nearest' });
				document.getElementById('calc-issues')?.focus?.();
			});
		}
		summary.classList.toggle('calc-summary-note--alert', errors > 0);
	}
}

function initCalculator() {
	const root = getCalcRoot();
	if (!root) return;

	delete root.dataset.calcReady;
	activeDefaultParams = buildFreshDefaults();

	// «Сбросить всё» пересобирает дефолты на том же DOM: сохранённое значение
	// обычного режима из прошлой сессии не должно вернуться после сброса.
	const resetFormulaStart = root.querySelector('[data-path="ssvcSettings.formula_start_temp"]');
	if (resetFormulaStart) delete resetFormulaStart.dataset.auto92;

	const formatResultText = (path, value) => {
		if (path.startsWith('analytics.formula')) {
			if (path.endsWith('initialDropPct')) return `${Math.round(value)} %`;
			if (path.endsWith('avgFactor')) return `${Math.round(value * 100)} %`;
			return `${value.toFixed(1)} °C`;
		}
		if (path === 'ssvcSettings.start_delay' || path === 'analytics.stabilizationSec') {
			return formatMinutesSeconds(value);
		}
		if (/^ssvcSettings\.(heads|late_heads|hearts|tails)\.0$/.test(path)) {
			return `${Number(value).toFixed(2)} с`;
		}
		if (path.includes('timer') || path.includes('Time') || path.includes('process')) {
			return formatTime(value);
		}
		if (path.includes('Ratio') || path.includes('Temp') || path.includes('kpn')) {
			return value.toFixed(2) + (path.includes('Temp') ? ' °C' : '');
		}
		const unit =
			path.includes('Ml') || path.includes('AS')
				? ' мл'
				: path.includes('flows')
					? ' мл/ч'
					: path.includes('Fortress')
						? ' %'
						: '';
		return Math.round(value) + unit;
	};

	function updateUI() {
		const r = getCalcRoot();
		if (!r || !activeDefaultParams) return;

		// Режим читаем из поля до сбора параметров: при выходе из «Авто 92+» в поле
		// ещё стоит подставленное 92 °C, и модель получила бы его вместо сохранённого
		// пользователем значения.
		const formulaSelect = r.querySelector('[data-path="ssvcSettings.formula"]');
		const formulaStartInput = r.querySelector('[data-path="ssvcSettings.formula_start_temp"]');
		const auto92 = formulaSelect ? Number(formulaSelect.value) === 2 : false;

		if (formulaStartInput) {
			if (auto92) {
				// Пустая строка — тоже пользовательское значение, поэтому проверяем
				// наличие сохранённого значения, а не его истинность.
				if (formulaStartInput.dataset.auto92 === undefined) {
					formulaStartInput.dataset.auto92 = formulaStartInput.value;
				}
				formulaStartInput.value = '92';
			} else if (formulaStartInput.dataset.auto92 !== undefined) {
				formulaStartInput.value = formulaStartInput.dataset.auto92;
				delete formulaStartInput.dataset.auto92;
			}
		}

		const currentParams = deepClone(activeDefaultParams);

		r.querySelectorAll('[data-path]').forEach((el) => {
			let val = el.type === 'checkbox' ? el.checked : parseFloat(el.value);
			if (el.type !== 'checkbox' && isNaN(val)) {
				val = getValueByPath(activeDefaultParams, el.dataset.path);
			}
			setValueByPath(currentParams, el.dataset.path, val);
		});

		// Стабилизация вводится как минуты + секунды (как на контроллере).
		// В модель передаём точные секунды через `stabilizationSec`, а
		// `stabilizationMin` синхронизируем для совместимости и ошибок модели.
		const stabMinEl = r.querySelector('[data-path="stabilizationMin"]');
		const stabSecEl = r.querySelector('#calc-stabilization-sec');
		if (stabMinEl && stabSecEl) {
			const minRaw = parseFloat(stabMinEl.value);
			const secRaw = parseFloat(stabSecEl.value);
			const minutes = Number.isFinite(minRaw) ? Math.max(0, Math.trunc(minRaw)) : 0;
			const seconds = Number.isFinite(secRaw) ? Math.max(0, Math.trunc(secRaw)) : 0;
			const total = Math.min(18000, minutes * 60 + seconds);
			// Документный калькулятор работает на дефолтах без `stabilizationSec`,
			// поэтому точные секунды передаём через `stabilizationMin`; модель
			// округлит их до целых секунд и посчитает `start_delay`.
			delete currentParams.stabilizationSec;
			currentParams.stabilizationMin = total / 60;
			stabMinEl.value = String(Math.floor(total / 60));
			stabSecEl.value = String(total % 60).padStart(2, '0');
		}

		try {
			// В «Авто 92+» начало формулы фиксировано на 92 °C. Переопределяем
			// значение до расчёта, чтобы модель и видимое поле не расходились.
			if (auto92) {
				currentParams.ssvcSettings.formula_start_temp = 92;
			}

			const profile = model.calculateProcess(currentParams);

			// В «Авто 92+» начало формулы фиксировано на 92 °C, а первая Т
			// предекремента нужна только этому режиму — показываем зависимость.
			if (formulaStartInput) {
				formulaStartInput.disabled = auto92;
				formulaStartInput.title = auto92
					? 'В режиме «Авто 92+» начало формулы — 92 °C'
					: '';
			}
			const firstPredecInput = r.querySelector('[data-path="planning.firstPredecTd2"]');
			if (firstPredecInput) {
				firstPredecInput.disabled = currentParams.ssvcSettings.formula !== 2;
			}

			// Строку «Снижение на предекременте» показываем, только когда модель
			// действительно планирует первый предекремент: иначе там ложный «0 %».
			const dropRow = r.querySelector('#an-formula-drop');
			if (dropRow) {
				const firstPredec = profile.analytics?.formula?.firstPredec;
				dropRow.style.display = firstPredec == null ? 'none' : '';
			}

			r.querySelectorAll('[data-result]').forEach((el) => {
				const path = el.dataset.result;
				const value = getValueByPath(profile, path);
				if (value !== null && value !== undefined && !isNaN(value)) {
					el.textContent = formatResultText(path, value);
				} else if (path.startsWith('analytics.formula')) {
					// Режим снижения выключен — у формулы нет чисел; прочерк честнее пустоты.
					el.textContent = '—';
				} else {
					el.textContent = '';
				}
			});

			// Зачёркнутая «конечная» скорость нужна только когда она отличается от
			// рабочей. Если снижения нет, дубль «183 мл/ч 183 мл/ч» только путает.
			r.querySelectorAll('.calc-strike').forEach((el) => {
				const row = el.closest('dd');
				const base = row ? row.querySelector('[data-result]:not(.calc-strike)') : null;
				const same = base && base.textContent.trim() === el.textContent.trim();
				el.hidden = !el.textContent.trim() || same;
			});

			// «Средняя скорость» совпадает с рабочей, когда снижения не было:
			// отдельная строка «2500 мл/ч» рядом с «2500 мл/ч» ничего не сообщает.
			r.querySelectorAll('[data-hide-if-same]').forEach((row) => {
				const [a, b] = String(row.dataset.hideIfSame)
					.split('|')
					.map((p) => getValueByPath(profile, p));
				row.hidden = a !== undefined && a !== null && Math.round(Number(a)) === Math.round(Number(b));
			});

			// Подписи вкладок фракций: процент и отметка, если фракция выключена.
			r.querySelectorAll('[data-fraction-percent]').forEach((el) => {
				const key = el.dataset.fractionPercent;
				const enabled = currentParams[key]?.enabled !== false;
				const percent = currentParams[key]?.percent;
				el.textContent = enabled
					? `${(Number(percent) || 0).toFixed(1).replace('.', ',')} %`
					: 'выкл.';
				el.closest('[data-fraction-tab]')?.classList.toggle('is-off', !enabled);
			});

			renderIssues(profile);

			const totalPercent =
				(currentParams.heads.enabled ? currentParams.heads.percent : 0) +
				(currentParams.late_heads.enabled ? currentParams.late_heads.percent : 0) +
				(currentParams.tails.enabled ? currentParams.tails.percent : 0) +
				currentParams.hearts.percent;

			const warningDiv = document.getElementById('fraction-warning');
			if (warningDiv) {
				warningDiv.style.display = totalPercent > 100 ? 'block' : 'none';
				warningDiv.textContent = `Сумма фракций: ${totalPercent.toFixed(1)}% > 100%`;
			}

			const protectionWarning = document.getElementById('protection-warning');
			if (protectionWarning) {
				const predec = currentParams.ssvcSettings.predec;
				const hyst = currentParams.ssvcSettings.hyst;
				const state = predecState(predec, hyst);
				let message = '';
				if (state === 'hysteresis-too-small') {
					const min = minHysteresisFor(predec);
					const minText =
						min === null ? '—' : min.toFixed(2).replace('.', ',');
					message = `Предекремент не сработает: при ${predecLabel(predec)} нужен гистерезис не меньше ${minText} °C.`;
				} else if (currentParams.ssvcSettings.formula === 2 && predec === 0) {
					// Режим работает и без предекремента — SmartModule его не требует.
					// Предупреждаем только об отсутствии упреждения.
					message =
						'«Авто 92+» без предекремента: скорость не снижается заранее, первая ступенька будет резкой.';
				}
				// Живой регион остаётся в DOM: пустой блок скрыт стилем :empty, поэтому
				// появление текста объявляется скринридером без перевода фокуса.
				protectionWarning.textContent = message;
			}

			// То же предупреждение рядом с полями предекремента — чтобы исправлять
			// сразу на месте, а не искать на шаге «Проверка». Повторяет поведение
			// мастера профиля: текст + кнопка быстрого исправления.
			const predecWarning = document.getElementById('calc-predec-warning');
			if (predecWarning) {
				const predec = Number(currentParams.ssvcSettings.predec) || 0;
				const hyst = Number(currentParams.ssvcSettings.hyst) || 0;
				const formula = Number(currentParams.ssvcSettings.formula) || 0;
				const works = predecWillWork(predec, hyst);
				const minHyst = minHysteresisFor(predec);

				let text = '';
				/** Кнопки быстрого исправления: `{ id, label }`. */
				const fixes = [];

				if (formula === 2 && !works) {
					// Режим не ломается — предупреждаем только об отсутствии
					// упреждения. SmartModule не требует предекремента для «Авто 92+».
					text = predec === 0
						? '«Авто 92+» без предекремента: скорость не снижается заранее, первая ступенька будет резкой.'
						: 'Предекремент не сработает при таком гистерезисе — авто-снижение начнётся только у самой остановки.';
					if (predec === 0) {
						fixes.push({ id: 'enable-predec', label: `Включить предекремент ${predecLabel(7)}` });
					} else if (minHyst !== null) {
						fixes.push({
							id: 'raise-hyst',
							label: `Поднять гистерезис до ${minHyst.toFixed(2).replace('.', ',')} °C`,
						});
					}
				} else if (predec > 0 && !works && minHyst !== null) {
					text = `Предекремент не сработает: при ${predecLabel(predec)} нужен гистерезис не меньше ${minHyst.toFixed(2).replace('.', ',')} °C.`;
					fixes.push({
						id: 'raise-hyst',
						label: `Поднять гистерезис до ${minHyst.toFixed(2).replace('.', ',')} °C`,
					});
				}

				predecWarning.replaceChildren();
				if (text) {
					const msg = document.createElement('span');
					msg.textContent = text;
					predecWarning.appendChild(msg);
					fixes.forEach((fix) => {
						const btn = document.createElement('button');
						btn.type = 'button';
						btn.className = 'calc-fix-btn';
						// Действие храним в data-атрибуте, а не в замыкании: узел
						// пересоздаётся при каждом пересчёте, и обработчик на нём терялся.
						btn.dataset.fix = fix.id;
						btn.textContent = fix.label;
						predecWarning.appendChild(btn);
					});
				}
			}
		} catch (e) {
			console.error('Ошибка расчета:', e);
		}
	}

	runUpdate = updateUI;

	root.querySelectorAll('[data-path]').forEach((el) => {
		const val = getValueByPath(activeDefaultParams, el.dataset.path);
		if (val !== undefined && val !== null && !(typeof val === 'number' && Number.isNaN(val))) {
			if (el.type === 'checkbox') el.checked = !!val;
			else el.value = val;
		}
	});

	// Минуты/секунды стабилизации: `stabilizationMin` может быть дробным после
	// расчёта; показываем целые минуты и остаток секунд отдельным полем.
	const stabMinInit = root.querySelector('[data-path="stabilizationMin"]');
	const stabSecInit = root.querySelector('#calc-stabilization-sec');
	if (stabMinInit && stabSecInit) {
		const total = Math.round((Number(stabMinInit.value) || 0) * 60);
		stabMinInit.value = String(Math.floor(total / 60));
		stabSecInit.value = String(total % 60).padStart(2, '0');
	}

	updateUI();

	// Всегда начинаем с первого шага: и при первом заходе, и после «Сбросить всё».
	// Иначе после сброса человек оставался на «Проверке» с пустыми полями.
	showCalcStep(0);

	// Сигнал для e2e и для отладки: поля уже привязаны к модели.
	root.dataset.calcReady = '1';
}

let delegatedInputBound = false;

function bindDelegatedInputOnce() {
	if (delegatedInputBound) return;
	delegatedInputBound = true;

	document.addEventListener('input', (e) => {
		const t = e.target;
		if (!t?.dataset?.path && t?.id !== 'calc-stabilization-sec') return;
		const root = getCalcRoot();
		if (!root?.contains(t)) return;

		// Только «живой» ввод: синтетические события (inline-хендлеры в index.md) не должны очищать парное поле.
		if (e.isTrusted && t.dataset.path) {
			if (t.dataset.path === 'heads.targetFlowMlh') {
				const c = root.querySelector('[data-path="heads.targetCycles"]');
				if (c) c.value = '';
			}
			if (t.dataset.path === 'heads.targetCycles') {
				const f = root.querySelector('[data-path="heads.targetFlowMlh"]');
				if (f) f.value = '';
			}
			if (t.dataset.path === 'hearts.percent') {
				const h = root.querySelector('[data-path="ssvcSettings.hearts_finish_temp"]');
				if (h) h.value = '';
			}
			if (t.dataset.path === 'ssvcSettings.hearts_finish_temp') {
				const hp = root.querySelector('[data-path="hearts.percent"]');
				if (hp) hp.value = '';
			}
		}

		runUpdate();
	});
}

let resetClickBound = false;

function bindResetButtonOnce() {
	if (resetClickBound) return;
	resetClickBound = true;

	document.addEventListener('click', (e) => {
		const btn = e.target?.closest?.('#reset-all-btn');
		if (!btn) return;
		const root = getCalcRoot();
		if (!root?.contains(btn)) return;
		e.preventDefault();
		initCalculator();
	});
}

/** Показать одну панель фракции и снять выделение с остальных вкладок. */
function activateFractionTab(root, key) {
	root.querySelectorAll('[data-fraction-tab]').forEach((tab) => {
		const active = tab.dataset.fractionTab === key;
		tab.classList.toggle('is-active', active);
		tab.setAttribute('aria-selected', active ? 'true' : 'false');
		tab.tabIndex = active ? 0 : -1;
	});
	root.querySelectorAll('[data-fraction-panel]').forEach((panel) => {
		panel.hidden = panel.dataset.fractionPanel !== key;
	});
}

/**
 * Вкладки фракций. Делегирование на document: Material после instant-navigation
 * пересоздаёт страницу, а обработчик остаётся один (как у полей и «Сбросить»).
 */
let fractionTabsBound = false;

function bindFractionTabsOnce() {
	if (fractionTabsBound) return;
	fractionTabsBound = true;

	document.addEventListener('click', (e) => {
		const tab = e.target?.closest?.('[data-fraction-tab]');
		if (!tab) return;
		const root = getCalcRoot();
		if (!root?.contains(tab)) return;
		e.preventDefault();
		activateFractionTab(root, tab.dataset.fractionTab);
	});

	// Стрелки влево/вправо — обычное поведение вкладок для клавиатуры.
	document.addEventListener('keydown', (e) => {
		const tab = e.target?.closest?.('[data-fraction-tab]');
		if (!tab) return;
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		const root = getCalcRoot();
		if (!root?.contains(tab)) return;
		const tabs = [...root.querySelectorAll('[data-fraction-tab]')];
		const index = tabs.indexOf(tab);
		const next = e.key === 'ArrowRight'
			? (index + 1) % tabs.length
			: (index - 1 + tabs.length) % tabs.length;
		e.preventDefault();
		activateFractionTab(root, tabs[next].dataset.fractionTab);
		tabs[next].focus();
	});
}

/**
 * Навигация по шагам: ссылки в шапке, кнопки «Назад»/«Далее».
 *
 * Делегирование на document по той же причине, что и у остальных обработчиков:
 * после instant-navigation Material пересоздаёт разметку, а слушатель остаётся
 * один и продолжает работать.
 */
let stepNavBound = false;

function bindStepNavOnce() {
	if (stepNavBound) return;
	stepNavBound = true;

	document.addEventListener('click', (e) => {
		const link = e.target?.closest?.('[data-step-link]');
		const prev = e.target?.closest?.('[data-step-prev]');
		const next = e.target?.closest?.('[data-step-next]');
		if (!link && !prev && !next) return;

		const root = getCalcRoot();
		if (!root) return;

		if (link) {
			if (!root.contains(link)) return;
			e.preventDefault();
			// Шаг берём из data-step-link: Material переписывает href в абсолютный
			// URL (http://host/calculator/#step-3), и разбор href ломался.
			const index = CALC_STEP_IDS.indexOf(link.dataset.stepLink);
			if (index >= 0) showCalcStep(index);
			// Прокрутка к началу шага: иначе после перехода остаёшься в середине
			// страницы и не видишь, что содержимое сменилось.
			const section = root.querySelector(`#${CALC_STEP_IDS[Math.max(index, 0)]}`);
			if (section) section.scrollIntoView({ block: 'start', behavior: 'smooth' });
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
			if (next.dataset.stepTarget === 'first') {
				showCalcStep(0);
			} else {
				showCalcStep(currentCalcStep() + 1);
			}
			scrollToCalcTop(root);
		}
	});

	// Стрелки влево/вправо переключают шаги, если фокус не в поле ввода.
	document.addEventListener('keydown', (e) => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		const tag = document.activeElement?.tagName;
		if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
		const root = getCalcRoot();
		if (!root || !root.contains(document.activeElement)) return;
		if (document.activeElement?.closest?.('[data-fraction-tab]')) return;
		e.preventDefault();
		showCalcStep(currentCalcStep() + (e.key === 'ArrowRight' ? 1 : -1));
	});
}

/** Прокрутить к шапке калькулятора с учётом закреплённого рельса шагов. */
function scrollToCalcTop(root) {
	const steps = root.querySelector('.calc-rail') || root;
	steps.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

/**
 * Кнопки быстрого исправления у полей предекремента.
 *
 * Делегирование на document, а не обработчик на самой кнопке: блок
 * предупреждения пересобирается при каждом пересчёте (`replaceChildren`),
 * и обработчик на узле терялся бы вместе с ним.
 */
let quickFixBound = false;

function bindQuickFixOnce() {
	if (quickFixBound) return;
	quickFixBound = true;

	document.addEventListener('click', (e) => {
		const btn = e.target?.closest?.('.calc-fix-btn');
		if (!btn) return;
		const root = getCalcRoot();
		if (!root?.contains(btn)) return;
		e.preventDefault();

		if (btn.dataset.fix === 'enable-predec') {
			setFieldValue(root, 'ssvcSettings.predec', 7);
			const min = minHysteresisFor(7);
			const current = Number(root.querySelector('[data-path="ssvcSettings.hyst"]')?.value) || 0;
			if (min !== null && current < min) {
				setFieldValue(root, 'ssvcSettings.hyst', min);
			}
		} else if (btn.dataset.fix === 'raise-hyst') {
			const predec = Number(root.querySelector('[data-path="ssvcSettings.predec"]')?.value) || 0;
			const min = minHysteresisFor(predec);
			if (min !== null) setFieldValue(root, 'ssvcSettings.hyst', min);
		}

		// `runUpdate`, а не `updateUI`: вторая объявлена внутри `initCalculator`
		// и здесь не видна. `runUpdate` — та же функция, сохранённая при init.
		runUpdate();
	});
}

function scheduleBoot() {
	bindDelegatedInputOnce();
	bindResetButtonOnce();
	bindFractionTabsOnce();
	bindStepNavOnce();
	bindQuickFixOnce();

	if (typeof document$ !== 'undefined' && document$.subscribe) {
		document$.subscribe(() => {
			deferredInit();
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', deferredInit);
	} else {
		deferredInit();
	}
}

scheduleBoot();
