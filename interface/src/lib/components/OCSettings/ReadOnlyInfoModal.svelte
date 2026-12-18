<script lang="ts">
	/**
	 * Модальное окно с описанием режима «Только чтение».
	 *
	 * Вынесено из строки настройки: длинный текст мелким шрифтом под
	 * переключателем читался плохо, поэтому описание открывается по кнопке «?».
	 */
	import { onDestroy } from 'svelte';
	import { focusTrap } from '$lib/actions/focusTrap';
	import { fly } from 'svelte/transition';
	import Cancel from '~icons/tabler/x';

	let { onClose } = $props<{ onClose: () => void }>();

	// Элемент, с которого открыли диалог (кнопка «?»): после закрытия
	// возвращаем фокус на него, если он ещё в документе.
	const opener =
		typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
			? document.activeElement
			: null;

	onDestroy(() => {
		if (opener?.isConnected) {
			opener.focus();
		}
	});

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
	<button
		type="button"
		class="absolute inset-0 bg-black/40 backdrop-blur-sm"
		aria-label="Закрыть описание"
		onclick={onClose}
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="read-only-info-title"
		class="border-base-content/10 bg-base-100 relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-2xl border p-4 shadow-2xl"
		transition:fly={{ y: 50, duration: 200 }}
		use:focusTrap
	>
		<h2 id="read-only-info-title" class="text-lg font-semibold">Режим «Только чтение»</h2>

		<div class="text-base-content/80 flex flex-col gap-2 text-sm leading-relaxed">
			<p>
				Запрещает Open Connect отправлять команду <code class="text-xs">SET</code> в SSVC из
				любого канала: из веб-интерфейса, при применении профиля, из MQTT, Telegram/VK и во
				время ректификации.
			</p>
			<p>Пока режим включён:</p>
			<ul class="list-disc pl-5">
				<li>настройки SSVC на странице «Настройки SSVC» доступны только для просмотра;</li>
				<li>на телеметрии скрыта кнопка «Настройки этапа»;</li>
				<li>
					профиль можно редактировать, рассчитывать и сохранять, но его настройки SSVC не
					применяются к контроллеру; активный профиль после сохранения помечается как
					«не применён»;
				</li>
				<li>профиль нельзя применить ни из телеметрии, ни из списка профилей.</li>
			</ul>
			<p>
				Ограничение касается только записи настроек SSVC. Настройки Open Connect — Telegram,
				VK, оборудование, профили — по-прежнему можно изменять. Чтение, телеметрия, журналы и
				запуск ректификации с текущими настройками контроллера продолжают работать. Режим по
				умолчанию выключен; переключается здесь же.
			</p>
		</div>

		<div class="border-base-content/10 flex justify-end border-t pt-3">
			<button type="button" class="btn btn-primary btn-sm" onclick={onClose}>
				<Cancel class="size-4 shrink-0" aria-hidden="true" />
				<span>Понятно</span>
			</button>
		</div>
	</div>
</div>
