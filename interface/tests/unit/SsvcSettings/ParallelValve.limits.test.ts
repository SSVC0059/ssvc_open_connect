/**
 * Boundary-тесты вкладки «Параллельный отбор».
 *
 * Проверяют, что компоненты не сужают лимиты API (раньше `parallel` и
 * `parallel_v1` были ограничены 10/100 вместо 99.9/999) и не пропускают
 * недопустимые `parallel_v3` (температура/период, открытие ≥ периода,
 * первый диапазон не с 0 °C).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ParallelValve from '$lib/components/SsvcSettings/ParallelValve.svelte';
import SpeedSettings from '$lib/components/SsvcSettings/SpeedSettings.svelte';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

function sectionByField(field: string): Element | null {
	return document.querySelector(`[data-setting="${field}"]`);
}

async function openModal(field: string) {
	const section = sectionByField(field);
	expect(section).toBeTruthy();
	const editBtn = section!.querySelector('button.edit-button');
	expect(editBtn).toBeTruthy();
	await userEvent.setup().click(editBtn!);
	await waitFor(() => {
		expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
	});
	return screen.getByRole('dialog', { hidden: true });
}

function saveButton(dialog: HTMLElement) {
	return within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true });
}

describe('ParallelValve: границы API', () => {
	let onSave: ReturnType<typeof vi.fn<(field: string, value: unknown) => void>>;

	beforeEach(() => {
		onSave = vi.fn<(field: string, value: unknown) => void>();
	});

	it('parallel_v1: 99.9/999 доступны, 100/1000 и открытие > периода — нет', async () => {
		const settings = createMockSsvcSettings({
			parallel_v1: [1.5, 20],
			parallel_v3: [],
			parallel: [0.8, 15]
		});
		render(ParallelValve, { props: { settings, onSave } });
		const dialog = await openModal('parallel_v1');
		const inputs = within(dialog).getAllByRole('spinbutton', { hidden: true });
		expect(inputs.length).toBe(2);

		await userEvent.setup().clear(inputs[0]);
		await userEvent.setup().type(inputs[0], '99.9');
		await userEvent.setup().clear(inputs[1]);
		await userEvent.setup().type(inputs[1], '999');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());
		await userEvent.setup().click(saveButton(dialog));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith('parallel_v1', [99.9, 999]));

		onSave.mockClear();
		const dialog2 = await openModal('parallel_v1');
		const inputs2 = within(dialog2).getAllByRole('spinbutton', { hidden: true });

		await userEvent.setup().clear(inputs2[0]);
		await userEvent.setup().type(inputs2[0], '100');
		await waitFor(() => expect(saveButton(dialog2)).toBeDisabled());

		await userEvent.setup().clear(inputs2[0]);
		await userEvent.setup().type(inputs2[0], '60');
		await userEvent.setup().clear(inputs2[1]);
		await userEvent.setup().type(inputs2[1], '50');
		await waitFor(() => expect(saveButton(dialog2)).toBeDisabled());

		await userEvent.setup().clear(inputs2[1]);
		await userEvent.setup().type(inputs2[1], '1000');
		await waitFor(() => expect(saveButton(dialog2)).toBeDisabled());
		expect(onSave).not.toHaveBeenCalled();
	});

	it('parallel: 99.9/999 доступны, 100/1000 — нет', async () => {
		const settings = createMockSsvcSettings({
			parallel_v1: [1.5, 20],
			parallel_v3: [],
			parallel: [0.8, 15]
		});
		render(ParallelValve, { props: { settings, onSave } });
		const dialog = await openModal('parallel');
		const inputs = within(dialog).getAllByRole('spinbutton', { hidden: true });
		expect(inputs.length).toBe(2);

		await userEvent.setup().clear(inputs[0]);
		await userEvent.setup().type(inputs[0], '100');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

		await userEvent.setup().clear(inputs[0]);
		await userEvent.setup().type(inputs[0], '99.9');
		await userEvent.setup().clear(inputs[1]);
		await userEvent.setup().type(inputs[1], '1000');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

		await userEvent.setup().clear(inputs[1]);
		await userEvent.setup().type(inputs[1], '999');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());
		await userEvent.setup().click(saveButton(dialog));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith('parallel', [99.9, 999]));
	});

	it('parallel_v3: ровно 4 диапазона, первый 0 °C, лимиты колонок и открытие < периода', async () => {
		const settings = createMockSsvcSettings({
			parallel_v1: [1.5, 20],
			parallel_v3: [
				[0, 0.4, 10],
				[84, 0.5, 50],
				[87, 0.6, 60],
				[90, 0.7, 70]
			],
			parallel: [0, 0]
		});
		render(ParallelValve, { props: { settings, onSave } });
		const dialog = await openModal('parallel_v3');
		const inputs = within(dialog).getAllByRole('spinbutton', { hidden: true });
		expect(inputs.length).toBe(12);
		expect(inputs[0]).toBeDisabled();
		expect(inputs[0]).toHaveValue(0);

		// Температура второй точки: 100 °C вне контракта, 99.9 — допустима.
		await userEvent.setup().clear(inputs[3]);
		await userEvent.setup().type(inputs[3], '100');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

		await userEvent.setup().clear(inputs[3]);
		await userEvent.setup().type(inputs[3], '99.9');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());

		// Открытие не может быть больше или равно периоду.
		await userEvent.setup().clear(inputs[4]);
		await userEvent.setup().type(inputs[4], '60');
		await userEvent.setup().clear(inputs[5]);
		await userEvent.setup().type(inputs[5], '50');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

		// Период 1000 вне контракта.
		await userEvent.setup().clear(inputs[4]);
		await userEvent.setup().type(inputs[4], '0.5');
		await userEvent.setup().clear(inputs[5]);
		await userEvent.setup().type(inputs[5], '1000');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

		await userEvent.setup().clear(inputs[5]);
		await userEvent.setup().type(inputs[5], '999');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());
		await userEvent.setup().click(saveButton(dialog));
		await waitFor(() => {
			expect(onSave).toHaveBeenCalledWith('parallel_v3', [
				[0, 0.4, 10],
				[87, 0.6, 60],
				[90, 0.7, 70],
				[99.9, 0.5, 999]
			]);
		});
	});

	it('parallel_v3: недостающие диапазоны дополняются до 4 закрытым клапаном', async () => {
		const settings = createMockSsvcSettings({
			parallel_v1: [1.5, 20],
			parallel_v3: [
				[0, 0.4, 10],
				[84, 0.5, 50]
			],
			parallel: [0, 0]
		});
		render(ParallelValve, { props: { settings, onSave } });
		const dialog = await openModal('parallel_v3');
		const inputs = within(dialog).getAllByRole('spinbutton', { hidden: true });
		expect(inputs.length).toBe(12);

		await userEvent.setup().click(saveButton(dialog));
		await waitFor(() => {
			expect(onSave).toHaveBeenCalledWith('parallel_v3', [
				[0, 0.4, 10],
				[84, 0.5, 50],
				[84, 0, 10],
				[84, 0, 10]
			]);
		});
	});

	it('периоды в модалках должны быть целыми', async () => {
		const settings = createMockSsvcSettings({
			heads: [1.5, 20],
			parallel_v1: [1.5, 20],
			parallel: [0.8, 15],
			parallel_v3: [[0, 0.4, 10]]
		});
		render(ParallelValve, { props: { settings, onSave } });

		const dialog = await openModal('parallel_v1');
		const inputs = within(dialog).getAllByRole('spinbutton', { hidden: true });
		await userEvent.setup().clear(inputs[1]);
		await userEvent.setup().type(inputs[1], '15.5');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());
	});

	it('period в SpeedSettings отклоняет дробное значение', async () => {
		const settings = createMockSsvcSettings({ heads: [1.5, 20] });
		render(SpeedSettings, { props: { settings, onSave } });
		const section = sectionByField('heads');
		const editBtn = section?.querySelector('button.edit-button');
		await userEvent.setup().click(editBtn!);
		await waitFor(() => {
			expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
		});
		const dialog = screen.getByRole('dialog', { hidden: true });
		const inputs = within(dialog).getAllByRole('spinbutton', { hidden: true });
		await userEvent.setup().clear(inputs[1]);
		await userEvent.setup().type(inputs[1], '15.5');
		const save = within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true });
		await waitFor(() => expect(save).toBeDisabled());
	});
});
