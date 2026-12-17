/**
 * Boundary-тесты полей «Общие»: границы берутся из API_LIMITS, а не из
 * литералов компонента. Проверяют именно те поля, где раньше были
 * расхождения с документацией SSVC.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import GeneralSettings from '$lib/components/SsvcSettings/GeneralSettings.svelte';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';

async function openSection(name: RegExp) {
	await userEvent.setup().click(screen.getByRole('button', { name }));
}

async function openModal(field: string) {
	const row = document.querySelector<HTMLElement>(`[data-setting="${field}"]`);
	expect(row).toBeTruthy();
	const editBtn = row!.querySelector('button');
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

describe('GeneralSettings: границы API', () => {
	let onSave: ReturnType<typeof vi.fn<(field: string, value: unknown) => void>>;

	beforeEach(() => {
		onSave = vi.fn<(field: string, value: unknown) => void>();
	});

	it('heads_timer: 24 часа (86400 с) доступны, 25 часов — нет', async () => {
		const settings = createMockSsvcSettings({ heads_timer: 36000 });
		render(GeneralSettings, { props: { settings, onSave } });
		await openSection(/^Гистерезис и таймеры/);
		const dialog = await openModal('heads_timer');
		const hours = within(dialog).getByLabelText('Часы');
		const minutes = within(dialog).getByLabelText('Минуты');

		await userEvent.setup().clear(hours);
		await userEvent.setup().type(hours, '24');
		await userEvent.setup().clear(minutes);
		await userEvent.setup().type(minutes, '0');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());
		await userEvent.setup().click(saveButton(dialog));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith('heads_timer', 86400));

		onSave.mockClear();
		await openSection(/^Гистерезис и таймеры/);
		const dialog2 = await openModal('heads_timer');
		const hours2 = within(dialog2).getByLabelText('Часы');
		await userEvent.setup().clear(hours2);
		await userEvent.setup().type(hours2, '25');
		await waitFor(() => expect(saveButton(dialog2)).toBeDisabled());
		expect(onSave).not.toHaveBeenCalled();
	});

	it('hearts_timer: 30 минут (1800 с) доступны, 31 минута — нет', async () => {
		const settings = createMockSsvcSettings({ hearts_timer: 600 });
		render(GeneralSettings, { props: { settings, onSave } });
		await openSection(/^Гистерезис и таймеры/);
		const dialog = await openModal('hearts_timer');
		const minutes = within(dialog).getByLabelText('Минуты');

		await userEvent.setup().clear(minutes);
		await userEvent.setup().type(minutes, '30');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());
		await userEvent.setup().click(saveButton(dialog));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith('hearts_timer', 1800));

		onSave.mockClear();
		await openSection(/^Гистерезис и таймеры/);
		const dialog2 = await openModal('hearts_timer');
		const minutes2 = within(dialog2).getByLabelText('Минуты');
		await userEvent.setup().clear(minutes2);
		await userEvent.setup().type(minutes2, '31');
		await waitFor(() => expect(saveButton(dialog2)).toBeDisabled());
		expect(onSave).not.toHaveBeenCalled();
	});

	it('release_speed: 0…99.9 и строго меньше периода голов', async () => {
		const settings = createMockSsvcSettings({
			heads: [1.5, 120],
			release_timer: 60,
			release_speed: 5,
			heads_final: 2.5
		});
		render(GeneralSettings, { props: { settings, onSave } });
		await openSection(/^Сброс и снижение/);
		const dialog = await openModal('release_speed');
		const input = within(dialog).getByRole('spinbutton', { hidden: true });

		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '99.9');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());

		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '100');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '-1');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

	});

	it('release_speed не может быть больше или равен периоду голов', async () => {
		const settings = createMockSsvcSettings({
			heads: [1.5, 50],
			release_timer: 60,
			release_speed: 5,
			heads_final: 2.5
		});
		render(GeneralSettings, { props: { settings, onSave } });
		await openSection(/^Сброс и снижение/);

		const speedDialog = await openModal('release_speed');
		const speedInput = within(speedDialog).getByRole('spinbutton', { hidden: true });
		await userEvent.setup().clear(speedInput);
		await userEvent.setup().type(speedInput, '50');
		await waitFor(() => expect(saveButton(speedDialog)).toBeDisabled());
		await userEvent.setup().clear(speedInput);
		await userEvent.setup().type(speedInput, '49.9');
		await waitFor(() => expect(saveButton(speedDialog)).not.toBeDisabled());
		await userEvent.setup().click(saveButton(speedDialog));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith('release_speed', 49.9));
	});

	it('heads_final не может быть больше или равен периоду голов', async () => {
		const settings = createMockSsvcSettings({
			heads: [1.5, 50],
			release_timer: 60,
			release_speed: 5,
			heads_final: 2.5
		});
		render(GeneralSettings, { props: { settings, onSave } });
		await openSection(/^Сброс и снижение/);

		const dialog = await openModal('heads_final');
		const input = within(dialog).getByRole('spinbutton', { hidden: true });
		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '50');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());
		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '49.9');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());
		await userEvent.setup().click(saveButton(dialog));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith('heads_final', 49.9));
	});

	it('tank_mmhg: только целое 0…50', async () => {
		const settings = createMockSsvcSettings({ tank_mmhg: 10 });
		render(GeneralSettings, { props: { settings, onSave } });
		await openSection(/^Системные настройки/);
		const dialog = await openModal('tank_mmhg');
		const input = within(dialog).getByRole('spinbutton', { hidden: true });

		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '10.5');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());

		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '50');
		await waitFor(() => expect(saveButton(dialog)).not.toBeDisabled());

		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '51');
		await waitFor(() => expect(saveButton(dialog)).toBeDisabled());
	});
});
