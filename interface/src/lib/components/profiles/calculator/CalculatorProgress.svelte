<script lang="ts">
	/**
	 * Прогресс мастера: 4 шага, `aria-current="step"`, клик и клавиатура.
	 *
	 * Фокус после смены шага переносит `ProfileCalculator` на заголовок `<h2>`
	 * (§5.5), поэтому rail не удерживает фокус: стрелки/Home/End выбирают шаг,
	 * Enter/Space на кнопке работают нативно.
	 */

	import {
		CALCULATOR_SECTION_LABELS,
		CALCULATOR_STEPS,
		NAV_HINTS,
		type CalculatorStepId
	} from './calculatorLabels';

	interface Props {
		/** Текущий шаг. */
		step: CalculatorStepId;
		/** Выбор шага по клику или клавише. */
		onSelect: (step: CalculatorStepId) => void;
	}

	let { step, onSelect }: Props = $props();

	/** Переход на шаг, если он существует. */
	function select(target: number): void {
		if (!Number.isInteger(target) || target < 1 || target > CALCULATOR_STEPS.length) {
			return;
		}
		onSelect(target as CalculatorStepId);
	}

	/** Стрелки/Home/End: выбор шага; остальные клавиши — нативное поведение кнопки. */
	function handleKeydown(event: KeyboardEvent, current: CalculatorStepId): void {
		let target: number;
		switch (event.key) {
			case 'ArrowDown':
			case 'ArrowRight':
				target = current + 1;
				break;
			case 'ArrowUp':
			case 'ArrowLeft':
				target = current - 1;
				break;
			case 'Home':
				target = 1;
				break;
			case 'End':
				target = CALCULATOR_STEPS.length;
				break;
			default:
				return;
		}
		event.preventDefault();
		select(target);
	}
</script>

<nav class="min-w-0" aria-label={CALCULATOR_SECTION_LABELS.steps}>
	<ol class="m-0 flex list-none flex-col gap-1.5 p-0 max-md:flex-row max-md:flex-wrap">
		{#each CALCULATOR_STEPS as item (item.id)}
			<li class="min-w-0 max-md:min-w-[9rem] max-md:flex-1">
				<button
					type="button"
					class="hover:bg-base-200/70 flex w-full items-center gap-2 rounded-lg border px-2 py-2 text-left transition max-md:min-w-[8rem] {step ===
					item.id
						? 'bg-base-200/70 border-base-300'
						: 'border-transparent'}"
					aria-current={step === item.id ? 'step' : undefined}
					aria-label={NAV_HINTS.stepAnnounce(item.id, item.title)}
					data-testid={`step-${item.id}`}
					onclick={() => select(item.id)}
					onkeydown={(event) => handleKeydown(event, item.id)}
				>
					<span
						class="bg-base-300 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
						class:bg-primary={step === item.id}
						class:text-primary-content={step === item.id}
						aria-hidden="true"
					>
						{item.id}
					</span>
					<span class="flex min-w-0 flex-col">
						<span class="text-sm leading-tight font-semibold">{item.title}</span>
						<span class="text-base-content/60 text-xs leading-tight max-md:hidden">
							{item.subtitle}
						</span>
					</span>
				</button>
			</li>
		{/each}
	</ol>
</nav>
