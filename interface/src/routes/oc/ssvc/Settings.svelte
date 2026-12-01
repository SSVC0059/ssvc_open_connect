<script lang="ts">
	import type { OcApiFeature, SsvcSettings } from '$lib/types/ssvc';
	import {
		fetchSettings,
		fetchTelemetry,
		getInfo,
		updateSetting,
		infoCacheVersion
	} from '$lib/api/ssvcApi';
	import { notifications } from '$lib/components/toasts/notifications';
	import { getActiveProfile, saveCurrentSettingsToProfile } from '$lib/api/Profiles';
	import GeneralSettings from '$lib/components/SsvcSettings/GeneralSettings.svelte';
	import ValveBandwidth from '$lib/components/SsvcSettings/ValveBandwidth.svelte';
	import SpeedSettings from '$lib/components/SsvcSettings/SpeedSettings.svelte';
	import ParallelValve from '$lib/components/SsvcSettings/ParallelValve.svelte';
	import { hasParallelSettings } from '$lib/utils/parallelSupport';
	import TabbedPage from '$lib/components/ui/TabbedPage.svelte';
	import type { TabItem } from '$lib/components/ui/TabbedPage.svelte';

	let ssvcSettings = $state<SsvcSettings | null>();
	// Возможности API подключённого контроллера: по ним поля, появившиеся в
	// новых версиях API, показываются неактивными с пояснением.
	let apiFeatures = $state<OcApiFeature[]>([]);
	// Признак ветки прошивки: «Сброс и снижение» есть только у прошивки
	// с подголовниками. undefined — старая прошивка openConnect, поля нет.
	let isSupportRelease = $state<boolean | undefined>(undefined);
	/**
	 * Ветка прошивки контроллера (`ssvc.mode` в `/rest/oc/info`): 2.3.* —
	 * подголовники, 2.2.* — хвосты. По ней скрываются этапы, которых у
	 * контроллера нет; наличие поля в настройках — не признак.
	 */
	let firmwareMode = $state<string | undefined>(undefined);
	// Текущая целевая ТД1 из телеметрии: панель защиты показывает реальные
	// пороги остановки/предекремента. null — данных ещё нет (панель покажет
	// «Т + гистерезис» вместо точной температуры).
	let tp1Target = $state<number | null>(null);
	// Защита от гонок: устаревший ответ не должен перезаписать свежий.
	let tp1RequestId = 0;


	const loadSsvcSettings = async () => {
		try {
			ssvcSettings = await fetchSettings();
		} catch (err) {
			if (err instanceof Error) {
				console.error(err);
			}
		}
		// Панель «Защита от стопа» показывает пороги по текущей Т отбора:
		// перечитываем её вместе с настройками, в том числе по кнопке «Обновить».
		await loadTp1Target();
	};

	const loadApiFeatures = async () => {
		const info = await getInfo();
		apiFeatures = info?.oc.api_features ?? [];
		isSupportRelease = info?.oc.is_support_release;
		firmwareMode = info?.ssvc?.mode;
	};

	/** Целевая ТД1 для панели защиты; устаревшие ответы отбрасываются. */
	const loadTp1Target = async () => {
		const requestId = ++tp1RequestId;
		try {
			const response = await fetchTelemetry();
			if (requestId === tp1RequestId) {
				tp1Target = response?.telemetry?.tp1_target ?? null;
			}
		} catch {
			// Панель в этом случае объясняет пороги формулой; ошибку не показываем.
			if (requestId === tp1RequestId) tp1Target = null;
		}
	};

	/**
	 * При загрузке настройки применяются из активного профиля
	 * (`ProfileService` → `SsvcSettings::onProfileApply`). Если изменить только
	 * текущие настройки, после перезагрузки профиль вернёт прежние значения.
	 * Сохраняем в профиль весь текущий снимок: иначе его устаревшие поля
	 * (например, formula=0) перезапишут только что изменённые настройки.
	 */
	async function persistActiveProfile(): Promise<boolean> {
		try {
			const active = (await getActiveProfile()) as unknown as { id?: string } | null;
			const id = active?.id;
			if (id == null) return false;
			return await saveCurrentSettingsToProfile(String(id));
		} catch (err) {
			console.error('Не удалось сохранить настройки в активный профиль', err);
			return false;
		}
	}

	async function saveChanges(field: string, value: unknown) {
		const result = await updateSetting(field, value);
		if (result) {
			notifications.success('Настройка сохранена', 5000);
			const persisted = await persistActiveProfile();
			if (!persisted) {
				notifications.warning(
					'Настройка применена, но не сохранена в активный профиль: после перезагрузки вернётся прежнее значение',
					7000
				);
			}
			await loadSsvcSettings();
		} else {
			notifications.error('Ошибка сохранения настроек', 5000);
		}
	}

	interface Tab {
		id: string;
		title: string;
		component: any;
		props: Record<string, unknown>;
	}

	const availableTabs = $derived(computeTabs(ssvcSettings, firmwareMode));

	function computeTabs(settings: SsvcSettings | null | undefined, mode: string | undefined): Tab[] {
		if (!settings) return [];

		const tabs: Tab[] = [
			{
				id: 'general',
				title: 'Общие',
				component: GeneralSettings,
				props: { settings, onSave: saveChanges, apiFeatures, isSupportRelease, tp1Target, firmwareMode }
			},
			{
				id: 'valve-bandwidth',
				title: 'Клапаны',
				component: ValveBandwidth,
				props: { settings, onSave: saveChanges }
			},
			{
				id: 'speed',
				title: 'Параметры отбора',
				component: SpeedSettings,
				props: { settings, onSave: saveChanges, firmwareMode }
			}
		];

		if (hasParallelSettings(settings)) {
			tabs.push({
				id: 'parallel',
				title: 'Параллельный отбор',
				component: ParallelValve,
				props: { settings, onSave: saveChanges, firmwareMode }
			});
		}

		return tabs;
	}

	/**
	 * Вкладки для общей оболочки `TabbedPage`: первая из них — «Общие», дальше
	 * список зависит от поддержки параллельного отбора прошивкой.
	 */
	const tabItems = $derived(
		availableTabs.map((tab) => ({
			id: tab.id,
			title: tab.title,
			component: tab.component,
			props: tab.props as Record<string, unknown>
		}))
	);

	$effect(() => {
		// Сброс кеша /rest/oc/info (переподключение) должен перечитать гейты
		// возможностей API, иначе они останутся от прошлого подключения.
		void $infoCacheVersion;
		// Новое поколение контроллера: старый target к новым порогам не применять.
		tp1Target = null;
		tp1RequestId += 1;
		loadSsvcSettings();
		// Возможности API и признак ветки прошивки нужны для гейта полей,
		// появившихся в новых версиях API (см. GeneralSettings).
		loadApiFeatures();

		// Т отбора для панели защиты могла измениться после запуска процесса:
		// обновляем её, не дожидаясь ручного «Обновить».
		const tp1Interval = setInterval(() => loadTp1Target(), 5000);
		return () => {
			clearInterval(tp1Interval);
			// Незавершённое чтение не должно применить target после ухода со страницы.
			tp1RequestId += 1;
		};
	});

</script>

{#if !ssvcSettings}
	<div class="flex items-center gap-2 py-3">
		<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
		<p class="text-base-content/60 text-sm">Загрузка настроек SSVC…</p>
	</div>
{:else}
	<TabbedPage
		tabs={tabItems}
		sectionIdPrefix="oc-ssvc"
		mobileTitle="Настройки SSVC"
		onRefresh={loadSsvcSettings}
		sectionBodyCard={true}
	/>
{/if}
