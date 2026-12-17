<script lang="ts">
	/**
	 * Оболочка страницы с вкладками на плоской разметке.
	 *
	 * Один компонент на `/system`, `/oc/settings` и `/oc/ssvc`: переключение
	 * вкладки пишется в `?tab=`, выбранная вкладка восстанавливается из URL,
	 * а на узком экране все разделы идут подряд (`SettingsMobileScroll`) с
	 * прокруткой к разделу из ссылки. Раньше эта логика была скопирована в
	 * каждую страницу, и они расходились в поведении.
	 */
	import { browser } from '$app/environment';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import type { Component } from 'svelte';
	import { MOBILE_MQ } from '$lib/breakpoints';
	import SettingsMobileScroll from '$lib/components/settings-layout/SettingsMobileScroll.svelte';
	import Reload from '~icons/tabler/reload';

	export type TabItem = {
		id: string;
		title: string;
		component: Component<any>;
		/** Пропсы компонента вкладки; меняются вместе с данными страницы. */
		props?: Record<string, unknown>;
	};

	interface Props {
		tabs: TabItem[];
		/** `id` из адреса (`?tab=…`) пишется в URL при переключении. */
		sectionIdPrefix: string;
		/** Заголовок на узком экране: там вкладок нет, разделы идут подряд. */
		mobileTitle?: string;
		/** Кнопка «Обновить» на узком экране (та же, что на широком). */
		onRefresh?: () => void;
		/** Карточка вокруг тела секции на телефоне. */
		sectionBodyCard?: boolean;
		/** Старые id вкладок → новые (совместимость ссылок и закладок). */
		tabAliases?: Record<string, string>;
	}

	let {
		tabs,
		sectionIdPrefix,
		mobileTitle,
		onRefresh,
		sectionBodyCard = false,
		tabAliases = {}
	}: Props = $props();

	const tabFromUrl = $derived(page.url.searchParams.get('tab'));

	/** Индекс выбранной вкладки; `0`, если в URL нет или неизвестный `tab`. */
	const activeIndex = $derived.by(() => {
		const raw = tabFromUrl;
		if (!raw || tabs.length === 0) return 0;
		const id = tabAliases[raw] ?? raw;
		const index = tabs.findIndex((tab) => tab.id === id);
		return index === -1 ? 0 : index;
	});

	const activeTab = $derived(tabs[activeIndex]);

	// Неизвестный `tab` в адресе не должен оставлять на экране «пустую» вкладку —
	// убираем параметр, чтобы адрес соответствовал показанному.
	$effect(() => {
		const raw = tabFromUrl;
		if (!raw || tabs.length === 0) return;
		const id = tabAliases[raw] ?? raw;
		if (tabs.some((tab) => tab.id === id)) return;
		goto(`?`, { replaceState: true, keepFocus: true, noScroll: true });
	});

	// Ссылка на конкретный раздел в мобильной раскладке: прокручиваем к нему,
	// иначе пользователь видит начало списка и не понимает, куда вела ссылка.
	$effect(() => {
		const raw = tabFromUrl;
		if (!browser || !raw || tabs.length === 0) return;
		const id = tabAliases[raw] ?? raw;
		if (!tabs.some((tab) => tab.id === id)) return;
		void tick().then(() => {
			let isMobile = false;
			try {
				isMobile = window.matchMedia(MOBILE_MQ).matches;
			} catch {
				return;
			}
			if (!isMobile) return;
			const el = document.getElementById(`${sectionIdPrefix}-section-${id}`);
			el?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
		});
	});

	function selectTab(index: number) {
		const tab = tabs[index];
		if (!tab) return;
		goto(`?tab=${tab.id}`, { replaceState: true, keepFocus: true, noScroll: true });
	}

	/** Нормализованный id вкладки: старый alias превращается в новый id. */
	const normalizedTabFromUrl = $derived(
		tabFromUrl ? (tabAliases[tabFromUrl] ?? tabFromUrl) : null
	);

	const mobileItems = $derived(
		tabs.map((tab) => ({
			id: tab.id,
			title: tab.title,
			component: tab.component,
			props: tab.props ?? {}
		}))
	);
</script>

<!-- Широкий экран: радио-вкладки DaisyUI, содержимое одной выбранной -->
<div class="hidden min-w-0 md:block">
	<div class="tabs tabs-lift tabs-md w-full" role="tablist" aria-label={mobileTitle ?? 'Разделы'}>
		{#each tabs as tab, index (tab.id)}
			<input
				type="radio"
				name="{sectionIdPrefix}_tabs"
				role="tab"
				class="tab flex-1 whitespace-nowrap text-base font-semibold"
				aria-label={tab.title}
				checked={index === activeIndex}
				onchange={() => selectTab(index)}
			/>
			<div role="tabpanel" class="tab-content mt-4 w-full">
				{#if index === activeIndex && activeTab}
					{@const Current = activeTab.component}
					<Current {...(activeTab.props ?? {})} />
				{/if}
			</div>
		{/each}
	</div>

	{#if onRefresh}
		<div class="mt-6 flex justify-center">
			<button
				type="button"
				class="btn btn-sm btn-refresh"
				title="Перезагрузить настройки"
				onclick={onRefresh}
			>
				<Reload class="size-4 shrink-0" aria-hidden="true" />
				<span>Обновить</span>
			</button>
		</div>
	{/if}
</div>

<!-- Узкий экран: разделы подряд, прокручивается страница -->
<div class="flex w-full flex-col md:hidden">
	<SettingsMobileScroll
		items={mobileItems}
		{sectionIdPrefix}
		tabFromUrl={normalizedTabFromUrl}
		pageTitle={mobileTitle}
		{onRefresh}
		{sectionBodyCard}
	/>
</div>

<style>
	/**
	 * «Обновить» — информационная кнопка, а не главное действие страницы:
	 * `btn-primary` конкурировал бы с кнопками сохранения внутри вкладок.
	 * Цвет — токен темы, а не `oklch(1 0 0)` (layout-guide §2.1).
	 */
	.btn-refresh {
		background-color: var(--color-info);
		color: var(--color-info-content);
		border: none;
	}

	.btn-refresh:hover:not(:disabled) {
		opacity: 0.9;
	}
</style>
