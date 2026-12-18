<script lang="ts">
	/**
	 * Поле времени в формате `мм:сс` со степперами. Значение — секунды.
	 *
	 * Отдельные числовые поля минут и секунд нужны из-за мобильной клавиатуры:
	 * в текстовом `ММ:СС` с `inputmode="numeric"` двоеточие не набрать. Минуты
	 * могут быть больше 59 (`start_delay` до `300:00`), секунды переносятся в
	 * минуты при вводе. Кнопки меняют значение на минуту.
	 */
	import NumberFieldShell from '$lib/components/ui/NumberFieldShell.svelte';
	import { parseMinutesSeconds } from '$lib/utils/formatters';

	let {
		value = $bindable(),
		step = 1,
		min = 0,
		max = 18000,
		buttonStep = 60,
		minutesDigits = 3,
		minutesId
	} = $props<{
		/** Значение в секундах. */
		value: number;
		/** Шаг сетки значения, с. */
		step?: number;
		min?: number;
		max?: number;
		/** Шаг кнопок «−»/«+», с (по умолчанию минута). */
		buttonStep?: number;
		/** Сколько цифр можно ввести в поле минут (3 для 300:00, 4 для 1440:00). */
		minutesDigits?: number;
		/** id поля минут: на него ссылается внешняя `<label for>`. */
		minutesId?: string;
	}>();

	let draft = $state(split(value));
	// Пока пользователь в поле, внешние обновления `value` не перебивают ввод.
	let focused = $state(false);
	let minutesInput: HTMLInputElement | undefined = $state();
	let secondsInput: HTMLInputElement | undefined = $state();

	function split(totalSeconds: number): { m: number; s: number } {
		const safe = Math.max(0, Math.floor(totalSeconds));
		return {
			m: Math.floor(safe / 60),
			s: safe % 60
		};
	}

	function pad(part: number): string {
		return part.toString().padStart(2, '0');
	}

	/**
	 * Синхронизирует DOM-значения с черновиком.
	 *
	 * Инпуты обновляются вручную (`value={...}` без `bind:value`), поэтому
	 * после нормализации Svelte не перепишет DOM, если отформатированная строка
	 * совпала с прежним рендером. Без принудительной записи «60» секунд
	 * оставалось бы на экране как «21:60» при значении 1260 с.
	 */
	function syncDom(parts: { m: number; s: number }): void {
		if (minutesInput) minutesInput.value = pad(parts.m);
		if (secondsInput) secondsInput.value = pad(parts.s);
	}

	$effect(() => {
		const current = value;
		const currentFocused = focused;
		if (!currentFocused) {
			const next = split(current);
			draft = next;
			syncDom(next);
		}
	});

	/** Приводит секунды к `min`…`max` и к сетке `step`. */
	function normalize(totalSeconds: number): number {
		const clamped = Math.min(Math.max(totalSeconds, min), max);
		if (step <= 1) return clamped;

		const snapped = Math.round(clamped / step) * step;
		const inRange = snapped > max ? snapped - step : snapped;
		return Math.min(Math.max(inRange, min), max);
	}

	/** Фиксирует введённые сегменты: нормализует и перерисовывает поле. */
	function commit(): void {
		const total = parseMinutesSeconds(draft.m, draft.s);
		const next = normalize(total);
		const parts = split(next);
		value = next;
		draft = parts;
		syncDom(parts);
	}

	/** В сегменты попадают только цифры — остальное отсекается на вводе. */
	function handleSegmentInput(maxDigits: number, event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		input.value = input.value.replace(/\D/g, '').slice(0, maxDigits);
	}

	function handleSegmentChange(field: 'm' | 's', event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const raw = input.value.trim();
		draft[field] = raw === '' ? 0 : Number(raw);
		commit();
	}

	function selectAll(event: FocusEvent): void {
		(event.currentTarget as HTMLInputElement).select();
	}

	/** Фокус ушёл за пределы всего поля, а не между сегментами. */
	function handleFocusOut(event: FocusEvent): void {
		const next = event.relatedTarget as Node | null;
		if (!next || !(event.currentTarget as HTMLElement).contains(next)) {
			focused = false;
			const parts = split(value);
			draft = parts;
			syncDom(parts);
		}
	}

	function increment(): void {
		value = Math.min(value + buttonStep, max);
		const parts = split(value);
		draft = parts;
		syncDom(parts);
	}

	function decrement(): void {
		value = Math.max(value - buttonStep, min);
		const parts = split(value);
		draft = parts;
		syncDom(parts);
	}
</script>

<NumberFieldShell onIncrement={increment} onDecrement={decrement} repeatable>
	<div
		class="time-segments"
		role="group"
		aria-label="Значение времени"
		onfocusin={() => (focused = true)}
		onfocusout={handleFocusOut}
	>
		<input
			bind:this={minutesInput}
			id={minutesId}
			class="input-field time-segment time-segment--minutes"
			style={`width:${minutesDigits + 0.2}ch;min-width:${minutesDigits + 0.2}ch`}
			type="text"
			inputmode="numeric"
			autocomplete="off"
			maxlength={minutesDigits}
			aria-label="Минуты"
			value={pad(draft.m)}
			oninput={(event) => handleSegmentInput(minutesDigits, event)}
			onchange={(event) => handleSegmentChange('m', event)}
			onfocus={selectAll}
		/>
		<span class="time-separator" aria-hidden="true">:</span>
		<input
			bind:this={secondsInput}
			class="input-field time-segment"
			type="text"
			inputmode="numeric"
			autocomplete="off"
			maxlength="2"
			aria-label="Секунды"
			value={pad(draft.s)}
			oninput={(event) => handleSegmentInput(2, event)}
			onchange={(event) => handleSegmentChange('s', event)}
			onfocus={selectAll}
		/>
	</div>
</NumberFieldShell>

<style>
	.time-segments {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 1px;
		width: 100%;
		height: 100%;
		padding: 0 4px;
	}

	.time-segments .time-segment {
		flex: 0 0 auto;
		width: 2.2ch;
		min-width: 2.2ch;
		padding: 0;
		border: none;
		background: transparent;
		color: var(--text-color);
		text-align: center;
		font-family: monospace;
		font-variant-numeric: tabular-nums;
	}

	.time-segments .time-segment:focus {
		outline: none;
		background-color: var(--hover-bg);
		border-radius: 3px;
	}

	.time-separator {
		color: var(--gray-500);
		font-family: monospace;
		line-height: 1;
	}
</style>
