<script lang="ts">
	import { page } from '$app/state';
	import { user } from '$lib/stores/user';
	import GithubFirmwareManager from './update/GithubFirmwareManager.svelte';
	import UploadFirmware from './update/UploadFirmware.svelte';
</script>

<!--
	Полная ширина вкладки: `max-w-3xl` оставлял справа пустые поля в
	пол-экрана, а таблица релизов — узкая колонка посреди страницы.
-->
<div class="flex min-w-0 flex-col gap-6">
	{#if page.data.features.download_firmware && (!page.data.features.security || $user.admin)}
		<GithubFirmwareManager />
	{/if}

	{#if page.data.features.upload_firmware && (!page.data.features.security || $user.admin)}
		<UploadFirmware />
	{/if}
</div>
