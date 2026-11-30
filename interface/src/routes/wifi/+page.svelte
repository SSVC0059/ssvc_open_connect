<script lang="ts">
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import ChevronDown from '~icons/tabler/chevron-down';
	import StaSettings from './StaSettings.svelte';
	import ApSettings from './ApSettings.svelte';

	/**
	 * Раскрытие секций живёт здесь, а не в компонентах: кнопки «Подробнее» и
	 * «Показать настройки» стоят в заголовках колонок. Иначе они оказывались на
	 * разной высоте — колонки разной длины, — и экран выглядел перекошенным.
	 * Выравнивать сами колонки по высоте нельзя: под короткой осталась бы
	 * пустая полоса (layout-guide §6.6).
	 */
	let staDetailsOpen = $state(false);
	let staSettingsOpen = $state(false);
	let apSettingsOpen = $state(false);
</script>

<!--
	Две независимые колонки: станция и точка доступа опрашиваются своими
	таймерами, поэтому сетка `items-start` — короткая колонка не растягивается
	под высокого соседа (layout-guide §6.6). На телефоне колонки идут друг под
	другом, заголовки разделов больше не дублируют общий `<h1>` страницы.
-->
<div class="mx-0 my-1 flex min-w-0 flex-col px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
	<div class="grid min-w-0 items-start gap-5 lg:grid-cols-2">
		<section class="flex min-w-0 flex-col gap-2">
			<!--
				«Подробнее» — действие в строке заголовка: детали подключения
				раскрываются внутри StaSettings, но кнопка стоит наверху, чтобы
				не появлялась ещё одна строка между колонками.
			-->
			<SectionHeading hint="Подключение к точке доступа">
				WiFi Status
				{#snippet actions()}
					<button
						type="button"
						class="btn btn-ghost btn-xs gap-1"
						aria-expanded={staDetailsOpen}
						onclick={() => (staDetailsOpen = !staDetailsOpen)}
					>
						<span>{staDetailsOpen ? 'Свернуть' : 'Подробнее'}</span>
						<ChevronDown
							class="size-3.5 shrink-0 transition-transform duration-200 {staDetailsOpen
								? 'rotate-180'
								: ''}"
							aria-hidden="true"
						/>
					</button>
				{/snippet}
			</SectionHeading>

			<StaSettings bind:detailsOpen={staDetailsOpen} bind:settingsOpen={staSettingsOpen} />

			<SectionHeading
				level={3}
				expanded={staSettingsOpen}
				onToggle={() => (staSettingsOpen = !staSettingsOpen)}
			>
				Параметры сети
			</SectionHeading>
		</section>

		<section class="flex min-w-0 flex-col gap-2">
			<SectionHeading hint="Собственная точка доступа">Access Point</SectionHeading>

			<ApSettings bind:settingsOpen={apSettingsOpen} />

			<SectionHeading
				level={3}
				expanded={apSettingsOpen}
				onToggle={() => (apSettingsOpen = !apSettingsOpen)}
			>
				Параметры точки доступа
			</SectionHeading>
		</section>
	</div>
</div>
