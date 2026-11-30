<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import SystemMetricsTab from '../SystemMetricsTab.svelte';

	/**
	 * Адрес `/system/metrics` оставлен рабочим для старых ссылок: он показывает
	 * ту же вкладку, что `/system?tab=metrics`. Отдельная копия экрана на
	 * легаси-стилях удалена — источником истины стала вкладка.
	 */
	if (!page.data.features.analytics && !page.data.features.battery) {
		goto('/');
	}
</script>

<div class="mx-0 my-1 flex min-w-0 flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<SystemMetricsTab />
</div>
