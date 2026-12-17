<script lang="ts">
	/**
	 * Вкладка «Отбор»: пропускная способность клапанов, параметры отбора по
	 * этапам и параллельный отбор в одном разделе.
	 *
	 * Раньше это были три отдельные вкладки, две из которых содержали по
	 * несколько полей. Объединение уменьшает число вкладок и держит все
	 * параметры отбора рядом; каждая подсекция сохраняет собственные
	 * `data-setting` и отдельные запросы `PUT /rest/settings`.
	 */
	import ValveBandwidth from './ValveBandwidth.svelte';
	import SpeedSettings from './SpeedSettings.svelte';
	import ParallelValve from './ParallelValve.svelte';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { hasParallelSettings } from '$lib/utils/parallelSupport';

	let {
		settings,
		onSave,
		firmwareMode = undefined,
		readOnly = false
	} = $props<{
		settings: SsvcSettings;
		onSave: (field: string, value: unknown) => void;
		firmwareMode?: string;
		readOnly?: boolean;
	}>();
</script>

{#if settings}
	<div class="flex min-w-0 flex-col gap-6">
		<ValveBandwidth {settings} {onSave} {readOnly} />

		<section class="border-base-content/10 flex min-w-0 flex-col gap-4 border-t pt-5">
			<header>
				<h3 class="text-lg font-semibold">Параметры отбора по этапам</h3>
				<p class="text-base-content/60 text-sm">
					Время открытия клапана и период ШИМ для голов, тела и подголовников или хвостов
				</p>
			</header>
			<SpeedSettings {settings} {onSave} {firmwareMode} {readOnly} />
		</section>

		{#if hasParallelSettings(settings)}
			<section class="border-base-content/10 flex min-w-0 flex-col gap-4 border-t pt-5">
				<header>
					<h3 class="text-lg font-semibold">Параллельный отбор</h3>
					<p class="text-base-content/60 text-sm">
						Дополнительный клапан, работающий параллельно основному
					</p>
				</header>
				<ParallelValve {settings} {onSave} {firmwareMode} {readOnly} />
			</section>
		{/if}
	</div>
{/if}
