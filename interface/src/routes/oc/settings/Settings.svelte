<script lang="ts">
	import MessengerSettings from '$lib/components/OCSettings/MessengerSettings.svelte';
	import HardwareConfigTab from '$lib/components/OCSettings/HardwareConfigTab.svelte';
	import OpenConnectGeneralSettings from '$lib/components/OCSettings/OpenConnectGeneralSettings.svelte';
	import ProfileManager from '$lib/components/profiles/ProfileManager.svelte';
	import { getSubsystemState, setSubsystemState } from '$lib/api/ssvcApi';
	import type { SubsystemsState } from '$lib/types/ssvc';
	import TabbedPage from '$lib/components/ui/TabbedPage.svelte';
	import type { TabItem } from '$lib/components/ui/TabbedPage.svelte';

	type SettingsTabId = keyof SubsystemsState | 'general' | 'profiles' | 'hardware' | 'messengers';

	interface Tab {
		id: SettingsTabId;
		title: string;
		component: any;
		isStatic?: boolean;
		alwaysShow?: boolean;
		noSubsystemToggle?: boolean;
		props?: Record<string, unknown>;
	}

	const SUBSYSTEM_DEFAULTS: SubsystemsState = {
		atm_sensor: false,
		i2c_bus: false,
		settings: false,
		telegram_bot: false,
		vk_bot: false,
		thermal: false
	};

	let subsystemsState = $state<SubsystemsState>({ ...SUBSYSTEM_DEFAULTS });

	let error = $state('');
	let isLoading = $state(true);
	let filteredTabs = $state<Tab[]>([]);

	async function loadAll() {
		error = '';
		try {
			const state = await getSubsystemState();
			if (state) {
				subsystemsState = {
					...SUBSYSTEM_DEFAULTS,
					...state
				};
			}

			filteredTabs = availableTabs.filter((tab) => {
				if (tab.id === 'hardware' || tab.id === 'profiles' || tab.id === 'general') return true;
				if (tab.alwaysShow) return true;
				if (!state) return false;
				return Boolean(state[tab.id as keyof SubsystemsState]);
			});
		} catch (err) {
			error = err instanceof Error ? err.message : 'Ошибка загрузки';
			filteredTabs = availableTabs.filter(
				(tab) => tab.id === 'hardware' || tab.id === 'profiles' || tab.id === 'general' || tab.alwaysShow
			);
		} finally {
			isLoading = false;
		}
	}

	const availableTabs: Tab[] = [
		{
			id: 'general',
			title: 'Общие',
			component: OpenConnectGeneralSettings,
			alwaysShow: true,
			noSubsystemToggle: true
		},
		{
			id: 'profiles',
			title: 'Профили',
			component: ProfileManager,
			isStatic: true
		},
		{
			id: 'hardware',
			title: 'Оборудование',
			component: HardwareConfigTab,
			alwaysShow: true,
			noSubsystemToggle: true,
			props: { onSaved: loadAll }
		},
		{
			id: 'messengers',
			title: 'Мессенджеры',
			component: MessengerSettings,
			alwaysShow: true,
			noSubsystemToggle: true
		}
	];

	$effect(() => {
		void loadAll();
	});

	async function toggleSubsystem(subsystem: keyof typeof subsystemsState): Promise<boolean> {
		try {
			const newState = !subsystemsState[subsystem];
			const success = await setSubsystemState({
				[subsystem]: newState
			});

			if (success) {
				subsystemsState[subsystem] = newState;
				await loadAll();
				return true;
			}
			return false;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Ошибка изменения';
			return false;
		}
	}

	const toggleSubsystemHandler = (subsystem: keyof SubsystemsState) => {
		return async (): Promise<boolean> => {
			try {
				return await toggleSubsystem(subsystem);
			} catch (err) {
				console.error(`Error toggling ${subsystem}:`, err);
				return false;
			}
		};
	};

	function isSubsystemEnabled(id: string): boolean {
		if (id === 'hardware' || id === 'profiles' || id === 'messengers' || id === 'general') return true;

		const key = id as keyof SubsystemsState;
		return subsystemsState[key] ?? false;
	}

	function tabSupportsSubsystemToggle(tab: Tab): boolean {
		return !tab.isStatic && tab.id !== 'hardware' && !tab.noSubsystemToggle;
	}

	/** Вкладки для общей оболочки: пропсы переключателей подсистем меняются вместе с состоянием. */
	const tabItems = $derived(
		filteredTabs.map((tab) => {
			if (tab.id === 'messengers') {
				return {
					id: String(tab.id),
					title: tab.title,
					component: tab.component,
					props: {
						subsystemsState,
						onToggleTelegram: toggleSubsystemHandler('telegram_bot'),
						onToggleVk: toggleSubsystemHandler('vk_bot')
					}
				};
			}
			const baseProps = {
				...tab.props,
				disabled: !isSubsystemEnabled(tab.id),
				onToggle: tabSupportsSubsystemToggle(tab)
					? toggleSubsystemHandler(tab.id as keyof SubsystemsState)
					: undefined
			};
			if (tab.id === 'hardware') {
				return {
					id: String(tab.id),
					title: tab.title,
					component: tab.component,
					props: { ...baseProps, thermalEnabled: subsystemsState.thermal }
				};
			}
			return {
				id: String(tab.id),
				title: tab.title,
				component: tab.component,
				props: baseProps
			};
		})
	);

</script>

{#if isLoading}
	<div class="flex items-center gap-2 py-3">
		<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
		<p class="text-base-content/60 text-sm">Загрузка…</p>
	</div>
{:else if error}
	<p class="text-error text-sm" role="alert">{error}</p>
{:else}
	<TabbedPage
		tabs={tabItems}
		sectionIdPrefix="oc-settings"
		mobileTitle="Open Connect"
		sectionBodyCard={true}
		tabAliases={{ thermal: 'hardware', atm_sensor: 'hardware', sensors: 'hardware' }}
	/>
{/if}
