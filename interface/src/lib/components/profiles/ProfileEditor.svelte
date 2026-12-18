<script lang="ts">
	import { createDefaultProfile, DistillationCycleModel } from '$lib/actions/DistillationCycleModel';
	import { getProfileContent } from '$lib/api/Profiles';
	import { fetchSettings } from '$lib/api/ssvcApi';
	import { normalizeFormulaStartTemp } from '$lib/actions/rectificationRules';
	import type { Profile, SsvcSettings } from '$lib/types/ssvc';
	import type { RectificationProfile } from '@ssvc/rectification';
	import { page } from '$app/state';
	import { readOnly } from '$lib/stores/readOnly';
	import ProfileOpenConnectRelayTab from './ProfileOpenConnectRelayTab.svelte';
	import ProfileCalculator from './calculator/ProfileCalculator.svelte';
	import { buildWizardPayload } from './calculator/calculatorSave';

	let {
		profileInfo,
		onSave,
		onCancel
	} = $props<{
		profileInfo: Profile;
		onSave: (profile: Profile) => void;
		onCancel: () => void;
	}>();

	const model = new DistillationCycleModel();

	// sourceProfile содержит все редактируемые поля профиля.
	// createDefaultProfile() — дефолт модели (RectificationProfile): id/name/createdAt
	// и analytics добавятся после загрузки/расчёта.
	let sourceProfile = $state<Profile>(createDefaultProfile() as unknown as Profile);
	// profile нужен для вкладки «Реле OC»: кнопка сохранения активна только у
	// выполнимого плана.
	let profile = $derived(model.calculateProcess(sourceProfile as unknown as RectificationProfile));

	/**
	 * Черновик мастера → `sourceProfile`.
	 *
	 * Вкладка «Реле OC» видит те же значения и правила реле, что и мастер.
	 */
	function handleWizardDraft(draft: RectificationProfile): void {
		sourceProfile = draft as Profile;
	}

	/**
	 * Сохранение из мастера: черновик + вычисленные моделью `ssvcSettings`.
	 *
	 * `analytics` и устаревшие `virtual_bw_*` в профиль не пишутся; `id`,
	 * `name`, `createdAt` и правила реле мастер не редактирует — их берём из
	 * исходного профиля, чтобы сохранение их не потеряло.
	 */
	function handleWizardSave(draft: RectificationProfile): void {
		const calculated = model.calculateProcess(draft);
		onSave(
			buildWizardPayload(calculated, {
				id: profileInfo.id,
				name: profileInfo.name,
				createdAt: profileInfo.createdAt,
				openConnectRelayRules: sourceProfile.openConnectRelayRules
			})
		);
	}

	let isLoading = $state(true);
	let editorTab = $state<'process' | 'relays'>('process');
	const showRelayTab = $derived(
		!!(page.data as { features?: Record<string, unknown> }).features?.openConnectUserRelays
	);

	/**
	 * Текущие настройки SSVC нужны только в режиме «Только чтение»: мастер
	 * считает профиль по модели, и без фактических значений контроллера
	 * не видно, что они отличаются от расчётных.
	 */
	let currentSsvcSettings = $state<SsvcSettings | null>(null);
	let currentSsvcLoading = $state(false);
	let currentSsvcRequestId = 0;

	async function loadCurrentSsvc(): Promise<void> {
		const requestId = ++currentSsvcRequestId;
		currentSsvcLoading = true;
		try {
			const settings = await fetchSettings();
			if (requestId !== currentSsvcRequestId) return;
			currentSsvcSettings = settings ?? null;
		} catch (err) {
			if (requestId !== currentSsvcRequestId) return;
			currentSsvcSettings = null;
			console.error('Не удалось загрузить текущие настройки SSVC', err);
		} finally {
			if (requestId === currentSsvcRequestId) {
				currentSsvcLoading = false;
			}
		}
	}

	$effect(() => {
		if ($readOnly) {
			void loadCurrentSsvc();
		} else {
			currentSsvcRequestId += 1;
			currentSsvcSettings = null;
			currentSsvcLoading = false;
		}
	});

	async function loadProfile(id: string) {
		isLoading = true;
		try {
			const rawProfile = await getProfileContent(id);
			if (rawProfile) {
				// getProfileContent уже возвращает normalizeProfile(...)
				// Старые профили хранят formula_start_temp = 0: прошивка зажала бы
				// его в 84 °C. Показываем и сохраняем 84 °C, чтобы 0 не уходил
				// обратно в профиль.
				rawProfile.ssvcSettings.formula_start_temp = normalizeFormulaStartTemp(
					rawProfile.ssvcSettings.formula_start_temp
				);
				sourceProfile = rawProfile;
			} else {
				console.error('Профиль не найден или пустой ответ для id:', id);
			}
		} catch (err) {
			console.error('Ошибка загрузки данных:', err);
		} finally {
			isLoading = false;
		}
	}

	// Загрузка профиля при инициализации
	$effect(() => {
		if (profileInfo.id) {
			loadProfile(profileInfo.id);
		} else {
			isLoading = false;
		}
	});

	/** Сохранение с вкладки «Реле OC»: правила живут в `sourceProfile`. */
	function handleRelaySave(): void {
		handleWizardSave(sourceProfile as unknown as RectificationProfile);
	}
</script>

{#if isLoading}
	<div class="loader">Загрузка профиля...</div>
{:else}
	{#if $readOnly}
		<div
			class="alert alert-warning alert-soft mb-3 text-sm"
			role="status"
			data-testid="profile-editor-readonly-note"
		>
			<span>
				Режим «Только чтение»: расчёт, редактирование и сохранение профиля доступны, но его
				настройки SSVC не будут применены к контроллеру. Если сохраняется активный профиль, он
				будет помечен как «не применён».
			</span>
		</div>
	{/if}
	<div class="editor-layout">
		<!-- Одна вкладка («Процесс и фракции») — лишняя строка: вкладки нужны,
		     только когда есть «Реле OC». -->
		{#if showRelayTab}
			<div class="tabs tabs-boxed mb-2 flex-wrap gap-1">
				<button
					type="button"
					class="tab"
					class:tab-active={editorTab === 'process'}
					onclick={() => (editorTab = 'process')}
				>
					Процесс и фракции
				</button>
				<button
					type="button"
					class="tab"
					class:tab-active={editorTab === 'relays'}
					onclick={() => (editorTab = 'relays')}
				>
					Реле OC
				</button>
			</div>
		{/if}
		{#if editorTab === 'process'}
			<ProfileCalculator
				initialProfile={sourceProfile}
				onDraftChange={handleWizardDraft}
				onSave={handleWizardSave}
				{onCancel}
				showCurrentSsvc={$readOnly}
				currentSsvcSettings={$readOnly ? currentSsvcSettings : null}
				currentSsvcLoading={$readOnly && currentSsvcLoading}
			/>
		{:else}
			<ProfileOpenConnectRelayTab sourceProfile={sourceProfile} />
		{/if}
	</div>

	<!--
		Нижняя панель вкладки «Реле OC». В мастере «Процесс и фракции» действия
		уже стоят в общей панели шагов (Назад / Сбросить / Отмена / Далее / Сохранить),
		поэтому вторая строка с «Отменой» и «Сохранить» здесь не дублируется.
	-->
	{#if editorTab !== 'process'}
		<div
			class="border-base-content/10 bg-base-100/90 sticky bottom-0 z-10 flex justify-end gap-3 rounded-xl border-t px-4 py-3 backdrop-blur"
		>
			<button type="button" class="btn btn-ghost" onclick={onCancel}>Отмена</button>
			<button
				type="button"
				class="btn btn-primary"
				onclick={handleRelaySave}
				disabled={!profile.analytics.feasible}
			>
				Сохранить профиль
			</button>
		</div>
	{/if}
{/if}

<style>
	.editor-layout {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
</style>
