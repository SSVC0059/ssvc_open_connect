<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { socket } from '$lib/stores/socket';
	import { modals } from 'svelte-modals';
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { user } from '$lib/stores/user';
	import { page } from '$app/state';
	import { notifications } from '$lib/components/toasts/notifications';
	import DraggableList from '$lib/components/DraggableList.svelte';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import InfoDialog from '$lib/components/InfoDialog.svelte';
	import StatusRow from '$lib/components/ui/StatusRow.svelte';
	import type { KnownNetworkItem, WifiSettings, WifiStatus } from '$lib/types/models';
	// Reuse existing STA modals; they are already wired correctly for svelte-modals
	// eslint-disable-next-line @typescript-eslint/ban-ts-comment
	// @ts-ignore
	import ScanNetworks from './sta/Scan.svelte';
	// eslint-disable-next-line @typescript-eslint/ban-ts-comment
	// @ts-ignore
	import EditNetwork from './sta/EditNetwork.svelte';
	import AP from '~icons/tabler/access-point';
	import MAC from '~icons/tabler/dna-2';
	import Home from '~icons/tabler/home';
	import WiFi from '~icons/tabler/wifi';
	import SSID from '~icons/tabler/router';
	import DNS from '~icons/tabler/address-book';
	import Gateway from '~icons/tabler/torii';
	import Subnet from '~icons/tabler/grid-dots';
	import Channel from '~icons/tabler/antenna';
	import Scan from '~icons/tabler/radar-2';
	import Add from '~icons/tabler/circle-plus';
	import Edit from '~icons/tabler/pencil';
	import Delete from '~icons/tabler/trash';
	import Grip from '~icons/tabler/grip-horizontal';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';
	import Save from '~icons/tabler/device-floppy';

	type WifiReconnectEvent = {
		delay_ms: number;
	};

	/**
	 * Раскрытие секций управляется страницей: кнопки «Подробнее» и «Показать
	 * настройки» стоят в заголовках колонок, чтобы на двухколоночном экране
	 * они были на одной линии. `bind:` держит состояние у родителя.
	 */
	let { detailsOpen = $bindable(false), settingsOpen = $bindable(false) } = $props<{
		detailsOpen?: boolean;
		settingsOpen?: boolean;
	}>();

	let wifiStatus: WifiStatus = $state({
		status: 0,
		ssid: '',
		local_ip: '',
		ip_address: '',
		mac_address: '',
		rssi: 0,
		bssid: '',
		channel: 0,
		gateway_ip: '',
		subnet_mask: '',
		dns_ip_1: '',
		dns_ip_2: '',
		connected: false
	});

	let wifiSettings: WifiSettings = $state({
		hostname: '',
		connection_mode: 1,
		wifi_networks: [] as KnownNetworkItem[]
	});

	// Stringify to recognize changes
	// svelte-ignore state_referenced_locally
	let strWifiSettings: string = $state(JSON.stringify(wifiSettings));
	// Recognize changes in settings
	let isSettingsDirty: boolean = $derived(JSON.stringify(wifiSettings) !== strWifiSettings);

	let formErrorhostname = $state(false);

	let connectionMode = [
		{
			id: 0,
			text: `Offline`
		},
		{
			id: 1,
			text: `Signal Strength`
		},
		{
			id: 2,
			text: `Priority (Sequence)`
		}
	];

	async function getWifiStatus() {
		try {
			const response = await fetch('/rest/wifiStatus', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			wifiStatus = await response.json();
		} catch (error) {
			console.error('Error:', error);
		}
	}

	async function getWifiSettings() {
		try {
			const response = await fetch('/rest/wifiSettings', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			wifiSettings = await response.json();
			strWifiSettings = JSON.stringify(wifiSettings);
		} catch (error) {
			console.error('Error:', error);
		}
	}

	async function postWiFiSettings() {
		try {
			const response = await fetch('/rest/wifiSettings', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(wifiSettings)
			});
			if (response.status == 200) {
				notifications.success('Wi-Fi settings updated.', 3000);
				wifiSettings = await response.json();
				strWifiSettings = JSON.stringify(wifiSettings);
			} else {
				notifications.error('Failed to update Wi-Fi settings.', 5000);
			}
		} catch (error) {
			console.error('Error:', error);
		}
	}

	const interval = setInterval(async () => {
		getWifiStatus();
	}, 5000);

	onMount(() => {
		socket.on<WifiReconnectEvent>('reconnect', (data) => {
			notifications.warning(
				`Reconnecting shortly as new WiFi settings will be applied in ${Math.round(data.delay_ms / 1000)} seconds.`,
				5000
			);
		});
		getWifiStatus();
		getWifiSettings();
	});

	onDestroy(() => {
		clearInterval(interval);
		socket.off('reconnect');
	});

	function checkHostname() {
		if (wifiSettings.hostname.length < 3 || wifiSettings.hostname.length > 32) {
			formErrorhostname = true;
		} else {
			formErrorhostname = false;
		}

		return !formErrorhostname;
	}

	function applyWifiSettings() {
		if (checkHostname()) {
			postWiFiSettings();
		}
	}

	function scanForNetworks() {
		modals.open(ScanNetworks as any, {
			storeNetwork: (ssid: string) => {
				modals.close();
				handleNewNetwork(ssid);
			}
		});
	}

	function handleNewNetwork(ssid?: string) {
		modals.open(EditNetwork as any, {
			title: 'Add network',
			networkEditable: {
				ssid: ssid || '',
				password: '',
				static_ip_config: false,
				local_ip: undefined,
				subnet_mask: undefined,
				gateway_ip: undefined,
				dns_ip_1: undefined,
				dns_ip_2: undefined
			},
			onSaveNetwork: async (newNetwork: KnownNetworkItem) => {
				wifiSettings.wifi_networks = [...wifiSettings.wifi_networks, newNetwork];
				modals.close();
			}
		});
	}

	function handleEdit(index: number) {
		modals.open(EditNetwork as any, {
			title: 'Edit network',
			networkEditable: $state.snapshot(wifiSettings.wifi_networks[index]),
			onSaveNetwork: async (editedNetwork: KnownNetworkItem) => {
				wifiSettings.wifi_networks[index] = editedNetwork;
				modals.close();
			}
		});
	}

	function confirmDelete(index: number) {
		modals.open(ConfirmDialog as any, {
			title: 'Delete Network?',
			message: `Are you sure you want to delete network \'${wifiSettings.wifi_networks[index].ssid}\'?`,
			labels: {
				cancel: { label: 'Cancel', icon: Cancel },
				confirm: { label: 'Delete', icon: Delete }
			},
			onConfirm: () => {
				wifiSettings.wifi_networks.splice(index, 1);
				modals.close();
			}
		});
	}

	function isNetworkListTooLong() {
		if (wifiSettings.wifi_networks.length >= 5) {
			modals.open(InfoDialog as any, {
				title: 'Reached Maximum Networks',
				message:
					'You have reached the maximum number of networks. Please delete one to add another.',
				dismiss: { label: 'OK', icon: Check },
				onDismiss: () => {
					modals.close();
				}
			});
			return true;
		} else {
			return false;
		}
	}

	function handleNetworkReorder(reorderedNetworks: KnownNetworkItem[]) {
		wifiSettings.wifi_networks = reorderedNetworks;
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
<div class="flex flex-col">
		<StatusRow label="Статус" icon={AP}>
			{#if wifiStatus.status === 3}
				<span class="badge badge-success badge-sm">Подключен</span>
			{:else}
				<span class="badge badge-error badge-sm">Отключен</span>
			{/if}
		</StatusRow>

		{#if wifiStatus.status === 3}
			<StatusRow label="SSID" icon={SSID} value={wifiStatus.ssid} />
			<StatusRow label="IP Address" icon={Home} value={wifiStatus.local_ip} />
			<StatusRow label="RSSI" icon={WiFi} value={wifiStatus.rssi} unit="dBm" />
		{/if}
	</div>

	<!--
		Детали подключения раскрываются из заголовка колонки (кнопка там), поэтому
		здесь только содержимое: лишняя кнопка внутри секции ломала выравнивание
		с соседней колонкой.
	-->
	{#if wifiStatus.status === 3 && detailsOpen}
		<div transition:slide|local={{ duration: 300, easing: cubicOut }}>
			<ul class="m-0 flex list-none flex-col p-0">
				<li
					class="border-base-content/10 flex items-baseline justify-between gap-3 border-b py-2 last:border-b-0"
				>
					<span class="flex min-w-0 items-baseline gap-2">
						<MAC class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
						<span class="text-base-content/60 min-w-0 text-sm leading-snug">MAC Address</span>
					</span>
					<span class="min-w-0 truncate text-right text-sm font-semibold tabular-nums">
						{wifiStatus.mac_address}
					</span>
				</li>

				<li
					class="border-base-content/10 flex items-baseline justify-between gap-3 border-b py-2 last:border-b-0"
				>
					<span class="flex min-w-0 items-baseline gap-2">
						<Channel
							class="text-base-content/40 size-4 shrink-0 translate-y-0.5"
							aria-hidden="true"
						/>
						<span class="text-base-content/60 min-w-0 text-sm leading-snug">Channel</span>
					</span>
					<span class="shrink-0 text-sm font-semibold tabular-nums">{wifiStatus.channel}</span>
				</li>

				<li
					class="border-base-content/10 flex items-baseline justify-between gap-3 border-b py-2 last:border-b-0"
				>
					<span class="flex min-w-0 items-baseline gap-2">
						<Gateway
							class="text-base-content/40 size-4 shrink-0 translate-y-0.5"
							aria-hidden="true"
						/>
						<span class="text-base-content/60 min-w-0 text-sm leading-snug">Gateway IP</span>
					</span>
					<span class="min-w-0 truncate text-right text-sm font-semibold tabular-nums">
						{wifiStatus.gateway_ip}
					</span>
				</li>

				<li
					class="border-base-content/10 flex items-baseline justify-between gap-3 border-b py-2 last:border-b-0"
				>
					<span class="flex min-w-0 items-baseline gap-2">
						<Subnet
							class="text-base-content/40 size-4 shrink-0 translate-y-0.5"
							aria-hidden="true"
						/>
						<span class="text-base-content/60 min-w-0 text-sm leading-snug">Subnet Mask</span>
					</span>
					<span class="min-w-0 truncate text-right text-sm font-semibold tabular-nums">
						{wifiStatus.subnet_mask}
					</span>
				</li>

				<li
					class="border-base-content/10 flex items-baseline justify-between gap-3 border-b py-2 last:border-b-0"
				>
					<span class="flex min-w-0 items-baseline gap-2">
						<DNS class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
						<span class="text-base-content/60 min-w-0 text-sm leading-snug">DNS</span>
					</span>
					<span class="min-w-0 truncate text-right text-sm font-semibold tabular-nums">
						{wifiStatus.dns_ip_1}
					</span>
				</li>
			</ul>
		</div>
	{/if}

	<!-- Секция настроек: раскрытие управляется заголовком колонки -->
	{#if !page.data.features.security || $user.admin}
		{#if settingsOpen}
			<div class="border-base-content/10 flex flex-col gap-4 border-t pt-3">
				<div class="flex flex-col gap-1.5">
					<label class="text-sm font-medium" for="hostname">Host Name (mDNS)</label>
					<input
						type="text"
						min="3"
						max="32"
						class="input input-bordered w-full"
						class:input-error={formErrorhostname}
						bind:value={wifiSettings.hostname}
						id="hostname"
						required
						aria-describedby="hostname-hint"
					/>
					<p
						id="hostname-hint"
						class="text-xs leading-snug {formErrorhostname ? 'text-error' : 'text-base-content/60'}"
					>
						{#if formErrorhostname}
							Host name must be between 3 and 32 characters long.
						{:else}
							Name used for mDNS discovery of this device.
						{/if}
					</p>
				</div>

				<div class="flex flex-col gap-1.5">
					<label class="text-sm font-medium" for="apmode">WiFi Connection Mode</label>
					<select
						class="select select-bordered w-full"
						id="apmode"
						bind:value={wifiSettings.connection_mode}
					>
						{#each connectionMode as mode}
							<option value={mode.id}>
								{mode.text}
							</option>
						{/each}
					</select>
				</div>

				<div
					class="border-base-content/10 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
				>
					<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
						Configured networks
					</h3>
					<div class="flex items-center gap-1">
						<button
							class="btn btn-sm"
							type="button"
							aria-label="Добавить сеть"
							title="Добавить сеть"
							onclick={() => handleNewNetwork()}
						>
							<Add class="size-4 shrink-0" aria-hidden="true" />
						</button>
						<button
							class="btn btn-sm"
							type="button"
							aria-label="Найти доступные сети"
							title="Найти доступные сети"
							onclick={() => {
								if (!isNetworkListTooLong()) {
									scanForNetworks();
								}
							}}
						>
							<Scan class="size-4 shrink-0" aria-hidden="true" />
						</button>
						<button
							class="btn btn-primary btn-sm"
							type="button"
							aria-label="Сохранить настройки"
							title="Сохранить настройки"
							onclick={applyWifiSettings}
						>
							<Save class="size-4 shrink-0" aria-hidden="true" />
						</button>
					</div>
				</div>

				<div transition:slide|local={{ duration: 300, easing: cubicOut }}>
					{#if wifiSettings.wifi_networks.length === 0}
						<p class="text-base-content/60 text-sm leading-snug">
							No WiFi networks configured yet.
							<br />
							Scan for available networks or add one manually.
						</p>
					{:else}
						<DraggableList
							items={wifiSettings.wifi_networks}
							onReorder={handleNetworkReorder}
							class="flex flex-col"
						>
							{#snippet children({ item: network, index }: { item: any; index: number })}
								<div
									class="border-base-content/10 hover:bg-base-content/5 flex items-center gap-2 rounded-lg border-b px-1 py-1.5 transition last:border-b-0"
								>
									<Grip
										class="text-base-content/30 size-4 shrink-0 cursor-grab"
										aria-hidden="true"
									/>
									<span class="min-w-0 flex-1 truncate text-sm font-semibold">
										{network.ssid}
									</span>
									{#if network.static_ip_config}
										<span class="badge badge-secondary badge-sm shrink-0">Static</span>
									{:else}
										<span class="badge badge-secondary badge-outline badge-sm shrink-0">DHCP</span>
									{/if}
									<div class="flex shrink-0 items-center gap-1">
										<button
											class="btn btn-ghost btn-sm"
											type="button"
											aria-label={`Изменить сеть ${network.ssid}`}
											title={`Изменить сеть ${network.ssid}`}
											onclick={() => handleEdit(index)}
										>
											<Edit class="size-4 shrink-0" aria-hidden="true" />
										</button>
										<button
											class="btn btn-ghost btn-sm"
											type="button"
											aria-label={`Удалить сеть ${network.ssid}`}
											title={`Удалить сеть ${network.ssid}`}
											onclick={() => confirmDelete(index)}
										>
											<Delete class="text-error size-4 shrink-0" aria-hidden="true" />
										</button>
									</div>
								</div>
							{/snippet}
						</DraggableList>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</div>
