/**
 * MinuteSecondInput: ввод минут и секунд и нормализация значения.
 *
 * Регрессионные кейсы: перенос секунд (`60` → `+1` минута), ведущие нули,
 * очистка поля и кламп границ `0…18000`. После нормализации DOM-инпуты обязаны
 * показывать итоговое значение, а не сырой ввод.
 */
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import MinuteSecondInput from '$lib/components/MinuteSecondInput.svelte';
import MinuteSecondInputHarness from '../mocks/MinuteSecondInputHarness.svelte';

function boundValue(): number {
	return Number(screen.getByTestId('bound').textContent);
}

function shownTime(): string {
	const minutes = screen.getByLabelText('Минуты') as HTMLInputElement;
	const seconds = screen.getByLabelText('Секунды') as HTMLInputElement;
	return `${minutes.value}:${seconds.value}`;
}

async function typeInto(label: 'Минуты' | 'Секунды', text: string) {
	const field = screen.getByLabelText(label) as HTMLInputElement;
	await fireEvent.focus(field);
	await fireEvent.input(field, { target: { value: text } });
	await fireEvent.change(field, { target: { value: text } });
}

describe('MinuteSecondInput — минуты и секунды', () => {
	it('показывает значение из секунд', () => {
		render(MinuteSecondInput, { props: { value: 1230 } });
		expect(shownTime()).toBe('20:30');
	});

	it('переносит 60 секунд в минуту и обновляет DOM', async () => {
		render(MinuteSecondInputHarness, { props: { initial: 1200 } });

		await typeInto('Секунды', '60');

		expect(boundValue()).toBe(1260);
		expect(shownTime()).toBe('21:00');
	});

	it('переносит 75 секунд в минуту и 15 секунд', async () => {
		render(MinuteSecondInputHarness, { props: { initial: 1200 } });

		await typeInto('Секунды', '75');

		expect(boundValue()).toBe(1275);
		expect(shownTime()).toBe('21:15');
	});

	it('нормализует ведущие нули в минутах', async () => {
		render(MinuteSecondInputHarness, { props: { initial: 1200 } });

		await typeInto('Минуты', '020');

		expect(boundValue()).toBe(1200);
		expect(shownTime()).toBe('20:00');
	});

	it('очистка поля даёт 00 и показывает нормализованное значение', async () => {
		render(MinuteSecondInputHarness, { props: { initial: 1200 } });

		await typeInto('Минуты', '');

		expect(boundValue()).toBe(0);
		expect(shownTime()).toBe('00:00');
	});

	it('клампит значение больше 18000 к 300:00', async () => {
		render(MinuteSecondInputHarness, { props: { initial: 0, max: 18000 } });

		await typeInto('Минуты', '301');

		expect(boundValue()).toBe(18000);
		expect(shownTime()).toBe('300:00');
	});

	it('степпер меняет значение на минуту', async () => {
		render(MinuteSecondInputHarness, { props: { initial: 0 } });

		await fireEvent.click(screen.getByLabelText('Увеличить'));
		expect(boundValue()).toBe(60);
		expect(shownTime()).toBe('01:00');

		await fireEvent.click(screen.getByLabelText('Уменьшить'));
		expect(boundValue()).toBe(0);
		expect(shownTime()).toBe('00:00');
	});

	it('поддерживает четырёхзначные минуты для суточных таймеров', () => {
		render(MinuteSecondInput, { props: { value: 86400, max: 86400, minutesDigits: 4 } });
		expect(shownTime()).toBe('1440:00');
	});
});
