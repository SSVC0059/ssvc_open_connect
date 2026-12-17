<script lang="ts">
	/**
	 * Вкладка «Общие» настроек Open Connect: режим «Только чтение».
	 *
	 * Режим запрещает отправку SET в SSVC из любого канала (веб-интерфейс,
	 * профили, MQTT, боты, ректификация). Настройки контроллера остаются
	 * доступными только для просмотра. По умолчанию выключен.
	 */
	import {
		fetchGeneralSettings,
		infoCacheVersion,
		resetInfoCache,
		saveGeneralSettings
	} from '$lib/api/ssvcApi';
	import { untrack } from 'svelte';
	import {
		getReadOnlyRevision,
		readOnly as readOnlyStore,
		readOnlyInitialized,
		setReadOnlyState
	} from '$lib/stores/readOnly';
	import { get } from 'svelte/store';
	import { notifications } from '$lib/components/toasts/notifications';
	import Toggle from '$lib/components/Toggle.svelte';
	import ReadOnlyInfoModal from './ReadOnlyInfoModal.svelte';
	import IconHelp from '~icons/tabler/help-circle';

	let readOnly = $state(false);
	let loaded = $state(false);
	let isLoading = $state(true);
	let isSaving = $state(false);
	let isHelpOpen = $state(false);
	let error = $state('');

	async function load() {
		if (!loaded) isLoading = true;
		error = '';
		try {
			const startedAt = getReadOnlyRevision();
			const settings = await fetchGeneralSettings();
			if (settings === null) {
				error = 'Не удалось загрузить общие настройки. Проверьте связь с контроллером.';
				return;
			}
			// Пока шёл GET, режим могли сохранить в этом же компоненте или в
			// другой вкладке: тогда ответ устарел, оставляем сохранённое значение.
			if (startedAt !== getReadOnlyRevision()) {
				readOnly = get(readOnlyStore);
				loaded = true;
				return;
			}
			readOnly = settings.readOnly === true;
			loaded = true;
			setReadOnlyState(readOnly);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Неизвестная ошибка';
		} finally {
			isLoading = false;
		}
	}

	async function toggleReadOnly() {
		// Toggle привязан через bind:checked, поэтому readOnly уже содержит
		// новое состояние; при ошибке возвращаем переключатель назад.
		if (!loaded || isSaving) return;
		const next = readOnly;
		isSaving = true;
		error = '';
		try {
			const saved = await saveGeneralSettings({ readOnly: next });
			if (!saved) {
				readOnly = !next;
				notifications.error('Не удалось сохранить режим только чтения', 5000);
				return;
			}
			setReadOnlyState(next);
			// /rest/oc/info отдаёт oc.read_only: сбрасываем кеш, чтобы уже
			// открытые компоненты (меню, телеметрия, настройки SSVC) обновили гейты.
			resetInfoCache();
			notifications.success(
				next
					? 'Режим «Только чтение» включён: отправка SET в SSVC запрещена'
					: 'Режим «Только чтение» выключен',
				5000
			);
		} catch (err) {
			readOnly = !next;
			notifications.error(
				err instanceof Error ? err.message : 'Ошибка сохранения общих настроек',
				5000
			);
		} finally {
			isSaving = false;
		}
	}

	// Стор обновляют опрос в layout и другие вкладки: локальное состояние
	// переключателя не должно застывать, пока экран открыт. Валидный ответ
	// общего опроса также снимает ошибку первого GET и открывает тумблер.
	$effect(() => {
		const fromStore = $readOnlyStore;
		const initialized = $readOnlyInitialized;
		if (!isSaving) {
			readOnly = fromStore;
		}
		if (initialized && !loaded) {
			loaded = true;
			isLoading = false;
			error = '';
		}
	});

	$effect(() => {
		// Перечитываем при переподключении/сбросе кеша /rest/oc/info.
		// untrack: load() читает loaded до await и иначе зациклил бы эффект.
		void $infoCacheVersion;
		void untrack(() => load());
	});
</script>

<div class="flex min-w-0 flex-col gap-5">
	<header class="border-base-content/10 border-b pb-3">
		<h3 class="text-lg font-semibold">Общие настройки</h3>
	</header>

	{#if isLoading}
		<div class="flex items-center gap-2 py-3">
			<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
			<p class="text-base-content/60 text-sm">Загрузка общих настроек…</p>
		</div>
	{:else}
		{#if error}
			<p class="text-error text-sm" role="alert">{error}</p>
		{/if}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex min-w-0 items-start gap-1">
				<div class="min-w-0">
					<p class="text-sm font-medium">Только чтение</p>
					<p class="text-base-content/60 text-xs">
						{readOnly
							? 'Включено: Open Connect не отправляет команды SET в SSVC'
							: 'Выключено: настройки SSVC можно изменять'}
					</p>
				</div>
				<button
					type="button"
					class="btn btn-ghost btn-xs btn-square shrink-0"
					title="Что делает режим «Только чтение»"
					aria-label="Что делает режим «Только чтение»"
					onclick={() => (isHelpOpen = true)}
				>
					<IconHelp class="size-4" />
				</button>
			</div>
			<Toggle bind:checked={readOnly} disabled={!loaded || isSaving} onchange={toggleReadOnly} />
		</div>
	{/if}

	{#if isHelpOpen}
		<ReadOnlyInfoModal onClose={() => (isHelpOpen = false)} />
	{/if}
</div>
