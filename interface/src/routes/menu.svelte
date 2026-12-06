<script lang="ts">
	import { COMPACT_MQ } from '$lib/breakpoints';
	import logo from '$lib/assets/logo.png';
	import Github from '~icons/tabler/brand-github';
	import Discord from '~icons/tabler/brand-discord';
	import Users from '~icons/tabler/users';
	import Settings from '~icons/tabler/settings';
	import Health from '~icons/tabler/stethoscope';
	import Update from '~icons/tabler/refresh-alert';
	import WiFi from '~icons/tabler/wifi';
	import Remote from '~icons/tabler/network';
	import Control from '~icons/tabler/adjustments';
	import DropletCog from '~icons/tabler/droplet-cog';
	import DeviceTabletStar from '~icons/tabler/device-tablet-star';
	import CapStraight from '~icons/tabler/cap-straight';
	import Circuit from '~icons/tabler/circuit-resistor';
	import ClockEdit from '~icons/tabler/clock-edit';
	import Avatar from '~icons/tabler/user-circle';
	import Logout from '~icons/tabler/logout';
	import Copyright from '~icons/tabler/copyright';
	import Telegram from '~icons/tabler/brand-telegram';
	import Metrics from '~icons/tabler/report-analytics';
	import Connected from '~icons/tabler/plug-connected';
	import Book from '~icons/tabler/book';
	import ChevronLeft from '~icons/tabler/chevron-left';
	import ChevronRight from '~icons/tabler/chevron-right';
	import SsvcIcon from '~icons/mdi/snake';
	import Esp from '~icons/mdi/car-esp';
	import Bug from '~icons/tabler/bug';
	import Temperature from '~icons/tabler/temperature';
	import FileText from '~icons/tabler/file-text';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { user } from '$lib/stores/user';
	import { fetchSettings } from '$lib/api/ssvcApi';
	import { hasParallelSettings } from '$lib/utils/parallelSupport';
	import type { Component } from 'svelte';

	let { closeMenu } = $props();
	let isCollapsed = $state(false);
	let isMobile = $state(false);

	const github = { href: 'https://github.com/' + page.data.github, active: true };

	const discord = { href: '.', active: false };

	onMount(() => {
		const mediaQuery = window.matchMedia(COMPACT_MQ);
		const updateMobileState = () => {
			isMobile = mediaQuery.matches;
		};

		updateMobileState();
		mediaQuery.addEventListener('change', updateMobileState);

		return () => {
			mediaQuery.removeEventListener('change', updateMobileState);
		};
	});

	type menuItem = {
		title: string;
		icon: Component;
		href?: string;
		feature: boolean;
		submenu?: subMenuItem[];
	};

	type subMenuItem = {
		title: string;
		icon: Component;
		href: string;
		feature: boolean;
		submenu?: subMenuItem[];
	};

	type MenuNode = { href?: string; submenu?: MenuNode[] };

	/**
	 * Поддержка параллельного отбора контроллером.
	 *
	 * `null` — ещё не знаем (настройки не прочитаны); пункт меню в это время
	 * показывается, чтобы не мигать исчезновением на каждой загрузке. Отдельный
	 * признак нужен потому, что вкладка «Параллельный отбор» скрыта на прошивке
	 * без этих полей, и пункт меню вёл на несуществующий раздел.
	 */
	let parallelSupported = $state<boolean | null>(null);

	onMount(() => {
		let cancelled = false;
		void (async () => {
			try {
				const settings = await fetchSettings();
				if (!cancelled) {
					parallelSupported = settings ? hasParallelSettings(settings) : false;
				}
			} catch {
				// Нет связи с контроллером — не скрываем пункт по ошибке сети.
				if (!cancelled) parallelSupported = null;
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	let menuItems = $state([
		{
			title: 'SSVC',
			icon: SsvcIcon,
			href: '/oc',
			feature: true,
			submenu: [
				{
					title: 'Телеметрия',
					icon: Connected,
					href: '/oc/telemetry',
					feature: true
				},
				{
					title: 'Журналы ректификации',
					icon: FileText,
					href: '/oc/logs',
					feature: true
				},
				{
					title: 'Настройки SSVC',
					icon: Control,
					href: '/oc/ssvc?tab=general',
					feature: true,
					submenu: [
						{
							title: 'Общие',
							icon: Control,
							href: '/oc/ssvc?tab=general',
							feature: true
						},
						{
							title: 'Клапаны',
							icon: DropletCog,
							href: '/oc/ssvc?tab=valve-bandwidth',
							feature: true
						},
						{
							title: 'Параметры отбора',
							icon: ClockEdit,
							href: '/oc/ssvc?tab=speed',
							feature: true
						},
						{
							title: 'Параллельный отбор',
							icon: CapStraight,
							href: '/oc/ssvc?tab=parallel',
							get feature() {
								return parallelSupported !== false;
							}
						}
					]
				},
				{
					title: 'Open Connect',
					icon: Esp,
					href: '/oc/settings',
					feature: true,
					submenu: [
						{
							title: 'Профили',
							icon: DeviceTabletStar,
							href: '/oc/settings?tab=profiles',
							feature: true
						},
						{
							title: 'Оборудование',
							icon: Circuit,
							href: '/oc/settings?tab=hardware',
							feature: true
						},
						{
							title: 'Датчики температуры',
							icon: Temperature,
							href: '/oc/settings?tab=thermal',
							feature: true
						},
						{
							title: 'Мессенджеры',
							icon: Telegram,
							href: '/oc/settings?tab=messengers',
							feature: true
						}
					]
				}
			]
		},
		{
			title: 'Network',
			icon: Remote,
			feature: page.data.features.mqtt || page.data.features.ntp,
			href: '/network'
		},
		{
			title: 'WiFi',
			icon: WiFi,
			feature: true,
			href: '/wifi'
		},
		{
			title: 'Пользователи',
			icon: Users,
			href: '/user',
			feature: page.data.features.security && $user.admin
		},
		{
			title: 'Система',
			icon: Settings,
			feature: true,
			submenu: [
				{
					title: 'Статус системы',
					icon: Health,
					href: '/system?tab=status',
					feature: true
				},
				{
					title: 'Системный монитор',
					icon: Metrics,
					href: '/system?tab=metrics',
					feature: page.data.features.analytics
				},
				{
					title: 'Core Dump',
					icon: Bug,
					href: '/system?tab=coredump',
					feature: page.data.features.coredump
				},
				{
					title: 'Диагностика',
					icon: Bug,
					href: '/system?tab=diagnostics',
					feature:
						page.data.features.diagnostics &&
						(!page.data.features.security || $user.admin)
				},
				{
					title: 'Обновление системы',
					icon: Update,
					href: '/system?tab=update',
					feature:
						(page.data.features.ota ||
							page.data.features.upload_firmware ||
							page.data.features.download_firmware) &&
						(!page.data.features.security || $user.admin)
				}
			]
		},
		{
			title: 'Документация',
			icon: Book,
			href: '/documentation',
			feature: true
		}
	] as menuItem[]);

	/**
	 * Активность пункта считается по URL, а не по `page.data.title`.
	 *
	 * Раньше подсветка искала пункт с тем же заголовком, что у страницы, и
	 * молча не находила его там, где названия расходятся: «Open Connect» на
	 * странице «Настройки Open Connect», «Network» на «Сеть», «Пользователи»
	 * на «Users». В этих разделах не подсвечивалось ничего, а «Настройки SSVC»
	 * подсвечивались — соседние пункты вели себя по-разному.
	 */
	function parseMenuHref(href?: string): { pathname: string; tab: string | null } | null {
		if (!href) return null;
		try {
			const target = new URL(href, 'http://menu.local');
			return { pathname: target.pathname, tab: target.searchParams.get('tab') };
		} catch {
			return null;
		}
	}

	/** `/wifi` покрывает `/wifi/sta`: старые адреса — те же разделы. */
	function isUnderPath(pathname: string, base: string): boolean {
		return pathname === base || pathname.startsWith(base.endsWith('/') ? base : `${base}/`);
	}

	/** Лист активен, когда совпали путь и вкладка (если `?tab=…` указан в ссылке). */
	function isLeafActive(href?: string): boolean {
		const target = parseMenuHref(href);
		if (!target) return false;
		if (!isUnderPath(page.url.pathname, target.pathname)) return false;
		if (target.tab) return page.url.searchParams.get('tab') === target.tab;
		return true;
	}

	/** Ветка активна, если активен ребёнок или открыт её собственный путь. */
	function isNodeActive(node: MenuNode): boolean {
		if (node.submenu?.length) {
			if (node.submenu.some(isNodeActive)) return true;
			const target = parseMenuHref(node.href);
			return !!target && isUnderPath(page.url.pathname, target.pathname);
		}
		return isLeafActive(node.href);
	}

	function openParentDefault(subItem: subMenuItem) {
		const firstChild = subItem.submenu && subItem.submenu[0];
		if (firstChild) {
			goto(firstChild.href);
		} else if (subItem.href) {
			goto(subItem.href);
		}
		closeMenu();
	}

	function openRootDefault(item: menuItem) {
		// Специальный случай: корневой пункт SSVC всегда ведёт в телеметрию
		if (item.title === 'SSVC') {
			goto('/oc/telemetry', { replaceState: true });
			closeMenu();
			return;
		}

		const firstChild = item.submenu && item.submenu[0];
		if (firstChild && firstChild.href) {
			goto(firstChild.href, { replaceState: true });
		} else if (item.href) {
			goto(item.href, { replaceState: true });
		}
		closeMenu();
	}
</script>

<div
	class="bg-base-200 text-base-content flex h-full flex-col duration-200 ease-out max-lg:transition-none lg:transition-[width,padding] {isCollapsed
		? 'w-20 p-2'
		: 'w-80 p-4'}"
>
	<!-- Sidebar content here -->
	<div class="mb-2 flex items-center">
		<a
			href="/"
			class="rounded-box flex items-center hover:scale-[1.02] active:scale-[0.98]"
			onclick={closeMenu}
		>
			<img src={logo} alt="Logo" class="max-h-12 max-w-12 h-auto w-auto object-contain" />
			{#if !isCollapsed}
				<h1 class="px-4 text-2xl font-bold">{page.data.appName}</h1>
			{/if}
		</a>
	</div>
	<ul class="menu w-full rounded-box menu-vertical flex-nowrap overflow-y-auto">
		{#each menuItems as menuItem, i (menuItem.title)}
			{#if menuItem.feature}
				<li>
					{#if isCollapsed}
						<a
							href={menuItem.href}
							class:bg-base-100={isNodeActive(menuItem)}
							class="justify-center px-2"
							title={menuItem.title}
							aria-label={menuItem.title}
							onclick={(event) => {
								event.preventDefault();
								openRootDefault(menuItem);
							}}
						>
							<menuItem.icon class="h-6 w-6" />
						</a>
					{:else if menuItem.submenu}
						<details open={isNodeActive(menuItem)}>
							<summary
								class="text-lg font-bold"
								onclick={() => {
									if (!isMobile) {
										openRootDefault(menuItem);
									}
								}}
							>
								<menuItem.icon class="h-6 w-6" />
								{menuItem.title}
							</summary>
							<ul>
								{#each menuItem.submenu as subMenuItem}
									{#if subMenuItem.feature}
										<li class="hover-bordered">
											{#if subMenuItem.submenu}
												<details open={isNodeActive(subMenuItem)}>
													<summary
														class="text-ml font-bold"
														onclick={() => {
															if (!isMobile) {
																openParentDefault(subMenuItem);
															}
														}}
													>
														<subMenuItem.icon class="h-5 w-5" />
														{subMenuItem.title}
													</summary>
													<ul>
														{#each subMenuItem.submenu as child}
															{#if child.feature}
																<li class="hover-bordered">
																	<a
																		href={child.href}
																		class:bg-base-100={isLeafActive(child.href)}
																		class="text-ml font-bold"
																		onclick={closeMenu}
																		><child.icon class="h-5 w-5" />{child.title}</a
																	>
																</li>
															{/if}
														{/each}
													</ul>
												</details>
											{:else}
												<a
													href={subMenuItem.href}
													class:bg-base-100={isNodeActive(subMenuItem)}
													class="text-ml font-bold"
													onclick={closeMenu}
													><subMenuItem.icon class="h-5 w-5" />{subMenuItem.title}</a
												>
											{/if}
										</li>
									{/if}
								{/each}
							</ul>
						</details>
					{:else}
						<a
							href={menuItem.href}
							class:bg-base-100={isNodeActive(menuItem)}
							class="text-lg font-bold"
							onclick={closeMenu}><menuItem.icon class="h-6 w-6" />{menuItem.title}</a
						>
					{/if}
				</li>
			{/if}
		{/each}
	</ul>

	<div class="flex-col"></div>
	<div class="grow"></div>

	{#if page.data.features.security}
		<div class="flex items-center">
			<Avatar class="h-8 w-8" />
			{#if !isCollapsed}
				<span class="grow px-4 text-xl font-bold">{$user.username}</span>
			{/if}
			<div class="grow"></div>
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="btn btn-ghost"
				onclick={() => {
					user.invalidate();
				}}
			>
				<Logout class="h-8 w-8 rotate-180" />
			</div>
		</div>
	{/if}

	<div class="mb-2 flex justify-center">
		<button
			class="btn btn-ghost btn-sm"
			type="button"
			aria-label={isCollapsed ? 'Expand menu' : 'Collapse menu'}
			onclick={() => (isCollapsed = !isCollapsed)}
		>
			{#if isCollapsed}
				<ChevronRight class="h-5 w-5" />
			{:else}
				<ChevronLeft class="h-5 w-5" />
			{/if}
		</button>
	</div>
	<div class="divider my-0"></div>
	<div class="flex items-center">
		{#if github.active}
			<a href={github.href} class="btn btn-ghost" target="_blank" rel="noopener noreferrer"
				><Github class="h-5 w-5" /></a
			>
		{/if}
		{#if discord.active}
			<a href={discord.href} class="btn btn-ghost" target="_blank" rel="noopener noreferrer"
				><Discord class="h-5 w-5" /></a
			>
		{/if}
		{#if !isCollapsed}
			<div class="inline-flex grow items-center justify-end text-sm">
				<Copyright class="h-4 w-4" /><span class="px-2">{page.data.copyright}</span>
			</div>
		{/if}
	</div>
</div>
