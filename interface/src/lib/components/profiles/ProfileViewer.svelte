<script lang="ts">
	/**
	 * Просмотр профиля: те же числа и подписи, что в редакторе и калькуляторе.
	 *
	 * Разметка плоская: секции разделены заголовками и воздухом, без вложенных
	 * карточек и рамок вокруг каждого значения. Сетки перестраиваются от
	 * четырёх колонок на широком экране до одной на телефоне.
	 *
	 * Форматирование — только общее (`$lib/utils/formatters`), подписи — из
	 * `calculatorLabels`; КПН берётся из единственного поля модели
	 * `analytics.kpn`.
	 */
	import { DistillationCycleModel } from '$lib/actions/DistillationCycleModel';
	import type { Profile } from '$lib/types/ssvc';
	import { getProfileContent } from '$lib/api/Profiles';
	import {
		formatDuration,
		formatMinutesSeconds,
		formatFlow,
		formatPercent,
		formatRatio,
		formatTemp,
		formatVolume
	} from '$lib/utils/formatters';
	import {
		fieldLabel,
		RESULT_LABELS,
		STAGE_LABELS
	} from '$lib/components/profiles/calculator/calculatorLabels';

	const cycleModel = new DistillationCycleModel();

	let { profileInfo } = $props<{ profileInfo: Profile }>();
	let isLoading = $state(true);
	let error: Error | null = $state(null);
	let profile: Profile | null = $state(null);

	async function loadProfile(id: string) {
		isLoading = true;
		error = null;
		try {
			const data = await getProfileContent(id);
			if (!data) {
				profile = null;
				error = new Error('Пустой ответ сервера');
				return;
			}
			const withId = { ...data, id: data.id ?? id };
			// getProfileContent уже нормализует; analytics считаем на клиенте, как в редакторе
			profile = cycleModel.calculateProcess(withId);
		} catch (err) {
			error = err as Error;
			profile = null;
			console.error('Ошибка загрузки данных:', err);
		} finally {
			isLoading = false;
		}
	}

	$effect(() => {
		if (profileInfo.id) {
			loadProfile(profileInfo.id);
		} else {
			isLoading = false;
		}
	});

	type StageKey = 'heads' | 'late_heads' | 'hearts' | 'tails';

	interface StageRow {
		key: StageKey;
		mHl: number;
		flow: number;
		kpn: number;
		seconds: number;
		opening: number;
		period: number;
	}

	/** Фракции включённого профиля: строки для блока «Разбивка по фракциям». */
	const stageRows = $derived.by((): StageRow[] => {
		if (!profile?.analytics) return [];
		const a = profile.analytics;
		const settings = profile.ssvcSettings;
		const rows: StageRow[] = [];
		if (profile.heads.enabled) {
			rows.push({
				key: 'heads',
				mHl: a.fractions.headsMl,
				flow: a.flows.heads,
				kpn: a.kpn.heads,
				seconds: settings.heads_timer,
				opening: settings.heads[0],
				period: settings.heads[1]
			});
		}
		if (profile.late_heads.enabled) {
			rows.push({
				key: 'late_heads',
				mHl: a.fractions.lateHeadsMl,
				flow: a.flows.late_heads,
				kpn: a.kpn.late_heads,
				seconds: a.timers.late_heads,
				opening: settings.late_heads[0],
				period: settings.late_heads[1]
			});
		}
		if (profile.hearts.enabled) {
			rows.push({
				key: 'hearts',
				mHl: a.fractions.heartsMl,
				flow: a.flows.hearts,
				kpn: a.kpn.hearts,
				seconds: a.timers.hearts,
				opening: settings.hearts[0],
				period: settings.hearts[1]
			});
		}
		if (profile.tails.enabled) {
			rows.push({
				key: 'tails',
				mHl: a.fractions.tailsMl,
				flow: a.flows.tails,
				kpn: a.kpn.tails,
				seconds: a.timers.tails,
				opening: settings.tails[0],
				period: settings.tails[1]
			});
		}
		return rows;
	});

	const stageVolume = {
		heads: 'headsMl',
		late_heads: 'lateHeadsMl',
		hearts: 'heartsMl',
		tails: 'tailsMl'
	} as const;

	function fractionMl(key: StageKey): number {
		return profile?.analytics?.fractions[stageVolume[key]] ?? 0;
	}
</script>

{#if isLoading}
	<p class="text-base-content/60 py-6 text-sm">Загрузка данных профиля…</p>
{:else if error}
	<p class="text-error py-6 text-sm">Ошибка при загрузке профиля: {error.message}</p>
{:else if profile}
	<div class="flex min-w-0 flex-col gap-6">
		<section class="space-y-2">
			<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
				Общие параметры
			</h3>
			<dl class="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
				<div class="min-w-0">
					<dt class="text-base-content/60 text-xs">{fieldLabel('powerKw')}</dt>
					<dd class="mt-0.5 text-sm font-semibold">{profile.powerKw} кВт</dd>
				</div>
				<div class="min-w-0">
					<dt class="text-base-content/60 text-xs">{fieldLabel('volumeL')}</dt>
					<dd class="mt-0.5 text-sm font-semibold">{profile.volumeL} л</dd>
				</div>
				<div class="min-w-0">
					<dt class="text-base-content/60 text-xs">{fieldLabel('strengthVol')}</dt>
					<dd class="mt-0.5 text-sm font-semibold">{profile.strengthVol} % об.</dd>
				</div>
				<div class="min-w-0">
					<dt class="text-base-content/60 text-xs">{fieldLabel('stabilizationMin')}</dt>
					<dd class="mt-0.5 text-sm font-semibold">
						{formatMinutesSeconds(profile.stabilizationSec ?? profile.stabilizationMin * 60)}
					</dd>
				</div>
			</dl>
		</section>

		{#if profile.analytics}
			<section class="border-base-content/10 space-y-2 border-t pt-4">
				<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
					Итоговые параметры процесса
				</h3>
				<dl class="grid gap-x-4 gap-y-3 [grid-template-columns:repeat(auto-fit,minmax(8rem,1fr))]">
					<div class="min-w-0">
						<dt class="text-base-content/60 text-xs">{RESULT_LABELS.totalTime}</dt>
						<dd class="mt-0.5 text-base font-semibold">
							{formatDuration(profile.analytics.timers.total_process)}
						</dd>
					</div>
					<div class="min-w-0">
						<dt class="text-base-content/60 text-xs">{RESULT_LABELS.totalAS}</dt>
						<dd class="mt-0.5 text-base font-semibold">
							{formatVolume(profile.analytics.totalAS, { unit: 'ml' })}
						</dd>
					</div>
					<div class="min-w-0">
						<dt class="text-base-content/60 text-xs">{RESULT_LABELS.boilingTemp}</dt>
						<dd class="mt-0.5 text-sm font-semibold">
							{formatTemp(profile.analytics.boilingTemp)}
						</dd>
					</div>
					<div class="min-w-0">
						<dt class="text-base-content/60 text-xs">{RESULT_LABELS.oneCycleTime}</dt>
						<dd class="mt-0.5 text-sm font-semibold">
							{formatDuration(profile.analytics.oneCycleTime)}
						</dd>
					</div>
					<div class="min-w-0">
						<dt class="text-base-content/60 text-xs">{RESULT_LABELS.residue}</dt>
						<dd class="mt-0.5 text-sm font-semibold">
							{formatVolume(profile.analytics.residueMl)}
						</dd>
					</div>
					<div class="min-w-0">
						<dt class="text-base-content/60 text-xs">{RESULT_LABELS.residualStrength}</dt>
						<dd class="mt-0.5 text-sm font-semibold">
							{formatPercent(profile.analytics.residualFortress)}
						</dd>
					</div>
					<div class="min-w-0">
						<dt class="text-base-content/60 text-xs">{RESULT_LABELS.stabilization}</dt>
						<dd class="mt-0.5 text-sm font-semibold">
							{formatMinutesSeconds(profile.analytics.stabilizationSec ?? 0)}
						</dd>
					</div>
				</dl>
			</section>

			<section class="border-base-content/10 space-y-3 border-t pt-4">
				<h3 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
					Разбивка по фракциям
				</h3>
				<div class="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
					{#each stageRows as row (row.key)}
						<div class="min-w-0 space-y-2">
							<h4 class="text-sm font-semibold">{STAGE_LABELS[row.key]}</h4>
							<dl class="grid grid-cols-2 gap-x-3 gap-y-1.5">
								<div class="min-w-0">
									<dt class="text-base-content/55 text-[0.7rem]">
										{RESULT_LABELS.fractions}
									</dt>
									<dd class="text-sm font-medium">{formatVolume(fractionMl(row.key))}</dd>
								</div>
								<div class="min-w-0">
									<dt class="text-base-content/55 text-[0.7rem]">Скорость</dt>
									<dd class="text-sm font-medium">{formatFlow(row.flow)}</dd>
								</div>
								<div class="min-w-0">
									<dt class="text-base-content/55 text-[0.7rem]">Время этапа</dt>
									<dd class="text-sm font-medium">{formatDuration(row.seconds)}</dd>
								</div>
								<div class="min-w-0">
									<dt class="text-base-content/55 text-[0.7rem]">
										{RESULT_LABELS.kpn}
									</dt>
									<dd class="text-sm font-medium">{formatRatio(row.kpn)}</dd>
								</div>
								<div class="min-w-0">
									<dt class="text-base-content/55 text-[0.7rem]">Открытие, с</dt>
									<dd class="text-sm font-medium">{row.opening}</dd>
								</div>
								<div class="min-w-0">
									<dt class="text-base-content/55 text-[0.7rem]">Период, с</dt>
									<dd class="text-sm font-medium">{row.period}</dd>
								</div>
							</dl>
						</div>
					{/each}
				</div>
			</section>
		{:else}
			<p class="text-base-content/60 text-sm">Расчётные данные для этого профиля отсутствуют.</p>
		{/if}
	</div>
{:else}
	<p class="text-base-content/60 text-sm">Выберите профиль для просмотра.</p>
{/if}
