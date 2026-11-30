<script lang="ts">
	import type { PageData } from './$types';
	import RectificationLogs from './RectificationLogs.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<!--
	Отступы страницы: на телефоне горизонтальный padding, с `sm` — внешние
	поля. Плоская разметка без карточки-обёртки, поэтому без `px-3` содержимое
	прилипало бы к краям экрана (layout-guide §6.9).
-->
<div class="mx-0 my-1 flex flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<RectificationLogs />
</div>
