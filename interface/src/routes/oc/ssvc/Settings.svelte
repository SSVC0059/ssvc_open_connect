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
	import FlowSettings from '$lib/components/SsvcSettings/FlowSettings.svelte';
	import {
		isReadonlySetting,
		type SettingsCapabilities
	} from '$lib/utils/settingCapabilities';
	import { readOnly, readOnlyInitialized, refreshReadOnlyState } from '$lib/stores/readOnly';
	import TabbedPage from '$lib/components/ui/TabbedPage.svelte';
	import type { TabItem } from '$lib/components/ui/TabbedPage.svelte';

	let ssvcSettings = $state<SsvcSettings | null>();
	// Пока режим «Только чтение» не перечитан с контроллера, поля не показываем:
	// иначе при прямом открытии страницы они на мгновение доступны для правки.
	let readOnlyChecked = $state(false);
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
	/** Внутренний реестр редактируемости настроек из `/rest/oc/info`. */
	let settingsCapabilities = $state<SettingsCapabilities | null>(null);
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
		settingsCapabilities = info?.oc?.settings ?? null;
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
		if ($readOnly) {
			notifications.warning(
				'Режим «Только чтение»: отправка настроек SSVC запрещена',
				5000
			);
			return;
		}
		// Поле, для которого прошивка не принимает SET, не отправляем и здесь:
		// интерфейс показывает его справочно, а не как редактируемое.
		if (isReadonlySetting(field, settingsCapabilities)) {
			return;
		}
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

	const availableTabs = $derived(computeTabs(ssvcSettings, firmwareMode, $readOnly));

	function computeTabs(
		settings: SsvcSettings | null | undefined,
		mode: string | undefined,
		isReadOnly: boolean
	): Tab[] {
		if (!settings) return [];

		// Клапаны, параметры отбора и параллельный отбор — одна вкладка
		// «Отбор»: раньше это были три вкладки, две из которых содержали по
		// нескольку полей. Внутри подсекции сохраняют отдельные data-setting.
		return [
			{
				id: 'general',
				title: 'Общие',
				component: GeneralSettings,
				props: {
					settings,
					onSave: saveChanges,
					apiFeatures,
					isSupportRelease,
					tp1Target,
					firmwareMode,
					readOnly: isReadOnly
				}
			},
			{
				id: 'flow',
				title: 'Отбор',
				component: FlowSettings,
				props: { settings, onSave: saveChanges, firmwareMode, readOnly: isReadOnly }
			}
		];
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

	// Общий опрос в layout мог получить валидный режим после ошибки этого экрана.
	$effect(() => {
		if ($readOnlyInitialized) {
			readOnlyChecked = true;
		}
	});

	$effect(() => {
		// Сброс кеша /rest/oc/info (переподключение) должен перечитать гейты
		// возможностей API, иначе они останутся от прошлого подключения.
		void $infoCacheVersion;
		// Режим «Только чтение» могли переключить в другой вкладке — уточняем
		// состояние перед отрисовкой полей.
		readOnlyChecked = false;
		// Только валидный ответ о режиме открывает редакторы: ошибка запроса
		// означает «режим неизвестен», а не «запись разрешена».
		void refreshReadOnlyState().then((valid) => {
			if (valid) readOnlyChecked = true;
		});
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

{#if !ssvcSettings || !readOnlyChecked}
	<div class="flex items-center gap-2 py-3">
		<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
		<p class="text-base-content/60 text-sm">Загрузка настроек SSVC…</p>
	</div>
{:else}
	{#if $readOnly}
		<div class="alert alert-warning alert-soft mb-4 text-sm" role="status">
			<span>
				Режим «Только чтение»: отправка команд SET в SSVC запрещена, настройки доступны
				только для просмотра. Отключить режим можно в
				<a class="link" href="/oc/settings?tab=general">настройках Open Connect → Общие</a>.
			</span>
		</div>
	{/if}
	<TabbedPage
		tabs={tabItems}
		sectionIdPrefix="oc-ssvc"
		mobileTitle="Настройки SSVC"
		onRefresh={loadSsvcSettings}
		sectionBodyCard={true}
		tabAliases={{ 'valve-bandwidth': 'flow', speed: 'flow', parallel: 'flow' }}
	/>
{/if}
