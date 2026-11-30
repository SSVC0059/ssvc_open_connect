<script lang="ts">
	import SystemStatusTab from '../SystemStatusTab.svelte';

	/**
	 * Адрес `/system/status` оставлен рабочим для старых ссылок и закладок:
	 * он показывает ту же вкладку, что `/system?tab=status`. Раньше здесь
	 * лежала отдельная копия экрана на легаси-стилях, и правки приходилось
	 * делать дважды.
	 */
</script>

<div class="mx-0 my-1 flex min-w-0 flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<SystemStatusTab />
</div>
