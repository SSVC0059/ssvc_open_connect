<script lang="ts">
	import type { PageData } from './$types';
	import { goto } from '$app/navigation';
	import { modals } from 'svelte-modals';
	import { user } from '$lib/stores/user';
	import type { userProfile } from '$lib/stores/user';
	import { page } from '$app/state';
	import { notifications } from '$lib/components/toasts/notifications';
	import InputPassword from '$lib/components/InputPassword.svelte';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import EditUser from './EditUser.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import Delete from '~icons/tabler/trash';
	import AddUser from '~icons/tabler/user-plus';
	import Edit from '~icons/tabler/pencil';
	import Admin from '~icons/tabler/key';
	import Warning from '~icons/tabler/alert-triangle';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();

	type userSetting = {
		username: string;
		password: string;
		admin: boolean;
	};

	type SecuritySettings = {
		jwt_secret: string;
		users: userSetting[];
	};

	let securitySettings: SecuritySettings = $state({
		jwt_secret: '',
		users: []
	});

	async function getSecuritySettings() {
		try {
			const response = await fetch('/rest/securitySettings', {
				method: 'GET',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				}
			});
			securitySettings = await response.json();
		} catch (error) {
			console.error('Error:', error);
		}
		return;
	}

	async function postSecuritySettings(data: SecuritySettings) {
		try {
			const response = await fetch('/rest/securitySettings', {
				method: 'POST',
				headers: {
					Authorization: page.data.features.security ? 'Bearer ' + $user.bearer_token : 'Basic',
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(data)
			});

			securitySettings = await response.json();
			if (response.status == 200) {
				if (await validateUser($user)) {
					notifications.success('Security settings updated.', 3000);
				}
			} else {
				notifications.error('User not authorized.', 3000);
			}
		} catch (error) {
			console.error('Error:', error);
		}
		return;
	}

	async function validateUser(userdata: userProfile) {
		try {
			const response = await fetch('/rest/verifyAuthorization', {
				method: 'GET',
				headers: {
					Authorization: 'Bearer ' + userdata.bearer_token,
					'Content-Type': 'application/json'
				}
			});
			if (response.status !== 200) {
				user.invalidate();
				return false;
			}
		} catch (error) {
			console.error('Error:', error);
		}
		return true;
	}

	function confirmDelete(index: number) {
		modals.open(ConfirmDialog, {
			title: 'Подтверждение удаления пользователя',
			message:
				'Вы действительно хотите удалить пользователя "' +
				securitySettings.users[index].username +
				'"?',
			labels: {
				cancel: { label: 'Отмена', icon: Cancel },
				confirm: { label: 'Да', icon: Check }
			},
			onConfirm: () => {
				securitySettings.users.splice(index, 1);
				securitySettings = securitySettings;
				modals.close();
				postSecuritySettings(securitySettings);
			}
		});
	}

	function handleEdit(index: number) {
		modals.open(EditUser, {
			title: 'Изменить пользователя',
			user: { ...securitySettings.users[index] }, // Shallow Copy
			onSaveUser: (editedUser: userSetting) => {
				securitySettings.users[index] = editedUser;
				modals.close();
				postSecuritySettings(securitySettings);
			}
		});
	}

	function handleNewUser() {
		modals.open(EditUser, {
			title: 'Добавить пользователя',
			onSaveUser: (newUser: userSetting) => {
				securitySettings.users = [...securitySettings.users, newUser];
				modals.close();
				postSecuritySettings(securitySettings);
			}
		});
		//
	}
</script>

{#if $user.admin}
	<div class="mx-0 my-1 flex min-w-0 flex-col gap-8 px-3 py-2 sm:mx-8 sm:my-4 sm:px-0">
		{#await getSecuritySettings()}
			<div class="flex items-center gap-2 py-3">
				<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
				<p class="text-base-content/60 text-sm">Загрузка пользователей…</p>
			</div>
		{:then nothing}
			<section class="flex min-w-0 flex-col gap-1.5">
				<SectionHeading hint="Учётные записи веб-интерфейса и права администратора">
					Пользователи
				</SectionHeading>

				<!--
					Действие — в строке заголовка раздела, а не абсолютной кнопкой
					поверх таблицы: прежняя `absolute -top-14` наезжала на соседние
					блоки при переносе строки заголовка.
				-->
				<div class="flex justify-end">
					<button class="btn btn-primary btn-sm" type="button" onclick={handleNewUser}>
						<AddUser class="size-4 shrink-0" aria-hidden="true" />
						<span>Добавить</span>
					</button>
				</div>

				{#if securitySettings.users.length === 0}
					<p class="text-base-content/60 text-sm">Пользователей нет.</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="table table-sm w-full">
							<thead>
								<tr class="text-base-content/60 text-xs uppercase">
									<th>Имя пользователя</th>
									<th class="w-32">Администратор</th>
									<th class="w-28 text-right">Действия</th>
								</tr>
							</thead>
							<tbody>
								{#each securitySettings.users as account, index (account.username)}
									<tr class="border-base-content/10 border-b last:border-b-0">
										<td class="font-semibold">{account.username}</td>
										<td>
											{#if account.admin}
												<span class="badge badge-sm badge-primary">
													<Admin class="size-3.5 shrink-0" aria-hidden="true" />
													<span class="sr-only">Администратор</span>
												</span>
											{:else}
												<span class="text-base-content/40 text-sm">—</span>
											{/if}
										</td>
										<td>
											<div class="flex justify-end gap-1">
												<button
													class="btn btn-ghost btn-xs"
													type="button"
													title="Изменить пользователя {account.username}"
													aria-label="Изменить пользователя {account.username}"
													onclick={() => handleEdit(index)}
												>
													<Edit class="size-4 shrink-0" aria-hidden="true" />
												</button>
												<button
													class="btn btn-ghost btn-xs"
													type="button"
													title="Удалить пользователя {account.username}"
													aria-label="Удалить пользователя {account.username}"
													onclick={() => confirmDelete(index)}
												>
													<Delete class="text-error size-4 shrink-0" aria-hidden="true" />
												</button>
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</section>

			<section class="flex min-w-0 max-w-xl flex-col gap-2">
				<SectionHeading>Настройки безопасности</SectionHeading>

				<div class="alert alert-warning alert-soft" role="alert">
					<Warning class="size-4 shrink-0" aria-hidden="true" />
					<span class="text-sm"
						>Секрет JWT подписывает токены аутентификации. После его изменения все пользователи
						выйдут из системы.</span
					>
				</div>

				<div class="grid min-w-0 gap-1.5">
					<label class="text-sm leading-none font-medium" for="secret">Секрет JWT</label>
					<InputPassword bind:value={securitySettings.jwt_secret} id="secret" />
				</div>

				<div class="flex justify-end pt-1">
					<button
						class="btn btn-primary btn-sm"
						type="button"
						onclick={() => postSecuritySettings(securitySettings)}
					>
						Применить
					</button>
				</div>
			</section>
		{/await}
	</div>
{:else}
	{goto('/')}
{/if}
