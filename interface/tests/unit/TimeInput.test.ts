/**
 * TimeInput: мобильный ввод и нормализация.
 *
 * Замечание пользователей 0.2.10.0: «ставлю 25 мин, а он потом на 6:15:00
 * перекидывает». Причина была в едином текстовом поле `ЧЧ:ММ:СС` с
 * `inputmode="numeric"`: на телефоне двоеточие набрать нечем, «25» не
 * разбиралось, и поле молча сохраняло прежнее значение. Здесь проверяется
 * замена на отдельные сегменты и приведение ввода к сетке шага.
 */
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import TimeInput from '$lib/components/TimeInput.svelte';
import TimeInputHarness from '../mocks/TimeInputHarness.svelte';

/** Значение, дошедшее до модели через `bind:value`. */
function boundValue(): number {
	return Number(screen.getByTestId('bound').textContent);
}

/** Собрать значение из сегментов, как его видит пользователь. */
function shownTime(): string {
	const hours = (screen.getByLabelText('Часы') as HTMLInputElement).value;
	const minutes = (screen.getByLabelText('Минуты') as HTMLInputElement).value;
	const seconds = screen.queryByLabelText('Секунды') as HTMLInputElement | null;
	return seconds ? `${hours}:${minutes}:${seconds.value}` : `${hours}:${minutes}`;
}

async function typeInto(label: 'Часы' | 'Минуты' | 'Секунды', text: string) {
	const field = screen.getByLabelText(label) as HTMLInputElement;
	await fireEvent.focus(field);
	await fireEvent.input(field, { target: { value: text } });
	await fireEvent.change(field, { target: { value: text } });
}

describe('TimeInput — ввод времени на телефоне', () => {
	it('показывает значение из секунд в часах и минутах', () => {
		render(TimeInput, { props: { value: 22500, step: 300, min: 0, max: 86400 } });
		expect(shownTime()).toBe('06:15');
		expect(screen.queryByLabelText('Секунды')).toBeNull();
	});

	it('ввод часов и минут без двоеточий доходит до модели', async () => {
		render(TimeInputHarness, { props: { initial: 22500, step: 300 } });

		await typeInto('Часы', '0');
		await typeInto('Минуты', '25');

		expect(shownTime()).toBe('00:25');
		expect(boundValue()).toBe(1500);
	});

	it('округляет ввод до сетки шага устройства (300 с)', async () => {
		render(TimeInputHarness, { props: { initial: 0, step: 300 } });

		await typeInto('Минуты', '23');

		// 23 мин = 1380 с → ближайшее кратное 300 — 1500 с (00:25).
		expect(shownTime()).toBe('00:25');
		expect(boundValue()).toBe(1500);
	});

	it('минуты больше 59 переносятся в часы', async () => {
		render(TimeInputHarness, { props: { initial: 0, step: 300 } });

		await typeInto('Минуты', '75');

		expect(shownTime()).toBe('01:15');
		expect(boundValue()).toBe(4500);
	});

	it('не пропускает значение больше максимума', async () => {
		render(TimeInputHarness, { props: { initial: 0, step: 300, max: 18000 } });

		await typeInto('Часы', '9');

		// 9 ч = 32400 с при максимуме 18000 с → 05:00.
		expect(shownTime()).toBe('05:00');
		expect(boundValue()).toBe(18000);
	});

	it('степпер добавляет ровно один шаг', async () => {
		render(TimeInputHarness, { props: { initial: 0, step: 300 } });

		await fireEvent.click(screen.getByLabelText('Увеличить'));

		expect(shownTime()).toBe('00:05');
		expect(boundValue()).toBe(300);
	});

	it('степпер не уходит за границы', async () => {
		render(TimeInputHarness, { props: { initial: 0, step: 300 } });

		await fireEvent.click(screen.getByLabelText('Уменьшить'));

		expect(shownTime()).toBe('00:00');
		expect(boundValue()).toBe(0);
	});

	it('показывает секунды, если значение не кратно минуте', () => {
		render(TimeInput, { props: { value: 3725, step: 1, min: 0, max: 86399 } });
		expect(shownTime()).toBe('01:02:05');
	});

	it('в секунды попадают только цифры', async () => {
		render(TimeInput, { props: { value: 0, step: 1, min: 0, max: 86399 } });

		const seconds = screen.getByLabelText('Секунды') as HTMLInputElement;
		await fireEvent.input(seconds, { target: { value: '3a' } });

		expect(seconds.value).toBe('3');
	});

	it('внешнее изменение значения обновляет поле', async () => {
		const { rerender } = render(TimeInput, { props: { value: 0, step: 300, min: 0, max: 86400 } });
		expect(shownTime()).toBe('00:00');

		await rerender({ value: 1500, step: 300, min: 0, max: 86400 });

		expect(shownTime()).toBe('00:25');
	});
});
