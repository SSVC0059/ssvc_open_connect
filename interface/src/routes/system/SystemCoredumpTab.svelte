<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { user } from '$lib/stores/user';
	import CoreDump from '~icons/tabler/bug';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';

	let coreDumpBlob: Blob | null = $state(null);
	let errorMessage: string | null = $state(null);

	onMount(async () => {
		try {
			const response = await fetch('/rest/coreDump', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/octet-stream'
				}
			});
			if (response.ok) {
				coreDumpBlob = await response.blob();
			} else {
				errorMessage = 'No core dump available.';
			}
		} catch (e) {
			errorMessage = 'No core dump available.';
		}
	});

	function downloadCoreDump() {
		if (coreDumpBlob) {
			const url = URL.createObjectURL(coreDumpBlob);
			const a = document.createElement('a');
			a.href = url;
			a.download = 'coredump.bin';
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			// Defer revoke: browsers may cancel an in-flight download if the blob URL is
			// revoked synchronously right after a.click().
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		}
	}
</script>

<div class="flex min-w-0 max-w-3xl flex-col gap-5">
	<section class="flex min-w-0 flex-col gap-2">
		<SectionHeading>Дамп ядра</SectionHeading>

		<p class="text-base-content/60 text-sm leading-snug">
			Последний дамп памяти устройства — моментальный снимок памяти в момент сбоя. Информация
			полезна для отладки; после успешного скачивания дамп на контроллере стирается, чтобы старые
			падения не путались с новыми.
		</p>

		{#if coreDumpBlob}
			<button class="btn btn-primary btn-sm self-start" type="button" onclick={downloadCoreDump}>
				<CoreDump class="size-4 shrink-0" aria-hidden="true" />
				<span>Скачать дамп ядра (coredump.bin)</span>
			</button>
		{:else if errorMessage}
			<p class="text-error text-sm" role="alert">{errorMessage}</p>
		{:else}
			<div class="flex items-center gap-2 py-1">
				<span class="loading loading-spinner loading-xs text-primary" aria-hidden="true"></span>
				<span class="text-base-content/60 text-sm">Загрузка дампа ядра…</span>
			</div>
		{/if}
	</section>
</div>
