<script lang="ts">
	import { page } from '$app/state';
	import { user } from '$lib/stores/user';
	import { notifications } from '$lib/components/toasts/notifications';
	import Toggle from '$lib/components/Toggle.svelte';
	import InputPassword from '$lib/components/InputPassword.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import SettingRow from '$lib/components/SsvcSettings/SettingRow.svelte';
	import StatusRow from '$lib/components/ui/StatusRow.svelte';
	import AlertTriangle from '~icons/tabler/alert-triangle';
	import type { MQTTSettings, MQTTStatus } from '$lib/types/models';

	let mqttSettings: MQTTSettings | null = $state(null);
	let mqttStatus: MQTTStatus | null = $state(null);

	let isSettingsLoading = $state(true);
	let isStatusLoading = $state(true);
	let settingsError = $state('');
	let statusError = $state('');

	let formErrors = $state({
		host: false,
		port: false,
		keep_alive: false,
		topic_length: false,
		rate_limit: false
	});

	let isFieldsDisabled = $state(true);
	let isSettingsExpanded = $state(false);

	async function loadMQTTSettings() {
		try {
			const response = await fetch('/rest/mqttSettings', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			mqttSettings = (await response.json()) as MQTTSettings;
			isFieldsDisabled = !mqttSettings.enabled;
			settingsError = '';
		} catch (err) {
			console.error('Error loading MQTT settings:', err);
			settingsError = 'Failed to load MQTT settings.';
		} finally {
			isSettingsLoading = false;
		}
	}

	async function loadMQTTStatus() {
		try {
			const response = await fetch('/rest/mqttStatus', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			mqttStatus = (await response.json()) as MQTTStatus;
			statusError = '';
		} catch (err) {
			console.error('Error loading MQTT status:', err);
			statusError = 'Failed to load MQTT status.';
		} finally {
			isStatusLoading = false;
		}
	}

	let statusInterval: ReturnType<typeof setInterval> | null = null;

	$effect(() => {
		if (!page.data.features.security || $user.admin) {
			loadMQTTSettings();
			loadMQTTStatus();

			if (statusInterval) {
				clearInterval(statusInterval);
			}

			statusInterval = setInterval(() => {
				loadMQTTStatus();
			}, 5000);

			return () => {
				if (statusInterval) {
					clearInterval(statusInterval);
					statusInterval = null;
				}
			};
		} else {
			isSettingsLoading = false;
			isStatusLoading = false;
		}
	});

	function handleToggleEnabled(event: Event) {
		if (!mqttSettings) return;
		const input = event.currentTarget as HTMLInputElement;
		mqttSettings.enabled = input.checked;
		isFieldsDisabled = !mqttSettings.enabled;
	}

	async function submitMQTTSettings() {
		if (!mqttSettings) return;

		let valid = true;

		// Validate Server URI (hostname or IPv4 with optional path)
		const regexExpURL =
			/(([-a-zA-Z0-9@:%_\+.~#?&//=]{2,256}\.[a-z]{2,4})|(\b(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\b))(\/[-a-zA-Z0-9@:%_\+.~#?&//=]*)?/i;

		if (mqttSettings.enabled && !regexExpURL.test(mqttSettings.uri)) {
			valid = false;
			formErrors.host = true;
		} else {
			formErrors.host = false;
		}

		// Validate keep alive (1–600 seconds)
		const keepalive = Number(mqttSettings.keep_alive);
		if (1 <= keepalive && keepalive <= 600) {
			formErrors.keep_alive = false;
		} else {
			formErrors.keep_alive = true;
			valid = false;
		}

		// Validate publish interval (0–1000 ms)
		const ratelimit = Number(mqttSettings.message_interval_ms);
		if (0 <= ratelimit && ratelimit <= 1000) {
			formErrors.rate_limit = false;
		} else {
			formErrors.rate_limit = true;
			valid = false;
		}

		if (!valid) return;

		try {
			const response = await fetch('/rest/mqttSettings', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(mqttSettings)
			});

			if (response.status === 200) {
				notifications.success('MQTT settings updated.', 3000);
				mqttSettings = (await response.json()) as MQTTSettings;
			} else {
				notifications.error('User not authorized.', 3000);
			}
		} catch (err) {
			console.error('Error posting MQTT settings:', err);
			notifications.error('Failed to update MQTT settings.', 3000);
		}
	}
</script>

<div class="flex min-w-0 flex-col gap-5">
	<!--
		Статус — строки «подпись — значение». Прежние карточки с шестиугольными
		иконками дублировали оформление на каждом поле, а цвет состояния теперь
		несёт бейдж: он читается и без иконки и не зависит от маски (layout-guide §5.1).
	-->
	<div class="flex min-w-0 flex-col">
		{#if isStatusLoading}
			<p class="text-base-content/60 flex items-center gap-2 py-1 text-sm" role="status">
				<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
				Загрузка статуса MQTT…
			</p>
		{:else if statusError}
			<div class="alert alert-error alert-soft" role="alert">
				<AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
				<span class="text-sm">{statusError}</span>
			</div>
		{:else if mqttStatus}
			<StatusRow
				label="Статус подсистемы"
				hint={!mqttStatus.connected && mqttStatus.enabled ? mqttStatus.last_error : undefined}
			>
				{#if mqttStatus.connected}
					<span class="badge badge-success badge-sm">Работает</span>
				{:else if !mqttStatus.enabled}
					<span class="badge badge-ghost badge-sm">Выключено</span>
				{:else}
					<span class="badge badge-error badge-sm">Ошибка</span>
				{/if}
			</StatusRow>
			<StatusRow label="Client ID" value={mqttStatus.client_id} />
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
			Параметры подключения
		</SectionHeading>

		{#if isSettingsExpanded}
			{#if isSettingsLoading}
				<p class="text-base-content/60 flex items-center gap-2 py-1 text-sm" role="status">
					<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
					Загрузка настроек MQTT…
				</p>
			{:else if settingsError}
				<div class="alert alert-error alert-soft" role="alert">
					<AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
					<span class="text-sm">{settingsError}</span>
				</div>
			{:else if mqttSettings}
				<div class="flex min-w-0 flex-col">
					<!--
						Тумблер и чекбокс — строки настройки с контролом справа; поля
						ввода идут столбиком, потому что URI и клиентский ID длинные и в
						паре «подпись — контрол» обрезались бы на половине колонки.
					-->
					<SettingRow
						label="Подсистема MQTT"
						hint={mqttSettings.enabled ? 'Включена' : 'Выключена'}
					>
						<Toggle checked={mqttSettings.enabled} onchange={handleToggleEnabled} />
					</SettingRow>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="host">URI</label>
						<input
							type="text"
							min="3"
							max="64"
							class="input w-full"
							bind:value={mqttSettings.uri}
							id="host"
							required
							disabled={isFieldsDisabled}
						/>
						{#if formErrors.host}
							<p class="text-error text-xs">Укажите корректный URI (имя хоста или IPv4).</p>
						{:else}
							<p class="text-base-content/60 text-xs">
								Имя хоста или IPv4-адрес с необязательным путём.
							</p>
						{/if}
					</div>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="user">Имя пользователя</label>
						<input
							type="text"
							class="input w-full"
							bind:value={mqttSettings.username}
							id="user"
							disabled={isFieldsDisabled}
						/>
					</div>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="pwd">Пароль</label>
						<!-- Кнопка показа уже есть в InputPassword — не собираем её заново. -->
						<InputPassword bind:value={mqttSettings.password} id="pwd" />
					</div>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="clientid">Client ID</label>
						<input
							type="text"
							class="input w-full"
							bind:value={mqttSettings.client_id}
							id="clientid"
							disabled={isFieldsDisabled}
						/>
					</div>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="keepalive">Интервал keep-alive</label>
						<input
							type="number"
							min="1"
							max="600"
							class="input w-full tabular-nums"
							bind:value={mqttSettings.keep_alive}
							id="keepalive"
							required
							disabled={isFieldsDisabled}
						/>
						{#if formErrors.keep_alive}
							<p class="text-error text-xs">Допустимо от 1 до 600 секунд.</p>
						{:else}
							<p class="text-base-content/60 text-xs">Секунды между пакетами keep-alive (1–600).</p>
						{/if}
					</div>

					<div class="border-base-content/10 flex flex-col gap-1.5 border-b py-3">
						<label class="text-sm font-medium" for="ratelimit">Интервал публикации</label>
						<input
							type="number"
							min="0"
							max="1000"
							class="input w-full tabular-nums"
							bind:value={mqttSettings.message_interval_ms}
							id="ratelimit"
							required
							disabled={isFieldsDisabled}
						/>
						{#if formErrors.rate_limit}
							<p class="text-error text-xs">Допустимо от 0 до 1000 миллисекунд.</p>
						{:else}
							<p class="text-base-content/60 text-xs">
								Миллисекунды между публикуемыми сообщениями (0–1000).
							</p>
						{/if}
					</div>

					<SettingRow label="Clean Session">
						<input
							type="checkbox"
							bind:checked={mqttSettings.clean_session}
							class="checkbox checkbox-primary"
							disabled={isFieldsDisabled}
							aria-label="Clean Session"
						/>
					</SettingRow>

					<div class="flex justify-end pt-3">
						<button class="btn btn-primary btn-sm" type="button" onclick={submitMQTTSettings}>
							Применить настройки
						</button>
					</div>
				</div>
			{/if}
		{/if}
	</div>
</div>
