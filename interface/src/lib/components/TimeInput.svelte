<script lang="ts">
	/**
	 * Поле времени со степперами. Значение — секунды.
	 *
	 * Часы и минуты (и секунды, если шаг не кратен минуте) — отдельные
	 * числовые поля. Раньше это был один текстовый `ЧЧ:ММ:СС`, а мобильная
	 * клавиатура с `inputmode="numeric"` не даёт набрать двоеточие: формат
	 * был невводим, и любое «25» молча отбрасывалось, оставляя прежнее
	 * значение. Отдельные поля требуют только цифр: 25 в минутах — это
	 * «00:25:00».
	 *
	 * Ввод приводится к сетке шага (`step`, по умолчанию 1 с) и к
	 * `min`…`max`: 23 минуты при шаге 300 с станут 00:25:00, а не
	 * «недопустимое значение» без объяснения. Удержание «−»/«+» ускоряется,
	 * чтобы дойти до нуля не десятками нажатий.
	 */
	import NumberFieldShell from '$lib/components/ui/NumberFieldShell.svelte';

	let {
		value = $bindable(),
		step = 1,
		min = 0,
		max = 86400
	} = $props<{
		/** Значение в секундах. */
		value: number;
		step?: number;
		min?: number;
		max?: number;
	}>();

	/**
	 * Секунды показываются, если шаг их не исключает или в значении они есть:
	 * иначе обратный отсчёт 23:59:59 выглядел бы как 23:59.
	 */
	const showSeconds = $derived(step < 60 || step % 60 !== 0 || value % 60 !== 0);

	let draft = $state(split(value));
	// Пока пользователь в поле, внешние обновления `value` не перебивают ввод.
	let focused = $state(false);

	function split(totalSeconds: number): { h: number; m: number; s: number } {
		const safe = Math.max(0, Math.floor(totalSeconds));
		return {
			h: Math.floor(safe / 3600),
			m: Math.floor((safe % 3600) / 60),
			s: safe % 60
		};
	}

	$effect(() => {
		const current = value;
		if (!focused) {
			draft = split(current);
		}
	});

	function pad(part: number): string {
		return part.toString().padStart(2, '0');
	}

	/**
	 * Приводит секунды к `min`…`max` и к сетке `step`.
	 *
	 * Если округление вверх выходит за `max` (например, 86399 с шагом 300),
	 * берётся ближайшее кратное снизу: значение за пределом хуже, чем
	 * «круглое» внутри.
	 */
	function normalize(totalSeconds: number): number {
		const clamped = Math.min(Math.max(totalSeconds, min), max);
		if (step <= 1) return clamped;

		const snapped = Math.round(clamped / step) * step;
		const inRange = snapped > max ? snapped - step : snapped;
		return Math.min(Math.max(inRange, min), max);
	}

	/** Фиксирует введённые сегменты: нормализует и перерисовывает поле. */
	function commit(): void {
		const total = draft.h * 3600 + draft.m * 60 + (showSeconds ? draft.s : 0);
		const next = normalize(total);
		value = next;
		draft = split(next);
	}

	/** В сегменты попадают только цифры — остальное отсекается на вводе. */
	function handleSegmentInput(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		input.value = input.value.replace(/\D/g, '').slice(0, 2);
	}

	function handleSegmentChange(field: 'h' | 'm' | 's', event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const raw = input.value.trim();
		// Минуты больше 59 — не ошибка: 75 минут = 01:15.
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
			// Пока фокус был в поле, `value` мог измениться снаружи (например,
			// шаг клавиатурой по кнопке) — показываем актуальное значение.
			draft = split(value);
		}
	}

	/*
	 * Один шаг за вызов: серию повторов при удержании даёт `NumberFieldShell`,
	 * иначе ускорение удваивалось бы на каждом уровне.
	 */
	function increment(): void {
		value = Math.min(value + step, max);
		draft = split(value);
	}

	function decrement(): void {
		value = Math.max(value - step, min);
		draft = split(value);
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
			class="input-field time-segment"
			type="text"
			inputmode="numeric"
			autocomplete="off"
			maxlength="2"
			aria-label="Часы"
			value={pad(draft.h)}
			oninput={handleSegmentInput}
			onchange={(event) => handleSegmentChange('h', event)}
			onfocus={selectAll}
		/>
		<span class="time-separator" aria-hidden="true">:</span>
		<input
			class="input-field time-segment"
			type="text"
			inputmode="numeric"
			autocomplete="off"
			maxlength="2"
			aria-label="Минуты"
			value={pad(draft.m)}
			oninput={handleSegmentInput}
			onchange={(event) => handleSegmentChange('m', event)}
			onfocus={selectAll}
		/>
		{#if showSeconds}
			<span class="time-separator" aria-hidden="true">:</span>
			<input
				class="input-field time-segment"
				type="text"
				inputmode="numeric"
				autocomplete="off"
				maxlength="2"
				aria-label="Секунды"
				value={pad(draft.s)}
				oninput={handleSegmentInput}
				onchange={(event) => handleSegmentChange('s', event)}
				onfocus={selectAll}
			/>
		{/if}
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

	/* Моноширинный шрифт держит разряды времени на месте. */
	.time-segments .time-segment {
		/*
		 * `flex: 0 0 auto` гасит общий `.input-field { flex-grow: 1 }` из
		 * `NumberFieldShell`: иначе сегменты разъезжаются по всей ширине и
		 * двоеточие выглядит оторванным. Селектор из двух классов нужен,
		 * чтобы перебить стиль оболочки той же специфичности.
		 */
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
