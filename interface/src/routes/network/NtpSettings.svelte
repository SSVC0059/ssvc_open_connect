<script lang="ts">
	import { page } from '$app/state';
	import { user } from '$lib/stores/user';
	import { notifications } from '$lib/components/toasts/notifications';
	import { TIME_ZONES } from './timezones';
	import { convertSeconds } from '$lib/utils/formatters';
	import Toggle from '$lib/components/Toggle.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import StatusRow from '$lib/components/ui/StatusRow.svelte';
	import AlertTriangle from '~icons/tabler/alert-triangle';
	import type { NTPSettings, NTPStatus } from '$lib/types/models';

	let ntpSettings: NTPSettings | null = $state(null);
	let ntpStatus: NTPStatus | null = $state(null);
	let isSettingsLoading = $state(true);
	let isStatusLoading = $state(true);
	let settingsError = $state('');
	let statusError = $state('');

	let formErrors = $state({
		server: false
	});

	let isFieldsDisabled = $state(true);
	let isSettingsExpanded = $state(false);

	async function loadNTPSettings() {
		try {
			const response = await fetch('/rest/ntpSettings', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			ntpSettings = (await response.json()) as NTPSettings;
			settingsError = '';
			isFieldsDisabled = !ntpSettings.enabled;
		} catch (err) {
			console.error('Error loading NTP settings:', err);
			settingsError = 'Failed to load NTP settings.';
		} finally {
			isSettingsLoading = false;
		}
	}

	async function loadNTPStatus() {
		try {
			const response = await fetch('/rest/ntpStatus', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			ntpStatus = (await response.json()) as NTPStatus;
			statusError = '';
		} catch (err) {
			console.error('Error loading NTP status:', err);
			statusError = 'Failed to load NTP status.';
		} finally {
			isStatusLoading = false;
		}
	}

	$effect(() => {
		if (!page.data.features.security || $user.admin) {
			loadNTPSettings();
			loadNTPStatus();
		} else {
			isSettingsLoading = false;
			isStatusLoading = false;
		}
	});

	function handleToggleEnabled(event: Event) {
		if (!ntpSettings) return;
		const input = event.currentTarget as HTMLInputElement;
		ntpSettings.enabled = input.checked;
		isFieldsDisabled = !ntpSettings.enabled;
	}

	async function submitNTPSettings() {
		if (!ntpSettings) return;

		let valid = true;

		// RegEx for IPv4 и hostname
		const regexExpIPv4 =
			/\b(?:(?:2(?:[0-4][0-9]|5[0-5])|[0-1]?[0-9]?[0-9])\.){3}(?:(?:2([0-4][0-9]|5[0-5])|[0-1]?[0-9]?[0-9]))\b/;
		const regexExpURL =
			/[-a-zA-Z0-9@:%_\+.~#?&//=]{2,256}\.[a-z]{2,4}\b(\/[-a-zA-Z0-9@:%_\+.~#?&//=]*)?/i;

		if (
			ntpSettings.enabled &&
			!regexExpURL.test(ntpSettings.server) &&
			!regexExpIPv4.test(ntpSettings.server)
		) {
			valid = false;
			formErrors.server = true;
		} else {
			formErrors.server = false;
		}

		ntpSettings.tz_format = TIME_ZONES[ntpSettings.tz_label];

		if (!valid) return;

		try {
			const response = await fetch('/rest/ntpSettings', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(ntpSettings)
			});

			if (response.status === 200) {
				notifications.success('NTP settings updated.', 3000);
				ntpSettings = (await response.json()) as NTPSettings;
			} else {
				notifications.error('User not authorized.', 3000);
			}
		} catch (err) {
			console.error('Error posting NTP settings:', err);
			notifications.error('Failed to update NTP settings.', 3000);
		}
	}
</script>

<div class="flex min-w-0 flex-col gap-5">
	<!--
		Статус и текущее время — строки «подпись — значение», как на телеметрии:
		пять одинаковых карточек с шестиугольными иконками занимали половину
		колонки, а различались только текстом (layout-guide §5.1).
	-->
	<div class="flex min-w-0 flex-col">
		{#if isStatusLoading}
			<p class="text-base-content/60 flex items-center gap-2 py-1 text-sm" role="status">
				<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
				Загрузка статуса NTP…
			</p>
		{:else if statusError}
			<div class="alert alert-error alert-soft" role="alert">
				<AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
				<span class="text-sm">{statusError}</span>
			</div>
		{:else if ntpStatus}
			<StatusRow label="Статус подсистемы">
				{#if ntpStatus.status === 1}
					<span class="badge badge-success badge-sm">Работает</span>
				{:else}
					<span class="badge badge-error badge-sm">Не работает</span>
				{/if}
			</StatusRow>
			<StatusRow label="NTP-сервер" value={ntpStatus.server} />
			<StatusRow
				label="Местное время"
				value={new Intl.DateTimeFormat('en-GB', {
					dateStyle: 'long',
					timeStyle: 'long'
				}).format(new Date(ntpStatus.local_time))}
			/>
			<StatusRow
				label="Время UTC"
				value={new Intl.DateTimeFormat('en-GB', {
					dateStyle: 'long',
					timeStyle: 'long',
					timeZone: 'UTC'
				}).format(new Date(ntpStatus.utc_time))}
			/>
			<StatusRow label="Uptime" value={convertSeconds(ntpStatus.uptime)} />
		{/if}
	</div>

	<div class="flex min-w-0 flex-col gap-2">
		<!--
			Раскрытие — в заголовке секции, а не отдельной кнопкой под ней: на
			двухколоночном экране действия колонок оказываются на одной линии,
			хотя сами колонки остаются разной высоты.
		-->
		<SectionHeading
			level={3}
			expanded={isSettingsExpanded}
			onToggle={() => (isSettingsExpanded = !isSettingsExpanded)}
		>
			Параметры синхронизации
		</SectionHeading>

		{#if isSettingsExpanded}
			{#if isSettingsLoading}
				<p class="text-base-content/60 flex items-center gap-2 py-1 text-sm" role="status">
					<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
					Загрузка настроек NTP…
				</p>
			{:else if settingsError}
				<div class="alert alert-error alert-soft" role="alert">
					<AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
					<span class="text-sm">{settingsError}</span>
				</div>
			{:else if ntpSettings}
				<div class="flex min-w-0 flex-col">
					<!--
						Тумблер — строка настройки с контролом справа; сервер и таймзона
						идут столбиком: адрес сервера и название зоны длинные, в паре
						«подпись — контрол» поле сужалось бы вдвое.
					-->
					<SettingRow label="Подсистема NTP" hint={ntpSettings.enabled ? 'Включена' : 'Выключена'}>
						<Toggle checked={ntpSettings.enabled} onchange={handleToggleEnabled} />
					</SettingRow>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="server">Сервер</label>
						<input
							type="text"
							min="3"
							max="64"
							class="input w-full"
							bind:value={ntpSettings.server}
							id="server"
							required
							disabled={isFieldsDisabled}
						/>
						{#if formErrors.server}
							<p class="text-error text-xs">Укажите корректный NTP-сервер (имя хоста или IPv4).</p>
						{:else}
							<p class="text-base-content/60 text-xs">Имя хоста или IPv4-адрес.</p>
						{/if}
					</div>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="tz">Таймзона</label>
						<select
							class="select w-full"
							bind:value={ntpSettings.tz_label}
							id="tz"
							disabled={isFieldsDisabled}
						>
							{#each Object.entries(TIME_ZONES) as [tz_label, tz_format]}
								<option value={tz_label}>{tz_label}</option>
							{/each}
						</select>
					</div>

					<div class="flex justify-end pt-3">
						<button class="btn btn-primary btn-sm" type="button" onclick={submitNTPSettings}>
							Применить настройки
						</button>
					</div>
				</div>
			{/if}
		{/if}
	</div>
</div>
