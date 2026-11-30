<script lang="ts">
	import MqttSettings from './MqttSettings.svelte';
	import NtpSettings from './NtpSettings.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
</script>

<!--
	Отступы страницы: на телефоне горизонтальный padding, с `sm` — внешние поля.
	Плоская разметка без карточки-обёртки, поэтому без `px-3` содержимое
	прилипало бы к краям экрана (layout-guide §6.9).
-->
<div class="mx-0 my-1 flex min-w-0 flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<!-- Заголовок страницы показан в статусбаре — здесь только для структуры документа. -->
	<h1 class="sr-only">Сеть</h1>

	<!--
		Две независимые подсистемы рядом на широком экране. `items-start` не
		растягивает короткую колонку NTP по высоте MQTT, `min-w-0` даёт сетке
		сжиматься на телефоне без горизонтальной прокрутки (layout-guide §1).
	-->
	<div class="grid min-w-0 items-start gap-5 lg:grid-cols-2">
		<section class="flex min-w-0 flex-col gap-5">
			<SectionHeading hint="Публикация данных в брокер">MQTT</SectionHeading>
			<MqttSettings />
		</section>

		<section class="flex min-w-0 flex-col gap-5">
			<SectionHeading hint="Синхронизация времени">NTP</SectionHeading>
			<NtpSettings />
		</section>
	</div>
</div>
