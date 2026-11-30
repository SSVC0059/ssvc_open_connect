<script lang="ts">
	import type { PageData } from './$types';
	import Ssvc from './Ssvc.svelte';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
</script>

<!--
	Отступы страницы: на телефоне горизонтальный padding, с `sm` — внешние
	поля. Без `px-*` на узком экране содержимое прилипало к краям: обёртка
	других страниц использует `mx-0`, но у них внутри свои карточки с
	padding, а здесь плоская разметка без карточек.
	`sm:my-4` вместо `sm:my-8` — на больших экранах 2rem сверху и снизу
	отъедали высоту у схемы.
-->
<div class="mx-0 my-1 flex flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<Ssvc />
</div>
