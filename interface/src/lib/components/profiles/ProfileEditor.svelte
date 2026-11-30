<script lang="ts">
	import { createDefaultProfile, DistillationCycleModel } from '$lib/actions/DistillationCycleModel';
	import ChevronDown from '~icons/tabler/chevron-down';
	import { slide } from 'svelte/transition';
	import AnalyticsValue from './AnalyticsValue.svelte';
	import { getProfileContent } from '$lib/api/Profiles';
	import { getInfo, infoCacheVersion } from '$lib/api/ssvcApi';
	import {
		FORMULA_START_TEMP_MAX,
		FORMULA_START_TEMP_MIN,
		PREDEC_VALUES,
		formulaModeHint,
		formulaStartTempForMode,
		minHysteresisFor,
		normalizeFormulaStartTemp,
		predecLabel,
		predecState
	} from '$lib/actions/rectificationRules';
	import type { OcApiFeature, Profile } from '$lib/types/ssvc';
	import type { RectificationProfile } from '@ssvc/rectification';
	import { stripNumericKeysAtRoot } from '$lib/utils/profileSanitize';
	import { formatDuration, formatFlow, formatPercent, formatTemp, formatVolume } from '$lib/utils/formatters';
	import { RESULT_LABELS } from '$lib/components/profiles/calculator/calculatorLabels';
	import KpnPopover from '$lib/components/profiles/KpnPopover.svelte'; // Опционально для иконки
	import { page } from '$app/state';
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

	// sourceProfile содержит все редактируемые поля формы
	// createDefaultProfile() — дефолт модели (RectificationProfile): id/name/createdAt
	// и analytics добавятся после загрузки/расчёта профиля.
	let sourceProfile = $state<Profile>(createDefaultProfile() as unknown as Profile);
	// profile является производным состоянием, которое автоматически пересчитывается
	let profile = $derived(model.calculateProcess(sourceProfile));

	/**
	 * Мастер — основная форма редактора с 2026-11-23.
	 *
	 * Старая форма остаётся аварийным путём по `?wizard=0`: удалять её сразу
	 * рискованно, пока «Реле OC» и часть сценариев сохранения живут в ней.
	 */
	const wizardEnabled = $derived(page.url.searchParams.get('wizard') !== '0');

	/**
	 * Черновик мастера → `sourceProfile`.
	 *
	 * Дальше работает прежнее сохранение: `profile = calculateProcess(sourceProfile)`
	 * отдаёт вычисленные `heads_timer`/`start_delay`, вкладка «Реле OC» видит те же
	 * значения, а `analytics` по-прежнему не попадает в payload (`handleSave`).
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

	// Возможности UART API: `predec` и режим «Авто 92+» появились в 1.9.
	// Запрашиваем /rest/oc/info по образцу WizardStep1 и блокируем контролы на
	// старом контроллере: иначе SET молча отбросится очередью, а профиль
	// сохранится «как будто применился».
	let apiFeatures = $state<OcApiFeature[]>([]);

	$effect(() => {
		void $infoCacheVersion;
		let cancelled = false;
		void (async () => {
			try {
				const info = await getInfo();
				if (!cancelled) {
					apiFeatures = info?.oc.api_features ?? [];
				}
			} catch {
				// Нет связи с контроллером: считаем возможности недоступными, но
				// редактор профиля продолжает работать с остальными полями.
				if (!cancelled) apiFeatures = [];
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	const formulaAuto92Available = $derived(
		apiFeatures.find((feature) => feature.name === 'formula_auto92')?.available ?? false
	);
	const predecAvailable = $derived(
		apiFeatures.find((feature) => feature.name === 'predec')?.available ?? false
	);

	/** 0,12 → «0,12»: подписи и предупреждения в русской десятичной записи. */
	const formatNumber = (value: number): string => value.toFixed(2).replace('.', ',');

	const predecMinHyst = $derived(minHysteresisFor(sourceProfile.ssvcSettings.predec));
	const hysteresisTooSmall = $derived(
		predecState(sourceProfile.ssvcSettings.predec, sourceProfile.ssvcSettings.hyst) ===
			'hysteresis-too-small'
	);
	const auto92WithoutPredec = $derived(
		sourceProfile.ssvcSettings.formula === 2 && sourceProfile.ssvcSettings.predec === 0
	);

	// Вычисляем сумму процентов всех фракций
	const totalFractionPercent = $derived.by(() => {
		let total = 0;
		// Головы всегда включены
		total += Number(sourceProfile.heads.percent) || 0;
		if (sourceProfile.late_heads.enabled) {
			total += Number(sourceProfile.late_heads.percent) || 0;
		}
		if (sourceProfile.tails.enabled) {
			total += Number(sourceProfile.tails.percent) || 0;
		}
		return total;
	});

	const isFractionSumInvalid = $derived(totalFractionPercent > 100);

	let editorTab = $state<'process' | 'relays'>('process');
	const showRelayTab = $derived(!!(page.data as { features?: Record<string, unknown> }).features?.openConnectUserRelays);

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

	// Длительность — общий форматтер (Task 15): числа те же, что в просмотре
	// профиля и документации; локальная копия `formatTime` удалена.
	const formatTime = formatDuration;

	// Функции для управления взаимоисключающими полями для Голов
	function handleHeadsFlowInput(e: any) {
		if (e.target.value) {
			sourceProfile.heads.targetCycles = 0;
		}
	}

	function handleHeadsCyclesInput(e: any) {
		if (e.target.value) {
			sourceProfile.heads.targetFlowMlh = 0;
		}
	}

	// Функции для управления взаимоисключающими полями для Тела
	function handleBodyInitialSpeedInput(e: any) {
		if (e.target.value) {
			sourceProfile.hearts.targetFlowMlh = 0;
		}
	}

	function handleSave() {
		if (isFractionSumInvalid) {
			console.error('Сумма фракций превышает 100%');
			return;
		}
		// Превью считает по нормализованному значению: в «Авто 92+» это 92 °C,
		// в остальных режимах — кламп 84…100. Сохраняем ровно то же значение,
		// иначе в профиль могло уйти 120 °C или пустая строка.
		sourceProfile.ssvcSettings.formula_start_temp = formulaStartTempForMode(
			sourceProfile.ssvcSettings.formula,
			sourceProfile.ssvcSettings.formula_start_temp
		);
		// Снимок + JSON: убираем прокси; удаляем артефакты {0,1,...} от прошлых битых загрузок (spread массива в объект)
		const cloned = JSON.parse(JSON.stringify(profile)) as Profile & Record<string, unknown>;
		const payload = stripNumericKeysAtRoot(cloned) as Profile & Record<string, unknown>;
		// Task 9: `analytics` — результат расчёта, а не поле профиля. Сохранять его
		// нельзя: иначе в профиль попадут устаревшие таймеры/issues.
		delete (payload as Record<string, unknown>).analytics;
		// Устаревшие виртуальные пропускные способности калькулятора в профиль
		// не пишем: их заменил `ssvcSettings.valve_bw[2]`.
		delete (payload as Record<string, unknown>).virtual_bw_late;
		delete (payload as Record<string, unknown>).virtual_bw_tails;
		// Task 9/D3-A: `ssvcSettings.heads_timer` модель уже отдаёт без
		// стабилизации, а `start_delay` — равным стабилизации (≤18000 гарантирует
		// валидация stabilizationMin 0…300). Отдельно ничего не пересчитываем:
		// в payload уже лежит вычисленный `ssvcSettings.start_delay`.
		const finalProfile: Profile = {
			...payload,
			id: profileInfo.id,
			name: profileInfo.name,
			...(profileInfo.createdAt ? { createdAt: profileInfo.createdAt } : {})
		};
		onSave(finalProfile);
	}

	/**
	 * Кнопка нижней панели.
	 *
	 * В мастере она сохраняет тем же путём, что и шаг «Проверка» (иначе в
	 * профиль попали бы устаревшие `virtual_bw_*`); без мастера работает
	 * прежний `handleSave`.
	 */
	function handleSaveClick(): void {
		if (wizardEnabled) {
			handleWizardSave(sourceProfile as unknown as RectificationProfile);
			return;
		}
		handleSave();
	}

	// В секцию <script>
	function displayValue(val: number): string {
		return val === -1 ? '' : val.toString();
	}

	function handleOptionalInput(e: Event, field: 'release_timer' | 'release_speed' | 'heads_final') {
		const target = e.target as HTMLInputElement;
		const val = target.value;

		if (val === '') {
			sourceProfile.ssvcSettings[field] = -1;
		} else {
			sourceProfile.ssvcSettings[field] = Number(val);
		}
	}

</script>

{#if isLoading}
	<div class="loader">Загрузка профиля...</div>
{:else}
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
			{#if wizardEnabled}
				<ProfileCalculator
					initialProfile={sourceProfile}
					onDraftChange={handleWizardDraft}
					onSave={handleWizardSave}
					{onCancel}
				/>
			{:else}
		<!-- ======================================================================= -->
		<!-- ОБЩИЕ ПАРАМЕТРЫ                                                         -->
		<!-- ======================================================================= -->
		<div class="profile-card">
			<div class="card-header">
				<h3 class="card-title">Параметры процесса</h3>
			</div>
			<div class="settings-section">
				<div class="input-group">
					<span class="input-label">Мощность, кВт</span>
					<input class="input-field" type="number" bind:value={sourceProfile.powerKw} step="0.1" />
				</div>
				<div class="input-group">
					<span class="input-label">Объем заливки, л</span>
					<input class="input-field" type="number" bind:value={sourceProfile.volumeL} step="0.5" />
				</div>
				<div class="input-group">
					<span class="input-label">Крепость, %</span>
					<input class="input-field" type="number" bind:value={sourceProfile.strengthVol} />
				</div>
				<div class="input-group">
					<span class="input-label">Стабилизация, мин</span>
					<input class="input-field" type="number" bind:value={sourceProfile.stabilizationMin} />
				</div>
			</div>
		</div>

		<!-- ======================================================================= -->
		<!-- НАСТРОЙКИ ФРАКЦИЙ                                                       -->
		<!-- ======================================================================= -->
		<div class="profile-card">
			<div class="card-header">
				<h3 class="card-title">Настройки отбора по фракциям</h3>
				{#if isFractionSumInvalid}
					<div class="fraction-warning">
						Сумма фракций (АС): {totalFractionPercent.toFixed(1)}% - не может быть больше 100%
					</div>
				{/if}
			</div>


			<!-- Головы -->
			<details class="fraction-details" open>
				<summary>
					<div class="summary-content" >
						<span>Головы</span>
						<div class="summary-controls">
							<ChevronDown class="chevron" />
						</div>
					</div>
				</summary>

				<div class="fraction-body" transition:slide|local>
					<!-- Левая колонка: Настройки -->
					<div class="settings-col">
						<h4 class="col-title">Параметры отбора</h4>
						<div class="input-group">
							<span class="input-label">% от АС</span>
							<input class="input-field" type="number" bind:value={sourceProfile.heads.percent} />
						</div>
						<div class="input-group">
							<span class="input-label">Клапан, мл/ч</span>
							<input class="input-field" type="number" bind:value={sourceProfile.ssvcSettings.valve_bw[0]} />
						</div>
						<div class="sub-settings-grid">
							<div class="sub-settings-group">
								<h5 class="sub-settings-title">Режим расчета (укажите одно)</h5>
								<div class="input-group">
									<span class="input-label">Циклы полного испарения АС</span>
									<input class="input-field" type="number" placeholder="Авто (2)" bind:value={sourceProfile.heads.targetCycles} oninput={handleHeadsCyclesInput} step="0.1" />
								</div>
								<div class="input-group">
									<span class="input-label">Желаемая скорость, мл/ч</span>
									<input class="input-field" type="number" placeholder="Авто" bind:value={sourceProfile.heads.targetFlowMlh} oninput={handleHeadsFlowInput} />
								</div>
							</div>
							<div class="sub-settings-group">
								<h5 class="sub-settings-title">Расчет клапанов</h5>
								<div class="input-group">
									<span class="input-label">Период SSVC, сек</span>
									<div class="input-with-initial">
										<input
											class="input-field"
											type="number"
											value={sourceProfile.ssvcSettings.heads[1]}
											oninput={(e) => {
												sourceProfile.ssvcSettings.heads[1] = Number(e.currentTarget.value);
											}}
										/>
										<span class="initial-value">
												({profile.ssvcSettings.heads[1]})
										</span>
									</div>
								</div>
							</div>
							<div class="sub-settings-group">
								<h5 class="sub-settings-title">Сброс и снижение</h5>

								<div class="input-group" class:is-disabled={sourceProfile.ssvcSettings.release_timer === -1}>
									<span class="input-label">Продолжительность сброса (сек)</span>
									<input
											class="input-field"
											type="number"
											placeholder="Выкл"
											value={displayValue(sourceProfile.ssvcSettings.release_timer)}
											oninput={(e) => handleOptionalInput(e, 'release_timer')}
									/>
								</div>

								<div class="input-group" class:is-disabled={sourceProfile.ssvcSettings.release_speed === -1}>
									<span class="input-label">Время сброса (сек)</span>
									<input
											class="input-field"
											type="number"
											step="0.1"
											placeholder="Выкл"
											value={displayValue(sourceProfile.ssvcSettings.release_speed)}
											oninput={(e) => handleOptionalInput(e, 'release_speed')}
									/>
								</div>

								<div class="input-group" class:is-disabled={sourceProfile.ssvcSettings.heads_final === -1}>
									<span class="input-label">Время открытия в конце этапа (сек)</span>
									<input
											class="input-field"
											type="number"
											step="0.1"
											placeholder="Выкл"
											value={displayValue(sourceProfile.ssvcSettings.heads_final)}
											oninput={(e) => handleOptionalInput(e, 'heads_final')}
									/>
								</div>
							</div>
						</div>
					</div>

					<!-- Правая колонка: Расчет -->
					<div class="results-col">
						<h4 class="col-title">Расчетные значения</h4>
						<AnalyticsValue label="Объём" value={formatVolume(profile.analytics.fractions.headsMl)} />
						{#if profile.analytics.fractions.releaseMl > 0}
							<AnalyticsValue
									label="Объём сброса"
									value={formatVolume(profile.analytics.fractions.releaseMl)}
							/>
						{/if}
						<AnalyticsValue label="Скорость отбора" value={formatFlow(profile.analytics.flows.heads)} />
						<KpnPopover id="kpn-heads" rangeKey="heads" {profile} />
						{#if sourceProfile.ssvcSettings.release_timer > 0 && profile.analytics.flows.heads_release > 0}
							<AnalyticsValue
									label="Скорость сброса"
									value={formatFlow(profile.analytics.flows.heads_release)}
							/>
						{/if}

						{#if sourceProfile.ssvcSettings.heads_final > 0 && profile.analytics.flows.heads_final > 0}
							<AnalyticsValue
									label="Финальная скорость"
									value={formatFlow(profile.analytics.flows.heads_final)}
							/>
						{/if}
						<!-- Task 9/D3: «Время этапа» здесь — ровно сохраняемый
						     `ssvcSettings.heads_timer` (чистый отбор, без стабилизации).
						     Стабилизация показана отдельной строкой в итоговой
						     аналитике. Не вычитаем её из analytics.timers.heads: для
						     невыполнимого плана analytics считает по плану, а в профиль
						     сохраняются входные настройки — значения разошлись бы. -->
						<AnalyticsValue
								label="Время этапа"
								value={formatTime(profile.ssvcSettings.heads_timer)}
						/>
						<AnalyticsValue label={RESULT_LABELS.oneCycleTime} value={formatTime(profile.analytics.oneCycleTime)} />
						<AnalyticsValue label="Время" value={profile.ssvcSettings.heads[0]} />
						<AnalyticsValue label="Период" value={profile.ssvcSettings.heads[1]} />
					</div>
				</div>
			</details>

			<details class="fraction-details">
				<summary>
					<div class="summary-content" class:active={sourceProfile.late_heads.enabled}>
						<span>Подголовники</span>
						<div class="summary-controls">
							<input
									type="checkbox"
									bind:checked={sourceProfile.late_heads.enabled}
									onchange={() => { if (sourceProfile.late_heads.enabled) sourceProfile.tails.enabled = false }}
							>
							<ChevronDown class="chevron" />
						</div>
					</div>
				</summary>
				{#if sourceProfile.late_heads.enabled}
					<div class="fraction-body" transition:slide|local>
						<!-- Левая колонка: Настройки -->
						<div class="settings-col">
							<h4 class="col-title">Параметры отбора</h4>
							<div class="input-group">
								<span class="input-label">% от АС</span>
								<input class="input-field" type="number" bind:value={sourceProfile.late_heads.percent} />
							</div>
							<div class="input-group">
								<span class="input-label">Клапан, мл/ч</span>
								<input class="input-field" type="number" bind:value={sourceProfile.ssvcSettings.valve_bw[2]} />
							</div>
							<div class="sub-settings-grid">
								<div class="sub-settings-group">
									<h5 class="sub-settings-title">Режим расчета</h5>
									<div class="input-group">
										<span class="input-label">Желаемая скорость, мл/ч</span>
										<input class="input-field" type="number" placeholder="Авто" bind:value={sourceProfile.late_heads.targetFlowMlh} />
									</div>
								</div>
								<div class="sub-settings-group">
									<h5 class="sub-settings-title">Настройки SSVC (прошивка)</h5>
									<div class="input-group">
										<span class="input-label">Период SSVC, сек</span>
										<div class="input-with-initial">
											<input
												class="input-field"
												type="number"
												value={sourceProfile.ssvcSettings.late_heads[1]}
												oninput={(e) => sourceProfile.ssvcSettings.late_heads[1] = Number(e.currentTarget.value)}
											/>
											<span class="initial-value">
													({profile.ssvcSettings.late_heads[1]})
											</span>
										</div>

									</div>
								</div>
							</div>
						</div>

						<!-- Правая колонка: Расчет -->
						<div class="results-col">
							<h4 class="col-title">Расчетные значения</h4>
							<AnalyticsValue label="Объём" value={formatVolume(profile.analytics.fractions.lateHeadsMl)} />
							<AnalyticsValue label="Скорость" value={formatFlow(profile.analytics.flows.late_heads)} />
							<KpnPopover id="kpn-late-heads" rangeKey="late_heads" {profile} />
							<AnalyticsValue label="Время этапа" value={formatTime(profile.analytics.timers.late_heads)} />
							<AnalyticsValue label="Время" value={profile.ssvcSettings.late_heads[0]} />
							<AnalyticsValue label="Период" value={profile.ssvcSettings.late_heads[1]} />
						</div>
					</div>
				{/if}
			</details>

			<details class="fraction-details" open>
				<summary>
					<div class="summary-content active">
						<span>Тело</span>
						<div class="summary-controls">
							<ChevronDown class="chevron" />
						</div>
					</div>
				</summary>
				<div class="fraction-body" transition:slide|local>
					<!-- Левая колонка: Настройки -->
					<div class="settings-col">
						<h4 class="col-title">Параметры отбора</h4>

						<div class="sub-settings-grid sub-settings-grid--no-top">
							<div class="sub-settings-group">
								<h5 class="sub-settings-title">Завершение отбора</h5>
								<div class="input-group">
									<span class="input-label">Стоп по Т куба (датчик ТД2), °C</span>
									<input class="input-field" type="number" step="0.1" placeholder="Напр. 90.0" bind:value={sourceProfile.ssvcSettings.hearts_finish_temp} />
								</div>
								<div class="input-group" class:input-disabled={sourceProfile.ssvcSettings.hearts_finish_temp > 0}>
									<span class="input-label">% от АС</span>
									<input class="input-field" type="number" bind:value={sourceProfile.hearts.percent} disabled={sourceProfile.ssvcSettings.hearts_finish_temp > 0} />
								</div>
							</div>

							<div class="sub-settings-group">
								<h5 class="sub-settings-title">Снижение (Формула)</h5>
								<div class="formula-controls">
									<label class="input-label" for="formulaMode">Режим</label>
									<select
										id="formulaMode"
										bind:value={sourceProfile.ssvcSettings.formula}
									>
										<option value={0}>Выкл</option>
										<option value={1}>Вкл</option>
										<option
											value={2}
											disabled={!formulaAuto92Available}
											title={formulaAuto92Available ? undefined : 'Требуется API 1.9'}
										>
											Авто 92+
										</option>
									</select>
									<div class="formula-inputs" class:disabled={sourceProfile.ssvcSettings.formula === 0}>
										<div class="input-group">
											<span class="input-label">Начало, °C</span>
											{#if sourceProfile.ssvcSettings.formula === 2}
												<input
													class="input-field"
													type="number"
													value={92}
													disabled
													title="В «Авто 92+» начало формулы — 92 °C"
												/>
											{:else}
												<input
													class="input-field"
													type="number"
													min={FORMULA_START_TEMP_MIN}
													max={FORMULA_START_TEMP_MAX}
													step="0.1"
													disabled={sourceProfile.ssvcSettings.formula === 0}
													bind:value={sourceProfile.ssvcSettings.formula_start_temp}
												/>
											{/if}
										</div>
										<div class="input-group">
											<span class="input-label">Гист.</span>
											<input class="input-field" type="number" step="0.01" bind:value={sourceProfile.ssvcSettings.hyst} />
										</div>
										<div class="input-group">
											<span class="input-label">Декр. %</span>
											<input class="input-field" type="number" bind:value={sourceProfile.ssvcSettings.decrement} />
										</div>
									</div>
								</div>

								<div class="formula-controls">
									<label class="input-label" for="predecMode">Предекремент</label>
									<select
										id="predecMode"
										bind:value={sourceProfile.ssvcSettings.predec}
										disabled={!predecAvailable}
										title={predecAvailable ? undefined : 'Требуется API 1.9'}
									>
										{#each PREDEC_VALUES as value}
											<option {value}>{predecLabel(value)}</option>
										{/each}
									</select>
								</div>

								<!-- Пояснение режима и предупреждения о несовместимых сочетаниях.
								     Сохранение не блокируем: профиль можно сохранить, но «молча
								     нерабочее» сочетание должно быть видно. -->
								<p class="formula-hint">{formulaModeHint(sourceProfile.ssvcSettings.formula)}</p>

								{#if auto92WithoutPredec || hysteresisTooSmall}
									<div class="formula-warning" role="status">
										{#if auto92WithoutPredec}
											<p>
												«Авто 92+» не сработает: режим включается после первого
												предекремента, а предекремент выключен. Включите предекремент
												({predecLabel(7)} или {predecLabel(13)}) или выберите обычную
												формулу.
											</p>
										{/if}
										{#if hysteresisTooSmall && predecMinHyst !== null}
											<p>
												Предекремент {predecLabel(sourceProfile.ssvcSettings.predec)} при
												гистерезисе {formatNumber(sourceProfile.ssvcSettings.hyst)} °C не
												сработает — контроллер отключит его. Нужен гистерезис не меньше
												{formatNumber(predecMinHyst)} °C.
											</p>
										{/if}
									</div>
								{/if}
							</div>
						</div>

						<div class="sub-settings-grid">
							<div class="sub-settings-group">
								<h5 class="sub-settings-title">Скорость и оборудование</h5>
								<div class="input-group">
									<span class="input-label">Клапан, мл/ч</span>
									<input class="input-field" type="number" bind:value={sourceProfile.ssvcSettings.valve_bw[1]} />
								</div>
								<div class="input-group">
									<span class="input-label">Начальная скорость отбора, мл/ч</span>
									<input class="input-field" type="number" bind:value={sourceProfile.hearts.targetFlowMlh} placeholder="Авто" />
								</div>
							</div>

							<div class="sub-settings-group">
								<h5 class="sub-settings-title">Настройки SSVC</h5>
								<div class="input-group">
									<span class="input-label">Период, сек</span>
									<div class="input-with-initial">
										<input class="input-field" type="number" value={sourceProfile.ssvcSettings.hearts[1]} oninput={(e) => sourceProfile.ssvcSettings.hearts[1] = Number(e.currentTarget.value)} />
										<span class="initial-value">({profile.ssvcSettings.hearts[1]})</span>
									</div>
								</div>
							</div>
						</div>
					</div>

					<!-- Правая колонка: Расчет -->
					<div class="results-col">
						<h4 class="col-title">Расчетные значения</h4>

						<AnalyticsValue label="Объём" value={formatVolume(profile.analytics.fractions.heartsMl)} />

						{#if sourceProfile.ssvcSettings.formula && sourceProfile.ssvcSettings.decrement > 0}
							<AnalyticsValue
									label="Скорость (Н/К/Ср)"
									value={`${profile.analytics.flows.hearts} / ${profile.analytics.flows.hearts_final} / ${profile.analytics.flows.hearts_avg} мл/ч`}
							/>
						{:else}
							<AnalyticsValue label="Скорость" value={formatFlow(profile.analytics.flows.hearts)} />
						{/if}
						<KpnPopover id="kpn-hearts" rangeKey="hearts" {profile} />
						<AnalyticsValue label="Время этапа" value={formatTime(profile.analytics.timers.hearts)} />
						<AnalyticsValue label="Открытие" value={`${profile.ssvcSettings.hearts[0]} сек`} />
						<AnalyticsValue label="Период" value={`${profile.ssvcSettings.hearts[1]} сек`} />
					</div>
				</div>
			</details>

			{#if sourceProfile.tails.enabled}
				<details class="fraction-details">
					<summary>
						<div class="summary-content" class:active={sourceProfile.tails.enabled}>
							<span>Хвосты</span>
							<div class="summary-controls">
								<input
										type="checkbox"
										bind:checked={sourceProfile.tails.enabled}
										onchange={() => { if (sourceProfile.tails.enabled) sourceProfile.late_heads.enabled = false }}
								>
								<ChevronDown class="chevron" />
							</div>
						</div>
					</summary>

						<div class="fraction-body" transition:slide|local>
							<!-- Левая колонка: Настройки -->
							<div class="settings-col">
								<h4 class="col-title">Параметры отбора</h4>
								<div class="input-group">
									<span class="input-label">% от АС</span>
									<input class="input-field" type="number" bind:value={sourceProfile.tails.percent} />
								</div>
								<div class="input-group">
									<span class="input-label">Клапан, мл/ч</span>
									<input class="input-field" type="number" bind:value={sourceProfile.ssvcSettings.valve_bw[2]} />
								</div>
								<div class="sub-settings-grid">
									<div class="sub-settings-group">
										<h5 class="sub-settings-title">Режим расчета</h5>
										<div class="input-group">
											<span class="input-label">Желаемая скорость, мл/ч</span>
											<input class="input-field" type="number" placeholder="Авто" bind:value={sourceProfile.tails.targetFlowMlh} />
										</div>
									</div>
									<div class="sub-settings-group">
										<h5 class="sub-settings-title">Настройки SSVC (прошивка)</h5>
										<div class="input-group">
											<span class="input-label">Период SSVC, сек</span>
											<div class="input-with-initial">
												<input
													class="input-field"
													type="number"
													value={sourceProfile.ssvcSettings.tails[1]}
													oninput={(e) => sourceProfile.ssvcSettings.tails[1] = Number(e.currentTarget.value)}
												/>
												<span class="initial-value">
														({profile.ssvcSettings.tails[1]})
												</span>
											</div>

										</div>
									</div>
								</div>
							</div>

							<!-- Правая колонка: Расчет -->
							<div class="results-col">
								<h4 class="col-title">Расчетные значения</h4>
								<AnalyticsValue label="Объём" value={formatVolume(profile.analytics.fractions.tailsMl)} />
								<AnalyticsValue label="Скорость" value={formatFlow(profile.analytics.flows.tails)} />
								<KpnPopover id="kpn-tails" rangeKey="tails" {profile} />
								<AnalyticsValue label="Время этапа" value={formatTime(profile.analytics.timers.tails)} />
								<AnalyticsValue label="Время" value={profile.ssvcSettings.tails[0]} />
								<AnalyticsValue label="Период" value={profile.ssvcSettings.tails[1]} />
							</div>
						</div>
				</details>
			{/if}


		</div>
		<div class="card final-analytics-card">
			<h3 class="card-title">Итоговая аналитика процесса</h3>
			<div class="final-analytics-grid">
				<AnalyticsValue label={RESULT_LABELS.totalAS} value={formatVolume(profile.analytics.totalAS, { unit: 'ml' })} />
				<AnalyticsValue label={RESULT_LABELS.boilingTemp} value={formatTemp(profile.analytics.boilingTemp)} />
				<AnalyticsValue label={RESULT_LABELS.oneCycleTime} value={formatTime(profile.analytics.oneCycleTime)} />
				<AnalyticsValue label={RESULT_LABELS.residue} value={formatVolume(profile.analytics.residueMl)} />
				<AnalyticsValue label={RESULT_LABELS.residualStrength} value={formatPercent(profile.analytics.residualFortress)} />
				<!-- Task 9/D3: стабилизация — отдельный этап, не часть «Голов». -->
				<AnalyticsValue label={RESULT_LABELS.stabilization} value={formatTime(profile.analytics.stabilizationSec)} />
				<AnalyticsValue label={RESULT_LABELS.totalTime} value={formatTime(profile.analytics.timers.total_process)} isLarge={true} />
			</div>
		</div>
			{/if}
		{:else}
			<ProfileOpenConnectRelayTab sourceProfile={sourceProfile} />
		{/if}
	</div>

	<!--
		Нижняя панель редактора. В мастере «Процесс и фракции» действия уже стоят
		в общей панели шагов (Назад / Сбросить / Отмена / Далее / Сохранить),
		поэтому вторая строка с «Отменой» и «Сохранить» здесь не дублируется.
	-->
	{#if !wizardEnabled || editorTab !== 'process'}
		<div
			class="border-base-content/10 bg-base-100/90 sticky bottom-0 z-10 flex justify-end gap-3 rounded-xl border-t px-4 py-3 backdrop-blur"
		>
			<button type="button" class="btn btn-ghost" onclick={onCancel}>Отмена</button>
			<button
				type="button"
				class="btn btn-primary"
				onclick={handleSaveClick}
				disabled={wizardEnabled ? !profile.analytics.feasible : isFractionSumInvalid}
			>
				Сохранить профиль
			</button>
		</div>
	{/if}
{/if}

<style lang="scss">
	@use "$lib/styles/base/variables" as v;

	.editor-layout {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.card {
		background-color: var(--color-base-200);
		border-radius: var(--border-radius);
		padding: 1rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 25%, transparent);
	}

	.card-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 1rem;
		flex-wrap: wrap;
	}

	.fraction-warning {
		color: var(--red-600);
		font-size: 0.9rem;
		font-weight: 600;
		background-color: var(--red-100);
		padding: 0.5rem 1rem;
		border-radius: var(--border-radius);
		border: 1px solid var(--red-300);
		margin-top: 0.5rem;
		width: 100%;
		text-align: center;
	}

	.card-title {
		font-size: 1.125rem;
		color: var(--color-base-content);
		margin: 0;
	}

	.settings-section {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 0.25rem;
	}

	.fraction-details {
		width: 100%;
		min-width: 0;
		border-radius: var(--border-radius);
		background-color: var(--gray-50);
		border-bottom: 2px solid var(--primary-300);
		padding-bottom: 1rem;
		margin-bottom: 1rem;
		overflow: hidden;
		box-sizing: border-box;

		&:last-of-type {
			margin-bottom: 0;
			/* border-bottom оставляем — чтобы «Тело» и другие последние секции имели ту же рамку, что и остальные */
			/* padding-bottom оставляем 1rem для единой высоты блоков */
		}

		summary {
			list-style: none;
			cursor: pointer;
			padding: 0;
			font-weight: 600;
			display: flex;
			align-items: center;
			transition: background-color 0.2s;
			min-width: 0;
			overflow: hidden;
			height: 3.25rem;
			min-height: 3.25rem;
			box-sizing: border-box;

			&:hover {
				background-color: var(--primary-100);
			}

			&::-webkit-details-marker {
				display: none;
			}
		}

		.summary-content {
			display: flex;
			justify-content: space-between;
			align-items: center;
			width: 100%;
			min-width: 0;
			min-height: 100%;
			padding: 0 0.25rem;
			border-radius: var(--border-radius);
			box-sizing: border-box;

			& > span {
				min-width: 0;
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
			}

			&.active {
				color: var(--primary-800);
			}
		}

		.summary-controls {
			display: flex;
			align-items: center;
			gap: 0.75rem;
			flex-shrink: 0;
		}

		:global(.chevron) {
			transition: transform 0.2s ease-in-out;
			color: var(--primary-500);
			font-size: 1.25rem;
		}

		&[open] > summary :global(.chevron) {
			transform: rotate(180deg);
		}
	}

	.fraction-body {
		border-top: 1px solid var(--primary-300);
		padding: 1rem;
		display: grid;
		grid-template-columns: 1fr;
		gap: 1.5rem;

		@media (min-width: v.$breakpoint-md) {
			grid-template-columns: 2fr 1fr;
		}
	}

	.settings-col {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.results-col {
		background-color: var(--gray-50);
		border: 1px dashed var(--primary-300);
		padding: 1rem;
		border-radius: var(--border-radius);
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.75rem;
		align-self: start; /* Не растягиваться на всю высоту, если левая колонка выше */

		@media (min-width: v.$breakpoint-lg) {
			grid-template-columns: 1fr 1fr;
			gap: 0.5rem 1rem;

			& > .col-title {
				grid-column: 1 / -1;
			}
		}
	}

	.col-title {
		font-size: 1rem;
		font-weight: 600;
		color: var(--primary-700);
		margin: 0 0 0.25rem;
		border-bottom: 1px solid var(--primary-300);
		padding-bottom: 0.5rem;
	}

	.sub-settings-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 1.5rem;
		margin-top: 0.5rem;
		border-top: 1px solid var(--primary-300);
		padding-top: 1rem;

		@media (min-width: v.$breakpoint-md) {
			grid-template-columns: 1fr 1fr;
		}

		&--no-top {
			border-top: none;
			padding-top: 0;
		}
	}

	.sub-settings-group {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.sub-settings-title {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--primary-500);
		text-transform: uppercase;
		margin: 0;
	}

	/* Стили для полей ввода */
	.input-field {
		&:disabled {
			background-color: var(--gray-200); /* Явный серый фон */
			color: var(--gray-500);            /* Блеклый текст */
			border-color: var(--gray-300);     /* Нейтральная рамка */
			cursor: not-allowed;               /* Курсор запрета */
			opacity: 0.7;
		}
	}

	/* Стиль для всей группы, когда поле отключено */
	.input-disabled {
		.input-label {
			color: var(--gray-400); /* Текст подписи тоже бледным */
		}
	}

	.input-with-initial {
		display: flex;
		align-items: center;
		gap: 0.5rem;

		.input-field {
			flex-grow: 1;
		}

		.initial-value {
			font-size: 0.8rem;
			color: var(--primary-500);
			white-space: nowrap;
		}
	}

	/* Компактные контролы формулы */
	.formula-controls {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0.25rem;
		height: 100%;
		padding: 0.25rem 0;
	}

	.formula-inputs {
		display: flex;
		gap: 0.5rem;
		align-items: flex-end;
		transition: opacity 0.2s;

		.input-group {
			min-width: 5.5rem; /* чтобы числа вроде 0,25 не обрезались */
		}

		.input-field {
			min-width: 4.5em; /* запас под дробную часть */
			box-sizing: border-box;
		}

		&.disabled {
			opacity: 0.3;
			pointer-events: none;
			filter: grayscale(1); /* Визуальный эффект отключения */
		}
	}

	/* Пояснение режима формулы и предупреждения о несовместимых сочетаниях */
	.formula-hint {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.35;
		opacity: 0.8;
	}

	.formula-warning {
		margin-top: 0.25rem;
		padding: 0.5rem 0.75rem;
		border-left: 3px solid var(--yellow-500);
		border-radius: var(--border-radius);
		background-color: var(--yellow-100);
		color: var(--yellow-800);

		p {
			margin: 0;
			font-size: 0.8rem;
			line-height: 1.35;
		}

		p + p {
			margin-top: 0.25rem;
		}
	}

	.final-analytics-card {
		border-color: var(--blue-300);
		background-color: var(--primary-100);
	}

	.final-analytics-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 1rem;
	}

	/* Тёмная тема: карточки и панели редактора (DaisyUI --b2/--b3 в dark слишком тёмные — задаём контрастные фоны) */
	:global([data-theme='business']) {
		.card {
			background-color: var(--dark-surface-color);
			border-color: var(--dark-border-color);
		}
		.results-col {
			background-color: var(--dark-step-inactive-bg);
			border-color: var(--dark-border-color);
		}
		.fraction-details {
			background-color: var(--dark-step-inactive-bg);
			border-bottom-color: var(--dark-border-color);
		}
		.fraction-details summary:hover {
			background-color: var(--hover-bg);
		}
		.fraction-body {
			border-top-color: var(--dark-border-color);
		}
		.summary-content.active {
			color: var(--text-color);
		}
		:global(.chevron) {
			color: var(--text-color);
		}
		.col-title {
			color: var(--text-color);
			border-bottom-color: var(--dark-border-color);
		}
		.sub-settings-title {
			color: var(--dark-text-muted);
		}
		.sub-settings-grid {
			border-top-color: var(--dark-border-color);
		}
		.fraction-warning {
			background-color: rgba(185, 28, 28, 0.25);
			color: var(--red-300);
			border-color: var(--red-600);
		}
		.final-analytics-card {
			background-color: var(--secondary-bg);
			border-color: var(--dark-border-color);
		}
	}
</style>
