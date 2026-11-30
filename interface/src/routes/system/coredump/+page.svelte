<script lang="ts">
	import SystemCoredumpTab from '../SystemCoredumpTab.svelte';

	/**
	 * Адрес `/system/coredump` оставлен рабочим для старых ссылок: он показывает
	 * ту же вкладку, что `/system?tab=coredump`, без второй копии разметки.
	 */
</script>

<div class="mx-0 my-1 flex min-w-0 flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<SystemCoredumpTab />
</div>
