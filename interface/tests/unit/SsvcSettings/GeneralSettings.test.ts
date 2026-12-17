/**
 * Тесты компонента «Общие» (GeneralSettings).
 * Проверяют корректность данных, отправляемых через onSave -> updateSetting (REST API).
 * Ожидаемые запросы заданы в generalSettingsExpectedRequests.ts
 *
 * Поля разложены по разделам: сначала открываем нужный раздел, затем строку
 * настройки ищем по `data-setting` (имя поля `PUT /rest/settings`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import GeneralSettings from '$lib/components/SsvcSettings/GeneralSettings.svelte';
import { createMockSsvcSettings } from '../../lib/createMockSsvcSettings';
import { GENERAL_SETTINGS_EXPECTED_REQUESTS } from '../../lib/generalSettingsExpectedRequests';

/** Открыть раздел вкладки «Общие» по началу заголовка. */
async function openSection(name: RegExp) {
	const sectionButton = screen.getByRole('button', { name });
	await userEvent.setup().click(sectionButton);
}

/** Строка настройки по её полю; внутри — кнопка правки модалки. */
function settingRow(field: string): HTMLElement {
	const row = document.querySelector<HTMLElement>(`[data-setting="${field}"]`);
	expect(row).toBeTruthy();
	return row!;
}

/** Открыть модалку поля, нажать «Сохранить». */
async function saveModalByLabel(label: string) {
	const row = screen.getByText(label).closest('[data-setting]');
	const editBtn = row?.querySelector('button');
	expect(editBtn).toBeTruthy();
	await userEvent.setup().click(editBtn!);
	await waitFor(() => {
		expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
	});
	const dialog = screen.getByRole('dialog', { hidden: true });
	await userEvent
		.setup()
		.click(within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true }));
}

/** Открыть модалку по подписи, нажать «Отменить». */
async function cancelModalByLabel(label: string) {
	const row = screen.getByText(label).closest('[data-setting]');
	const editBtn = row?.querySelector('button');
	expect(editBtn).toBeTruthy();
	await userEvent.setup().click(editBtn!);
	await waitFor(() => {
		expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
	});
	const dialog = screen.getByRole('dialog', { hidden: true });
	await userEvent
		.setup()
		.click(within(dialog).getByRole('button', { name: /Отменить/i, hidden: true }));
}

describe('GeneralSettings (Общие)', () => {
	let mockOnSave: ReturnType<typeof vi.fn<(field: string, value: unknown) => void>>;

	beforeEach(() => {
		mockOnSave = vi.fn<(field: string, value: unknown) => void>();
	});

	it('при сохранении гистерезиса вызывает onSave с полем и значением из реестра', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.hyst;
		const settings = createMockSsvcSettings({ hyst: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Гистерезис и таймеры/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении декремента вызывает onSave согласно реестру', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.decrement;
		const settings = createMockSsvcSettings({ decrement: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Гистерезис и таймеры/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении времени отбора голов вызывает onSave согласно реестру (heads_timer)', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.heads_timer;
		const settings = createMockSsvcSettings({ heads_timer: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Гистерезис и таймеры/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении таймера фиксации тела вызывает onSave согласно реестру (hearts_timer)', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.hearts_timer;
		const settings = createMockSsvcSettings({ hearts_timer: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Гистерезис и таймеры/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении поправки давления в кубе вызывает onSave согласно реестру (tank_mmhg)', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.tank_mmhg;
		const settings = createMockSsvcSettings({ tank_mmhg: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Системные настройки/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении температуры завершения тела вызывает onSave согласно реестру (tails_temp)', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.tails_temp;
		const settings = createMockSsvcSettings({ tails_temp: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Температурные настройки/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при выборе значения в селекте «Формула» вызывает onSave с полем formula и значением из реестра', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.formula;
		const settings = createMockSsvcSettings({ formula: 0 });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Температурные настройки/);
		const select = screen.getByLabelText('Формула');
		expect(select).toBeTruthy();
		await userEvent.setup().selectOptions(select, String(spec.expectedRequestBody));
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении температуры начала формулы вызывает onSave согласно реестру', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.formula_start_temp;
		const settings = createMockSsvcSettings({
			formula_start_temp: spec.expectedRequestBody as number
		});
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Температурные настройки/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении времени сброса вызывает onSave согласно реестру (секция «Сброс и снижение»)', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.release_timer;
		const settings = createMockSsvcSettings({
			heads: [1.5, 10],
			release_timer: 60,
			release_speed: 5,
			heads_final: 2.5
		});
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Сброс и снижение/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении скорости сброса вызывает onSave согласно реестру', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.release_speed;
		const settings = createMockSsvcSettings({
			heads: [1.5, 10],
			release_timer: 60,
			release_speed: spec.expectedRequestBody as number,
			heads_final: 2.5
		});
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Сброс и снижение/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при сохранении скорости отбора к окончанию голов вызывает onSave согласно реестру (heads_final)', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.heads_final;
		const settings = createMockSsvcSettings({
			heads: [1.5, 10],
			release_timer: 60,
			release_speed: 5,
			heads_final: spec.expectedRequestBody as number
		});
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Сброс и снижение/);
		await saveModalByLabel(spec.label);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith(spec.field, spec.expectedRequestBody);
		});
	});

	it('при нажатии «Отменить» в модалке гистерезиса не вызывает onSave', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.hyst;
		const settings = createMockSsvcSettings({ hyst: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Гистерезис и таймеры/);
		await cancelModalByLabel(spec.label);
		expect(mockOnSave).not.toHaveBeenCalled();
	});

	it('при нажатии «Отменить» в модалке времени отбора голов не вызывает onSave', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.heads_timer;
		const settings = createMockSsvcSettings({ heads_timer: spec.expectedRequestBody as number });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Гистерезис и таймеры/);
		await cancelModalByLabel(spec.label);
		expect(mockOnSave).not.toHaveBeenCalled();
	});

	it('при значении гистерезиса выше max кнопка «Сохранить» недоступна', async () => {
		const spec = GENERAL_SETTINGS_EXPECTED_REQUESTS.hyst;
		const settings = createMockSsvcSettings({ hyst: 1 });
		render(GeneralSettings, { props: { settings, onSave: mockOnSave } });
		await openSection(/^Гистерезис и таймеры/);
		await userEvent.setup().click(settingRow('hyst').querySelector('button')!);
		await waitFor(() => {
			expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument();
		});
		const dialog = screen.getByRole('dialog', { hidden: true });
		const input = within(dialog).getByRole('spinbutton', { hidden: true });
		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '51'); // max 50
		const saveBtn = within(dialog).getByRole('button', { name: /Сохранить/i, hidden: true });
		expect(saveBtn).toBeDisabled();
		await userEvent.setup().clear(input);
		await userEvent.setup().type(input, '50');
		await waitFor(() => {
			expect(saveBtn).not.toBeDisabled();
		});
		await userEvent.setup().click(saveBtn);
		await waitFor(() => {
			expect(mockOnSave).toHaveBeenCalledWith('hyst', 50);
		});
	});

	it('на прошивке 2.3.* не показывает температуру завершения хвостов', async () => {
		// SET tails_temp такой контроллер не принимает: поле было бы «мёртвым».
		const settings = createMockSsvcSettings({ tails_temp: 95 });
		render(GeneralSettings, {
			props: { settings, onSave: mockOnSave, firmwareMode: 'late_heads' }
		});
		await openSection(/^Температурные настройки/);

		expect(document.querySelector('[data-setting="tails_temp"]')).toBeNull();
	});

	it('на прошивке 2.2.* показывает температуру завершения хвостов', async () => {
		const settings = createMockSsvcSettings({ tails_temp: 95 });
		render(GeneralSettings, {
			props: { settings, onSave: mockOnSave, firmwareMode: 'tails' }
		});
		await openSection(/^Температурные настройки/);

		expect(document.querySelector('[data-setting="tails_temp"]')).not.toBeNull();
	});

	it('на прошивке 2.2.* не показывает секцию «Сброс и снижение»', async () => {
		// release_* есть только у ветки 2.3.*; поля из профиля 2.3.* не должны
		// выглядеть редактируемыми на 2.2.*.
		const settings = createMockSsvcSettings({
			release_timer: 60,
			release_speed: 5,
			heads_final: 2.5
		});
		render(GeneralSettings, {
			props: {
				settings,
				onSave: mockOnSave,
				firmwareMode: 'tails',
				isSupportRelease: true
			}
		});

		expect(screen.queryByRole('button', { name: /^Сброс и снижение/ })).toBeNull();
	});

	it('на прошивке 2.3.* показывает секцию «Сброс и снижение»', async () => {
		const settings = createMockSsvcSettings({
			release_timer: 60,
			release_speed: 5,
			heads_final: 2.5
		});
		render(GeneralSettings, {
			props: {
				settings,
				onSave: mockOnSave,
				firmwareMode: 'late_heads',
				isSupportRelease: false
			}
		});

		expect(screen.getByRole('button', { name: /^Сброс и снижение/ })).toBeTruthy();
	});
});
