<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { modals } from 'svelte-modals';
	import { user } from '$lib/stores/user';
	import { page } from '$app/state';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import CPU from '~icons/tabler/cpu';
	import CPP from '~icons/tabler/binary';
	import Power from '~icons/tabler/reload';
	import Sleep from '~icons/tabler/zzz';
	import FactoryReset from '~icons/tabler/refresh-dot';
	import Speed from '~icons/tabler/activity';
	import Flash from '~icons/tabler/device-sd-card';
	import Pyramid from '~icons/tabler/pyramid';
	import Sketch from '~icons/tabler/chart-pie';
	import Folder from '~icons/tabler/folder';
	import Heap from '~icons/tabler/box-model';
	import Cancel from '~icons/tabler/x';
	import Temperature from '~icons/tabler/temperature';
	import Stopwatch from '~icons/tabler/24-hours';
	import SDK from '~icons/tabler/sdk';
	import type { SystemInformation, Analytics } from '$lib/types/models';
	import { socket } from '$lib/stores/socket';
	import { convertSeconds } from '$lib/utils/formatters';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';

	let systemInformation: SystemInformation = $state({
		esp_platform: '',
		firmware_version: '',
		cpu_freq_mhz: 0,
		cpu_type: '',
		cpu_rev: 0,
		cpu_cores: 0,
		sketch_size: 0,
		free_sketch_space: 0,
		sdk_version: '',
		arduino_version: '',
		flash_chip_size: 0,
		flash_chip_speed: 0,
		cpu_reset_reason: '',
		max_alloc_heap: 0,
		psram_size: 0,
		free_psram: 0,
		used_psram: 0,
		free_heap: 0,
		used_heap: 0,
		total_heap: 0,
		min_free_heap: 0,
		core_temp: 0,
		fs_total: 0,
		fs_used: 0,
		uptime: 0
	});

	async function getSystemStatus() {
		try {
			const response = await fetch('/rest/systemStatus', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			systemInformation = await response.json();
		} catch (error) {
			console.error('Ошибка получения состояния системы:', error);
		}
		return systemInformation;
	}

	onMount(() => socket.on('analytics', handleSystemData));

	onDestroy(() => socket.off('analytics', handleSystemData));

	const handleSystemData = (data: Analytics) =>
		(systemInformation = { ...systemInformation, ...data });

	async function postRestart() {
		const response = await fetch('/rest/restart', {
			method: 'POST',
			headers: {
				Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic'
			}
		});
	}

	function confirmRestart() {
		modals.open(ConfirmDialog as any, {
			title: 'Подтверждение перезагрузки',
			message: 'Вы действительно хотите перезагрузить устройство?',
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

	async function postFactoryReset() {
		const response = await fetch('/rest/factoryReset', {
			method: 'POST',
			headers: {
				Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic'
			}
		});
	}

	function confirmReset() {
		modals.open(ConfirmDialog as any, {
			title: 'Подтверждение полного сброса',
			message: 'Вы действительно хотите выполнить полный сброс?',
			labels: {
				cancel: { label: 'Отмена', icon: Cancel },
				confirm: { label: 'Полный сброс', icon: FactoryReset }
			},
			onConfirm: () => {
				modals.close();
				postFactoryReset();
			}
		});
	}

	async function postSleep() {
		const response = await fetch('/rest/sleep', {
			method: 'POST',
			headers: {
				Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic'
			}
		});
	}

	function confirmSleep() {
		modals.open(ConfirmDialog as any, {
			title: 'Confirm Going to Sleep',
			message: 'Are you sure you want to put the device into sleep?',
			labels: {
				cancel: { label: 'Abort', icon: Cancel },
				confirm: { label: 'Sleep', icon: Sleep }
			},
			onConfirm: () => {
				modals.close();
				postSleep();
			}
		});
	}

	type StatusRow = { icon: typeof CPU; name: string; value: string };
	const statusRows = $derived.by((): StatusRow[] => {
		const si = systemInformation;
		const rows: StatusRow[] = [
			{ icon: Stopwatch, name: 'Uptime', value: convertSeconds(si.uptime) },
			{
				icon: Heap,
				name: 'Memory',
				value: si.total_heap
					? `${(((si.total_heap - si.free_heap) / si.total_heap) * 100).toFixed(1)} % of ${Math.round(si.total_heap / 1000).toLocaleString('en-US')} KB (${Math.round(si.free_heap / 1000).toLocaleString('en-US')} KB free, Max alloc ${Math.round(si.max_alloc_heap / 1000).toLocaleString('en-US')} KB)`
					: '—'
			},
			...(si.psram_size
				? [
						{
							icon: Pyramid,
							name: 'PSRAM',
							value: `${((si.used_psram / si.psram_size) * 100).toFixed(1)} % of ${Math.round(si.psram_size / 1000).toLocaleString('en-US')} KB (${Math.round(si.free_psram / 1000).toLocaleString('en-US')} KB free)`
						} as StatusRow
					]
				: []),
			{
				icon: Folder,
				name: 'File System',
				value: si.fs_total
					? `${((si.fs_used / si.fs_total) * 100).toFixed(1)} % of ${Math.round(si.fs_total / 1000).toLocaleString('en-US')} KB (${Math.round((si.fs_total - si.fs_used) / 1000).toLocaleString('en-US')} KB free)`
					: '—'
			},
			{
				icon: Temperature,
				name: 'Core Temperature',
				value: si.core_temp === 53.33 ? 'NaN' : `${si.core_temp.toFixed(2)} °C`
			},
			{ icon: SDK, name: 'SDK Version', value: si.sdk_version },
			{
				icon: Sketch,
				name: 'Sketch Size',
				value: `${Math.round(si.sketch_size / 1000).toLocaleString('en-US')} KB`
			},
			{
				icon: Flash,
				name: 'Flash Chip',
				value: `${Math.round(si.flash_chip_size / 1000000).toLocaleString('en-US')} MB @ ${Math.round(si.flash_chip_speed / 1000000).toLocaleString('en-US')} MHz`
			},
			{
				icon: CPU,
				name: 'CPU',
				value: `${si.cpu_type} Rev ${si.cpu_rev} (${si.cpu_cores} cores) @ ${si.cpu_freq_mhz.toLocaleString('en-US')} MHz`
			},
			{ icon: CPP, name: 'Arduino', value: si.arduino_version },
			{ icon: Speed, name: 'Sketch', value: si.firmware_version }
		];
		return rows;
	});
</script>

<div class="flex min-w-0 flex-col gap-5">
	<section class="flex min-w-0 flex-col gap-1.5">
		<SectionHeading hint="Показания обновляются по мере поступления аналитики">
			Состояние системы
		</SectionHeading>

		{#await getSystemStatus()}
			<div class="flex items-center gap-2 py-3">
				<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
				<span class="text-base-content/60 text-sm">Загрузка состояния…</span>
			</div>
		{:then nothing}
			<!--
				Показания — строки «иконка, подпись, значение». Прежняя сетка
				карточек с шестиугольными масками дублировала одно и то же
				оформление одиннадцать раз и на телефоне растягивалась в столбик.
			-->
			<ul class="m-0 flex list-none flex-col p-0">
				{#each statusRows as row (row.name + row.value)}
					{@const Icon = row.icon}
					<li
						class="border-base-content/10 flex items-start justify-between gap-3 border-b py-2 last:border-b-0"
					>
						<span class="flex min-w-0 items-baseline gap-2">
							<Icon class="text-base-content/40 size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
							<span class="text-base-content/60 min-w-0 text-sm leading-snug">{row.name}</span>
						</span>
						<span class="shrink-0 text-right text-sm font-semibold tabular-nums">{row.value}</span>
					</li>
				{/each}
			</ul>

			{#if !page.data.features.security || $user.admin}
				<div class="flex flex-wrap gap-2 pt-1">
					<button class="btn btn-sm" type="button" onclick={confirmRestart}>
						<Power class="size-4 shrink-0" aria-hidden="true" />
						<span>Перезапустить</span>
					</button>
					<button class="btn btn-sm btn-danger" type="button" onclick={confirmReset}>
						<FactoryReset class="size-4 shrink-0" aria-hidden="true" />
						<span>Сброс настроек</span>
					</button>
				</div>
			{/if}
		{/await}
	</section>
</div>

<style>
	/**
	 * Разрушительная кнопка — локальный класс, а не `btn-error`: глобальный
	 * `.btn` в `+layout.svelte` задаёт `background: none`, и DaisyUI-модификатор
	 * фона не даёт (layout-guide §5.6, §6.1).
	 */
	.btn-danger {
		background-color: var(--color-error);
		color: var(--color-error-content);
	}

	.btn-danger:hover:not(:disabled) {
		background-color: color-mix(in oklab, var(--color-error) 85%, black);
	}
</style>
