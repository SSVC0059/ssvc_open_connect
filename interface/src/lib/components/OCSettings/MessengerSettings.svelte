<script lang="ts">
	import { page } from '$app/stores';
	import TelegramSettings from './TelegramSettings.svelte';
	import VkSettings from './VkSettings.svelte';
	import type { SubsystemsState } from '$lib/types/ssvc';

	let {
		subsystemsState,
		onToggleTelegram,
		onToggleVk
	}: {
		subsystemsState: SubsystemsState;
		onToggleTelegram: () => Promise<boolean | void>;
		onToggleVk: () => Promise<boolean | void>;
	} = $props();

	const vkFeature = $derived(
		Boolean(($page.data as { features?: { vk_bot?: boolean } }).features?.vk_bot)
	);
</script>

<div class="flex min-w-0 flex-col gap-5">
	<section class="space-y-3">
		<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">Telegram</h3>
		<TelegramSettings
			subsystemEnabled={subsystemsState.telegram_bot}
			onToggle={onToggleTelegram}
		/>
	</section>

	{#if vkFeature}
		<section class="border-base-content/10 space-y-3 border-t pt-4">
			<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">ВКонтакте</h3>
			<VkSettings disabled={!subsystemsState.vk_bot} onToggle={onToggleVk} />
		</section>
	{/if}
</div>
