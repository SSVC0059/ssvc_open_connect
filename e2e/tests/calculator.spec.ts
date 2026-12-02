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

test.describe('Калькулятор в собранной документации', () => {
	// Статический сервер документации (python http.server) не выдерживает
	// шесть параллельных браузеров: часть запросов получает ERR_CONNECTION_REFUSED.
	// Для этого файла запускаем тесты последовательно.
	test.describe.configure({ mode: 'serial' });

	test('прямой заход: поля и общий АС заполняются', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);

		const root = page.locator('#app');
		await expect(root).toBeVisible();
		await expect(root).toHaveAttribute('data-calc-ready', '1', { timeout: 15_000 });

		await expect(root.locator('[data-path="volumeL"]')).toHaveValue('18');
		await expect(root.locator('[data-path="strengthVol"]')).toHaveValue('40');

		// Один и тот же АС показывается в трёх местах (сырьё, проверка, сводка),
		// поэтому берём первый и проверяем, что значения согласованы.
		const totalAS = root.locator('[data-result="analytics.totalAS"]').first();
		await expect(totalAS).not.toHaveText('', { timeout: 15_000 });
		await expect(totalAS).toContainText('7200');
		const allValues = await root.locator('[data-result="analytics.totalAS"]').allTextContents();
		expect(new Set(allValues.map((v) => v.trim())).size).toBe(1);
	});

	test('изменение объёма пересчитывает общий АС', async ({ page }) => {
		await page.goto('/calculator/');
		await dismissConsentIfAny(page);
		await waitForCalculator(page);

		await page.locator('#app [data-path="volumeL"]').fill('25');
		await expect(
			page.locator('#app [data-result="analytics.totalAS"]').first()
		).toContainText('10000', {
			timeout: 10_000
		});
	});

	test('переход по ссылке с главной: калькулятор и аналитика', async ({ page }) => {
		await page.goto('/');
		await dismissConsentIfAny(page);

		await page.locator('a[href*="calculator"]').first().click();
		await expect(page).toHaveURL(/calculator/i, { timeout: 15_000 });
		await waitForCalculator(page);

		await expect(page.locator('#app [data-result="analytics.totalAS"]').first()).not.toHaveText('', {
			timeout: 15_000
		});
		await expect(page.locator('#app [data-result="analytics.totalAS"]').first()).toContainText('7200');
	});
});
