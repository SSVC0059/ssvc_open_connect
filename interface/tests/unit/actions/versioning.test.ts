import { describe, it, expect } from 'vitest';
import { apiGateState, apiVersionCode } from '$lib/utils/apiVersion';

describe('versioning: apiVersionCode', () => {
	it('читает двузначный minor как число, а не как дробь', () => {
		// Number('1.10') === 1.1, поэтому версия с двузначным minor обязана
		// передаваться строкой — так `requiredVersion` и приходит из oc.api_min.
		expect(apiVersionCode('1.10')).toBe(110);
		expect(apiVersionCode('1.7')).toBe(107);
		expect(apiVersionCode('1.10')).toBeGreaterThan(apiVersionCode('1.7'));
	});

	it('число 1.1 означает minor 1, а не 10', () => {
		// Это причина, по которой двузначный minor нельзя передавать числом:
		// 1.1 и 1.10 в JS — одно и то же значение.
		expect(apiVersionCode(1.1)).toBe(101);
		expect(apiVersionCode(1.1)).not.toBe(apiVersionCode('1.10'));
	});

	it('возвращает NaN для строк, которые устройство не считает версией', () => {
		// Тот же набор отбраковок, что у C++ parseApiVersion: лишний сегмент,
		// мусор, пустая строка.
		expect(Number.isNaN(apiVersionCode('1.10.1'))).toBe(true);
		expect(Number.isNaN(apiVersionCode('abc'))).toBe(true);
		expect(Number.isNaN(apiVersionCode(''))).toBe(true);
	});
});

describe('versioning: apiGateState', () => {
	it('пока идёт запрос, состояние — loading', () => {
		expect(apiGateState({ loading: true, requiredVersion: '1.7' })).toBe('loading');
	});

	it('отличает неизвестную версию от слишком старой', () => {
		// Ровно тот случай, который раньше показывался как «обновите прошивку
		// SSVC»: /rest/oc/info ответил, но VERSION не пришёл и api пустой.
		expect(
			apiGateState({ loading: false, deviceVersion: undefined, requiredVersion: '1.7' })
		).toBe('unknown');
		expect(
			apiGateState({ loading: false, deviceVersion: '1.6', requiredVersion: '1.7' })
		).toBe('too_old');
	});

	it('не считает неизвестную версию слишком старой', () => {
		expect(
			apiGateState({ loading: false, deviceVersion: '', requiredVersion: '1.7' })
		).toBe('unknown');
	});

	it('нераспознанная версия — тоже неизвестна, а не «поддерживается»', () => {
		// Прошивка отдаёт в ssvc.api исходную строку, если разбор не удался,
		// и api_code = 0. Без проверки Number.isFinite сравнение NaN давало
		// «поддерживается» и включало поля, которые бэкенд всё равно отклонит.
		expect(
			apiGateState({ loading: false, deviceVersion: 'garbage', requiredVersion: '1.7' })
		).toBe('unknown');
		expect(
			apiGateState({ loading: false, deviceVersion: '1.10.1', requiredVersion: '1.7' })
		).toBe('unknown');
	});

	it('различает недоступный /rest/oc/info и неизвестную версию', () => {
		// infoUnavailable — сбой нашего контроллера (сеть, 5xx), а не UART.
		expect(
			apiGateState({ loading: false, infoUnavailable: true, requiredVersion: '1.7' })
		).toBe('unavailable');
	});

	it('считает совместимыми версии не ниже требуемой', () => {
		expect(
			apiGateState({ loading: false, deviceVersion: '1.10', requiredVersion: '1.7' })
		).toBe('supported');
		expect(
			apiGateState({ loading: false, deviceVersion: '1.7', requiredVersion: '1.7' })
		).toBe('supported');
	});
});
