import { test, expect } from '@playwright/test';

/** Баннер согласия Material (если включён в mkdocs.yml). */
async function dismissConsentIfAny(page: import('@playwright/test').Page) {
	const accept = page
		.locator('[data-md-component="consent"] button, .md-consent__form button')
		.filter({ hasText: /Accept|Принять|accept/i })
		.first();
	try {
		await accept.waitFor({ state: 'visible', timeout: 4000 });
		await accept.click();
	} catch {
		/* нет баннера — ок */
	}
}

/** Дождаться инициализации калькулятора: до неё поля ещё не связаны с моделью. */
async function waitForCalculator(page: import('@playwright/test').Page) {
	await expect(page.locator('#app')).toBeVisible();
	await expect(page.locator('#app')).toHaveAttribute('data-calc-ready', '1', { timeout: 15_000 });
}

/**
 * Перейти на шаг расчёта.
 *
 * Калькулятор показывает один шаг за раз: поля остальных секций скрыты
 * атрибутом `hidden`, и Playwright не может с ними взаимодействовать, пока
 * шаг не открыт.
 */
async function goToStep(page: import('@playwright/test').Page, step: number) {
	const link = page.locator(`[data-step-link="step-${step}"]`);
	await expect(link).toBeVisible();
	await link.click();
	await expect(page.locator(`#step-${step}`)).toBeVisible();
}

/** Раскрыть свёрнутый блок «Формула, гистерезис и предекремент». */
async function openSecondaryBlock(page: import('@playwright/test').Page) {
	const details = page.locator('details.calc-secondary');
	await expect(details).toBeVisible();
	await details.evaluate((el) => {
		(el as HTMLDetailsElement).open = true;
	});
}

test.describe('Калькулятор: предекремент и формула', () => {
	// Статический сервер документации (python http.server) не выдерживает
	// шесть параллельных браузеров: часть запросов получает ERR_CONNECTION_REFUSED.
	// Для этого файла запускаем тесты последовательно.
	test.describe.configure({ mode: 'serial' });

	test('предупреждает, что предекремент не сработает при малом гистерезисе', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);
		await waitForCalculator(page);

		// Гистерезис и предекремент живут на шаге «Фракции» в свёрнутом блоке.
		await goToStep(page, 3);
		await openSecondaryBlock(page);
		await page.locator('[data-path="ssvcSettings.hyst"]').fill('0.06');
		await page.locator('[data-path="ssvcSettings.predec"]').selectOption('13');

		// Само предупреждение показывается на шаге «Проверка» — вместе с итогами.
		await goToStep(page, 4);
		const warning = page.locator('#protection-warning');
		await expect(warning).toBeVisible();
		await expect(warning).toContainText('не сработает');
		await expect(warning).toContainText('0,18');
	});

	test('предупреждает, что «Авто 92+» не сработает без предекремента', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);
		await waitForCalculator(page);

		await goToStep(page, 3);
		await openSecondaryBlock(page);
		await page.locator('[data-path="ssvcSettings.formula"]').selectOption('2');

		await goToStep(page, 4);
		const warning = page.locator('#protection-warning');
		await expect(warning).toBeVisible();
		await expect(warning).toContainText('Авто 92+');
	});

	test('показывает параметры формулы и снижение на первом предекременте', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);
		await waitForCalculator(page);

		await goToStep(page, 3);
		// Температура завершения тела живёт на вкладке «Тело»: поле скрыто,
		// пока вкладка не выбрана — как и в мастере редактора профиля.
		await page.getByRole('tab', { name: /Тело/ }).click();
		await page.locator('[data-path="ssvcSettings.hearts_finish_temp"]').fill('97');
		await openSecondaryBlock(page);
		await page.locator('[data-path="ssvcSettings.formula"]').selectOption('2');
		await page.locator('[data-path="ssvcSettings.predec"]').selectOption('13');
		await page.locator('[data-path="ssvcSettings.hyst"]').fill('0.25');
		await page.locator('[data-path="planning.firstPredecTd2"]').fill('96');

		await expect(page.locator('[data-result="analytics.formula.start"]')).toContainText('92');
		await expect(page.locator('[data-result="analytics.formula.end"]')).toContainText('99');
		// 92→99 с первым предекрементом на 96 °C: (99−96)/(99−92) = 3/7 → снижение 57 %.
		await expect(page.locator('[data-result="analytics.formula.initialDropPct"]')).toHaveText('57 %');
		await expect(page.locator('[data-result="analytics.flows.hearts_avg"]')).not.toHaveText('');
		await goToStep(page, 4);
		await expect(page.locator('#protection-warning')).toBeHidden();
	});

	test('«Авто 92+»: предупреждение рядом с полем и кнопка быстрого исправления', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);
		await waitForCalculator(page);

		await goToStep(page, 3);
		await openSecondaryBlock(page);

		// Выключаем предекремент и включаем «Авто 92+» — режим не активируется.
		await page.locator('[data-path="ssvcSettings.predec"]').selectOption('0');
		await page.locator('[data-path="ssvcSettings.formula"]').selectOption('2');

		const warning = page.locator('#calc-predec-warning');
		await expect(warning).toBeVisible();
		await expect(warning).toContainText('без предекремента');

		// Быстрое исправление: включает 0,07 °C и поднимает гистерезис.
		const fix = warning.locator('.calc-fix-btn');
		await expect(fix).toHaveText(/Включить предекремент/);
		await fix.click();

		await expect(page.locator('[data-path="ssvcSettings.predec"]')).toHaveValue('7');
		await expect(page.locator('[data-path="ssvcSettings.hyst"]')).toHaveValue('0.12');
		await expect(warning).toBeHidden();

		// Модель тоже пересчиталась: снижение на предекременте стало ненулевым.
		await expect(
			page.locator('[data-result="analytics.formula.initialDropPct"]')
		).not.toHaveText('0 %');
	});

	test('«Авто 92+»: кнопка поднимает гистерезис до минимального рабочего', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);
		await waitForCalculator(page);

		await goToStep(page, 3);
		await openSecondaryBlock(page);

		await page.locator('[data-path="ssvcSettings.formula"]').selectOption('2');
		await page.locator('[data-path="ssvcSettings.predec"]').selectOption('13');
		await page.locator('[data-path="ssvcSettings.hyst"]').fill('0.06');

		const warning = page.locator('#calc-predec-warning');
		await expect(warning).toContainText('0,18');

		await warning.locator('.calc-fix-btn').click();
		await expect(page.locator('[data-path="ssvcSettings.hyst"]')).toHaveValue('0.18');
		await expect(warning).toBeHidden();
	});

	test('пошаговый режим: «Далее» открывает следующий шаг и полоса шагов на месте', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);
		await waitForCalculator(page);

		// На старте виден только первый шаг.
		await expect(page.locator('#step-1')).toBeVisible();
		await expect(page.locator('#step-2')).toBeHidden();
		await expect(page.locator('[data-step-progress]')).toContainText('Шаг 1 из 4');

		await page.locator('[data-step-next]').click();
		await expect(page.locator('#step-2')).toBeVisible();
		await expect(page.locator('#step-1')).toBeHidden();
		await expect(page.locator('[data-step-progress]')).toContainText('Шаг 2 из 4');

		// Рельс шагов закреплён: при прокрутке внутри калькулятора он остаётся
		// у верха экрана, а не уезжает вместе с содержимым.
		//
		// Прокручиваем немного: sticky держится только внутри своего родителя,
		// и прокрутка «до конца страницы» уводит за пределы калькулятора —
		// это проверяло бы не то.
		const rail = page.locator('.calc-rail');
		await expect(rail).toBeVisible();
		const desktop = (page.viewportSize()?.width ?? 1280) >= 1100;
		if (desktop) {
			expect(await rail.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
			await page.evaluate(() => window.scrollBy(0, 120));
			await page.waitForTimeout(300);
			const railBox = await rail.boundingBox();
			expect(railBox).not.toBeNull();
			expect(railBox!.y).toBeGreaterThanOrEqual(0);
			expect(railBox!.y).toBeLessThan(200);
		}
		// Кнопки шагов существуют и доступны при любом размере окна.
		// В кадре их проверять нельзя: подвал прилипает снизу только на узком
		// экране, а после прокрутки на десктопе он законно уходит из вида.
		await expect(page.locator('[data-step-next]')).toBeVisible();
		await expect(page.locator('[data-step-prev]')).toBeVisible();

		await page.locator('[data-step-prev]').click();
		await expect(page.locator('#step-1')).toBeVisible();
	});
});
