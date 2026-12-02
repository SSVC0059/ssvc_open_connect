<script lang="ts">
	/**
	 * Модальное окно с полным описанием проблем модели.
	 *
	 * Сводка мастера — узкая колонка (≈240 px): сообщения и пути полей в ней
	 * обрезались, прочитать причину было нельзя. Поэтому список проблем
	 * открывается отдельным окном, где текст переносится целиком, а «Перейти»
	 * закрывает окно и уводит к нужному полю.
	 *
	 * Контрол — нативный `<dialog>` через `showModal()`: top layer, фокус-трап и
	 * Esc даёт браузер, вручную ничего не блокируем. jsdom `showModal()` не
	 * реализует, поэтому для тестов есть fallback на атрибут `open`.
	 */

	import type { CalcIssue } from '@ssvc/rectification';

	import IssueList from './IssueList.svelte';
	import { ACTION_LABELS } from './calculatorLabels';

	interface Props {
		title: string;
		issues: readonly CalcIssue[];
		/** Закрытие: Esc, клик по фону, крестик или удаление компонента. */
		onClose: () => void;
		/** Переход к полю проблемы; без него «Перейти» не показывается. */
		onNavigate?: (issue: CalcIssue) => void;
	}

	let { title, issues, onClose, onNavigate }: Props = $props();

	let dialogElement = $state<HTMLDialogElement>();

	$effect(() => {
		const element = dialogElement;
		if (!element || element.open) {
			return;
		}
		if (typeof element.showModal === 'function') {
			element.showModal();
		} else {
			element.setAttribute('open', '');
		}
	});

	/** «Перейти»: сначала закрываем окно, затем уводим на поле. */
	function handleNavigate(issue: CalcIssue): void {
		if (dialogElement?.open && typeof dialogElement.close === 'function') {
			dialogElement.close();
		}
		onNavigate?.(issue);
	}
</script>

<dialog
	class="modal"
	bind:this={dialogElement}
	aria-labelledby="calculator-issues-title"
	onclose={onClose}
>
	<div class="modal-box flex max-h-[min(85dvh,44rem)] w-full max-w-2xl flex-col gap-3">
		<header class="flex items-start justify-between gap-3">
			<h2 id="calculator-issues-title" class="text-base leading-snug font-semibold">{title}</h2>
			<form method="dialog">
				<button
					class="-mt-1 -mr-1 btn btn-ghost btn-sm btn-square"
					aria-label={ACTION_LABELS.close}
					title={ACTION_LABELS.close}
				>
					×
				</button>
			</form>
		</header>

		<div class="min-h-0 flex-1 overflow-y-auto pr-1">
			<IssueList {issues} onNavigate={onNavigate ? handleNavigate : undefined} />
		</div>
	</div>

	<form method="dialog" class="modal-backdrop">
		<button aria-label={ACTION_LABELS.close}>close</button>
	</form>
</dialog>
