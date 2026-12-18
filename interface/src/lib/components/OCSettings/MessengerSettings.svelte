<script lang="ts">
	import { page } from '$app/stores';
	import { readOnly } from '$lib/stores/readOnly';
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
	{#if $readOnly}
		<div class="alert alert-info alert-soft text-sm" role="note" data-testid="messengers-readonly-note">
			<span>
				Режим «Только чтение» ограничивает только запись настроек SSVC. Настройки Telegram и VK
				остаются доступны для изменения и сохранения.
			</span>
		</div>
	{/if}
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
