/**
 * Фокус на поле калькулятора по `data-field` (Task 13).
 *
 * Действие «Перейти» сначала меняет шаг, потом ставит фокус в поле. К моменту
 * фокуса компонент шага уже перерисован, поэтому объект поля ищется в DOM по
 * пути профиля (`data-field`), а не передаётся ссылкой.
 *
 * Если поля на шаге нет (редактор фракции свёрнут, поле скрыто режимом, шаг
 * другой) — это не ошибка: переход остаётся просто переходом.
 */

/** Селектор потенциально фокусируемого элемента внутри контейнера поля. */
const FOCUSABLE = 'input, select, textarea, button, [tabindex]';

/** Экранирование значения атрибута для CSS-селектора. */
function escapeAttribute(value: string): string {
	return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Контейнер поля шага по пути профиля или `null`, если поле не отрисовано. */
export function findCalculatorField(field: string): HTMLElement | null {
	if (typeof document === 'undefined') {
		return null;
	}
	return document.querySelector<HTMLElement>(`[data-field="${escapeAttribute(field)}"]`);
}

/**
 * Ставит фокус в поле шага.
 *
 * @returns `true`, если поле найдено и фокус переведён.
 */
export function focusCalculatorField(field: string): boolean {
	const container = findCalculatorField(field);
	if (!container) {
		return false;
	}
	const inner = container.matches(FOCUSABLE)
		? null
		: container.querySelector<HTMLElement>(FOCUSABLE);
	const element = inner ?? container;
	if (inner === null && !container.matches(FOCUSABLE)) {
		// Контейнер без фокусируемого потомка (например, свёрнутая строка):
		// делаем его программно фокусируемым, чтобы фокус не потерялся.
		container.setAttribute('tabindex', '-1');
	}
	element.focus();
	return true;
}
