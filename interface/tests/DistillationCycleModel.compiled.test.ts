import { describe, it, expect, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import fs from 'fs';
import path from 'path';
import { createDefaultProfile, DistillationCycleModel } from '@ssvc/rectification';
import {
	CALCULATOR_STEPS,
	RESULT_LABELS,
	STAGE_LABELS
} from '$lib/components/profiles/calculator/calculatorLabels';

/**
 * Тест собранного docs-калькулятора на РЕАЛЬНОЙ разметке страницы.
 *
 * Раньше здесь была своя копия минимума полей, и она расходилась со страницей:
 * тест был зелёным, а страница — сломанной. Теперь разметка читается из
 * `docs/calculator/index.md` между маркерами CALCULATOR:START/END, поэтому любое
 * изменение страницы обязано пройти этот тест.
 */

const repoRoot = path.resolve(__dirname, '../..');
const indexMdPath = path.join(repoRoot, 'docs/calculator/index.md');
const bundlePath = path.join(repoRoot, 'docs/calculator/rectification_calculator.js');

function readCalculatorMarkup(): string {
	const md = fs.readFileSync(indexMdPath, 'utf-8');
	const start = md.indexOf('<!-- CALCULATOR:START -->');
	const end = md.indexOf('<!-- CALCULATOR:END -->');
	if (start < 0 || end < 0 || end <= start) {
		throw new Error('В docs/calculator/index.md нет маркеров <!-- CALCULATOR:START/END -->');
	}
	return md.slice(start + '<!-- CALCULATOR:START -->'.length, end).trim();
}

function buildPage(markup = readCalculatorMarkup()): string {
	return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${markup}</body></html>`;
}

function getValueByPath(obj: unknown, dotted: string): unknown {
	return dotted
		.split(/[.[\]]+/)
		.filter(Boolean)
		.reduce<unknown>((acc, key) => (acc as Record<string, unknown>)?.[key], obj);
}

function textOf(doc: Document, selector: string): string {
	return doc.querySelector(selector)?.textContent?.trim() ?? '';
}

function boot(bundle: string, markup = readCalculatorMarkup()) {
	const dom = new JSDOM(buildPage(markup), {
		runScripts: 'dangerously',
		resources: 'usable',
		pretendToBeVisual: true,
		url: 'file:///' + __dirname
	});
	// Скрипт подключается после разбора страницы (как extra_javascript в MkDocs):
	// фиксируем «документ уже загружен», иначе deferredInit ждёт DOMContentLoaded.
	Object.defineProperty(dom.window.document, 'readyState', { value: 'complete', configurable: true });
	const script = dom.window.document.createElement('script');
	script.textContent = bundle;
	dom.window.document.body.appendChild(script);
	return dom;
}

describe('docs/calculator: разметка и контракт', () => {
	const markup = readCalculatorMarkup();

	it('это HTML-фрагмент, а не вложенный документ', () => {
		expect(markup).not.toMatch(/<!DOCTYPE/i);
		expect(markup).not.toMatch(/<html[\s>]/i);
		expect(markup).not.toMatch(/<body[\s>]/i);
		expect(markup).not.toMatch(/<style[\s>]/i);
	});

	it('корень и четыре нумерованных шага', () => {
		expect(markup).toContain('class="calculator-page" id="app"');
		for (const step of ['step-1', 'step-2', 'step-3', 'step-4']) {
			expect(markup).toContain(`id="${step}"`);
			expect(markup).toContain(`href="#${step}"`);
			// Шаг берётся из data-step-link, а не из href: Material переписывает
			// href в абсолютный URL, и разбор адреса ломал переключение.
			expect(markup).toContain(`data-step-link="${step}"`);
		}
	});

	it('пошаговый режим: виден только первый шаг, остальные скрыты', () => {
		expect(markup).toContain('id="step-1" aria-labelledby="step-1-title">');
		for (const step of ['step-2', 'step-3', 'step-4']) {
			expect(markup).toMatch(new RegExp(`id="${step}"[^>]*\\shidden`));
		}
		expect(markup).toContain('data-step-prev');
		expect(markup).toContain('data-step-next');
		expect(markup).toContain('data-step-progress');
	});

	it('есть sticky-сводка и живые регионы для предупреждений', () => {
		expect(markup).toContain('class="calc-summary"');
		expect(markup).toContain('id="fraction-warning"');
		expect(markup).toContain('id="protection-warning"');
		expect(markup).toContain('id="calc-issues"');
		expect(markup).toContain('id="calc-issues-summary"');
	});

	it('каждый data-path существует в профиле по умолчанию', () => {
		const profile = createDefaultProfile();
		const paths = [...markup.matchAll(/data-path="([^"]+)"/g)].map((m) => m[1]);
		expect(paths.length).toBeGreaterThan(20);
		for (const dataPath of paths) {
			expect(getValueByPath(profile, dataPath), `data-path="${dataPath}"`).not.toBeUndefined();
		}
	});

	it('каждый data-result существует в результате модели', () => {
		const result = new DistillationCycleModel().calculateProcess(createDefaultProfile()) as unknown as
			Record<string, unknown>;
		const paths = [...markup.matchAll(/data-result="([^"]+)"/g)].map((m) => m[1]);
		expect(paths.length).toBeGreaterThan(20);
		for (const dataResult of paths) {
			// Формула появляется в analytics только при включённом режиме снижения.
			if (dataResult.startsWith('analytics.formula')) continue;
			expect(getValueByPath(result, dataResult), `data-result="${dataResult}"`).not.toBeUndefined();
		}
	});

	it('в вычисляемых полях нет data-path (их нельзя редактировать)', () => {
		for (const stage of ['heads', 'late_heads', 'hearts', 'tails']) {
			expect(markup).not.toContain(`data-path="ssvcSettings.${stage}.0"`);
			expect(markup).toContain(`data-result="ssvcSettings.${stage}.0"`);
		}
	});

	it('названия шагов, стадий и ключевых итогов совпадают с calculatorLabels', () => {
		for (const step of CALCULATOR_STEPS) {
			expect(markup).toContain(step.title);
		}
		for (const label of Object.values(STAGE_LABELS)) {
			expect(markup).toContain(label);
		}
		expect(markup).toContain(RESULT_LABELS.oneCycleTime);
		expect(markup).toContain(RESULT_LABELS.residue);
	});
});

describe('docs/calculator: расчёт на реальной странице', () => {
	const bundle = fs.readFileSync(bundlePath, 'utf-8');

	it('дефолт: АС, время этапов и фракции совпадают с моделью', () => {
		const { window } = boot(bundle);
		const root = window.document.querySelector('#app');
		expect(root?.getAttribute('data-calc-ready')).toBe('1');

		expect(textOf(window.document, '[data-result="analytics.totalAS"]')).toBe('7200 мл');
		// «Авто» подголовников теперь от мощности: 525 мл / 763 мл/ч ≈ 2400 с
		// вместо 12600 с при фиксированных 150 мл/ч.
		expect(textOf(window.document, '[data-result="analytics.timers.total_process"]')).toBe('04:30:00');
		expect(textOf(window.document, '[data-result="analytics.fractions.headsMl"]')).toBe('225 мл');
		expect(textOf(window.document, '[data-result="analytics.timers.total_process"]')).not.toBe('');
		expect(textOf(window.document, '[data-result="analytics.oneCycleTime"]')).toMatch(/^\d{2}:\d{2}:\d{2}$/);
	});

	it('сводка заполняется и не содержит «сырых» пустых значений', () => {
		const { window } = boot(bundle);
		const summary = window.document.querySelector('.calc-summary');
		expect(summary).toBeTruthy();
		const values = [...summary!.querySelectorAll('[data-result]')].map((el) => el.textContent?.trim());
		expect(values.every((v) => !!v)).toBe(true);
		const note = window.document.querySelector('#calc-issues-summary');
		expect(note?.textContent?.trim()).not.toBe('');
	});

	it('правка объёма пересчитывает АС на странице', () => {
		const { window } = boot(bundle);
		const volume = window.document.querySelector<HTMLInputElement>('[data-path="volumeL"]');
		expect(volume).toBeTruthy();
		volume!.value = '25';
		volume!.dispatchEvent(new window.Event('input', { bubbles: true }));
		expect(textOf(window.document, '[data-result="analytics.totalAS"]')).toBe('10000 мл');
	});

	it('открытие клапана — вычисляемое: есть в data-result и меняется от мощности', () => {
		const { window } = boot(bundle);
		const opening = window.document.querySelector('[data-result="ssvcSettings.heads.0"]');
		expect(opening?.textContent?.trim()).toMatch(/^\d+\.\d{2} с$/);
		const before = opening!.textContent;

		const power = window.document.querySelector<HTMLInputElement>('[data-path="powerKw"]');
		power!.value = '4';
		power!.dispatchEvent(new window.Event('input', { bubbles: true }));

		expect(opening!.textContent).not.toBe(before);
	});

	it('ошибка суммы фракций видна на странице', () => {
		const { window } = boot(bundle);
		const tailsEnabled = window.document.querySelector<HTMLInputElement>('[data-path="tails.enabled"]')!;
		tailsEnabled.checked = true;
		tailsEnabled.dispatchEvent(new window.Event('input', { bubbles: true }));

		const heads = window.document.querySelector<HTMLInputElement>('[data-path="heads.percent"]')!;
		heads.value = '95';
		heads.dispatchEvent(new window.Event('input', { bubbles: true }));

		const warning = window.document.querySelector<HTMLElement>('#fraction-warning')!;
		expect(warning.style.display).toBe('block');
		expect(warning.textContent).toContain('> 100%');
	});

	it('«Сбросить всё» возвращает значения по умолчанию', () => {
		const { window } = boot(bundle);
		const volume = window.document.querySelector<HTMLInputElement>('[data-path="volumeL"]')!;
		volume.value = '25';
		volume.dispatchEvent(new window.Event('input', { bubbles: true }));
		expect(textOf(window.document, '[data-result="analytics.totalAS"]')).toBe('10000 мл');

		window.document
			.getElementById('reset-all-btn')!
			.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
		expect(volume.value).toBe('18');
		expect(textOf(window.document, '[data-result="analytics.totalAS"]')).toBe('7200 мл');
	});
});

describe('docs/calculator: загрузка и Material document$', () => {
	const bundle = fs.readFileSync(bundlePath, 'utf-8');

	it('инициализируется, когда DOMContentLoaded уже прошёл', () => {
		const dom = new JSDOM(buildPage(), {
			runScripts: 'dangerously',
			resources: 'usable',
			url: 'file:///' + __dirname
		});
		Object.defineProperty(dom.window.document, 'readyState', {
			value: 'complete',
			configurable: true
		});
		const script = dom.window.document.createElement('script');
		script.textContent = bundle;
		dom.window.document.body.appendChild(script);
		expect(textOf(dom.window.document, '[data-result="analytics.totalAS"]')).toBe('7200 мл');
	});

	it('подписывается на document$ один раз и пересчитывает после перехода', () => {
		const subscribers: Array<() => void> = [];
		const dom = new JSDOM(buildPage(), {
			runScripts: 'dangerously',
			url: 'file:///' + __dirname
		});
		const win = dom.window as unknown as { document$?: { subscribe: (fn: () => void) => void } };
		win.document$ = {
			subscribe(fn: () => void) {
				subscribers.push(fn);
			}
		};
		const script = dom.window.document.createElement('script');
		script.textContent = bundle;
		dom.window.document.body.appendChild(script);

		expect(subscribers.length).toBe(1);
		subscribers[0]();
		expect(textOf(dom.window.document, '[data-result="analytics.totalAS"]')).toBe('7200 мл');
	});

	it('не пишет в console.error при штатном расчёте', () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			boot(bundle);
			expect(errorSpy).not.toHaveBeenCalled();
		} finally {
			errorSpy.mockRestore();
		}
	});
});
