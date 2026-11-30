/**
 * Тесты предиката поддержки параллельного отбора.
 *
 * Признак общий для вкладки «Параллельный отбор» и пункта левого меню:
 * на прошивке без этих полей вкладка скрыта, и пункт меню не должен вести
 * на несуществующий раздел.
 */
import { describe, it, expect } from 'vitest';
import { hasParallelSettings } from '$lib/utils/parallelSupport';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

describe('hasParallelSettings', () => {
	it('null и undefined — поддержки нет', () => {
		expect(hasParallelSettings(null)).toBe(false);
		expect(hasParallelSettings(undefined)).toBe(false);
	});

	it('пустые параллельные поля — поддержки нет', () => {
		expect(
			hasParallelSettings(
				createMockSsvcSettings({
					parallel: [] as never,
					parallel_v1: [] as never,
					parallel_v3: []
				})
			)
		).toBe(false);
	});

	it('пара parallel_v1 — поддержка есть', () => {
		expect(hasParallelSettings(createMockSsvcSettings({ parallel_v1: [0.3, 10] }))).toBe(true);
	});

	it('пара parallel — поддержка есть', () => {
		expect(hasParallelSettings(createMockSsvcSettings({ parallel: [0.2, 10] }))).toBe(true);
	});

	it('непустая таблица parallel_v3 — поддержка есть', () => {
		expect(hasParallelSettings(createMockSsvcSettings({ parallel_v3: [[84, 1.2, 10]] }))).toBe(
			true
		);
	});

	it('пара из одного элемента не считается поддержкой', () => {
		expect(hasParallelSettings({ parallel: [0.2] })).toBe(false);
	});
});
