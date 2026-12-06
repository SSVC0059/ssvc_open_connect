<script lang="ts">
	import {
		getTelegramSettings,
		requestRestart,
		saveTelegramSettings
	} from '$lib/api/ssvcApi';
	import Eye from '~icons/tabler/eye';
	import Eye_off from '~icons/tabler/eye-off';
	import { modals } from 'svelte-modals';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import Cancel from '~icons/tabler/x';
	import Power from '~icons/tabler/reload';
	import { notifications } from '$lib/components/toasts/notifications';
	import Toggle from '$lib/components/Toggle.svelte';

	let {
		subsystemEnabled = false,
		onToggle
	}: {
		subsystemEnabled?: boolean;
		onToggle: () => Promise<boolean | void>;
	} = $props();

	let token = $state('');
	let chat_id = $state('');
	let savedToken = $state('');
	let savedChatId = $state('');
	let isLoading = $state(true);
	let isSaving = $state(false);
	let error = $state('');
	let showToken = $state(false);

	const tokenLooksValid = $derived(token.trim().length > 0);
	const hasUnsavedChanges = $derived(token !== savedToken || chat_id !== savedChatId);

	const loadSettings = async () => {
		error = '';
		try {
			isLoading = true;
			const settings = await getTelegramSettings();
			if (settings == null) {
				error = 'Не удалось загрузить настройки. Проверьте связь с контроллером.';
				return;
			}
			token = settings.token ?? '';
			chat_id = settings.chat_id ?? '';
			savedToken = token;
			savedChatId = chat_id;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Неизвестная ошибка';
		} finally {
			isLoading = false;
		}
	};

	const saveSettings = async (showNotification = true): Promise<boolean> => {
		if (!tokenLooksValid) {
			notifications.error('Сначала укажите Bot Token', 5000);
			return false;
		}
		try {
			isSaving = true;
			const nextToken = token.trim();
			const nextChatId = chat_id.trim();
			const ok = await saveTelegramSettings({ token: nextToken, chat_id: nextChatId });
			if (!ok) {
				notifications.error('Не удалось сохранить настройки Telegram', 5000);
				return false;
			}
			token = nextToken;
			chat_id = nextChatId;
			savedToken = token;
			savedChatId = chat_id;
			error = '';
			if (showNotification) {
				notifications.success('Настройки Telegram сохранены', 3000);
			}
			return true;
		} catch (err) {
			notifications.error(err instanceof Error ? err.message : 'Ошибка сохранения', 5000);
			return false;
		} finally {
			isSaving = false;
		}
	};

	const toggleTokenVisibility = () => {
		showToken = !showToken;
	};

	$effect(() => {
		void loadSettings();
	});

	async function postRestart() {
		try {
			isSaving = true;
			const ok = await onToggle();
			if (ok === false) {
				notifications.error('Не удалось изменить состояние подсистемы Telegram', 5000);
				return;
			}
			const restart = await requestRestart();
			if (!restart.ok) {
				throw new Error(restart.error ?? 'Ошибка перезагрузки микроконтроллера');
			}
			notifications.success(
				'Изменение подсистемы Telegram применено, микроконтроллер перезагружается',
				3000
			);
		} catch (err) {
			notifications.error(
				err instanceof Error ? err.message : 'Ошибка изменения подсистемы',
				5000
			);
		} finally {
			isSaving = false;
		}
	}

	async function confirmToggle(event: Event) {
		// Не даём тумблеру «зафиксировать» новое состояние до подтверждения.
		// Возвращаем визуальное состояние назад, пока пользователь не нажмёт «Перезапуск».
		const input = event.currentTarget as HTMLInputElement;
		input.checked = !input.checked;

		if (!subsystemEnabled) {
			if (!tokenLooksValid) {
				notifications.error('Сначала укажите Bot Token и сохраните настройки', 5000);
				return;
			}
			// Пользователь мог изменить токен и сразу включить подсистему.
			// Сохраняем до перезагрузки, иначе после неё загрузится старый токен.
			if (hasUnsavedChanges) {
				const saved = await saveSettings(false);
				if (!saved) {
					return;
				}
			}
		}

		const action = subsystemEnabled ? 'отключить' : 'включить';
		modals.open(ConfirmDialog, {
			title: subsystemEnabled ? 'Отключение Telegram' : 'Включение Telegram',
			message: `Вы действительно хотите ${action} подсистему Telegram и перезагрузить микроконтроллер?`,
			labels: {
				cancel: { label: 'Отмена', icon: Cancel },
				confirm: { label: 'Перезапуск', icon: Power }
			},
			onConfirm: () => {
				modals.close();
				void postRestart();
			}
		});
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="min-w-0">
			<p class="text-sm font-medium">Подсистема Telegram</p>
			<p class="text-base-content/60 text-xs">
				{subsystemEnabled ? 'Активна' : 'Отключена'}
			</p>
		</div>
		<Toggle checked={subsystemEnabled} disabled={isSaving} onchange={confirmToggle} />
	</div>

	{#if !subsystemEnabled}
		<div class="alert alert-info text-sm" role="note">
			<span>
				{#if !tokenLooksValid}
					Сначала укажите <strong>Bot Token</strong> и Chat ID, затем нажмите «Сохранить».
				{:else if hasUnsavedChanges}
					Сохраните изменения токена, затем включите подсистему.
				{:else}
					Токен сохранён. Теперь включите подсистему — контроллер перезагрузится.
				{/if}
			</span>
		</div>
	{/if}

	{#if isLoading}
		<p class="text-base-content/60 py-3 text-sm">Загрузка настроек…</p>
	{:else}
		{#if error}
			<p class="text-error text-sm" role="alert">Ошибка: {error}</p>
		{/if}

		<div class="border-base-content/10 grid gap-4 border-t pt-4 sm:grid-cols-2">
			<div class="grid min-w-0 gap-1.5">
				<span class="text-sm font-medium">Telegram Bot Token</span>
				<span class="flex min-w-0 items-center gap-1">
					<input
						type={showToken ? 'text' : 'password'}
						bind:value={token}
						disabled={isSaving}
						class="input input-bordered input-sm w-full"
						placeholder="Введите токен бота"
						aria-label="Telegram Bot Token"
						autocomplete="off"
						spellcheck="false"
					/>
					<button
						type="button"
						onclick={toggleTokenVisibility}
						disabled={isSaving}
						class="btn btn-ghost btn-sm btn-square"
						title={showToken ? 'Скрыть токен' : 'Показать токен'}
						aria-label={showToken ? 'Скрыть токен' : 'Показать токен'}
					>
						{#if showToken}
							<Eye class="size-4" />
						{:else}
							<Eye_off class="size-4" />
						{/if}
					</button>
				</span>
				<span class="text-base-content/60 text-xs">
					Пример: <code>7532468911:MAHOs4hPCb0lfK6QlOFynhoKIEIJrAfiCd34</code>
				</span>
			</div>

			<div class="grid min-w-0 gap-1.5">
				<span class="text-sm font-medium">Chat ID</span>
				<input
					type="text"
					bind:value={chat_id}
					disabled={isSaving}
					class="input input-bordered input-sm w-full"
					placeholder="Введите ID чата"
					aria-label="Chat ID"
					autocomplete="off"
					spellcheck="false"
				/>
				<span class="text-base-content/60 text-xs">
					Числовой ID чата или канала (например: <code>-1002737904165</code>)
				</span>
			</div>
		</div>

		<div class="flex flex-wrap items-center justify-between gap-2">
			<p class="text-base-content/60 text-xs">
				{#if hasUnsavedChanges}
					Есть несохранённые изменения
				{:else if tokenLooksValid}
					Настройки сохранены
				{:else}
					Токен не задан
				{/if}
			</p>
			<button
				type="button"
				onclick={() => saveSettings()}
				disabled={isSaving || !tokenLooksValid}
				class="btn btn-primary btn-sm"
			>
				{#if isSaving}
					<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
				{/if}
				Сохранить
			</button>
		</div>
	{/if}
</div>
