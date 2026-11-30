<script lang="ts">
	import SystemUpdateTab from '../SystemUpdateTab.svelte';

	/**
	 * Адрес `/system/update` оставлен рабочим для старых ссылок: он показывает
	 * ту же вкладку, что `/system?tab=update`. Условия видимости (админ и
	 * признаки прошивки) проверяет сам компонент вкладки.
	 */
</script>

<div class="mx-0 my-1 flex min-w-0 flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<SystemUpdateTab />
</div>
