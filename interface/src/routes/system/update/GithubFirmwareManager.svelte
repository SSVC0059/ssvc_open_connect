<script lang="ts">
	import { user } from '$lib/stores/user';
	import { page } from '$app/state';
	import { modals } from 'svelte-modals';
	import type { ModalComponent } from 'svelte-modals';
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import NightlyConfirmDialog from '$lib/components/NightlyConfirmDialog.svelte';
	import Github from '~icons/tabler/brand-github';
	import CloudDown from '~icons/tabler/cloud-download';
	import FileUpload from '~icons/tabler/file-upload';
	import Cancel from '~icons/tabler/x';
	import Prerelease from '~icons/tabler/test-pipe';
	import ErrorIcon from '~icons/tabler/circle-x';
	import AlertTriangle from '~icons/tabler/alert-triangle';
	import { compareVersions } from 'compare-versions';
	import FirmwareUpdateDialog from '$lib/components/FirmwareUpdateDialog.svelte';
	import InfoDialog from '$lib/components/InfoDialog.svelte';
	import GithubReleaseMobileCard from './GithubReleaseMobileCard.svelte';
	import Check from '~icons/tabler/check';
	import { telemetry } from '$lib/stores/telemetry';
	import type { SystemInformation } from '$lib/types/models';

	/** Минимальная свободная heap (байт) для OTA с устройства; иначе предлагаем установку через браузер. */
	const FREE_HEAP_THRESHOLD = 60 * 1024;
	/** Эмуляция нехватки памяти: откройте страницу с ?simulateLowMemory=1 в URL. */
	function isSimulateLowMemory(): boolean {
		if (typeof window === 'undefined') return false;
		return new URLSearchParams(window.location.search).get('simulateLowMemory') === '1';
	}

	const SEMVER_REGEX = /^v?\d+\.\d+\.\d+/;
	/**
	 * Сколько стабильных релизов показывать сразу. Остальные — в сворачиваемом
	 * блоке «Ранее вышедшие релизы»: список на десятки строк растягивал вкладку
	 * на несколько экранов, и до «Загрузки обновления» приходилось долго
	 * прокручивать.
	 */
	const RECENT_RELEASES = 5;
	/** Тег ночной сборки: старый "nightly" или новый v{BASE}-nightly (например v0.2.6.2-nightly). */
	function isNightly(release: { tag_name: string }) {
		const tag = release.tag_name;
		return tag === 'nightly' || tag.endsWith('-nightly');
	}

	function normalizeSemver(s: string) {
		return String(s).trim().replace(/^v/i, '');
	}

	function isCurrentVersion(release: { tag_name: string }) {
		if (isNightly(release)) return false;
		const tag = release.tag_name.trim();
		if (!SEMVER_REGEX.test(tag)) return false;
		try {
			const cur = normalizeSemver(page.data.features.firmware_version);
			const rel = normalizeSemver(tag);
			return compareVersions(cur, rel) === 0;
		} catch {
			return false;
		}
	}

	function canInstall(release: { tag_name: string }) {
		return !isCurrentVersion(release);
	}

	async function getGithubAPI() {
		try {
			const githubResponse = await fetch(
				'https://api.github.com/repos/' + page.data.github + '/releases',
				{
					method: 'GET',
					headers: {
						accept: 'application/vnd.github+json',
						'X-GitHub-Api-Version': '2022-11-28'
					}
				}
			);
			const results = await githubResponse.json();
			return results;
		} catch (error) {
			console.warn(error);
		}
		return;
	}

	async function getSystemStatus(): Promise<SystemInformation | null> {
		try {
			const response = await fetch('/rest/systemStatus', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			if (!response.ok) return null;
			return await response.json();
		} catch {
			return null;
		}
	}

	async function postGithubDownload(url: string) {
		try {
			await fetch('/rest/downloadUpdate', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ download_url: url })
			});
		} catch (error) {
			console.error('Error:', error);
		}
	}

	/** Установка через браузер: скачивание в браузере и отправка на устройство как в «Загрузка обновления». */
	async function installViaBrowser(downloadUrl: string) {
		modals.close();
		telemetry.setOTAStatus({ status: 'none', progress: 0, error: '' });
		try {
			const response = await fetch(downloadUrl, { mode: 'cors' });
			if (!response.ok) throw new globalThis.Error(`HTTP ${response.status}`);
			const blob = await response.blob();
			const file = new File([blob], 'firmware.bin', { type: 'application/octet-stream' });
			const formData = new FormData();
			formData.append('file', file);
			// Запрос не ждём — прогресс и ошибки приходят по WebSocket в FirmwareUpdateDialog.
			fetch('/rest/uploadFirmware', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic'
				},
				body: formData
			});
			modals.open(FirmwareUpdateDialog as unknown as ModalComponent<any>, {
				title: 'Загрузка встроенного ПО'
			});
		} catch (e) {
			console.warn('Install via browser failed:', e);
			telemetry.setOTAStatus({ status: 'error', progress: 0, error: '' });
			window.open(downloadUrl, '_blank', 'noopener,noreferrer');
			setTimeout(() => window.dispatchEvent(new CustomEvent('openFirmwareFileSelect')), 300);
		}
	}

	function getDownloadUrl(assets: any): string {
		for (let i = 0; i < assets.length; i++) {
			if (
				assets[i].name.includes('.bin') &&
				assets[i].name.includes(page.data.features.firmware_built_target)
			) {
				return assets[i].browser_download_url;
			}
		}
		return '';
	}

	/** Подтверждение и сразу установка через браузер (скачать → загрузить файл на устройство). */
	function confirmInstallViaBrowser(assets: any, nightly = false) {
		const url = getDownloadUrl(assets);
		if (url === '') {
			modals.open(InfoDialog as unknown as ModalComponent<any>, {
				isOpen: true,
				title: 'Подходящая прошивка не найдена',
				message:
					'Для текущего устройства не найдено соответствующей прошивки. Загрузите прошивку вручную или создайте ее из исходных текстов.',
				dismiss: { label: 'OK', icon: Check },
				onDismiss: () => modals.close()
			});
			return;
		}
		const doDownload = () => {
			modals.close();
			window.open(url, '_blank', 'noopener,noreferrer');
		};
		if (nightly) {
			modals.open(NightlyConfirmDialog as unknown as ModalComponent<any>, {
				isOpen: true,
				onConfirm: doDownload,
				onCancel: () => modals.close()
			});
		} else {
			modals.open(ConfirmDialog as unknown as ModalComponent<any>, {
				title: 'Скачать релиз',
				message:
					'Автоматически начнётся скачивание файла прошивки (.bin).<br><br>После сохранения файла перепрошить устройство можно через раздел <strong>«Загрузка обновления»</strong> — нажмите кнопку выбора файла и укажите скачанный релиз.',
				labels: {
					cancel: { label: 'Отменить', icon: Cancel },
					confirm: { label: 'Скачать и сохранить', icon: FileUpload }
				},
				onConfirm: doDownload,
				onCancel: () => modals.close()
			});
		}
	}

	function confirmGithubUpdate(assets: any, nightly = false) {
		const url = getDownloadUrl(assets);
		if (url === '') {
			modals.open(InfoDialog as unknown as ModalComponent<any>, {
				isOpen: true,
				title: 'Подходящая прошивка не найдена',
				message:
					'Для текущего устройства не найдено соответствующей прошивки. Загрузите прошивку вручную или создайте ее из исходных текстов.',
				dismiss: { label: 'OK', icon: Check },
				onDismiss: () => modals.close()
			});
			return;
		}

		const runDeviceDownload = () => {
			telemetry.setOTAStatus({ status: 'none', progress: 0, error: '' });
			postGithubDownload(url);
			modals.close();
			modals.open(FirmwareUpdateDialog as unknown as ModalComponent<any>, {
				title: 'Загрузка встроенного ПО'
			});
		};

		const onConfirmInstall = async () => {
			modals.close();
			const status = await getSystemStatus();
			const simulate = isSimulateLowMemory();
			const effectiveStatus = simulate ? ({ free_heap: 50 * 1024 } as SystemInformation) : status;
			const lowMemory =
				simulate ||
				(effectiveStatus != null &&
					typeof effectiveStatus.free_heap === 'number' &&
					effectiveStatus.free_heap < FREE_HEAP_THRESHOLD);
			if (lowMemory && effectiveStatus) {
				const freeKb = Math.round((effectiveStatus.free_heap / 1024) | 0);
				modals.open(ConfirmDialog as unknown as ModalComponent<any>, {
					title: 'Мало свободной памяти на устройстве',
					message: `Свободно памяти: ${freeKb} KB${simulate ? ' (эмуляция)' : ''}. Прямая установка с интернета может завершиться ошибкой.<br><br>Рекомендуется скачать прошивку в браузере и загрузить файл на устройство (как в разделе «Загрузка обновления»).`,
					labels: {
						cancel: { label: 'Всё равно с устройства', icon: CloudDown },
						confirm: { label: 'Скачать в браузере и загрузить', icon: CloudDown }
					},
					onConfirm: () => installViaBrowser(url),
					onCancel: () => {
						modals.close();
						runDeviceDownload();
					}
				});
			} else {
				runDeviceDownload();
			}
		};

		if (nightly) {
			modals.open(NightlyConfirmDialog as unknown as ModalComponent<any>, {
				isOpen: true,
				onConfirm: onConfirmInstall,
				onCancel: () => modals.close()
			});
		} else {
			modals.open(ConfirmDialog as unknown as ModalComponent<any>, {
				title: 'Подтвердите установку новой прошивки на устройство',
				message: 'Вы уверены, что хотите перезаписать существующую прошивку новой?',
				labels: {
					cancel: { label: 'Отменить', icon: Cancel },
					confirm: { label: 'Обновление', icon: CloudDown }
				},
				onConfirm: onConfirmInstall,
				onCancel: () => modals.close()
			});
		}
	}
</script>

<!--
	Строка релиза в таблице. Вынесена в сниппет: список свежих релизов и
	свёрнутый блок «Ранее вышедшие» рисуют одни и те же колонки, и копия
	разметки разъезжалась бы при правке.
-->
{#snippet releaseRow(release: {
	tag_name: string;
	name?: string;
	html_url?: string;
	published_at: string;
	prerelease?: boolean;
	assets: { name: string; browser_download_url: string }[];
})}
	<tr class={isCurrentVersion(release) ? 'bg-primary text-primary-content' : ''}>
		<td class="text-base font-semibold">
			<a href={release.html_url} class="link link-hover" target="_blank" rel="noopener noreferrer"
				>{release.name ?? release.tag_name}</a
			>
		</td>
		<td class="hidden sm:table-cell">
			{new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(
				new Date(release.published_at)
			)}
		</td>
		<td>
			{#if release.prerelease}
				<Prerelease class="text-accent size-5" />
				<span class="sr-only">Предварительный релиз</span>
			{/if}
		</td>
		<td>
			{#if canInstall(release)}
				<button
					class="btn btn-ghost btn-sm"
					type="button"
					title="Установить с интернета (устройство скачивает)"
					aria-label="Установить {release.name} на устройство"
					onclick={() => confirmGithubUpdate(release.assets, false)}
				>
					<CloudDown class="text-secondary size-5 shrink-0" aria-hidden="true" />
				</button>
			{/if}
		</td>
		<td>
			<button
				class="btn btn-ghost btn-sm gap-1"
				type="button"
				title="Скачать файл прошивки на компьютер"
				onclick={() => confirmInstallViaBrowser(release.assets, false)}
			>
				<FileUpload class="text-secondary size-4 shrink-0" aria-hidden="true" />
				<span>Скачать</span>
			</button>
		</td>
	</tr>
{/snippet}

<div
	class="update-card rounded-box border border-base-content/10 flex w-full min-w-0 flex-col gap-4 p-4 sm:p-5"
>
	<div class="flex items-center gap-2 text-xl font-medium">
		<Github class="h-6 w-6" />
		<span>Менеджер обновлений Github</span>
	</div>

	{#await getGithubAPI()}
		<div class="flex flex-col items-center justify-center gap-2 py-6">
			<span class="loading loading-spinner loading-lg text-primary" aria-hidden="true"></span>
		</div>
	{:then githubReleases}
		{@const stableReleases = githubReleases.filter((r: { tag_name: string }) => !isNightly(r))}
		{@const nightlyRelease = githubReleases.find((r: { tag_name: string }) => isNightly(r))}
		<!--
			Один и тот же срез на всех ширинах: свежие релизы видны сразу,
			остальные — в свёрнутом блоке. Раньше на десктопе показывались все
			релизы подряд, и вкладка растягивалась на несколько экранов.
		-->
		{@const recentReleases = stableReleases.slice(0, RECENT_RELEASES)}
		{@const olderReleases = stableReleases.slice(RECENT_RELEASES)}
		<!--
			Текущая версия — строкой «подпись — значение», а не во всю ширину:
			залитый `alert-info` на всю карточку читался как предупреждение и
			перетягивал внимание с таблицы.
		-->
		<div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
			<span class="text-base-content/60 text-sm">Текущая версия</span>
			<span class="font-semibold tabular-nums">v{page.data.features.firmware_version}</span>
		</div>
		<div class="relative w-full overflow-visible">
			<div
				class="flex flex-col overflow-hidden rounded-box border border-base-content/10 bg-base-100 max-md:divide-y max-md:divide-base-content/10 md:hidden"
			>
				{#each recentReleases as release (release.id ?? release.tag_name)}
					<GithubReleaseMobileCard
						embedded
						{release}
						isCurrent={isCurrentVersion(release)}
						canInstallOnDevice={canInstall(release)}
						onInstallDevice={() => confirmGithubUpdate(release.assets, false)}
						onDownloadBrowser={() => confirmInstallViaBrowser(release.assets, false)}
					/>
				{/each}

				{#if olderReleases.length > 0}
					<div class="px-1 py-1">
						<details class="collapse-arrow collapse border-0 bg-transparent shadow-none">
							<summary class="collapse-title min-h-0 py-2.5 text-sm font-medium after:!end-3">
								Ранее вышедшие релизы ({olderReleases.length})
							</summary>
							<div class="collapse-content !px-1 !pb-2 pt-0">
								<div class="flex flex-col divide-y divide-base-content/10">
									{#each olderReleases as release (release.id ?? release.tag_name)}
										<GithubReleaseMobileCard
											embedded
											{release}
											isCurrent={isCurrentVersion(release)}
											canInstallOnDevice={canInstall(release)}
											onInstallDevice={() => confirmGithubUpdate(release.assets, false)}
											onDownloadBrowser={() => confirmInstallViaBrowser(release.assets, false)}
										/>
									{/each}
								</div>
							</div>
						</details>
					</div>
				{/if}
			</div>
			<div
				class="hidden overflow-x-auto md:block"
				transition:slide|local={{ duration: 300, easing: cubicOut }}
			>
				<table class="table w-full table-auto">
					<thead>
						<tr class="text-base-content/60 text-xs uppercase">
							<th>Release</th>
							<th class="hidden sm:table-cell">Release Date</th>
							<th>Exp.</th>
							<th>Установить</th>
							<th>Скачать релиз</th>
						</tr>
					</thead>
					<tbody>
						{#each recentReleases as release (release.id ?? release.tag_name)}
							{@render releaseRow(release)}
						{/each}
					</tbody>
				</table>

				{#if olderReleases.length > 0}
					<!--
						Остальные релизы свёрнуты: вкладка не должна растягиваться
						на несколько экранов из-за истории версий.
					-->
					<details class="collapse-arrow collapse border-0 bg-transparent shadow-none">
						<summary class="collapse-title min-h-0 px-0 py-2.5 text-sm font-medium after:!end-3">
							Ранее вышедшие релизы ({olderReleases.length})
						</summary>
						<div class="collapse-content !px-0 !pb-2 pt-0">
							<table class="table w-full table-auto">
								<tbody>
									{#each olderReleases as release (release.id ?? release.tag_name)}
										{@render releaseRow(release)}
									{/each}
								</tbody>
							</table>
						</div>
					</details>
				{/if}
			</div>
		</div>
		{#if nightlyRelease}
			<details
				class="collapse collapse-arrow mt-4 overflow-hidden border border-warning bg-warning/10 max-md:rounded-box"
			>
				<summary
					class="collapse-title min-h-0 items-start gap-2 py-3 text-sm font-medium leading-snug sm:items-center sm:text-base"
				>
					<AlertTriangle class="text-warning mt-0.5 h-5 w-5 shrink-0 sm:mt-0" />
					<span>Экспериментальная ночная сборка (nightly)</span>
				</summary>
				<div class="collapse-content max-w-full overflow-x-hidden px-2 pb-2 pt-0 sm:px-3 sm:pb-3">
					<p class="text-base-content/85 mb-3 text-sm leading-snug">
						Ночная сборка обновляется ежедневно и может быть нестабильной. Не рекомендуется для
						обычных пользователей.
					</p>
					<div class="min-w-0">
						<a
							href={nightlyRelease.html_url}
							class="link link-hover break-words text-sm font-semibold sm:text-base"
							target="_blank"
							rel="noopener noreferrer"
						>
							{nightlyRelease.name}
						</a>
						<p class="text-base-content/70 mt-1 text-xs sm:text-sm">
							{new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(
								new Date(nightlyRelease.published_at)
							)}
						</p>
					</div>
					<div class="github-nightly-actions mt-3 flex w-full min-w-0 gap-2">
						<div class="min-w-0 flex-1 basis-0">
							<button
								type="button"
								class="btn btn-warning btn-sm flex h-11 min-h-11 w-full items-center justify-center gap-2 px-2"
								title="На устройство: контроллер скачает nightly с GitHub"
								aria-label="Установить nightly на устройство"
								onclick={() => confirmGithubUpdate(nightlyRelease.assets, true)}
							>
								<CloudDown class="h-5 w-5 shrink-0" />
								<span class="hidden min-w-0 truncate text-sm md:inline">Установить nightly</span>
							</button>
						</div>
						<div class="min-w-0 flex-1 basis-0">
							<button
								type="button"
								class="btn btn-outline btn-warning btn-nightly-download btn-sm flex h-11 min-h-11 w-full items-center justify-center gap-2 px-2"
								title="Скачать nightly на компьютер"
								aria-label="Скачать nightly"
								onclick={() => confirmInstallViaBrowser(nightlyRelease.assets, true)}
							>
								<FileUpload class="h-5 w-5 shrink-0" />
								<span class="hidden min-w-0 truncate text-sm md:inline">Скачать релиз</span>
							</button>
						</div>
					</div>
				</div>
			</details>
		{/if}
	{:catch error}
		<div class="alert alert-error shadow-lg">
			<ErrorIcon class="h-6 w-6 shrink-0" />
			<span
				>Пожалуйста, подключитесь к сети с доступом в Интернет, чтобы выполнить обновление
				встроенного ПО.</span
			>
		</div>
	{/await}
</div>

<style lang="scss">
	/* +layout сбрасывает border у .btn — контурная кнопка «Скачать» nightly */
	:global(.github-nightly-actions .btn.btn-nightly-download) {
		background: transparent;
		color: var(--yellow-600);
		border: 2px solid var(--yellow-500);
		box-sizing: border-box;
	}

	:global(.github-nightly-actions .btn.btn-nightly-download:hover:not(:disabled)) {
		background: color-mix(in srgb, var(--yellow-500) 18%, transparent);
		border-color: var(--yellow-600);
	}
</style>
