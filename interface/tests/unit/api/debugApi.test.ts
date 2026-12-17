/**
 * Тесты API диагностики: единый файл отчёта и журнала скачивается через
 * GET /rest/debug/bundle?download=1, ошибки backend разбираются как у
 * остальных эндпоинтов.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$lib/api/ssvcApi', () => ({
	getAuthHeaders: () => ({ Authorization: 'Basic' })
}));

import { downloadDebugBundle } from '$lib/api/debugApi';

describe('debugApi — единый файл диагностики', () => {
	let fetchMock: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('скачивает отчёт и журнал через /rest/debug/bundle', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response('{"schema":1}\n\n# SSVC OpenConnect debug log\n', {
				status: 200,
				headers: { 'content-type': 'text/plain; charset=utf-8' }
			})
		);

		const result = await downloadDebugBundle();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/rest/debug/bundle?download=1');
		expect(init.cache).toBe('no-store');
		expect(result.blob.size).toBeGreaterThan(0);
		expect(result.logUnavailable).toBe(false);
	});

	it('передаёт признак недоступного журнала из заголовка ответа', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response('{"schema":1}\n\n# log unavailable\n', {
				status: 200,
				headers: {
					'content-type': 'text/plain; charset=utf-8',
					'x-debug-log-status': 'unavailable'
				}
			})
		);

		const result = await downloadDebugBundle();
		expect(result.logUnavailable).toBe(true);
	});

	it('отклоняет HTML-заглушку вместо файла диагностики', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response('<!doctype html><html></html>', {
				status: 200,
				headers: { 'content-type': 'text/html; charset=utf-8' }
			})
		);

		await expect(downloadDebugBundle()).rejects.toThrow('разных версий');
	});

	it('передаёт понятную ошибку backend вместо HTTP-статуса', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify({ error: 'low_heap' }), {
				status: 503,
				headers: { 'content-type': 'application/json' }
			})
		);

		await expect(downloadDebugBundle()).rejects.toThrow('low_heap');
	});
});
