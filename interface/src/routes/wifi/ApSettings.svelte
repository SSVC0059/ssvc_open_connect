<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import InputPassword from '$lib/components/InputPassword.svelte';
	import { user } from '$lib/stores/user';
	import { page } from '$app/state';
	import { notifications } from '$lib/components/toasts/notifications';
	import AP from '~icons/tabler/access-point';
	import MAC from '~icons/tabler/dna-2';
	import Home from '~icons/tabler/home';
	import Devices from '~icons/tabler/devices';
	import StatusRow from '$lib/components/ui/StatusRow.svelte';
	import type { ApSettings, ApStatus } from '$lib/types/models';

	let apSettings: ApSettings = $state({
		provision_mode: 0,
		ssid: '',
		password: '',
		channel: 1,
		max_clients: 1,
		local_ip: '',
		gateway_ip: '',
		subnet_mask: '',
		ssid_hidden: false
	});
	let apStatus: ApStatus = $state({
		status: 0,
		ip_address: '',
		mac_address: '',
		station_num: 0
	});
	/**
	 * Раскрытие секции управляется страницей: кнопка стоит в заголовке колонки,
	 * чтобы на двухколоночном экране действия колонок были на одной линии.
	 */
	let { settingsOpen = $bindable(false) } = $props<{ settingsOpen?: boolean }>();

	let formField: any = $state();

	async function getAPStatus() {
		try {
			const response = await fetch('/rest/apStatus', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			apStatus = await response.json();
		} catch (error) {
			console.error('Error:', error);
		}
		return apStatus;
	}

	async function getAPSettings() {
		try {
			const response = await fetch('/rest/apSettings', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			apSettings = await response.json();
		} catch (error) {
			console.error('Error:', error);
		}
		return apSettings;
	}

	const interval = setInterval(async () => {
		getAPStatus();
	}, 5000);

	onDestroy(() => clearInterval(interval));

	onMount(() => {
		if (!page.data.features.security || $user.admin) {
			getAPSettings();
		}
		getAPStatus();
	});

	let provisionMode = [
		{
			id: 0,
			text: `Always`
		},
		{
			id: 1,
			text: `When WiFi Disconnected`
		},
		{
			id: 2,
			text: `Never`
		}
	];

	// Подписи и тон статуса для плоских строк «подпись — значение».
	let apStatusDescription = [
		{ badge: 'badge-success', description: 'Active' },
		{ badge: 'badge-error', description: 'Inactive' },
		{ badge: 'badge-warning', description: 'Lingering' }
	];

	let formErrors = $state({
		ssid: false,
		channel: false,
		max_clients: false,
		local_ip: false,
		gateway_ip: false,
		subnet_mask: false
	});

	async function postAPSettings(data: ApSettings) {
		try {
			const response = await fetch('/rest/apSettings', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(data)
			});
			if (response.status == 200) {
				notifications.success('Access Point settings updated.', 3000);
				apSettings = await response.json();
			} else {
				notifications.error('User not authorized.', 3000);
			}
		} catch (error) {
			console.error('Error:', error);
		}
	}

	function handleSubmitAP() {
		let valid = true;

		// Validate SSID
		if (apSettings.ssid.length < 3 || apSettings.ssid.length > 32) {
			valid = false;
			formErrors.ssid = true;
		} else {
			formErrors.ssid = false;
		}

		// Validate Channel
		let channel = Number(apSettings.channel);
		if (1 > channel || channel > 13) {
			valid = false;
			formErrors.channel = true;
		} else {
			formErrors.channel = false;
		}

		// Validate max_clients
		let maxClients = Number(apSettings.max_clients);
		if (1 > maxClients || maxClients > 8) {
			valid = false;
			formErrors.max_clients = true;
		} else {
			formErrors.max_clients = false;
		}

		// RegEx for IPv4
		const regexExp =
			/\b(?:(?:2(?:[0-4][0-9]|5[0-5])|[0-1]?[0-9]?[0-9])\.){3}(?:(?:2([0-4][0-9]|5[0-5])|[0-1]?[0-9]?[0-9]))\b/;

		// Validate gateway IP
		if (!regexExp.test(apSettings.gateway_ip)) {
			valid = false;
			formErrors.gateway_ip = true;
		} else {
			formErrors.gateway_ip = false;
		}

		// Validate Subnet Mask
		if (!regexExp.test(apSettings.subnet_mask)) {
			valid = false;
			formErrors.subnet_mask = true;
		} else {
			formErrors.subnet_mask = false;
		}

		// Validate local IP
		if (!regexExp.test(apSettings.local_ip)) {
			valid = false;
			formErrors.local_ip = true;
		} else {
			formErrors.local_ip = false;
		}

		// Submit JSON to REST API
		if (valid) {
			postAPSettings(apSettings);
		}
	}

	function preventDefault(fn: (event: SubmitEvent) => void) {
		return function (event: SubmitEvent) {
			event.preventDefault();
			fn(event);
		};
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
<div class="flex flex-col">
		<StatusRow label="Статус" icon={AP}>
			<span class="badge badge-sm {apStatusDescription[apStatus.status].badge}">
				{apStatusDescription[apStatus.status].description}
			</span>
		</StatusRow>

		<StatusRow label="IP Address" icon={Home} value={apStatus.ip_address} />
		<StatusRow label="MAC Address" icon={MAC} value={apStatus.mac_address} />
		<StatusRow label="AP Clients" icon={Devices} value={apStatus.station_num} />
	</div>

	<!-- Секция настроек: раскрытие управляется заголовком колонки -->
	{#if !page.data.features.security || $user.admin}
		{#if settingsOpen}
			<div class="border-base-content/10 flex flex-col gap-4 border-t pt-3">
				{#await getAPSettings()}
					<div class="flex items-center gap-2 py-3" role="status">
						<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
						<span class="text-base-content/60 text-sm">Загрузка настроек…</span>
					</div>
				{:then nothing}
					<div transition:slide|local={{ duration: 300, easing: cubicOut }}>
						<form
							class="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2"
							onsubmit={preventDefault(handleSubmitAP)}
							novalidate
							bind:this={formField}
						>
							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="apmode">Включать точку доступа ...</label>
								<select
									class="select select-bordered w-full"
									id="apmode"
									bind:value={apSettings.provision_mode}
								>
									{#each provisionMode as mode}
										<option value={mode.id}>
											{mode.text}
										</option>
									{/each}
								</select>
							</div>

							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="ssid">SSID</label>
								<input
									type="text"
									class="input input-bordered w-full"
									class:input-error={formErrors.ssid}
									bind:value={apSettings.ssid}
									id="ssid"
									min="2"
									max="32"
									required
									aria-describedby="ssid-hint"
								/>
								{#if formErrors.ssid}
									<p id="ssid-hint" class="text-error text-xs leading-snug">
										SSID must be between 2 and 32 characters long
									</p>
								{/if}
							</div>

							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="pwd">Password</label>
								<InputPassword bind:value={apSettings.password} id="pwd" />
							</div>

							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="channel">Preferred Channel</label>
								<input
									type="number"
									min="1"
									max="13"
									class="input input-bordered w-full"
									class:input-error={formErrors.channel}
									bind:value={apSettings.channel}
									id="channel"
									required
									aria-describedby="channel-hint"
								/>
								{#if formErrors.channel}
									<p id="channel-hint" class="text-error text-xs leading-snug">
										Must be channel 1 to 13
									</p>
								{/if}
							</div>

							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="clients">Max Clients</label>
								<input
									type="number"
									min="1"
									max="8"
									class="input input-bordered w-full"
									class:input-error={formErrors.max_clients}
									bind:value={apSettings.max_clients}
									id="clients"
									required
									aria-describedby="clients-hint"
								/>
								{#if formErrors.max_clients}
									<p id="clients-hint" class="text-error text-xs leading-snug">
										Maximum 8 clients allowed
									</p>
								{/if}
							</div>

							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="localIP">Local IP</label>
								<input
									type="text"
									class="input input-bordered w-full"
									class:input-error={formErrors.local_ip}
									minlength="7"
									maxlength="15"
									size="15"
									bind:value={apSettings.local_ip}
									id="localIP"
									required
									aria-describedby="local-ip-hint"
								/>
								{#if formErrors.local_ip}
									<p id="local-ip-hint" class="text-error text-xs leading-snug">
										Must be a valid IPv4 address
									</p>
								{/if}
							</div>

							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="gateway">Gateway IP</label>
								<input
									type="text"
									class="input input-bordered w-full"
									class:input-error={formErrors.gateway_ip}
									minlength="7"
									maxlength="15"
									size="15"
									bind:value={apSettings.gateway_ip}
									id="gateway"
									required
									aria-describedby="gateway-hint"
								/>
								{#if formErrors.gateway_ip}
									<p id="gateway-hint" class="text-error text-xs leading-snug">
										Must be a valid IPv4 address
									</p>
								{/if}
							</div>

							<div class="flex flex-col gap-1.5">
								<label class="text-sm font-medium" for="subnet">Subnet Mask</label>
								<input
									type="text"
									class="input input-bordered w-full"
									class:input-error={formErrors.subnet_mask}
									minlength="7"
									maxlength="15"
									size="15"
									bind:value={apSettings.subnet_mask}
									id="subnet"
									required
									aria-describedby="subnet-hint"
								/>
								{#if formErrors.subnet_mask}
									<p id="subnet-hint" class="text-error text-xs leading-snug">
										Must be a valid IPv4 address
									</p>
								{/if}
							</div>

							<label
								class="flex cursor-pointer items-center gap-2 text-sm sm:col-span-2"
								for="ssid-hidden"
							>
								<input
									id="ssid-hidden"
									type="checkbox"
									bind:checked={apSettings.ssid_hidden}
									class="checkbox checkbox-primary checkbox-sm"
								/>
								<span>прятать SSID</span>
							</label>

							<div class="flex justify-end pt-1 sm:col-span-2">
								<button class="btn btn-primary btn-sm" type="submit">Применить настройки</button>
							</div>
						</form>
					</div>
				{/await}
			</div>
		{/if}
	{/if}
</div>
