<script lang="ts">
	import { modals } from 'svelte-modals';
	import Cancel from '~icons/tabler/x';
	import { fetchTelemetry, updateSetting } from '$lib/api/ssvcApi';
	import type { SsvcOpenConnectMessage } from '$lib/types/ssvc';
	import NumberInput from '$lib/components/NumberInput.svelte';
	import TimeInput from '$lib/components/TimeInput.svelte';
	import { readOnly } from '$lib/stores/readOnly';
	import { notifications } from '$lib/components/toasts/notifications';

	interface Props {
		isOpen: boolean;
	}

	let { isOpen }: Props = $props();

	let data = $state<SsvcOpenConnectMessage | null>();
	let telemetry = $derived(data?.telemetry);

	// Local state for bound values
	let tp1_target = $state(0);
	let tp2_target = $state(0);
	let hysteresis = $state(0);
	let open = $state(0);
	let period = $state(0);
	let decrement = $state(0);
	let countdown_seconds = $state(0);

	$effect(() => {
		loadTelemetry();
	});

	$effect(() => {
		if (telemetry) {
			tp1_target = telemetry.tp1_target ?? 0;
			tp2_target = telemetry.tp2_target ?? 0;
			hysteresis = telemetry.hysteresis ?? 0; // Corrected path
			open = telemetry.open ?? 0;
			period = telemetry.period ?? 0;
			decrement = telemetry.decrement ?? 0;
			if (telemetry.countdown) {
				countdown_seconds = timeToSeconds(parseTimeString(telemetry.countdown));
			}
		}
	});

	// Функция для преобразования объекта времени в общее количество секунд
	function timeToSeconds(time: { h: number; m: number; s: number }): number {
		return time.h * 3600 + time.m * 60 + time.s;
	}

	// Функция для преобразования времени из формата "4:41:21" в объект {h, m, s}
	function parseTimeString(timeString: string): { h: number; m: number; s: number } {
		if (!timeString) return { h: 0, m: 0, s: 0 };

		const parts = timeString.split(':').map((part) => parseInt(part, 10));

		if (parts.length === 3) {
			return { h: parts[0], m: parts[1], s: parts[2] };
		} else if (parts.length === 2) {
			return { h: 0, m: parts[0], s: parts[1] };
		}

		return { h: 0, m: 0, s: 0 };
	}

	async function loadTelemetry(): Promise<void> {
		data = await fetchTelemetry();
	}

	const close = () => {
		modals.close();
	};

	async function save() {
		if (!telemetry) return;
		if ($readOnly) {
			notifications.warning('Режим «Только чтение»: оперативные настройки запрещены', 5000);
			close();
			return;
		}

		const tasks = [];

		if (telemetry.tp1_target !== undefined && tp1_target !== telemetry.tp1_target) {
			tasks.push(updateSetting('s_temp', tp1_target));
		}
		if (telemetry.tp2_target !== undefined && tp2_target !== telemetry.tp2_target) {
			tasks.push(updateSetting('s_temp', tp2_target));
		}
		if (telemetry.hysteresis !== undefined && hysteresis !== telemetry.hysteresis) {
			tasks.push(updateSetting('s_hyst', hysteresis));
		}
		if (
			telemetry.open !== undefined &&
			telemetry.period !== undefined &&
			(open !== telemetry.open || period !== telemetry.period)
		) {
			tasks.push(updateSetting('s_speed', [open, period]));
		}
		if (telemetry.decrement !== undefined && decrement !== telemetry.decrement) {
			tasks.push(updateSetting('s_decrement', decrement));
		}
		const original_countdown_seconds = telemetry.countdown
			? timeToSeconds(parseTimeString(telemetry.countdown))
			: undefined;
		if (
			original_countdown_seconds !== undefined &&
			countdown_seconds !== original_countdown_seconds
		) {
			tasks.push(updateSetting('s_timer', countdown_seconds));
		}

		if (tasks.length > 0) {
			const results = await Promise.all(tasks);
			if (results.some((ok) => !ok)) {
				notifications.error('Не удалось сохранить оперативные параметры', 5000);
				return;
			}
		}
		close();
	}
</script>

{#if isOpen}
	<!-- Модалка на DaisyUI (layout-guide §4.5): свой SCSS `.wizard` убран. -->
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			class="absolute inset-0 bg-black/40 backdrop-blur-sm"
			aria-label="Закрыть"
			onclick={close}
		></button>

		<div
			class="border-base-content/10 bg-base-100 relative z-10 flex max-h-[calc(100dvh-2rem)] w-full
			       max-w-lg flex-col gap-3 rounded-2xl border p-4 shadow-2xl"
		>
			<h2 class="text-lg font-semibold">Корректировка оперативных параметров</h2>

			<div class="flex min-h-0 flex-col gap-1 overflow-y-auto">
				{#if telemetry}
					{#if telemetry.tp1_target !== undefined}
						<label class="flex items-center justify-between gap-3 py-1">
							<span class="text-sm">Температура отбора</span>
							<NumberInput bind:value={tp1_target} min={1} max={100} step={0.1} unit="°С" />
						</label>
					{/if}

					{#if telemetry.tp2_target !== undefined}
						<label class="flex items-center justify-between gap-3 py-1">
							<span class="text-sm">Целевая температура ТД2</span>
							<NumberInput bind:value={tp2_target} min={1} max={100} step={0.1} unit="°С" />
						</label>
					{/if}

					{#if telemetry.hysteresis !== 0}
						<label class="flex items-center justify-between gap-3 py-1">
							<span class="text-sm">Гистерезис</span>
							<NumberInput bind:value={hysteresis} min={1} max={100} step={0.1} unit="°С" />
						</label>
					{/if}

					{#if telemetry.open !== undefined && telemetry.period !== undefined}
						<div class="border-base-content/10 flex flex-col gap-1 border-t pt-2">
							<span class="text-base-content/60 text-xs font-semibold tracking-wide uppercase">
								Скорость отбора
							</span>
							<div class="flex flex-wrap items-center justify-between gap-3 py-1">
								<span class="text-sm">Время включения</span>
								<NumberInput step={0.1} min={0} max={99.9} bind:value={open} unit="сек" />
							</div>
							<div class="flex flex-wrap items-center justify-between gap-3 py-1">
								<span class="text-sm">Период</span>
								<NumberInput step={1} min={0} bind:value={period} unit="сек" />
							</div>
						</div>
					{/if}

					{#if telemetry.decrement !== undefined}
						<label class="flex items-center justify-between gap-3 py-1">
							<span class="text-sm">Декремент</span>
							<NumberInput bind:value={decrement} min={1} max={100} step={0.1} unit="%" />
						</label>
					{/if}

					{#if telemetry.countdown !== undefined}
						<label class="flex items-center justify-between gap-3 py-1">
							<span class="text-sm">Таймер</span>
							<TimeInput bind:value={countdown_seconds} step={300} min={0} max={86399} />
						</label>
					{/if}
				{/if}
			</div>

			<div class="border-base-content/10 flex justify-end gap-2 border-t pt-3">
				<button type="button" onclick={close} class="btn btn-ghost btn-sm">
					<Cancel class="size-4 shrink-0" aria-hidden="true" />
					Отмена
				</button>
				<button type="button" onclick={save} class="btn btn-primary btn-sm">Сохранить</button>
			</div>
		</div>
	</div>
{/if}
