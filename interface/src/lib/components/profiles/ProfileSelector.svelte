<script lang="ts">
	import IconPlayerPlay from '~icons/tabler/player-play';
	import IconSettings from '~icons/tabler/settings';
	import IconLock from '~icons/tabler/lock';
	import { goto } from '$app/navigation';
	import type { Profile, Profiles } from '$lib/types/ssvc';
	import { getProfiles, setActiveAndApplyProfile } from '$lib/api/Profiles';
	import { readOnly, readOnlyInitialized } from '$lib/stores/readOnly';

	let profiles: Profiles = $state([]);
	let appliedProfileId: string | null = $state(null);
	let selectedProfileId: string | null = $state(null);
	let isLoading = $state(true);
	let isSaving = $state(false);

	/** До первого ответа о режиме показываем статичную строку, а не список выбора. */
	const readOnlyView = $derived($readOnly || !$readOnlyInitialized);
	/** Имя активного профиля для режима «Только чтение»: вместо списка — статичный текст. */
	const appliedProfileName = $derived(
		profiles.find((profile) => profile.id === appliedProfileId)?.name ?? ''
	);
	/** Активный профиль сохранён, но настройки SSVC не отправлены на контроллер. */
	const appliedProfilePending = $derived(
		profiles.find((profile) => profile.id === appliedProfileId)?.pendingApply === true
	);
	/** Применить нужно, если выбран другой профиль или активный не применён. */
	const needApply = $derived(
		selectedProfileId !== null && (selectedProfileId !== appliedProfileId || appliedProfilePending)
	);

	$effect(() => {
		loadData();
	});

	async function loadData() {
		isLoading = true;
		try {
			profiles = await getProfiles();
			const appliedProfile = profiles.find(p => p.isApplied);
			if (appliedProfile) {
				appliedProfileId = appliedProfile.id;
				selectedProfileId = appliedProfile.id;
			}
		} catch (error) {
			console.error('Failed to load profile data:', error);
		} finally {
			isLoading = false;
		}
	}

	async function saveProfileChange() {
		if ($readOnly || !needApply || selectedProfileId === null) return;

		isSaving = true;
		try {
			const success = await setActiveAndApplyProfile(selectedProfileId.toString());
			if (success) {
				appliedProfileId = selectedProfileId;
				// Update isApplied flag in local state; успешное применение
				// отправляет настройки SSVC, поэтому pendingApply снят.
				profiles = profiles.map((p) => ({
					...p,
					isApplied: p.id === selectedProfileId,
					pendingApply: false
				}));
			}
		} catch (error) {
			console.error('Failed to switch profile:', error);
		} finally {
			isSaving = false;
		}
	}

	/**
	 * Шестерёнка ведёт в «Профили», а не в «Общие настройки»: раньше `/oc/settings`
	 * открывал первую вкладку с переключателем «Только чтение». Активный профиль
	 * передаётся параметром, поэтому в режиме чтения открывается именно он.
	 */
	function openProfiles() {
		const params = new URLSearchParams({ tab: 'profiles' });
		const profileId = appliedProfileId ?? selectedProfileId;
		if (profileId) params.set('profile', profileId);
		goto(`/oc/settings?${params.toString()}`);
	}
</script>

<div class="input-wrapper profile-selector-inline">
	{#if readOnlyView}
		<!-- В режиме «Только чтение» выбор профиля недоступен: показываем активный
		     профиль статичным текстом, а не неактивным списком выбора. -->
		<span id="profile-readonly-label" class="input-label">Профиль</span>
		<div
			class="profile-readonly"
			aria-labelledby="profile-readonly-label"
			title={$readOnly
				? appliedProfilePending
					? 'Режим «Только чтение»: активный профиль не применён к SSVC'
					: 'Режим «Только чтение»: профиль нельзя изменить'
				: 'Загрузка состояния режима…'}
		>
			<IconLock class="size-4 shrink-0 opacity-60" aria-hidden="true" />
			<span class="min-w-0 truncate">
				{#if isLoading}
					Загрузка…
				{:else if appliedProfileName}
					{appliedProfileName}{#if appliedProfilePending}
						<span class="text-warning"> · не применён</span>{/if}
				{:else}
					Профиль не выбран
				{/if}
			</span>
		</div>
	{:else}
		<label for="profile-select" class="input-label">Профиль</label>
		<select
			id="profile-select"
			class="input-field profile-select"
			bind:value={selectedProfileId}
			disabled={isLoading || isSaving}
		>
			{#if isLoading}
				<option>Загрузка...</option>
			{:else if profiles.length === 0}
				<option value="" disabled>Нет доступных профилей</option>
			{:else}
				{#each profiles as profile}
					<option value={profile.id}>
						{profile.name}{profile.isApplied && profile.pendingApply ? ' · не применён' : ''}
					</option>
				{/each}
			{/if}
		</select>
		{#if needApply && selectedProfileId !== null}
			<button
				type="button"
				class="btn btn-primary profile-apply"
				onclick={saveProfileChange}
				disabled={isSaving}
				title="Применить выбранный профиль"
				aria-label="Применить выбранный профиль"
			>
				{#if isSaving}
					<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
				{:else}
					<IconPlayerPlay class="size-5 shrink-0" />
				{/if}
			</button>
		{/if}
	{/if}
	<button
		type="button"
		class="btn profile-icon-btn"
		onclick={openProfiles}
		title={$readOnly ? 'Открыть профиль на чтение' : 'Управление профилями'}
		aria-label={$readOnly ? 'Открыть профиль на чтение' : 'Управление профилями'}
	>
		<IconSettings class="size-5 shrink-0" />
	</button>
</div>
<style lang="scss">
	@use '$lib/styles/base/variables' as v;

	/*
	 * Все элементы строки профиля — одной высоты (2.5rem): поле выбора,
	 * «Применить» и кнопка управления профилями. Глобальный `.btn-icon`
	 * задаёт 1.25rem и делал кнопку-иконку заметно меньше поля и кнопки
	 * применения.
	 */
	.profile-selector-inline :global(.profile-select) {
		height: 2.5rem;
		min-width: 0;
		flex: 1 1 0;
	}

	/* Статичное значение вместо списка выбора в режиме «Только чтение»:
	   та же высота и выравнивание, но без рамки поля и стрелки раскрытия. */
	.profile-selector-inline :global(.profile-readonly) {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		height: 2.5rem;
		min-width: 0;
		flex: 1 1 0;
		padding: 0 0.75rem;
		border-radius: calc(var(--border-radius) / 2);
		background-color: color-mix(in oklab, var(--color-base-300) 45%, transparent);
		font-size: 0.875rem;
	}

	.profile-selector-inline :global(.profile-apply),
	.profile-selector-inline :global(.profile-icon-btn) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		padding: 0;
		margin: 0;
		border-radius: calc(var(--border-radius) / 2);
	}

	.profile-selector-inline :global(.profile-icon-btn) {
		border: 1px solid color-mix(in oklab, var(--color-base-content) 25%, transparent);
		background-color: var(--color-base-300);
		color: var(--color-base-content);
	}

	.profile-selector-inline :global(.profile-icon-btn:hover:not(:disabled)) {
		border-color: var(--color-primary);
	}

	/* On small screens global _responsive.scss stacks .input-wrapper; keep label full width, select + actions one row */
	.profile-selector-inline {
		@media (max-width: v.$breakpoint-sm) {
			flex-direction: row;
			flex-wrap: wrap;
			align-items: center;
			column-gap: 0.5rem;
			row-gap: 0.25rem;

			> :global(.input-label) {
				flex: 1 0 100%;
				width: 100%;
				max-width: 100%;
			}

			> :global(select.input-field),
			> :global(.profile-readonly) {
				flex: 1 1 0;
				min-width: 0;
				width: auto;
			}
		}
	}
</style>
