<script lang="ts">
	import { modals } from 'svelte-modals';
	import Cancel from '~icons/tabler/x';
	import Check from '~icons/tabler/check';
	import ChevronLeft from '~icons/tabler/chevron-left';
	import ChevronRight from '~icons/tabler/chevron-right';

	import Step1 from '$lib/components/StartWizard/steps/WizardStep1.svelte';
	import Step2 from '$lib/components/StartWizard/steps/WizardStep2.svelte';
	import Step3 from '$lib/components/StartWizard/steps/WizardStep3.svelte';
	import Step4 from '$lib/components/StartWizard/steps/WizardStep4.svelte';
	import Step5 from '$lib/components/StartWizard/steps/WizardStep5.svelte';
	import Step6 from '$lib/components/StartWizard/steps/WizardStep6.svelte';
	import Step7 from '$lib/components/StartWizard/steps/WizardStep7.svelte';
	import type { SsvcSettings } from '$lib/types/ssvc';
	import { fetchSettings, getInfo, saveSettings, sendCommand } from '$lib/api/ssvcApi';
	import {
		filterWritableSettings,
		type SettingsCapabilities
	} from '$lib/utils/settingCapabilities';
	import { getActiveProfile, saveCurrentSettingsToProfile } from '$lib/api/Profiles';
	import { normalizeSettingsForWizard } from '$lib/components/StartWizard/wizardDefaults';
	import { formulaStartTempForMode } from '$lib/actions/rectificationRules';
	import { deepDiff } from '$lib/utils/deepDiff';
	import {
		filterPayloadByFirmwareMode,
		isLateHeadsMode,
		isTailsMode,
		lateHeadsStageAvailable,
		releaseFieldsAvailable,
		tailsStageAvailable
	} from '$lib/utils/firmwareMode';
	import { validateSsvcSettings } from '$lib/utils/apiLimits';
	import { notifications } from '$lib/components/toasts/notifications';

	interface Props {
		isOpen: boolean;
	}

	interface Step {
		id: number;
		title: string;
		component: any;
		condition?: (s: SsvcSettings | undefined) => boolean;
		requiresInitialData?: boolean;
		initialData?: Record<string, unknown>; // Гарантирует, что это объект
	}

	let { isOpen }: Props = $props();
	let isLoading = $state(false);
	let settings = $state<SsvcSettings | undefined>(undefined);
	// Снимок настроек на момент открытия мастера: база для частичного
	// обновления. Всё, что пользователь не менял, на контроллер не уходит.
	let originalSettings = $state<SsvcSettings | undefined>(undefined);
	let stepData = $state<Record<number, any>>({}); // Новое состояние для данных шагов
	let cachedVisibleSteps = $state<Step[]>([]); // Кэшированные видимые шаги
	let currentIndex = $state(0);
	let isStepDataInitialized = $state(false);
	let hasFetchedInitialData = $state(false);
	/**
	 * «Сброс и снижение» есть только у прошивки с подголовниками
	 * (`is_support_release` в `/rest/oc/info`). Пока ответа нет — считаем, что
	 * поля есть: скрывать их по сетевому сбою хуже, чем показать и получить
	 * ошибку SET уже при запуске.
	 */
	let releaseSupported = $state(true);
	/**
	 * Ветка прошивки из `/rest/oc/info` (`ssvc.mode`). Определяет, какие этапы
	 * есть у контроллера: 2.3.* — подголовники, 2.2.* — хвосты.
	 *
	 * Наличие поля в `/rest/settings` — не признак: профиль может принести
	 * `tails` от прежней ветки, и шаг «Хвосты» появлялся на устройстве 2.3.*,
	 * хотя `SET tails` такой контроллер не принимает.
	 */
	let firmwareMode = $state<string | undefined>(undefined);
	/** Внутренний реестр редактируемости настроек из `/rest/oc/info`. */
	let settingsCapabilities = $state<SettingsCapabilities | null>(null);

	// Текущий шаг из кэшированного массива
	const currentStep = $derived(cachedVisibleSteps[currentIndex] ?? null);

	async function getSsvcSetting(): Promise<void> {
		if (hasFetchedInitialData) return; // Предотвращаем повторные вызовы

		try {
			// Ветка прошивки — отдельным запросом: его отсутствие не должно
			// мешать загрузке настроек (и не должно ронять тесты/офлайн).
			try {
				const info = await getInfo();
				firmwareMode = info?.ssvc?.mode;
				settingsCapabilities = info?.oc?.settings ?? null;
				// Ветка 2.2.* (хвосты) не поддерживает release-поля; 2.3.* —
				// поддерживает. При неизвестной ветке — флаг openConnect.
				releaseSupported = releaseFieldsAvailable(
					firmwareMode,
					info?.oc.is_support_release
				);
			} catch {
				releaseSupported = true;
			}

			const loaded = await fetchSettings();
			const normalized = normalizeSettingsForWizard(loaded);
			settings = normalized;
			originalSettings = normalized ? structuredClone(normalized) : undefined;
			hasFetchedInitialData = true;

			// Инициализируем stepData только один раз при первой загрузке
			if (!isStepDataInitialized) {
				const initialStepData: Record<number, any> = {};
				for (const step of steps) {
					if (step.requiresInitialData && step.initialData) {
						initialStepData[step.id] = { ...step.initialData };
					} else {
						initialStepData[step.id] = {};
					}
				}
				stepData = initialStepData;
				isStepDataInitialized = true;
			}
		} catch (error) {
			console.error('Failed to fetch settings:', error);
		}
	}

	$effect(() => {
		if (isOpen && !hasFetchedInitialData) {
			getSsvcSetting();
		}
	});

	const steps: Step[] = [
		{ id: 1, title: 'Основные', component: Step1 },
		{ id: 2, title: 'Клапана', component: Step2 },
		{ id: 3, title: 'Головы', component: Step3 },
		{
			id: 4,
			title: 'Подголовники',
			component: Step4,
			// Ветка прошивки важнее наличия поля: профиль может содержать
			// `late_heads` от 2.3.*, а контроллер быть на 2.2.* с хвостами.
			condition: (s) => lateHeadsStageAvailable(s, firmwareMode)
		},
		{
			id: 5,
			title: 'Тело',
			component: Step5
		},
		{
			id: 6,
			title: 'Отбор',
			component: Step6,
			// Параллельный отбор — по полям своей ветки: `parallel` у 2.3.*,
			// `parallel_v1`/`parallel_v3` у 2.2.*. Ветка известна — поля чужой
			// ветки не делают шаг видимым.
			condition: (s) => {
				if (isTailsMode(firmwareMode)) {
					return Boolean(s?.parallel_v1) || Boolean(s?.parallel_v3);
				}
				if (isLateHeadsMode(firmwareMode)) return Boolean(s?.parallel);
				return Boolean(s?.parallel) || Boolean(s?.parallel_v1) || Boolean(s?.parallel_v3);
			}
		},
		{
			id: 7,
			title: 'Хвосты',
			component: Step7,
			condition: (s) => tailsStageAvailable(s, firmwareMode)
		}
	];

	// Шаги зависят от настроек (`condition`): набор пересобирается при их
	// изменении, иначе после правки ветки прошивки в списке оставались шаги,
	// которых в текущем наборе полей нет.
	$effect(() => {
		if (!settings) return;

		const newVisibleSteps = steps.filter((step) => {
			if (!step.condition) return true;
			return step.condition(settings);
		});

		const hasChanged =
			newVisibleSteps.length !== cachedVisibleSteps.length ||
			newVisibleSteps.some((step, i) => cachedVisibleSteps[i]?.id !== step.id);

		if (hasChanged) {
			cachedVisibleSteps = newVisibleSteps;

			if (currentIndex >= cachedVisibleSteps.length) {
				currentIndex = Math.max(0, cachedVisibleSteps.length - 1);
			}
		}
	});

	const nextStep = () => {
		if (currentIndex < cachedVisibleSteps.length - 1) currentIndex++;
	};

	const prevStep = () => {
		if (currentIndex > 0) currentIndex--;
	};

	const closeModal = () => {
		modals.close();
	};

	/**
	 * Переносит изменённые настройки в активный профиль.
	 *
	 * Без этого мастер менял только текущее состояние контроллера: при
	 * загрузке профиль применяется заново (`applyActiveProfileObservers`) и
	 * возвращает прежние значения — например, время отбора подголовников.
	 * Сбой записи профиля не отменяет запуск: настройки уже применены.
	 */
	async function persistActiveProfile(): Promise<void> {
		try {
			const active = (await getActiveProfile()) as unknown as { id?: string } | null;
			const id = active?.id;
			if (id == null) return;

			// `start_delay` в мастере редактируется напрямую, в формате мин:сек.
			// Передаём секунды в корень профиля (`stabilizationSec`), иначе при
			// следующем открытии модель пересчитает их из старых минут и потеряет
			// секундную точность.
			const persisted = await saveCurrentSettingsToProfile(String(id), {
				stabilizationSec: settings?.start_delay
			});
			if (!persisted) {
				notifications.warning(
					'Настройки применены, но не сохранены в активный профиль: после перезагрузки вернётся прежнее значение',
					7000
				);
			}
		} catch (error) {
			console.error('Не удалось сохранить настройки в активный профиль', error);
		}
	}

	const submitSettings = async () => {
		isLoading = true;
		try {
			// На контроллер уходят только поля, изменённые пользователем
			// относительно прочитанного состояния. Полный объект затирал
			// настройки, выставленные непосредственно на контроллере, а поля,
			// которых нет в PARAM_HANDLERS, отклоняли весь запрос.
			const diff = settings && originalSettings ? deepDiff(settings, originalSettings) : {};
			/**
			 * Поля чужой ветки прошивки отбрасываются до отправки: профиль мог
			 * принести `tails` от 2.2.* на устройство 2.3.* (и наоборот), и такой
			 * `SET` молча не применялся бы, а мастер показывал бы успех.
			 */
			// Справочные поля (для которых нет SET) не отправляем, даже если
			// будущая правка интерфейса случайно изменит их в черновике.
			const payload = filterWritableSettings(
				filterPayloadByFirmwareMode(diff, firmwareMode) as Record<string, unknown>,
				settingsCapabilities
			);
			// Начало формулы приводим к тому же значению, которое видел пользователь:
			// в «Авто 92+» это 92 °C, в остальных режимах — кламп 84…100 °C. Поле
			// уходит на контроллер, только если пользователь его действительно менял.
			if (settings && typeof payload.formula_start_temp === 'number') {
				payload.formula_start_temp = formulaStartTempForMode(
					settings.formula,
					payload.formula_start_temp
				);
			}

			if (Object.keys(payload).length > 0) {
				// Клиентская проверка контракта API до отправки: поля с
				// ограничениями (pair open≤period, иначе контроллер вернёт 400).
				// Проверяем только изменённые поля, но с полным контекстом
				// настроек: relation-правила зависят от других полей.
				const checkSettings = (settings ?? {}) as Record<string, unknown>;
				const merged = { ...checkSettings, ...payload };
				const keysToCheck = new Set(Object.keys(payload));
				// Отношение release_speed/heads_final < периода голов: изменение
				// периода heads тоже может нарушить его, хотя эти поля не в payload.
				// На ветке 2.2.* (хвосты) release-полей нет — не блокируем головы
				// из-за устаревших значений чужой ветки в профиле.
				if ('heads' in payload && !isTailsMode(firmwareMode)) {
					keysToCheck.add('release_speed');
					keysToCheck.add('heads_final');
				}
				const limitErrors = validateSsvcSettings(merged, keysToCheck);
				if (limitErrors.length > 0) {
					notifications.error(limitErrors[0].message, 7000);
					return;
				}
				const saved = await saveSettings(payload);
				if (!saved) {
					// Контроллер мог не поставить SET в очередь: часть настроек
					// не применена, поэтому процесс не запускаем.
					notifications.error('Контроллер не применил настройки. Ректификация не запущена.', 7000);
					return;
				}
				// Профиль хранит снимок настроек контроллера: сохраняем после
				// успешной записи, иначе значение откатится при перезагрузке.
				await persistActiveProfile();
			}

			const started = await sendCommand('start');
			if (!started.success) {
				notifications.error(
					`Не удалось запустить ректификацию: ${started.message ?? 'неизвестная ошибка'}`,
					7000
				);
				return;
			}

			closeModal();
		} catch (error) {
			console.error('Ошибка при сохранении настроек:', error);
			notifications.error('Ошибка при сохранении настроек', 7000);
		} finally {
			isLoading = false;
		}
	};
</script>

{#if isOpen}
	<!--
		Модалка на DaisyUI по шаблону layout-guide §4.5: оверлей, центрирование,
		скруглённая панель. Прежние `.wizard` / `.steps-container` / `.wizard-nav`
		приходили из глобального SCSS, из-за чего панель была белой в тёмной
		теме (`--white`) и прокручивалась вторым скроллом внутри страницы.
	-->
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<button
			type="button"
			class="absolute inset-0 bg-black/40 backdrop-blur-sm"
			aria-label="Закрыть мастер"
			onclick={closeModal}
			disabled={isLoading}
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="start-wizard-title"
			class="border-base-content/10 bg-base-100 relative z-10 flex h-[calc(100dvh_-_2rem)] w-full
			       max-w-2xl flex-col gap-3 overflow-hidden rounded-2xl border p-4 shadow-2xl md:max-h-[48rem]"
		>
			<header class="flex shrink-0 items-start justify-between gap-3">
				<h2 id="start-wizard-title" class="text-lg font-semibold">Мастер запуска ректификации</h2>
				<button
					type="button"
					class="btn btn-ghost btn-sm btn-square"
					onclick={closeModal}
					aria-label="Закрыть"
					title="Закрыть"
					disabled={isLoading}
				>
					<Cancel class="size-4 shrink-0" aria-hidden="true" />
				</button>
			</header>

			<!--
				Шаги — свой список, а не сдвигаемая лента: лента зависела от
				`--step-width` из SCSS и на узком экране обрезала подписи.
				Текущий шаг выделен цветом и `aria-current`.
			-->
			<ol class="m-0 flex shrink-0 list-none flex-wrap gap-1.5 p-0">
				{#each cachedVisibleSteps as step, i (step.id)}
					<li
						class="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs {i === currentIndex
							? 'bg-primary text-primary-content font-semibold'
							: 'text-base-content/60'}"
						aria-current={i === currentIndex ? 'step' : undefined}
					>
						<span
							class="flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold {i ===
							currentIndex
								? 'bg-primary-content text-primary'
								: 'bg-base-content/10'}"
						>
							{i + 1}
						</span>
						<span class="truncate">{step.title}</span>
					</li>
				{/each}
			</ol>

			{#if settings && currentStep && cachedVisibleSteps.length > 0}
				{@const Component = currentStep.component}
				<!-- Прокручивается содержимое шага, а не страница под модалкой. -->
				<div class="min-h-0 flex-1 overflow-y-auto py-1">
					<Component
						bind:settings
						{...stepData[currentStep.id]}
						releaseSupported={currentStep.id === 3 ? releaseSupported : undefined}
						firmwareMode={currentStep.id === 6 ? firmwareMode : undefined}
					/>
				</div>
			{:else}
				<div class="flex flex-1 items-center justify-center gap-2" role="status">
					<span class="loading loading-spinner loading-sm text-primary" aria-hidden="true"></span>
					<span class="text-base-content/60 text-sm">Загрузка настроек…</span>
				</div>
			{/if}

			<div
				class="border-base-content/10 flex shrink-0 items-center justify-between gap-2 border-t pt-3"
			>
				{#if cachedVisibleSteps.length > 1}
					<button
						type="button"
						onclick={prevStep}
						class="btn btn-ghost btn-sm"
						disabled={isLoading}
					>
						<ChevronLeft class="size-4 shrink-0" aria-hidden="true" />
						Назад
					</button>
				{:else}
					<span></span>
				{/if}

				{#if currentIndex < cachedVisibleSteps.length - 1}
					<button
						type="button"
						onclick={nextStep}
						class="btn btn-primary btn-sm"
						disabled={isLoading}
					>
						Дальше
						<ChevronRight class="size-4 shrink-0" aria-hidden="true" />
					</button>
				{:else}
					<button
						type="button"
						onclick={submitSettings}
						class="btn btn-start btn-sm"
						disabled={isLoading}
					>
						{#if isLoading}
							<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
						{:else}
							<Check class="size-4 shrink-0" aria-hidden="true" />
						{/if}
						Запустить
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	/**
	 * «Запустить» — главное действие мастера, но `btn-success` без фона:
	 * глобальный `.btn` в `+layout.svelte` задаёт `background: none`
	 * (layout-guide §6.1).
	 */
	.btn-start {
		background-color: var(--color-success);
		color: var(--color-success-content);
	}

	.btn-start:hover:not(:disabled) {
		opacity: 0.9;
	}
</style>
