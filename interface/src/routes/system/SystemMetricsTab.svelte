<script lang="ts">
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import type { Chart as ChartInstance } from 'chart.js';
	import { daisyColor } from '$lib/DaisyUiHelper';
	import { analytics } from '$lib/stores/analytics';
	import BatteryMetrics from './metrics/BatteryMetrics.svelte';
	import SectionHeading from '$lib/components/ui/SectionHeading.svelte';
	import { loadChartJs } from '$lib/charts';

	// chart.js грузится лениво: конструктор присваивается в onMount,
	// chartReady перезапускает эффекты, которые ждали библиотеку.
	let Chart: typeof ChartInstance;
	let chartReady = $state(false);

	const chartLayout = {
		padding: { top: 2, right: 6, bottom: 0, left: 2 }
	};

	let heapChartElement: HTMLCanvasElement = $state()!;
	let heapChart: ChartInstance;

	let psramChartElement: HTMLCanvasElement = $state()!;
	let psramChart: ChartInstance | undefined;

	let filesystemChartElement: HTMLCanvasElement = $state()!;
	let filesystemChart: ChartInstance;

	let temperatureChartElement: HTMLCanvasElement = $state()!;
	let temperatureChart: ChartInstance;

	let hasPsramData = $derived.by(() => {
		const s = $analytics.psram_size;
		return s.length > 0 && Math.max(...s) > 0;
	});

	function tryInitPsramChart() {
		const data = get(analytics);
		const sizes = data.psram_size;
		const has = sizes.length > 0 && Math.max(...sizes) > 0;
		if (!has || !psramChartElement || psramChart) return;
		psramChart = new Chart(psramChartElement, {
			type: 'line',
			data: {
				labels: data.uptime,
				datasets: [
					{
						label: 'Used',
						borderColor: daisyColor('--color-primary'),
						backgroundColor: daisyColor('--color-primary', 50),
						borderWidth: 2,
						data: data.used_psram,
						yAxisID: 'y'
					}
				]
			},
			options: {
				maintainAspectRatio: false,
				responsive: true,
				layout: chartLayout,
				plugins: {
					legend: { display: true },
					tooltip: {
						mode: 'index',
						intersect: false
					}
				},
				elements: {
					point: { radius: 1 }
				},
				scales: {
					x: {
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						display: false
					},
					y: {
						type: 'linear',
						title: {
							display: true,
							text: 'PSRAM [KB]',
							color: daisyColor('--color-base-content'),
							font: { size: 16, weight: 'bold' }
						},
						position: 'left',
						min: 0,
						max: Math.round(Math.max(...data.psram_size, 1)),
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						border: { color: daisyColor('--color-base-content', 10) }
					}
				}
			}
		});
	}

	onMount(() => {
		void initCharts();

		const intervalId = setInterval(updateData, 2000);
		return () => {
			clearInterval(intervalId);
			heapChart?.destroy();
			psramChart?.destroy();
			filesystemChart?.destroy();
			temperatureChart?.destroy();
		};
	});

	async function initCharts() {
		Chart = (await loadChartJs()).Chart;
		chartReady = true;

		if (!heapChartElement) return;
		heapChart = new Chart(heapChartElement, {
			type: 'line',
			data: {
				labels: $analytics.uptime,
				datasets: [
					{
						label: 'Used',
						borderColor: daisyColor('--color-primary'),
						backgroundColor: daisyColor('--color-primary', 50),
						borderWidth: 2,
						data: $analytics.used_heap,
						yAxisID: 'y'
					},
					{
						label: 'Max Alloc',
						borderColor: daisyColor('--color-secondary'),
						backgroundColor: daisyColor('--color-secondary', 50),
						borderWidth: 2,
						data: $analytics.max_alloc_heap,
						yAxisID: 'y'
					}
				]
			},
			options: {
				maintainAspectRatio: false,
				responsive: true,
				layout: chartLayout,
				plugins: {
					legend: { display: true },
					tooltip: {
						mode: 'index',
						intersect: false
					}
				},
				elements: {
					point: { radius: 1 }
				},
				scales: {
					x: {
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						display: false
					},
					y: {
						type: 'linear',
						title: {
							display: true,
							text: 'Memory [KB]',
							color: daisyColor('--color-base-content'),
							font: { size: 16, weight: 'bold' }
						},
						position: 'left',
						min: 0,
						max: Math.round(Math.max(...$analytics.total_heap, 1)),
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						border: { color: daisyColor('--color-base-content', 10) }
					}
				}
			}
		});

		filesystemChart = new Chart(filesystemChartElement, {
			type: 'line',
			data: {
				labels: $analytics.uptime,
				datasets: [
					{
						label: 'Used',
						borderColor: daisyColor('--color-primary'),
						backgroundColor: daisyColor('--color-primary', 50),
						borderWidth: 2,
						data: $analytics.fs_used,
						yAxisID: 'y'
					}
				]
			},
			options: {
				maintainAspectRatio: false,
				responsive: true,
				layout: chartLayout,
				plugins: {
					legend: { display: true },
					tooltip: {
						mode: 'index',
						intersect: false
					}
				},
				elements: {
					point: { radius: 1 }
				},
				scales: {
					x: {
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						display: false
					},
					y: {
						type: 'linear',
						title: {
							display: true,
							text: 'File System [KB]',
							color: daisyColor('--color-base-content'),
							font: { size: 16, weight: 'bold' }
						},
						position: 'left',
						min: 0,
						max: Math.round(Math.max(...$analytics.fs_total, 1)),
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						border: { color: daisyColor('--color-base-content', 10) }
					}
				}
			}
		});

		temperatureChart = new Chart(temperatureChartElement, {
			type: 'line',
			data: {
				labels: $analytics.uptime,
				datasets: [
					{
						label: 'Core Temperature',
						borderColor: daisyColor('--color-primary'),
						backgroundColor: daisyColor('--color-primary', 50),
						borderWidth: 2,
						data: $analytics.core_temp,
						yAxisID: 'y'
					}
				]
			},
			options: {
				maintainAspectRatio: false,
				responsive: true,
				layout: chartLayout,
				plugins: {
					legend: { display: true },
					tooltip: {
						mode: 'index',
						intersect: false
					}
				},
				elements: {
					point: { radius: 1 }
				},
				scales: {
					x: {
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						display: false
					},
					y: {
						type: 'linear',
						title: {
							display: true,
							text: 'Core Temperature [°C]',
							color: daisyColor('--color-base-content'),
							font: { size: 16, weight: 'bold' }
						},
						position: 'left',
						suggestedMin: 20,
						suggestedMax: 100,
						grid: { color: daisyColor('--color-base-content', 10) },
						ticks: { color: daisyColor('--color-base-content') },
						border: { color: daisyColor('--color-base-content', 10) }
					}
				}
			}
		});

	}


	$effect(() => {
		if (!chartReady || !hasPsramData || !psramChartElement) {
			psramChart?.destroy();
			psramChart = undefined;
			return;
		}
		if (psramChart) return;
		tryInitPsramChart();
	});

	function updateData() {
		if (!heapChart?.data) return;
		heapChart.data.labels = $analytics.uptime;
		heapChart.data.datasets[0].data = $analytics.used_heap;
		heapChart.data.datasets[1].data = $analytics.max_alloc_heap;
		heapChart.update('none');
		(heapChart.options.scales as any).y.max = Math.round(Math.max(...$analytics.total_heap, 1));

		if (hasPsramData && psramChart?.data) {
			psramChart.data.labels = $analytics.uptime;
			psramChart.data.datasets[0].data = $analytics.used_psram;
			psramChart.update('none');
			(psramChart.options.scales as any).y.max = Math.round(Math.max(...$analytics.psram_size, 1));
		}

		if (filesystemChart?.data) {
			filesystemChart.data.labels = $analytics.uptime;
			filesystemChart.data.datasets[0].data = $analytics.fs_used;
			filesystemChart.update('none');
			(filesystemChart.options.scales as any).y.max = Math.round(Math.max(...$analytics.fs_total, 1));
		}

		if (temperatureChart?.data) {
			temperatureChart.data.labels = $analytics.uptime;
			temperatureChart.data.datasets[0].data = $analytics.core_temp;
			temperatureChart.update('none');
		}
	}
</script>

<div class="flex min-w-0 flex-col gap-5">
	{#if page.data.features.analytics}
		<section class="flex min-w-0 flex-col gap-1.5">
			<SectionHeading hint="Кольцевые буферы аналитики: память, PSRAM, файловая система, температура">
				Монитор системы
			</SectionHeading>

			<!--
				Графики идут столбиком и без собственной прокрутки: высоту задаёт
				контейнер каждого графика, страница прокручивается целиком
				(layout-guide §6.5). Прежняя карточка `.settings-container` с
				`overflow: hidden` обрезала подсказки Chart.js по краям.
			-->
			<div class="flex min-w-0 flex-col gap-4 md:gap-6">
				<div class="relative h-44 min-h-40 w-full md:h-56 md:min-h-48">
					<canvas bind:this={heapChartElement} class="block h-full w-full"></canvas>
				</div>

				{#if hasPsramData}
					<div class="relative h-44 min-h-40 w-full md:h-56 md:min-h-48">
						<canvas bind:this={psramChartElement} class="block h-full w-full"></canvas>
					</div>
				{/if}

				<div class="relative h-44 min-h-40 w-full md:h-56 md:min-h-48">
					<canvas bind:this={filesystemChartElement} class="block h-full w-full"></canvas>
				</div>

				<div class="relative h-44 min-h-40 w-full md:h-56 md:min-h-48">
					<canvas bind:this={temperatureChartElement} class="block h-full w-full"></canvas>
				</div>
			</div>
		</section>
	{/if}

	{#if page.data.features.battery}
		<section class="flex min-w-0 flex-col gap-2">
			<BatteryMetrics />
		</section>
	{/if}
</div>
