<script lang="ts">
	import AnalyticsValue from './AnalyticsValue.svelte';
	import HelpCircle from '~icons/tabler/help-circle';
	import { formatRatio } from '$lib/utils/formatters';

	let { id, rangeKey, profile }: { id: string; rangeKey: 'heads' | 'late_heads' | 'hearts' | 'tails'; profile: any } =
		$props();

	// Подсказка-ориентир. Точные численные диапазоны КПН намеренно убраны:
	// после D1 (пар = крепость продукта 96 %) они стали ложными без калибровки
	// по логам/подписи технолога (Task 16). Качественные ориентиры безопасны;
	// точные числа вернуть в Task 10 после подтверждения (T8-1).
	const KPN_HELP = {
		title: 'Коэффициент паровой нагрузки (КПН)',
		description:
			'Отношение объёма конденсата (жидкостный эквивалент пара) к скорости отбора. Отражает реальную разделительную способность колонны.',
		footer:
			'Чем выше число, тем больше флегмы возвращается в колонну и тем чище продукт. ' +
			'Численные ориентиры по режимам — предварительные: уточняются по логам (Task 16) и подписью технолога.',
		ranges: {
			heads: 'Головы: максимальная очистка',
			late_heads: 'Подголовники: высокая очистка',
			hearts: 'Тело: оптимальный баланс',
			tails: 'Хвосты: прямоток, КПН ниже, чем у тела'
		}
	};

	const tooltipText = $derived(
		`${KPN_HELP.title}\n${KPN_HELP.description}\n${KPN_HELP.ranges[rangeKey]}\n${KPN_HELP.footer}`
	);
</script>

<div class="tooltip tooltip-left max-w-xs whitespace-pre-line" data-tip={tooltipText}>
	<div class="flex items-center gap-2 cursor-help" id={id}>
		<AnalyticsValue label="КПН" value={formatRatio(profile.analytics.kpn[rangeKey])} />
		<HelpCircle class="size-8 text-base-content/50 shrink-0" />
	</div>
</div>
