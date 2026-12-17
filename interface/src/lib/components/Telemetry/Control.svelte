<script lang="ts">
	import type { RectStatus, SendCommandResponse } from '$lib/types/ssvc';

	import Stop from '~icons/tabler/player-stop-filled';
	import Pause from '~icons/tabler/player-pause-filled';
	import Allert from '~icons/tabler/alert-triangle';
	import Play from '~icons/tabler/player-play-filled';
	import Next from '~icons/tabler/player-track-next'; // Иконка для кнопки Start
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';
	import { modals } from 'svelte-modals';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import StartWizard from '$lib/components/StartWizard/StartWizard.svelte';
	import ChangeStageModal from '$lib/components/Telemetry/ChangeStageModal.svelte';
	import { sendCommand } from '$lib/api/ssvcApi';
	import ProfileSelector from '$lib/components/profiles/ProfileSelector.svelte';
	import { readOnly, readOnlyInitialized, refreshReadOnlyState } from '$lib/stores/readOnly';
	import { onMount } from 'svelte';

	const { status } = $props<{
		status: RectStatus | undefined;
	}>();

	onMount(() => {
		void refreshReadOnlyState();
	});

	function confirmModalStop() {
		modals.open(ConfirmDialog, {
			title: 'Прерывание процесса',
			message: 'Вы точно хотите прервать ректификацию?',
			labels: {
				cancel: { label: 'Нет', icon: Cancel },
				confirm: { label: 'Да', icon: Check }
			},
			onConfirm: () => {
				modals.close();
				sendRequest('stop');
			}
		});
	}

	function confirmModalPause() {
		modals.open(ConfirmDialog, {
			title: 'Приостановка процесса',
			message: 'Вы точно хотите приостановить ректификацию?',
			labels: {
				cancel: { label: 'Нет', icon: Cancel },
				confirm: { label: 'Да', icon: Check }
			},
			onConfirm: () => {
				modals.close();
				sendRequest('pause');
			}
		});
	}

	function confirmModalResume() {
		modals.open(ConfirmDialog, {
			title: 'Продолжение процесса процесса',
			message: 'Вы точно хотите продолжить ректификацию?',
			labels: {
				cancel: { label: 'Нет', icon: Cancel },
				confirm: { label: 'Да', icon: Check }
			},
			onConfirm: () => {
				modals.close();
				sendRequest('resume');
			}
		});
	}

	function confirmModalNext() {
		modals.open(ConfirmDialog, {
			title: 'Переход на следующий этап',
			message: 'Перейди на следующий этап?',
			labels: {
				cancel: { label: 'Нет', icon: Cancel },
				confirm: { label: 'Да', icon: Check }
			},
			onConfirm: () => {
				modals.close();
				sendRequest('next');
			}
		});
	}

	function confirmModalStart() {
		// Пока режим не прочитан, ведём себя как в «Только чтение»: мастер
		// запуска отправляет SET, а нажимать его до ответа сервера нельзя.
		if ($readOnly || !$readOnlyInitialized) {
			// В режиме «Только чтение» менять настройки перед стартом нельзя,
			// поэтому мастер запуска (он отправляет SET) заменён подтверждением.
			modals.open(ConfirmDialog, {
				title: 'Запуск ректификации',
				message:
					'Режим «Только чтение»: настройки контроллера не изменяются. Запустить ректификацию с текущими настройками?',
				labels: {
					cancel: { label: 'Нет', icon: Cancel },
					confirm: { label: 'Запустить', icon: Check }
				},
				onConfirm: () => {
					modals.close();
					sendRequest('start');
				}
			});
			return;
		}
		modals.open(StartWizard, {
			onConfirm: () => {
				modals.close();
				sendRequest('start');
			}
		});
	}

	function changeStageModal() {
		modals.open(ChangeStageModal, {
			onConfirm: () => {
				modals.close();
			},
			onCancel: () => {
				modals.close();
			}
		});
	}

	async function sendRequest(command: string) {
		const response: SendCommandResponse = await sendCommand(command);

		if (!response.success) {
			throw new Error(`HTTP error! status: ${response.message}`);
		} else {
			await new Promise((resolve) => setTimeout(resolve, 1000)); // 1 секунда
		}

		return response; // Предполагается, что ответ в формате JSON
	}

	// Реактивные вычисления
	const { stopDisabled, pauseResumeDisabled, nextStageDisabled, resumeShow, isWaiting } = $derived({
		stopDisabled: !status || status.stage === 'waiting',
		pauseResumeDisabled: !status || ['waiting', 'tp1_waiting'].includes(status.stage),
		nextStageDisabled: status && (status.stage == 'waiting' || status.stage == 'finished'),
		resumeShow: status?.status === 'paused',
		isWaiting: status?.stage === 'waiting'
	});
</script>

<div class="flex min-w-0 flex-col gap-3">
	<div class="min-w-0">
		<ProfileSelector />
	</div>

	<!-- Аварийная остановка: единственное действие без подтверждения -->
	<button
		type="button"
		class="btn btn-block gap-2 font-semibold stop-all"
		onclick={() => sendRequest('stop')}
	>
		<Allert class="size-4 shrink-0" />
		<span>Аварийная остановка</span>
	</button>

	<!-- Плановое управление процессом -->
	<div class="grid grid-cols-3 gap-1.5">
		<button
			type="button"
			class="btn btn-sm h-auto flex-col gap-1 py-2"
			disabled={stopDisabled}
			onclick={() => confirmModalStop()}
		>
			<Stop class="size-5 shrink-0" />
			<span class="text-xs leading-tight">Прервать</span>
		</button>

		<button
			type="button"
			class="btn btn-primary btn-sm h-auto flex-col gap-1 py-2"
			onclick={() =>
				isWaiting ? confirmModalStart() : resumeShow ? confirmModalResume() : confirmModalPause()}
		>
			{#if isWaiting || resumeShow}
				<Play class="size-5 shrink-0" />
			{:else}
				<Pause class="size-5 shrink-0" />
			{/if}
			<span class="text-xs leading-tight">
				{isWaiting ? 'Старт' : resumeShow ? 'Продолжить' : 'Пауза'}
			</span>
		</button>

		<button
			type="button"
			class="btn btn-sm h-auto flex-col gap-1 py-2"
			disabled={stopDisabled}
			onclick={() => confirmModalNext()}
		>
			<Next class="size-5 shrink-0" />
			<span class="text-xs leading-tight">Далее</span>
		</button>
	</div>

	{#if $readOnlyInitialized && !$readOnly}
		<button
			type="button"
			class="btn btn-block stage-settings"
			onclick={changeStageModal}
			disabled={isWaiting}
		>
			Настройки этапа
		</button>
	{/if}
</div>

<style>
	/*
	 * Глобальный `.btn` в +layout.svelte задаёт `background: none; border: none`,
	 * поэтому DaisyUI-модификаторы вроде `btn-error` и `btn-outline` здесь не
	 * дают фона. Локальные классы (скоупленные Svelte-классом специфичнее
	 * `.btn`) возвращают двум кнопкам их вид: аварийная — красная, «Настройки
	 * этапа» — контурная.
	 */
	.stop-all {
		background-color: var(--red-600, #dc2626);
		color: var(--white, #fff);
	}

	.stop-all:hover:not(:disabled) {
		background-color: var(--red-700, #b91c1c);
	}

	.stage-settings {
		border: 1px solid color-mix(in oklab, var(--color-base-content) 25%, transparent);
		background-color: transparent;
		color: var(--color-base-content);
	}

	.stage-settings:hover:not(:disabled) {
		background-color: color-mix(in oklab, var(--color-base-content) 8%, transparent);
	}
</style>
