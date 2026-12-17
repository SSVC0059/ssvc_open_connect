<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { modals } from 'svelte-modals';
	import { page } from '$app/state';
	import { user } from '$lib/stores/user';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import {
		clearDebugLog,
		downloadDebugBundle,
		fetchDebugLog,
		fetchDebugStatus,
		saveBlob
	} from '$lib/api/debugApi';
	import type { DebugStatus } from '$lib/types/debug';
	import Bug from '~icons/tabler/bug';
	import Activity from '~icons/tabler/activity';
	import Wifi from '~icons/tabler/wifi';
	import Router from '~icons/tabler/router';
	import Download from '~icons/tabler/download';
	import Trash from '~icons/tabler/trash';
	import Refresh from '~icons/tabler/refresh';
	import AlertTriangle from '~icons/tabler/alert-triangle';
	import Clock from '~icons/tabler/clock';
	import List from '~icons/tabler/list';
	import Database from '~icons/tabler/database';
	import Cpu from '~icons/tabler/cpu';
	import Tag from '~icons/tabler/tag';
	import Cancel from '~icons/tabler/x';

	type Row = {
		icon: typeof Bug;
		name: string;
		value: string;
		tone?: 'error' | 'warn';
	};

	let status = $state<DebugStatus | null>(null);
	let logText = $state('');
	let loading = $state(true);
	let downloading = $state(false);
	let errorMessage = $state('');
	let warningMessage = $state('');
	let autoRefresh = $state(false);
	let logFilter = $state('all');
	let activeSection = $state<'data' | 'log'>('data');
	let refreshTimer: ReturnType<typeof setInterval> | null = null;

	const isAdmin = $derived(!page.data.features.security || $user.admin);

	onMount(() => {
		void loadAll();
		return () => stopAutoRefresh();
	});

	onDestroy(() => stopAutoRefresh());

	async function loadStatus(): Promise<void> {
		status = await fetchDebugStatus();
	}

	async function loadLog(): Promise<void> {
		logText = await fetchDebugLog();
	}

	async function loadAll(): Promise<void> {
		loading = true;
		errorMessage = '';
		try {
			await Promise.all([loadStatus(), loadLog()]);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : String(error);
		} finally {
			loading = false;
		}
	}

	function startAutoRefresh(): void {
		stopAutoRefresh();
		refreshTimer = setInterval(() => {
			void loadStatus().catch((error) => {
				errorMessage = error instanceof Error ? error.message : String(error);
			});
		}, 5000);
	}

	function stopAutoRefresh(): void {
		if (refreshTimer !== null) {
			clearInterval(refreshTimer);
			refreshTimer = null;
		}
	}

	function updateAutoRefresh(): void {
		if (autoRefresh) {
			startAutoRefresh();
		} else {
			stopAutoRefresh();
		}
	}

	function formatAge(ms: number | undefined): string {
		if (ms === undefined || ms < 0) return '—';
		if (ms < 1000) return `${ms} мс`;
		if (ms < 60000) return `${(ms / 1000).toFixed(1)} с`;
		if (ms < 3600000) return `${Math.floor(ms / 60000)} мин`;
		return `${(ms / 3600000).toFixed(1)} ч`;
	}

	function formatBytes(bytes: number | undefined): string {
		if (bytes === undefined || bytes < 0) return '—';
		if (bytes < 1024) return `${bytes} Б`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
		return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
	}

	function formatUptime(ms: number | undefined): string {
		if (ms === undefined || ms < 0) return '—';
		const seconds = Math.floor(ms / 1000);
		const days = Math.floor(seconds / 86400);
		const hours = Math.floor((seconds % 86400) / 3600);
		const minutes = Math.floor((seconds % 3600) / 60);
		if (days > 0) return `${days} д ${hours} ч ${minutes} мин`;
		if (hours > 0) return `${hours} ч ${minutes} мин`;
		return `${minutes} мин ${seconds % 60} с`;
	}

	function boolText(value: boolean): string {
		return value ? 'да' : 'нет';
	}

	const uartRows = $derived.by((): Row[] => {
		const u = status?.uart;
		if (!u) return [];
		return [
			{
				icon: Activity,
				name: 'Состояние UART',
				value: `${u.link_state}${u.error ? ' · ошибка связи' : ''}`,
				tone: u.error ? 'error' : undefined
			},
			{ icon: Clock, name: 'Последний RX', value: formatAge(u.last_rx_age_ms) },
			{ icon: List, name: 'Кадров принято', value: String(u.frames_ok) },
			{
				icon: AlertTriangle,
				name: 'Ошибок разбора',
				value: `${u.parse_errors} (порог ${u.current_error_counter}/${u.threshold})`,
				tone: u.parse_errors > 0 ? 'warn' : undefined
			},
			{
				icon: Clock,
				name: 'Шагов тишины',
				value: `${u.silence_steps} (в GET_LOG: ${u.silence_steps_blocked})`
			},
			{
				icon: AlertTriangle,
				name: 'Потерь связи',
				value: `${u.link_lost} / восстановлений: ${u.link_recovered}`,
				tone: u.link_lost > 0 ? 'warn' : undefined
			},
			{ icon: Database, name: 'RX / TX', value: `${formatBytes(u.rx_bytes)} / ${formatBytes(u.tx_bytes)}` },
			{ icon: Database, name: 'Backlog (max)', value: formatBytes(u.backlog_max) },
			{ icon: AlertTriangle, name: 'Драйвер / oversize', value: `${u.driver_errors} / ${u.oversize_frames}` }
		];
	});

	const wifiRows = $derived.by((): Row[] => {
		const w = status?.wifi;
		if (!w) return [];
		return [
			{
				icon: Wifi,
				name: 'Wi-Fi',
				value: `${w.status}${w.ssid ? ` · ${w.ssid}` : ''}${w.rssi < 0 ? ` · ${w.rssi} dBm` : ''}`,
				tone: w.status === 'connected' ? undefined : 'error'
			},
			{ icon: Router, name: 'IP / канал', value: `${w.ip || '—'} / ${w.channel || '—'}` },
			{
				icon: Activity,
				name: 'Подключений / отключений',
				value: `${w.connect_count} / ${w.disconnect_count}`,
				tone: w.disconnect_count > 0 ? 'warn' : undefined
			},
			{
				icon: AlertTriangle,
				name: 'Последняя причина',
				value: w.last_disconnect
					? `${w.last_disconnect.reason_name} (${w.last_disconnect.reason}), ${formatAge(w.last_disconnect.age_ms)} назад`
					: '—',
				tone: w.last_disconnect ? 'warn' : undefined
			},
			{
				icon: Activity,
				name: 'Сканирование',
				value: `${w.scan_count} (ошибок: ${w.scan_fail_count}, пустых: ${w.scan_empty_count})`
			},
			{
				icon: Wifi,
				name: 'RSSI min / avg / max',
				value:
					w.rssi_min !== undefined
						? `${w.rssi_min} / ${w.rssi_avg?.toFixed(1)} / ${w.rssi_max} dBm`
						: '—'
			},
			{ icon: Clock, name: 'Connected since', value: formatAge(w.connected_since_ms) }
		];
	});

	const commandRows = $derived.by((): Row[] => {
		const c = status?.commands;
		if (!c) return [];
		return [
			{ icon: List, name: 'Очередь / safety', value: `${c.queue_depth} / ${c.safety_queue_depth}` },
			{
				icon: Activity,
				name: 'Принято / выполнено',
				value: `${c.accepted} / ${c.done}`,
				tone: c.accepted > 0 && c.done === 0 ? 'warn' : undefined
			},
			{
				icon: AlertTriangle,
				name: 'Отклонено / timeout',
				value: `${c.rejected} / ${c.timeout}`,
				tone: c.rejected > 0 || c.timeout > 0 ? 'warn' : undefined
			},
			{
				icon: AlertTriangle,
				name: 'Последний отказ',
				value: c.last_rejection
					? `${c.last_rejection.reason}${c.last_rejection.feature ? ` · ${c.last_rejection.feature}` : ''}`
					: '—'
			}
		];
	});

	const systemRows = $derived.by((): Row[] => {
		const s = status?.system;
		const l = status?.log;
		const f = status?.firmware;
		if (!s || !l || !f) return [];
		return [
			{
				icon: Tag,
				name: 'Прошивка',
				value: `v${f.version}${f.build_id ? ` · ${f.build_id}` : ''}`
			},
			{
				icon: Bug,
				name: 'Лог',
				value: `${l.entries}/${l.capacity} записей · потеряно ${l.dropped + l.overwritten}`,
				tone: l.dropped + l.overwritten > 0 ? 'warn' : undefined
			},
			{ icon: Database, name: 'Куда пишется', value: l.psram ? 'PSRAM' : 'внутренняя RAM' },
			{ icon: Cpu, name: 'Heap free / min', value: `${formatBytes(s.free_heap)} / ${formatBytes(s.min_free_heap)}` },
			{ icon: Database, name: 'PSRAM free', value: formatBytes(s.free_psram) },
			{ icon: Database, name: 'FS used / total', value: `${formatBytes(s.fs_used)} / ${formatBytes(s.fs_total)}` },
			{ icon: Clock, name: 'Uptime', value: formatUptime(f.uptime_ms) },
			{ icon: AlertTriangle, name: 'Reset reason', value: f.reset_reason ?? '—' }
		];
	});

	const filteredLog = $derived.by((): string => {
		if (!logText) return '';
		if (logFilter === 'all') return logText;
		// Пункт «WARN и ERROR» должен показывать оба уровня: раньше ERROR
		// отфильтровывались, хотя это самые важные записи.
		const markers =
			logFilter === 'error' ? ['][E]', 'E ('] : ['][W]', 'W (', '][E]', 'E ('];
		return logText
			.split('\n')
			.filter(
				(line) =>
					line.startsWith('#') ||
					markers.some((marker) => line.includes(marker))
			)
			.join('\n');
	});

	async function downloadBundleFile(): Promise<void> {
		if (downloading) return;
		downloading = true;
		errorMessage = '';
		warningMessage = '';
		try {
			const { blob, logUnavailable } = await downloadDebugBundle();
			saveBlob(blob, `oc-diagnostics-${status?.firmware.target ?? 'device'}.txt`);
			if (logUnavailable) {
				warningMessage =
					'Файл сохранён без журнала: RAM-журнал на контроллере недоступен. В файле есть отчёт и пометка об отсутствии лога.';
			}
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : String(error);
		} finally {
			downloading = false;
		}
	}

	function confirmClear(): void {
		modals.open(ConfirmDialog as any, {
			title: 'Очистить журнал?',
			message: 'Текущие записи будут удалены из RAM. Скачайте диагностику заранее, если она нужна.',
			labels: {
				cancel: { label: 'Отмена', icon: Cancel },
				confirm: { label: 'Очистить', icon: Trash }
			},
			onConfirm: async () => {
				modals.close();
				try {
					await clearDebugLog();
					logText = '';
					await loadStatus();
				} catch (error) {
					errorMessage = error instanceof Error ? error.message : String(error);
				}
			}
		});
	}
</script>

{#if !isAdmin}
	<div class="alert alert-warning">
		<AlertTriangle class="size-5" aria-hidden="true" />
		<span>Диагностика доступна только администратору.</span>
	</div>
{:else}
	<div class="flex min-w-0 flex-col gap-5">
		{#if errorMessage}
			<div class="alert alert-error">
				<AlertTriangle class="size-5" aria-hidden="true" />
				<span>{errorMessage}</span>
			</div>
		{/if}
		{#if warningMessage}
			<div class="alert alert-warning">
				<AlertTriangle class="size-5" aria-hidden="true" />
				<span>{warningMessage}</span>
			</div>
		{/if}

		<section class="flex min-w-0 flex-col gap-3">
			<SectionHeading hint="Счётчики с момента запуска; лог хранится в RAM">
				Диагностика
				{#snippet actions()}
					<button
						class="btn btn-primary btn-sm"
						type="button"
						onclick={downloadBundleFile}
						disabled={downloading}
						title="Скачать JSON-отчёт и журнал одним файлом"
					>
						<Download class="size-4 shrink-0" aria-hidden="true" />
						<span>{downloading ? 'Подготовка…' : 'Скачать диагностику'}</span>
					</button>
				{/snippet}
			</SectionHeading>

			<div class="tabs tabs-box w-fit flex-wrap" role="tablist" aria-label="Разделы диагностики">
				<button
					type="button"
					class="tab gap-1.5"
					class:tab-active={activeSection === 'data'}
					role="tab"
					aria-selected={activeSection === 'data'}
					onclick={() => (activeSection = 'data')}
				>
					<Cpu class="size-4 shrink-0" aria-hidden="true" />
					<span>Данные контроллера</span>
				</button>
				<button
					type="button"
					class="tab gap-1.5"
					class:tab-active={activeSection === 'log'}
					role="tab"
					aria-selected={activeSection === 'log'}
					onclick={() => (activeSection = 'log')}
				>
					<List class="size-4 shrink-0" aria-hidden="true" />
					<span>Журнал</span>
				</button>
			</div>

			{#if activeSection === 'data'}
				<div class="flex flex-wrap gap-2">
					<button class="btn btn-sm" type="button" onclick={loadAll} disabled={loading}>
						<Refresh class="size-4 shrink-0" aria-hidden="true" />
						<span>Обновить</span>
					</button>
					<label class="label cursor-pointer gap-2">
						<input
							class="toggle toggle-sm"
							type="checkbox"
							bind:checked={autoRefresh}
							onchange={updateAutoRefresh}
						/>
						<span class="label-text text-sm">Статус каждые 5 с</span>
					</label>
				</div>

				{#if loading && !status}
					<div class="flex items-center gap-2 py-3">
						<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
						<span class="text-base-content/60 text-sm">Загрузка диагностики…</span>
					</div>
				{:else if status}
					<div class="grid gap-4 lg:grid-cols-2">
						<div>
							<h3 class="mb-1 text-sm font-semibold">UART</h3>
							<ul class="m-0 flex list-none flex-col p-0">
								{#each uartRows as row (row.name)}
									{@const Icon = row.icon}
									<li class="border-base-content/10 flex items-start justify-between gap-3 border-b py-2 last:border-b-0">
										<span class="flex min-w-0 items-baseline gap-2">
											<Icon class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
											<span class="text-base-content/60 min-w-0 text-sm leading-snug">{row.name}</span>
										</span>
										<span
											class="shrink-0 text-right text-sm font-semibold tabular-nums"
											class:text-error={row.tone === 'error'}
											class:text-warning={row.tone === 'warn'}
										>
											{row.value}
										</span>
									</li>
								{/each}
							</ul>
						</div>

						<div>
							<h3 class="mb-1 text-sm font-semibold">Wi-Fi</h3>
							<ul class="m-0 flex list-none flex-col p-0">
								{#each wifiRows as row (row.name)}
									{@const Icon = row.icon}
									<li class="border-base-content/10 flex items-start justify-between gap-3 border-b py-2 last:border-b-0">
										<span class="flex min-w-0 items-baseline gap-2">
											<Icon class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
											<span class="text-base-content/60 min-w-0 text-sm leading-snug">{row.name}</span>
										</span>
										<span
											class="shrink-0 text-right text-sm font-semibold tabular-nums"
											class:text-error={row.tone === 'error'}
											class:text-warning={row.tone === 'warn'}
										>
											{row.value}
										</span>
									</li>
								{/each}
							</ul>
						</div>

						<div>
							<h3 class="mb-1 text-sm font-semibold">Команды</h3>
							<ul class="m-0 flex list-none flex-col p-0">
								{#each commandRows as row (row.name)}
									{@const Icon = row.icon}
									<li class="border-base-content/10 flex items-start justify-between gap-3 border-b py-2 last:border-b-0">
										<span class="flex min-w-0 items-baseline gap-2">
											<Icon class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
											<span class="text-base-content/60 min-w-0 text-sm leading-snug">{row.name}</span>
										</span>
										<span
											class="shrink-0 text-right text-sm font-semibold tabular-nums"
											class:text-error={row.tone === 'error'}
											class:text-warning={row.tone === 'warn'}
										>
											{row.value}
										</span>
									</li>
								{/each}
							</ul>
						</div>

						<div>
							<h3 class="mb-1 text-sm font-semibold">Система</h3>
							<ul class="m-0 flex list-none flex-col p-0">
								{#each systemRows as row (row.name)}
									{@const Icon = row.icon}
									<li class="border-base-content/10 flex items-start justify-between gap-3 border-b py-2 last:border-b-0">
										<span class="flex min-w-0 items-baseline gap-2">
											<Icon class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
											<span class="text-base-content/60 min-w-0 text-sm leading-snug">{row.name}</span>
										</span>
										<span
											class="shrink-0 text-right text-sm font-semibold tabular-nums"
											class:text-error={row.tone === 'error'}
											class:text-warning={row.tone === 'warn'}
										>
											{row.value}
										</span>
									</li>
								{/each}
							</ul>
						</div>
					</div>

					{#if status.uart.last_parse_error}
						<div class="bg-base-200 border-base-300 rounded-box border p-3 text-xs">
							<div class="mb-1 font-semibold">Последняя ошибка разбора</div>
							<div class="text-base-content/70">
								{status.uart.last_parse_error.error}, {formatAge(status.uart.last_parse_error.age_ms)} назад
							</div>
							<code class="break-all whitespace-pre-wrap">{status.uart.last_parse_error.frame}</code>
						</div>
					{/if}
				{/if}
			{:else}
				<div class="flex flex-wrap items-center gap-2">
					<button class="btn btn-sm" type="button" onclick={loadAll} disabled={loading}>
						<Refresh class="size-4 shrink-0" aria-hidden="true" />
						<span>Обновить</span>
					</button>
					<button class="btn btn-sm btn-danger" type="button" onclick={confirmClear}>
						<Trash class="size-4 shrink-0" aria-hidden="true" />
						<span>Очистить лог</span>
					</button>
					<select class="select select-sm" bind:value={logFilter} aria-label="Фильтр журнала">
						<option value="all">Все уровни</option>
						<option value="warn">WARN и ERROR</option>
						<option value="error">Только ERROR</option>
					</select>
					<span class="text-base-content/60 text-xs">
						{status ? `${status.log.entries}/${status.log.capacity} записей` : ''}
					</span>
				</div>

				{#if loading && !logText}
					<div class="flex items-center gap-2 py-3">
						<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
						<span class="text-base-content/60 text-sm">Загрузка журнала…</span>
					</div>
				{:else}
					<pre
						class="bg-base-200 border-base-300 rounded-box max-h-[60vh] overflow-auto border p-3 text-xs leading-relaxed whitespace-pre-wrap">{filteredLog ||
							'Лог пуст. Подождите событий или проверьте, что прошивка собрана с FT_DEBUG_LOG=1.'}</pre>
				{/if}
			{/if}
		</section>
	</div>
{/if}

<style>
	.btn-danger {
		background-color: var(--color-error);
		color: var(--color-error-content);
	}

	.btn-danger:hover:not(:disabled) {
		background-color: color-mix(in oklab, var(--color-error) 85%, black);
	}
</style>
