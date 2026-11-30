<script lang="ts">
	import { user } from '$lib/stores/user';

	import { getTelegramSettings, saveTelegramSettings } from '$lib/api/ssvcApi';
	import Eye from '~icons/tabler/eye';
	import Eye_off from '~icons/tabler/eye-off';
	import { page } from '$app/state';
	import { modals } from 'svelte-modals';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import Cancel from '~icons/tabler/x';
	import Power from '~icons/tabler/reload';
	import { notifications } from '$lib/components/toasts/notifications';
	import Toggle from '$lib/components/Toggle.svelte';

	let token = $state('');
	let chat_id = $state('');
	let isLoading = $state(true);
	let isSaving = $state(false);
	let error = $state('');
	let showToken = $state(false);
	let { disabled = false, onToggle } = $props();

	const loadSettings = async () => {
		try {
			isLoading = true;
			const settings = await getTelegramSettings();
			if (settings == null) {
				return;
			}
			token = settings.token;
			chat_id = settings.chat_id;
			error = '';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Неизвестная ошибка';
		} finally {
			isLoading = false;
		}
	};

	const saveSettings = async () => {
		try {
			isSaving = true;
			await saveTelegramSettings({ token, chat_id });
			notifications.success('Настройки Telegram сохранены', 3000);
		} catch (err) {
			notifications.error(err instanceof Error ? err.message : 'Ошибка сохранения', 5000);
		} finally {
			isSaving = false;
		}
	};

	const toggleTokenVisibility = () => {
		showToken = !showToken;
	};

	$effect(() => {
		loadSettings();
	});

	async function postRestart() {
		try {
			isSaving = true;
			const ok = await onToggle();
			if (ok === false) {
				notifications.error('Не удалось изменить состояние подсистемы Telegram', 5000);
				return;
			}
			const res = await fetch('/rest/restart', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic'
				}
			});
			if (!res.ok) {
				throw new Error('Ошибка перезагрузки микроконтроллера (' + res.status + ')');
			}
			notifications.success(
				'Изменение подсистемы Telegram применено, микроконтроллер перезагружается',
				3000
			);
		} catch (err) {
			notifications.error(err instanceof Error ? err.message : 'Ошибка включения подсистемы', 5000);
		} finally {
			isSaving = false;
		}
	}

	function confirmToggle(event: Event) {
		// Не даём тумблеру «зафиксировать» новое состояние до подтверждения.
		// Возвращаем визуальное состояние назад, пока пользователь не нажмёт «Перезапуск».
		const input = event.currentTarget as HTMLInputElement;
		input.checked = !input.checked;

		let status = disabled ? 'включить' : 'отключить';
		modals.open(ConfirmDialog, {
			title: 'Включение подсистемы',
			message: 'Вы действительно хотите ' + status + ' подсистему и перезагрузить микроконтроллер?',
			labels: {
				cancel: { label: 'Отмена', icon: Cancel },
				confirm: { label: 'Перезапуск', icon: Power }
			},
			onConfirm: () => {
				modals.close();
				postRestart();
			}
		});
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="min-w-0">
			<p class="text-sm font-medium">Состояние подсистемы</p>
			<p class="text-base-content/60 text-xs">{disabled ? 'Отключена' : 'Активна'}</p>
		</div>
		<Toggle checked={!disabled} onchange={confirmToggle} />
	</div>

	{#if isLoading}
		<p class="text-base-content/60 py-3 text-sm">Загрузка настроек…</p>
	{:else if error}
		<p class="text-error text-sm">Ошибка: {error}</p>
	{:else}
		<div class="border-base-content/10 grid gap-4 border-t pt-4 sm:grid-cols-2">
			<div class="grid min-w-0 gap-1.5">
				<span class="text-sm font-medium">Telegram Bot Token</span>
				<span class="flex min-w-0 items-center gap-1">
					<input
						type={showToken ? 'text' : 'password'}
						bind:value={token}
						{disabled}
						class="input input-bordered input-sm w-full"
						placeholder="Введите токен бота"
						aria-label="Telegram Bot Token"
					/>
					<button
						type="button"
						onclick={toggleTokenVisibility}
						{disabled}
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
					{disabled}
					class="input input-bordered input-sm w-full"
					placeholder="Введите ID чата"
					aria-label="Chat ID"
				/>
				<span class="text-base-content/60 text-xs">
					Числовой ID чата или канала (например: <code>-1002737904165</code>)
				</span>
			</div>
		</div>

		<div class="flex justify-end">
			<button onclick={saveSettings} disabled={disabled || isSaving} class="btn btn-primary btn-sm">
				{#if isSaving}
					<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
				{/if}
				Сохранить
			</button>
		</div>
	{/if}
</div>
