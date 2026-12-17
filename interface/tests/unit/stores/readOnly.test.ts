/**
 * Тесты глобального стора режима «Только чтение»: ошибка сети не сбрасывает
 * последнее известное значение, параллельные вызовы объединяются, а
 * `readOnlyInitialized` выставляется после первого ответа/попытки.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

vi.mock('$lib/api/ssvcApi', () => ({
	fetchGeneralSettings: vi.fn()
}));

import { fetchGeneralSettings } from '$lib/api/ssvcApi';
import {
	readOnly,
	readOnlyInitialized,
	refreshReadOnlyState,
	setReadOnlyState
} from '$lib/stores/readOnly';

describe('readOnly store', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		readOnly.set(false);
		readOnlyInitialized.set(false);
	});

	it('читает состояние с контроллера и помечает его инициализированным', async () => {
		vi.mocked(fetchGeneralSettings).mockResolvedValue({ readOnly: true });

		const result = await refreshReadOnlyState();

		expect(result).toBe(true);
		expect(get(readOnly)).toBe(true);
		expect(get(readOnlyInitialized)).toBe(true);
	});

	it('при ошибке сети сохраняет прежнее значение и не считает режим известным', async () => {
		readOnly.set(true);
		vi.mocked(fetchGeneralSettings).mockRejectedValue(new Error('offline'));

		const valid = await refreshReadOnlyState();

		expect(valid).toBe(false);
		expect(get(readOnly)).toBe(true);
		expect(get(readOnlyInitialized)).toBe(false);
	});

	it('устаревший GET не перезаписывает только что сохранённый режим', async () => {
		let resolveOld!: (value: { readOnly: boolean }) => void;
		vi.mocked(fetchGeneralSettings).mockReturnValue(
			new Promise((resolve) => {
				resolveOld = resolve;
			}) as never
		);

		const stale = refreshReadOnlyState();
		setReadOnlyState(true);
		resolveOld({ readOnly: false });
		await stale;

		expect(get(readOnly)).toBe(true);
	});

	it('объединяет параллельные запросы в один', async () => {
		let resolveFetch!: (value: { readOnly: boolean }) => void;
		vi.mocked(fetchGeneralSettings).mockReturnValue(
			new Promise((resolve) => {
				resolveFetch = resolve;
			}) as never
		);

		const first = refreshReadOnlyState();
		const second = refreshReadOnlyState();
		resolveFetch({ readOnly: true });

		await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
		expect(fetchGeneralSettings).toHaveBeenCalledTimes(1);
	});

	it('setReadOnlyState обновляет значение и признак инициализации', () => {
		setReadOnlyState(true);

		expect(get(readOnly)).toBe(true);
		expect(get(readOnlyInitialized)).toBe(true);
	});
});
