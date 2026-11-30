<script lang="ts">
	import { user } from '$lib/stores/user';
	import { getVkSettings, saveVkSettings, fetchVkConversationPeers } from '$lib/api/ssvcApi';
	import Eye from '~icons/tabler/eye';
	import Eye_off from '~icons/tabler/eye-off';
	import { page } from '$app/stores';
	import { modals } from 'svelte-modals';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import Cancel from '~icons/tabler/x';
	import Power from '~icons/tabler/reload';
	import { notifications } from '$lib/components/toasts/notifications';
	import Toggle from '$lib/components/Toggle.svelte';
	import type { VkConfig, VkConversationPeer } from '$lib/types/ssvc';

	let access_token = $state('');
	let api_version = $state('5.199');
	let group_id = $state('');
	let peer_id = $state('');
	let live_enabled = $state(true);
	let alerts_enabled = $state(false);
	let summary_enabled = $state(false);
	let wall_post_enabled = $state(false);

	let isLoading = $state(true);
	let isSaving = $state(false);
	let error = $state('');
	let showToken = $state(false);
	let peersLoading = $state(false);
	let peerChoices = $state<VkConversationPeer[]>([]);
	let peerPickerOpen = $state(false);
	let peersError = $state('');
	let {
		disabled = false,
		onToggle
	}: {
		disabled?: boolean;
		/** Колбэк может не возвращать результат — ошибкой считается только явный false. */
		onToggle: () => Promise<boolean | void>;
	} = $props();

	function resolvePeerFromConfig(s: VkConfig): string {
		if (s.peer_id?.trim()) {
			return s.peer_id.trim();
		}
		return s.live_peer_id?.trim() || s.alerts_peer_id?.trim() || s.summary_peer_id?.trim() || '';
	}

	const loadSettings = async () => {
		try {
			isLoading = true;
			const s = await getVkSettings();
			if (s == null) {
				return;
			}
			access_token = s.access_token ?? '';
			api_version = s.api_version || '5.199';
			group_id = s.group_id ?? '';
			peer_id = resolvePeerFromConfig(s);
			live_enabled = s.live_enabled ?? true;
			alerts_enabled = s.alerts_enabled ?? false;
			summary_enabled = s.summary_enabled ?? false;
			wall_post_enabled = s.wall_post_enabled ?? false;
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
			const body: VkConfig = {
				access_token,
				api_version,
				group_id,
				peer_id,
				live_enabled,
				alerts_enabled,
				summary_enabled,
				wall_post_enabled
			};
			const ok = await saveVkSettings(body);
			if (ok) {
				notifications.success('Настройки VK сохранены', 3000);
			} else {
				notifications.error('Не удалось сохранить настройки VK', 5000);
			}
		} catch (err) {
			notifications.error(err instanceof Error ? err.message : 'Ошибка сохранения', 5000);
		} finally {
			isSaving = false;
		}
	};

	const toggleTokenVisibility = () => {
		showToken = !showToken;
	};

	const openPeerPicker = async () => {
		if (disabled) {
			return;
		}
		if (!access_token.trim()) {
			notifications.error('Сначала укажите ключ доступа сообщества', 5000);
			return;
		}
		peersError = '';
		peersLoading = true;
		peerPickerOpen = true;
		try {
			const res = await fetchVkConversationPeers(
				access_token.trim(),
				api_version.trim() || '5.199'
			);
			if (res == null || !res.ok) {
				peerChoices = [];
				peersError =
					res?.error ?? 'Не удалось загрузить диалоги (проверьте токен и Wi‑Fi на устройстве)';
				return;
			}
			peerChoices = res.peers ?? [];
			if (peerChoices.length === 0) {
				peersError = 'Нет диалогов. Напишите сообществу VK от пользователя, затем обновите список.';
			}
		} catch (e) {
			peersError = e instanceof Error ? e.message : 'Ошибка загрузки';
			peerChoices = [];
		} finally {
			peersLoading = false;
		}
	};

	const applyPeerChoice = (id: number) => {
		peer_id = String(id);
		peerPickerOpen = false;
	};

	const closePeerPicker = () => {
		peerPickerOpen = false;
	};

	// Focus trap for peer picker dialog (modal keyboard behavior)
	// Аннотация обязательна: без неё TS выводит тип `null`, из-за чего
	// querySelectorAll/focus дают `never`, а bind:this не принимает элемент.
	const peerPanelRef: { current: HTMLDivElement | null } = { current: null };

	function focusTrap(event: KeyboardEvent) {
		if (!peerPickerOpen) return;
		if (event.key !== 'Tab') return;

		const panel = peerPanelRef.current;
		if (!panel) return;

		const focusable = panel.querySelectorAll<HTMLElement>(
			'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
		);
		if (focusable.length === 0) return;

		const first = focusable[0];
		const last = focusable[focusable.length - 1];

		if (event.shiftKey) {
			if (document.activeElement === first) {
				event.preventDefault();
				last.focus();
			}
		} else {
			if (document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		}
	}

	$effect(() => {
		if (peerPickerOpen) {
			document.addEventListener('keydown', focusTrap);
			// Focus the panel on open
			setTimeout(() => {
				const panel = peerPanelRef.current;
				panel?.focus();
			}, 0);
		}
		return () => {
			document.removeEventListener('keydown', focusTrap);
		};
	});

	$effect(() => {
		loadSettings();
	});

	async function postRestart() {
		try {
			isSaving = true;
			const ok = await onToggle();
			if (ok === false) {
				notifications.error('Не удалось изменить состояние подсистемы VK', 5000);
				return;
			}
			const res = await fetch('/rest/restart', {
				method: 'POST',
				headers: {
					Authorization: $page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic'
				}
			});
			if (!res.ok) {
				throw new Error('Ошибка перезагрузки микроконтроллера (' + res.status + ')');
			}
			notifications.success(
				'Изменение подсистемы VK применено, микроконтроллер перезагружается',
				3000
			);
		} catch (err) {
			notifications.error(err instanceof Error ? err.message : 'Ошибка включения подсистемы', 5000);
		} finally {
			isSaving = false;
		}
	}

	function confirmToggle(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		input.checked = !input.checked;
		const status = disabled ? 'включить' : 'отключить';
		modals.open(ConfirmDialog, {
			title: 'Включение подсистемы VK',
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
			<p class="text-sm font-medium">Состояние подсистемы VK</p>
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
				<span class="text-sm font-medium">Ключ доступа сообщества</span>
				<span class="flex min-w-0 items-center gap-1">
					<input
						type={showToken ? 'text' : 'password'}
						bind:value={access_token}
						{disabled}
						class="input input-bordered input-sm w-full"
						placeholder="vk1.a...."
						aria-label="Ключ доступа сообщества"
					/>
					<button
						type="button"
						onclick={toggleTokenVisibility}
						{disabled}
						class="btn btn-ghost btn-sm btn-square"
						title={showToken ? 'Скрыть' : 'Показать'}
						aria-label={showToken ? 'Скрыть ключ доступа' : 'Показать ключ доступа'}
					>
						{#if showToken}
							<Eye class="size-4" />
						{:else}
							<Eye_off class="size-4" />
						{/if}
					</button>
				</span>
				<span class="text-base-content/60 text-xs">
					Управление сообществом → Настройки → Работа с API → ключ с правом «Сообщения»; для стены —
					«Запись на стене».
				</span>
			</div>

			<div class="grid min-w-0 gap-1.5">
				<span class="text-sm font-medium">Версия API</span>
				<input
					type="text"
					bind:value={api_version}
					{disabled}
					class="input input-bordered input-sm w-full"
					placeholder="5.199"
					aria-label="Версия API"
				/>
			</div>

			<div class="grid min-w-0 gap-1.5 sm:col-span-2">
				<span class="text-sm font-medium">Peer ID (чат с сообществом)</span>
				<span class="flex flex-wrap items-center gap-2">
					<input
						type="text"
						bind:value={peer_id}
						{disabled}
						class="input input-bordered input-sm min-w-48 flex-1"
						placeholder="ID пользователя или беседы"
						aria-label="Peer ID"
					/>
					<button
						type="button"
						class="btn btn-outline btn-sm"
						disabled={disabled || peersLoading}
						onclick={openPeerPicker}
					>
						{#if peersLoading}
							<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
						{/if}
						Из диалогов VK
					</button>
				</span>
				<span class="text-base-content/60 text-xs">
					Один диалог для телеметрии, тревог и итога в ЛС. Сначала напишите сообществу от своего
					аккаунта.
				</span>
			</div>
		</div>

		<div class="border-base-content/10 flex flex-col border-t pt-4">
			<div class="flex items-center justify-between gap-3 py-2">
				<p class="text-sm font-medium">Телеметрия (live, правка ≤1 раз / 20 с)</p>
				<Toggle bind:checked={live_enabled} {disabled} />
			</div>
			<div class="border-base-content/10 flex items-center justify-between gap-3 border-t py-2">
				<div class="min-w-0">
					<p class="text-sm font-medium">Тревоги (новое сообщение ≤1 раз / 20 с)</p>
					<p class="text-base-content/60 text-xs">Предыдущее тревожное сообщение удаляется</p>
				</div>
				<Toggle bind:checked={alerts_enabled} {disabled} />
			</div>
			<div class="border-base-content/10 flex items-center justify-between gap-3 border-t py-2">
				<p class="text-sm font-medium">Итог ректификации в ЛС</p>
				<Toggle bind:checked={summary_enabled} {disabled} />
			</div>
			<div class="border-base-content/10 flex items-center justify-between gap-3 border-t py-2">
				<p class="text-sm font-medium">Пост на стене при завершении</p>
				<Toggle bind:checked={wall_post_enabled} {disabled} />
			</div>
		</div>

		{#if wall_post_enabled}
			<label class="grid min-w-0 gap-1.5 border-base-content/10 border-t pt-4 sm:max-w-xs">
				<span class="text-sm font-medium">ID сообщества (для стены)</span>
				<input
					type="text"
					bind:value={group_id}
					{disabled}
					class="input input-bordered input-sm w-full"
					placeholder="123456789"
				/>
				<span class="text-base-content/60 text-xs">
					Положительное число из ссылки на группу. Нужно для wall.post.
				</span>
			</label>
		{/if}

		<div class="flex justify-end">
			<button onclick={saveSettings} disabled={disabled || isSaving} class="btn btn-primary btn-sm">
				{#if isSaving}
					<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
				{/if}
				Сохранить
			</button>
		</div>
	{/if}

	{#if peerPickerOpen}
		<div class="fixed inset-0 z-40 bg-black/45" role="presentation" onclick={closePeerPicker}></div>
		<div
			class="border-base-content/10 bg-base-100 fixed top-1/2 left-1/2 z-50 max-h-[70vh] w-[min(28rem,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border p-4 shadow-2xl"
			role="dialog"
			aria-label="Выбор peer_id"
			tabindex="-1"
			bind:this={peerPanelRef.current}
		>
			<h3 class="mb-3 text-base font-semibold">Диалоги сообщества VK</h3>
			{#if peersLoading}
				<p class="text-base-content/60 text-sm">Загрузка…</p>
			{:else if peersError}
				<p class="text-error text-sm">{peersError}</p>
			{:else}
				<ul class="m-0 list-none p-0">
					{#each peerChoices as p (p.peer_id)}
						<li>
							<button
								type="button"
								class="border-base-content/10 flex w-full flex-wrap gap-x-3 gap-y-1 border-b px-1 py-2 text-left last:border-b-0"
								onclick={() => applyPeerChoice(p.peer_id)}
							>
								<span class="font-mono text-sm font-semibold">{p.peer_id}</span>
								{#if p.title}
									<span class="text-sm">{p.title}</span>
								{/if}
								{#if p.type}
									<span class="text-base-content/60 text-xs">{p.type}</span>
								{/if}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			<button type="button" class="btn btn-ghost btn-sm mt-2" onclick={closePeerPicker}
				>Закрыть</button
			>
		</div>
	{/if}
</div>
