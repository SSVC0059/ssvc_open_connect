/**
 * Каркас мастера калькулятора (Task 10): рендер с дефолтом, 4 шага,
 * aria-current и постоянная сводка. Содержимое шагов появится в Tasks 11–13.
 */

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import ProfileCalculator from '$lib/components/profiles/calculator/ProfileCalculator.svelte';
import {
	ACTION_LABELS,
	CALCULATOR_STEPS,
	SUMMARY_LABELS
} from '$lib/components/profiles/calculator/calculatorLabels';

describe('ProfileCalculator', () => {
	it('рендерится с createDefaultProfile(): 4 шага, первый активен, сводка видна', () => {
		render(ProfileCalculator);

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 1 из 4');

		for (const step of CALCULATOR_STEPS) {
			expect(screen.getByTestId(`step-${step.id}`)).toBeInTheDocument();
		}
		expect(screen.getByTestId('step-1')).toHaveAttribute('aria-current', 'step');
		expect(screen.getByTestId('step-2')).not.toHaveAttribute('aria-current');

		expect(screen.getByRole('heading', { level: 2, name: 'Сырьё' })).toBeInTheDocument();
		expect(screen.getByTestId('calculator-summary')).toBeInTheDocument();
		expect(
			within(screen.getByTestId('calculator-summary')).getByText(SUMMARY_LABELS.totalAS)
		).toBeInTheDocument();
		expect(screen.getByRole('button', { name: ACTION_LABELS.next })).toBeEnabled();
	});

	it('«Далее» переводит на шаг 2 и обновляет aria-current', async () => {
		const user = userEvent.setup();
		render(ProfileCalculator);

		await user.click(screen.getByRole('button', { name: ACTION_LABELS.next }));

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 2 из 4');
		expect(screen.getByTestId('step-2')).toHaveAttribute('aria-current', 'step');
		expect(screen.getByTestId('step-1')).not.toHaveAttribute('aria-current');
		expect(screen.getByRole('heading', { level: 2, name: 'Оборудование' })).toBeInTheDocument();
	});

	it('шаг «Проверка» показывает список проблем модели', async () => {
		const user = userEvent.setup();
		render(ProfileCalculator);

		await user.click(screen.getByTestId('step-4'));

		expect(screen.getByTestId('step-indicator')).toHaveTextContent('Шаг 4 из 4');
		expect(screen.getByTestId('issue-list')).toBeInTheDocument();
	});
});
