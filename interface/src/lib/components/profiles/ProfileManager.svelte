<script lang="ts">
	import IconCopy from '~icons/tabler/copy';
	import IconCheck from '~icons/tabler/check';
	import IconDownload from '~icons/tabler/download';
	import IconDotsVertical from '~icons/tabler/dots-vertical';
	import IconFileImport from '~icons/tabler/file-import';
	import IconPencil from '~icons/tabler/pencil';
	import IconPlus from '~icons/tabler/plus';
	import IconRefresh from '~icons/tabler/refresh';
	import IconTrash from '~icons/tabler/trash';
	import IconX from '~icons/tabler/x';
	import type { Profile, Profiles } from '$lib/types/ssvc';
	import ProfileViewer from '$lib/components/profiles/ProfileViewer.svelte';
	import ProfileEditor from '$lib/components/profiles/ProfileEditor.svelte';
	import {
		copyProfiles,
		createProfiles,
		deleteProfiles,
		getProfiles,
		updateProfileMeta,
		setActiveAndApplyProfile,
		updateProfileContent,
		saveCurrentSettingsToProfile,
		getProfileContent
	} from '$lib/api/Profiles';
	import { notifications } from '$lib/components/toasts/notifications';
	import { readOnly, readOnlyInitialized } from '$lib/stores/readOnly';
	import { modals } from 'svelte-modals';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import InputDialog from '$lib/components/InputDialog.svelte';
	import { page } from '$app/state';

	/** `?profile=<id>` — открыть конкретный профиль (переход с телеметрии по шестерёнке). */
	const profileFromUrl = $derived(page.url.searchParams.get('profile'));
	/** Последний `?profile=`, который уже применили: выбор пользователя не перебиваем. */
	let handledProfileFromUrl: string | null = null;

	let profiles: Profiles | undefined = $state(undefined);
	let isLoading: boolean = $state(true);
	let error: string | null = $state(null);
	let selectedProfile: Profile | null = $state(null); // Profile selected for viewing/editing
	let editingProfile: Profile | null = $state(null); // Profile currently being edited
	let hasInitializedSelection: boolean = $state(false); // Ensure auto-selection runs only on first load
	/** Профиль, содержимое которого сейчас перезаписывается настройками контроллера. */
	let actualizingProfileId: string = $state('');
	/** Счётчик перезагрузки просмотра: после актуализации содержимое изменилось. */
	let viewerVersion: number = $state(0);

	let fileInput = $state<HTMLInputElement | null>(null);

	$effect(() => {
		loadData();
	});

	// При первом успешном получении списка профилей открываем профиль из `?profile=`
	// (переход с телеметрии), иначе первый — чтобы вкладка «Профили» сразу
	// показывала содержимое. Дальше выбор пользователя не перебивается: новый
	// `?profile=` применяется только если он действительно изменился.
	$effect(() => {
		if (editingProfile || !profiles || profiles.length === 0) return;
		const requested = profileFromUrl;
		if (!hasInitializedSelection) {
			selectedProfile =
				(requested && profiles.find((profile) => profile.id === requested)) || profiles[0];
			hasInitializedSelection = true;
			handledProfileFromUrl = requested;
			return;
		}
		if (!requested) {
			// Параметр исчез (например, кликнули пункт меню «Профили»):
			// выбор оставляем, но следующий возврат к тому же `?profile=`
			// через историю снова обработаем.
			handledProfileFromUrl = null;
			return;
		}
		if (requested !== handledProfileFromUrl) {
			const match = profiles.find((profile) => profile.id === requested);
			if (match) selectedProfile = match;
			handledProfileFromUrl = requested;
		}
	});

	async function loadData() {
		isLoading = true;
		try {
			// Не читаем здесь selectedProfile: loadData вызывается из $effect,
			// и чтение состояния сделало бы эффект зависимым от выбранного
			// профиля, а запись в него — бесконечным циклом загрузки.
			profiles = await getProfiles();
		} catch (err) {
			console.error('Ошибка загрузки данных:', err);
			error = 'Ошибка при загрузке данных о профилях.';
		} finally {
			isLoading = false;
		}
	}

	function selectProfile(profileId: string) {
		if (editingProfile) return; // Don't change selection while editing
		selectedProfile = profiles?.find((p) => p.id === profileId) || null;
	}

	async function handleApply(id: string) {
		if ($readOnly || !$readOnlyInitialized) return;
		try {
			const success = await setActiveAndApplyProfile(id.toString());
			if (success) {
				// Update isApplied flag in local state (единственный источник «активен» в UI).
				// Успешное применение отправляет настройки SSVC, поэтому pendingApply снят.
				if (profiles) {
					profiles = profiles.map((p) => ({
						...p,
						isApplied: p.id === id,
						pendingApply: false
					}));
				}
				selectedProfile = profiles?.find((p) => p.id === id) ?? selectedProfile;
				notifications.success('Профиль успешно применен', 5000);
			} else {
				notifications.error('Не удалось применить профиль', 5000);
			}
		} catch (err) {
			console.error('Error applying profile:', err);
			notifications.error('Ошибка при применении профиля', 5000);
		}
	}

	function startEditing(profile: Profile) {
		editingProfile = { ...profile }; // Create a copy for editing
		selectedProfile = null; // Hide viewer
	}

	async function handleSaveEditing(updatedProfile: Profile) {
		if (!updatedProfile || !updatedProfile.id) {
			notifications.error('Невозможно сохранить профиль: нет идентификатора.', 5000);
			return;
		}

		// Признак активности есть у редактируемого профиля; в payload мастера
		// он не входит, поэтому запоминаем до сброса editingProfile.
		const wasActive = editingProfile?.isApplied === true;
		try {
			isLoading = true;

			const updateSuccess = await updateProfileContent(updatedProfile.id, updatedProfile);

			if (updateSuccess) {
				editingProfile = null;
				await loadData();
				const savedProfile = profiles?.find((p) => p.id === updatedProfile.id);
				selectedProfile = savedProfile ?? selectedProfile;
				// Сервер помечает активный профиль как pendingApply, если его
				// настройки SSVC не были отправлены (режим «Только чтение»).
				// Предупреждаем явно, чтобы пользователь понимал расхождение
				// активного профиля с реальными настройками контроллера.
				if (wasActive && (savedProfile?.pendingApply ?? $readOnly)) {
					notifications.warning(
						'Профиль сохранён, но настройки SSVC не применены к контроллеру: включён режим «Только чтение»',
						7000
					);
				} else {
					notifications.success('Профиль успешно сохранен', 5000);
				}
			} else {
				notifications.error('Ошибка при сохранении содержимого профиля', 5000);
			}
		} catch (err) {
			console.error('Ошибка в handleSaveEditing:', err);
			notifications.error('Произошла ошибка при сохранении профиля', 5000);
		} finally {
			isLoading = false;
		}
	}

	function cancelEditing() {
		editingProfile = null;
	}

	function startCreating() {
		modals.open(InputDialog, {
			title: 'Создать профиль',
			message: 'Введите имя нового профиля:',
			onSave: async (newName: string) => {
				if (newName) {
					try {
						const newProfiles = await createProfiles(newName);
						if (newProfiles) {
							await loadData();
							notifications.success(`Профиль "${newName}" создан`, 5000);
							const created = profiles?.find((p) => p.name === newName);
							if (created) {
								startEditing(created);
							}
						} else {
							notifications.error('Не удалось создать профиль', 5000);
						}
					} catch (err) {
						console.error('Ошибка при создании профиля:', err);
						notifications.error('Ошибка при создании профиля', 5000);
					}
				}
			}
		});
	}

	async function handleClone(id: string) {
		modals.open(InputDialog, {
			title: 'Клонировать профиль',
			message: 'Введите имя нового профиля:',
			onSave: async (newName: string) => {
				if (newName) {
					try {
						const clonedProfile = await copyProfiles(id, newName);
						if (clonedProfile) {
							await loadData();
							notifications.success(`Профиль успешно клонирован как "${newName}"`, 5000);
						} else {
							notifications.error('Не удалось клонировать профиль', 5000);
						}
					} catch (err) {
						console.error('Ошибка при клонировании профиля:', err);
						notifications.error('Ошибка при клонировании профиля', 5000);
					}
				}
			}
		});
	}

	function confirmDelete(profile: Profile) {
		modals.open(ConfirmDialog, {
			title: 'Подтверждение удаления',
			message: `Вы уверены, что хотите удалить профиль "${profile.name}"?`,
			onConfirm: async () => {
				try {
					const success = await deleteProfiles(profile.id);
					if (success) {
						if (selectedProfile?.id === profile.id) {
							selectedProfile = null;
						}
						if (editingProfile?.id === profile.id) {
							editingProfile = null;
						}
						await loadData();
						notifications.success(`Профиль "${profile.name}" удален`, 5000);
					} else {
						notifications.error('Не удалось удалить профиль', 5000);
					}
				} catch (err) {
					console.error('Ошибка при удалении профиля:', err);
					notifications.error('Ошибка при удалении профиля', 5000);
				} finally {
					modals.close();
				}
			}
		});
	}

	async function handleFileUpload(event: Event) {
		const input = event.target as HTMLInputElement;
		if (!input.files?.length) return;

		const file = input.files[0];
		const reader = new FileReader();

		reader.onload = async (e) => {
			const text = e.target?.result;
			if (typeof text !== 'string') return;
			const profileName = file.name.replace(/\.json$/i, '').trim() || 'Импортированный профиль';
			try {
				const profileContent: unknown = JSON.parse(text);
				// Профиль — объект настроек; массив или примитив означают чужой файл.
				if (
					typeof profileContent !== 'object' ||
					profileContent === null ||
					Array.isArray(profileContent)
				) {
					throw new Error('Invalid profile format');
				}

				const newProfiles = await createProfiles(profileName, profileContent);
				if (newProfiles) {
					notifications.success(`Профиль «${profileName}» загружен из файла`, 5000);
					await loadData();
				} else {
					notifications.error('Не удалось создать профиль для загруженных данных', 5000);
				}
			} catch (err) {
				console.error('Ошибка при загрузке или парсинге профиля:', err);
				notifications.error('Ошибка при загрузке: неверный формат файла или ошибка сервера.', 5000);
			}
		};

		reader.onerror = () => {
			notifications.error('Не удалось прочитать файл.', 5000);
		};

		reader.readAsText(file);
		input.value = ''; // Reset input for same-file uploads
	}

	async function handleDownload(profile: Profile) {
		try {
			const content = await getProfileContent(profile.id);
			if (content) {
				const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
				const url = URL.createObjectURL(blob);
				const a = document.createElement('a');
				a.href = url;
				a.download = `${profile.name}.json`;
				document.body.appendChild(a);
				a.click();
				document.body.removeChild(a);
				URL.revokeObjectURL(url);
				notifications.success(`Профиль "${profile.name}" выгружен.`, 5000);
			} else {
				notifications.error('Не удалось получить содержимое профиля.', 5000);
			}
		} catch (err) {
			console.error('Ошибка при выгрузке профиля:', err);
			notifications.error('Ошибка при выгрузке профиля.', 5000);
		}
	}

	/** Переименование: PUT /rest/profiles/meta, начальное значение — текущее имя. */
	async function handleRename(profile: Profile) {
		modals.open(InputDialog, {
			title: 'Переименовать профиль',
			message: `Новое имя для профиля «${profile.name}»:`,
			initialValue: profile.name,
			onSave: async (rawName: string) => {
				const newName = rawName.trim();
				if (!newName) {
					notifications.error('Имя профиля не может быть пустым', 5000);
					return;
				}
				if (newName === profile.name) return;
				try {
					const success = await updateProfileMeta(profile.id, newName);
					if (success) {
						await loadData();
						selectedProfile = profiles?.find((p) => p.id === profile.id) ?? selectedProfile;
						notifications.success(`Профиль переименован в «${newName}»`, 5000);
					} else {
						notifications.error('Не удалось переименовать профиль', 5000);
					}
				} catch (err) {
					console.error('Ошибка при переименовании профиля:', err);
					notifications.error('Ошибка при переименовании профиля', 5000);
				}
			}
		});
	}

	/**
	 * Актуализация: текущие настройки контроллера записываются в профиль.
	 * Действие затирает содержимое профиля, поэтому сначала подтверждение.
	 */
	function confirmActualize(profile: Profile) {
		modals.open(ConfirmDialog, {
			title: 'Актуализировать профиль',
			message: `Текущие настройки контроллера будут записаны в профиль «${profile.name}» и заменят его содержимое. Продолжить?`,
			labels: {
				cancel: { label: 'Отмена', icon: IconX },
				confirm: { label: 'Записать', icon: IconRefresh }
			},
			onConfirm: async () => {
				modals.close();
				await handleActualize(profile);
			}
		});
	}

	async function handleActualize(profile: Profile) {
		actualizingProfileId = profile.id;
		try {
			const success = await saveCurrentSettingsToProfile(profile.id);
			if (success) {
				await loadData();
				selectedProfile = profiles?.find((p) => p.id === profile.id) ?? selectedProfile;
				// Содержимое профиля изменилось: принудительно перечитываем просмотр.
				viewerVersion += 1;
				notifications.success(`Профиль «${profile.name}» записан из настроек контроллера`, 5000);
			} else {
				notifications.error('Не удалось записать настройки контроллера в профиль', 5000);
			}
		} catch (err) {
			console.error('Ошибка при актуализации профиля:', err);
			notifications.error('Ошибка при актуализации профиля', 5000);
		} finally {
			actualizingProfileId = '';
		}
	}
</script>

<div class="flex min-w-0 flex-col gap-4">
	<div class="grid min-w-0 items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
		<!-- Список профилей: колонка на десктопе, прокручиваемые чипы на телефоне.
		     Действия списка («Создать», «Загрузить») — в его шапке; действия
		     выбранного профиля — в шапке панели справа. -->
		<div class="min-w-0">
			<div class="mb-2 flex items-center gap-1 lg:flex-col lg:items-stretch lg:gap-2">
				<h2 class="mr-auto min-w-0 truncate text-sm font-semibold">
					Профили
					{#if profiles && profiles.length > 0}
						<span class="text-base-content/60 font-normal">({profiles.length})</span>
					{/if}
				</h2>
				<div
					class="flex shrink-0 items-center gap-1 lg:grid lg:w-full lg:grid-cols-[2rem_1fr] lg:gap-1"
				>
					<button
						type="button"
						class="btn btn-ghost btn-sm btn-square"
						title="Загрузить профиль из файла JSON"
						aria-label="Загрузить профиль из файла JSON"
						onclick={() => fileInput?.click()}
						disabled={editingProfile !== null}
					>
						<IconFileImport class="size-4 shrink-0" />
					</button>
					<button
						type="button"
						class="btn btn-primary btn-sm gap-1"
						aria-label="Создать профиль"
						onclick={startCreating}
						disabled={editingProfile !== null}
					>
						<IconPlus class="size-4 shrink-0" />
						<span>Создать</span>
					</button>
				</div>
			</div>
			{#if isLoading}
				<div class="flex justify-center py-6">
					<span class="loading loading-spinner text-primary" aria-hidden="true"></span>
				</div>
			{:else if error}
				<p class="text-error text-sm">{error}</p>
			{:else if profiles && profiles.length > 0}
				<!--
					Список профилей — вертикальный и на телефоне: горизонтальная
					лента с `overflow-x-auto` обрезала названия и добавляла вторую
					полосу прокрутки на экран (layout-guide §6.5).
				-->
				<ul class="flex flex-col gap-0.5" aria-label="Профили">
					{#each profiles as profile (profile.id)}
						<li class="min-w-0">
							<button
								type="button"
								class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-normal transition {selectedProfile?.id ===
								profile.id
									? 'bg-base-content/10 font-medium'
									: 'hover:bg-base-content/5'}"
								aria-current={selectedProfile?.id === profile.id ? 'true' : undefined}
								onclick={() => selectProfile(profile.id)}
								disabled={editingProfile !== null}
							>
								<span class="truncate">{profile.name}</span>
								{#if profile.isApplied}
									<span
										class="{profile.pendingApply
											? 'text-warning'
											: 'text-success'} ml-auto flex shrink-0 items-center gap-1 text-[0.68rem] font-medium"
										title={profile.pendingApply
											? 'Активный профиль сохранён, но настройки SSVC не применены к контроллеру'
											: undefined}
									>
										<span
											class="{profile.pendingApply
												? 'bg-warning'
												: 'bg-success'} size-1.5 rounded-full"
											aria-hidden="true"
										></span>
										{profile.pendingApply ? 'активен · не применён' : 'активен'}
									</span>
								{/if}
							</button>
						</li>
					{/each}
				</ul>
			{:else if profiles}
				<p class="text-base-content/60 py-4 text-sm">Профилей пока нет.</p>
			{/if}
		</div>

		<!-- Детали выбранного профиля: без карточки, отделены линией на десктопе -->
		<div class="border-base-content/10 min-w-0 lg:min-h-[26rem] lg:border-l lg:pl-5">
			{#if editingProfile}
				<ProfileEditor
					profileInfo={editingProfile}
					onSave={handleSaveEditing}
					onCancel={cancelEditing}
				/>
			{:else if selectedProfile}
				<div
					class="border-base-content/10 mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3"
				>
					<div class="flex min-w-0 items-center gap-2">
						<h3 class="truncate text-lg font-semibold">{selectedProfile.name}</h3>
						{#if selectedProfile.isApplied}
							<span
								class="badge badge-sm {selectedProfile.pendingApply
									? 'badge-warning'
									: 'badge-success'}"
							>
								{selectedProfile.pendingApply ? 'активен · не применён' : 'активен'}
							</span>
						{/if}
					</div>
					<!-- Действия выбранного профиля. Кластер прижат вправо: скрытие
					     «Применить» у активного профиля не сдвигает соседние кнопки. -->
					<div class="flex items-center gap-1">
						{#if !selectedProfile.isApplied || selectedProfile.pendingApply}
							<button
								type="button"
								class="btn btn-sm gap-1"
								onclick={() => handleApply(selectedProfile!.id)}
								disabled={$readOnly || !$readOnlyInitialized}
								title={$readOnly
									? 'Режим «Только чтение»: применение профиля к SSVC запрещено'
									: !$readOnlyInitialized
										? 'Проверка режима «Только чтение»…'
										: selectedProfile.pendingApply
											? 'Применить активный профиль к SSVC'
											: undefined}
							>
								<IconCheck class="size-4 shrink-0" />
								Применить
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm gap-1"
							onclick={() => startEditing(selectedProfile!)}
						>
							<IconPencil class="size-4 shrink-0" />
							Редактировать
						</button>
						<div class="dropdown dropdown-end">
							<button
								type="button"
								class="btn btn-ghost btn-sm btn-square"
								tabindex="0"
								title="Действия с профилем"
							>
								<IconDotsVertical class="size-4 shrink-0" />
							</button>
							<ul
								tabindex="-1"
								class="menu menu-sm dropdown-content bg-base-100 rounded-box z-20 mt-1 w-56 p-1 shadow-lg"
							>
								<li>
									<button type="button" onclick={() => handleRename(selectedProfile!)}>
										<IconPencil />
										<span>Переименовать</span>
									</button>
								</li>
								<li>
									<button
										type="button"
										onclick={() => confirmActualize(selectedProfile!)}
										disabled={actualizingProfileId === selectedProfile.id}
									>
										{#if actualizingProfileId === selectedProfile.id}
											<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
										{:else}
											<IconRefresh />
										{/if}
										<span>Актуализировать</span>
									</button>
								</li>
								<li>
									<button type="button" onclick={() => handleClone(selectedProfile!.id)}>
										<IconCopy />
										<span>Клонировать</span>
									</button>
								</li>
								<li>
									<button type="button" onclick={() => handleDownload(selectedProfile!)}>
										<IconDownload />
										<span>Выгрузить</span>
									</button>
								</li>
								<li>
									<button type="button" onclick={() => confirmDelete(selectedProfile!)}>
										<IconTrash />
										<span>Удалить</span>
									</button>
								</li>
							</ul>
						</div>
					</div>
				</div>
					{#if selectedProfile.pendingApply || ($readOnly && selectedProfile.isApplied)}
						<div
							class="alert alert-warning alert-soft mb-4 text-sm"
							role="status"
							data-testid="profile-pending-apply"
						>
							<span>
								{#if selectedProfile.pendingApply}
									{#if $readOnly}
										Активный профиль сохранён, но его настройки SSVC не применены к контроллеру:
										включён режим «Только чтение». Файл профиля обновлён; после выключения режима
										нажмите «Применить».
									{:else}
										Активный профиль не применён к контроллеру: его настройки SSVC не были
										отправлены. Нажмите «Применить», чтобы синхронизировать контроллер.
									{/if}
								{:else}
									Режим «Только чтение»: сохранение профиля обновит файл, но его настройки SSVC не
									будут применены к контроллеру, пока режим включён.
								{/if}
							</span>
						</div>
					{/if}
				{#key `${selectedProfile.id}:${viewerVersion}`}
					<ProfileViewer profileInfo={selectedProfile} />
				{/key}
			{:else}
				<div
					class="text-base-content/60 flex min-h-[12rem] flex-col items-start justify-center gap-1 text-sm"
				>
					<p class="text-base-content font-medium">Профиль не выбран</p>
					<p>Выберите профиль в списке слева или создайте новый.</p>
				</div>
			{/if}
		</div>
	</div>
</div>
<div class="hidden">
	<input
		type="file"
		accept=".json"
		bind:this={fileInput}
		onchange={handleFileUpload}
		class="input-field"
	/>
</div>
