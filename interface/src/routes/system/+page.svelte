<script lang="ts">
	import { page } from '$app/state';
	import { user } from '$lib/stores/user';
	import SystemStatusTab from './SystemStatusTab.svelte';
	import SystemMetricsTab from './SystemMetricsTab.svelte';
	import SystemCoredumpTab from './SystemCoredumpTab.svelte';
	import SystemDiagnosticsTab from './SystemDiagnosticsTab.svelte';
	import SystemUpdateTab from './SystemUpdateTab.svelte';
	import TabbedPage from '$lib/components/ui/TabbedPage.svelte';
	import type { TabItem } from '$lib/components/ui/TabbedPage.svelte';

	/**
	 * Вкладки системы. Список и набор признаков те же, что в меню: скрытая
	 * вкладка не должна открываться по прямой ссылке `?tab=…`.
	 */
	const visibleTabs = $derived.by((): TabItem[] => {
		const f = page.data.features;
		const adminOk = !f.security || $user.admin;
		const tabs: TabItem[] = [
			{ id: 'status', title: 'Статус системы', component: SystemStatusTab }
		];
		if (f.analytics) {
			tabs.push({ id: 'metrics', title: 'Системный монитор', component: SystemMetricsTab });
		}
		if (f.coredump) {
			tabs.push({ id: 'coredump', title: 'Core dump', component: SystemCoredumpTab });
		}
		if (f.diagnostics && adminOk) {
			tabs.push({ id: 'diagnostics', title: 'Диагностика', component: SystemDiagnosticsTab });
		}
		if ((f.ota || f.upload_firmware || f.download_firmware) && adminOk) {
			tabs.push({ id: 'update', title: 'Обновление системы', component: SystemUpdateTab });
		}
		return tabs;
	});
</script>

<div class="mx-0 my-1 flex min-w-0 flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<TabbedPage tabs={visibleTabs} sectionIdPrefix="system" mobileTitle="Система" />
</div>
