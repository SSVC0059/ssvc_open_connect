<script lang="ts">
	/**
	 * Журналы ректификации: список CSV на контроллере и их скачивание.
	 *
	 * Раскладка плоская, как на телеметрии и в настройках SSVC: без стеклянных
	 * карточек, секции разделены заголовком капсом и тонкой линией. Прокрутка
	 * одна — у страницы: у списка файлов нет собственного `overflow`, иначе на
	 * экране появлялись две полосы прокрутки (layout-guide §6.5).
	 */
	import {
		fetchLogStatus,
		refreshLogList,
		startLogDownload,
		downloadLog,
		cancelLogDownload,
		getInfo,
		LOG_IDLE_TIMEOUT_MS
	} from '$lib/api/ssvcApi';
	import type { SsvcLogStatus, OcApiFeature } from '$lib/types/ssvc';
	import AlertTriangle from '~icons/tabler/alert-triangle';
	import Download from '~icons/tabler/download';
	import FileText from '~icons/tabler/file-text';
	import Reload from '~icons/tabler/reload';

	// Локальное состояние операции отделено от backend-снапшота: устаревший
	// «receiving» с контроллера не должен перекрывать уже показанную ошибку.
	type LocalLogState =
		| 'idle'
		| 'starting'
		| 'waiting'
		| 'downloading'
		| 'done'
		| 'error'
		| 'cancelled';

	let logStatus = $state<SsvcLogStatus | null>(null);
	let logError = $state('');
	let localState = $state<LocalLogState>('idle');
	// Снапшот возможностей устройства из /rest/oc/info (см. SsvcApiCapabilities).
	let apiFeatures = $state<OcApiFeature[]>([]);
	/** Возможности устройства прочитаны (или запрос упал): только после этого решаем про автозагрузку. */
	let featuresLoaded = $state(false);
	/** Автозагрузка списка выполняется один раз при входе на страницу. */
	let autoLoadDone = false;

	/**
	 * Список файлов хранится отдельно от снимка передачи: ответ 202 по файлу
	 * содержит только `total/received`, без `files`. Если рисовать список из
	 * `logStatus`, он пропадал на время скачивания — вместе со строкой,
	 * которую пользователь выбрал.
	 */
	let logFiles = $state<string[]>([]);
	/** Контроллер уже присылал список (в том числе пустой): отличие от «ещё не запрашивали». */
	let listLoaded = $state(false);

	// Список и передача файла — разные операции, поэтому индикаторы прогресса не общие:
	// «идёт получение списка» и «скачивается файл 72.CSV» должны читаться по-разному.
	let listLoading = $state(false);
	let activeFile = $state<string | null>(null);
	/**
	 * Передачу можно прервать: кнопка меняется на «Отменить». Сохранение файла
	 * (`downloading`) входит сюда же — это последний шаг той же операции.
	 */
	const transferActive = $derived(
		localState === 'starting' || localState === 'waiting' || localState === 'downloading'
	);

	const progressTotal = $derived(logStatus?.total ?? 0);
	const progressReceived = $derived(logStatus?.received ?? 0);
	/** Процент приёма; 0, пока контроллер не сообщил размер файла. */
	const progressPercent = $derived(
		progressTotal > 0 ? Math.min(100, Math.round((progressReceived / progressTotal) * 100)) : 0
	);

	// Журналы (GET_LOG) доступны с UART API 1.10 и только в дежурном режиме.
	// Решение принимает возможность get_log: сравнение версии как числа
	// сломало бы 1.10 (в JS это 1.1, то есть меньше 1.7).
	const logsFeature = $derived(apiFeatures.find((feature) => feature.name === 'get_log'));
	// Пока снапшот не загружен, элементы не блокируем — как и раньше при неизвестной версии.
	const logsSupported = $derived(apiFeatures.length === 0 || logsFeature?.available === true);
	const logsMinApi = $derived(logsFeature?.min_api ?? '1.10');

	const LOG_ERROR_MESSAGES: Record<string, string> = {
		timeout: 'Превышено время ожидания передачи журнала',
		err_num: 'Контроллер сообщил о неверном номере процесса',
		err_mnt: 'Ошибка монтирования файловой системы на контроллере',
		err_nf: 'Файл журнала не найден на контроллере',
		err_int: 'Внутренняя ошибка передачи на контроллере',
		log_transfer_busy: 'Уже передаётся другой журнал',
		api_version_unsupported: 'Версия API SSVC не поддерживает журналы'
	};

	const logErrorText = (code?: string | null): string =>
		code ? (LOG_ERROR_MESSAGES[code] ?? code) : '';

	let logRequestId = 0;
	let logAbort: AbortController | null = null;

	// Инвалидирует текущую операцию и прерывает её сетевые запросы.
	const cancelLocalRequest = () => {
		logRequestId += 1;
		logAbort?.abort();
		logAbort = null;
	};

	// Отложенный revoke: браузер может начать скачивание уже после клика.
	const saveBlob = (blob: Blob, fileName: string) => {
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = fileName;
		anchor.click();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	};

	/** Список пришёл вместе со статусом: запоминаем файлы, не теряя пустой список. */
	const applyFiles = (status?: SsvcLogStatus | null) => {
		if (!status?.files) return;
		logFiles = status.files;
		listLoaded = true;
	};

	const loadLogs = async () => {
		cancelLocalRequest();
		const requestId = ++logRequestId;
		logAbort = new AbortController();
		const signal = logAbort.signal;

		// Явное обновление: refresh=1 действительно запрашивает список заново,
		// а не отдаёт ранее полученный.
		logError = '';
		logStatus = null;
		localState = 'starting';
		listLoading = true;

		try {
			const result = await refreshLogList(signal);
			if (requestId !== logRequestId) return;

			if (!result.ok) {
				logError = logErrorText(result.code) || result.message;
				localState = 'error';
				return;
			}

			logStatus = result.data;
			applyFiles(result.data);
			if (result.data.status === 'error') {
				logError = logErrorText(result.data.error) || 'Ошибка получения списка журналов';
				localState = 'error';
				return;
			}
			if (result.data.status !== 'receiving') {
				localState = 'idle';
				return;
			}

			// Список ещё запрашивается (backend ответил 202): ждём LIST/ERROR,
			// иначе поздно пришедший список не отобразится без повторного клика.
			localState = 'waiting';
			const listDeadlineAt = Date.now() + LOG_IDLE_TIMEOUT_MS;

			for (;;) {
				await new Promise((resolve) => setTimeout(resolve, 500));
				if (requestId !== logRequestId) return;

				const status = await fetchLogStatus(signal, { statusOnly: true });
				if (requestId !== logRequestId) return;

				if (!status.ok) {
					logError = logErrorText(status.code) || status.message;
					localState = 'error';
					return;
				}

				logStatus = status.data;
				applyFiles(status.data);
				if (status.data.status === 'error') {
					logError = logErrorText(status.data.error) || 'Ошибка получения списка журналов';
					localState = 'error';
					return;
				}
				if (status.data.status !== 'receiving') {
					localState = 'idle';
					return;
				}
				if (Date.now() > listDeadlineAt) {
					logError = logErrorText('timeout') || 'Превышено время ожидания списка журналов';
					localState = 'error';
					return;
				}
			}
		} catch (error) {
			if (requestId !== logRequestId) return;
			logError = error instanceof Error ? error.message : 'Ошибка получения списка журналов';
			localState = 'error';
		} finally {
			if (requestId === logRequestId) {
				logAbort = null;
				listLoading = false;
			}
		}
	};

	const requestLog = async (file: string) => {
		const processId = Number(file.replace('.CSV', ''));
		if (!Number.isInteger(processId) || processId <= 0) return;

		cancelLocalRequest();
		const requestId = ++logRequestId;
		logAbort = new AbortController();
		const signal = logAbort.signal;

		logError = '';
		localState = 'starting';
		activeFile = file;

		try {
			const start = await startLogDownload(processId, signal);
			if (requestId !== logRequestId) return;

			if (start.kind === 'error') {
				logError = logErrorText(start.code) || start.message;
				localState = 'error';
				return;
			}

			if (start.kind === 'ready') {
				localState = 'downloading';
				saveBlob(start.blob, file);
				localState = 'done';
				return;
			}

			logStatus = start.status;
			localState = 'waiting';

			// Опрос идёт, пока приходит прогресс: фиксированного лимита попыток нет,
			// поэтому длинная передача не обрывается на 30-м опросе.
			let lastProgressAt = Date.now();
			let lastStatus = start.status?.status ?? '';
			let lastReceived = start.status?.received ?? 0;

			for (;;) {
				await new Promise((resolve) => setTimeout(resolve, 500));
				if (requestId !== logRequestId) return;

				// statusOnly: опрос статуса не запускает LIST как побочный эффект.
				const result = await fetchLogStatus(signal, { statusOnly: true });
				if (requestId !== logRequestId) return;

				if (!result.ok) {
					logError = logErrorText(result.code) || result.message;
					localState = 'error';
					return;
				}

				logStatus = result.data;
				if (result.data.status !== lastStatus || result.data.received !== lastReceived) {
					lastStatus = result.data.status;
					lastReceived = result.data.received;
					lastProgressAt = Date.now();
				}

				if (result.data.status === 'completed') {
					localState = 'downloading';
					const blob = await downloadLog(processId, signal);
					if (requestId !== logRequestId) return;
					saveBlob(blob, file);
					localState = 'done';
					return;
				}

				if (result.data.status === 'error') {
					logError = logErrorText(result.data.error) || 'Ошибка передачи журнала';
					localState = 'error';
					return;
				}

				if (Date.now() - lastProgressAt > LOG_IDLE_TIMEOUT_MS) {
					logError = logErrorText('timeout') || 'Превышено время ожидания передачи журнала';
					localState = 'error';
					return;
				}
			}
		} catch (error) {
			if (requestId !== logRequestId) return;
			logError = error instanceof Error ? error.message : 'Ошибка загрузки журнала';
			localState = 'error';
		} finally {
			if (requestId === logRequestId) {
				logAbort = null;
				activeFile = null;
			}
		}
	};

	const cancelLog = async () => {
		cancelLocalRequest();
		localState = 'cancelled';
		logStatus = null;
		listLoading = false;
		activeFile = null;
		try {
			const ok = await cancelLogDownload();
			if (!ok) {
				logError = 'Не удалось отменить передачу на контроллере';
			}
		} catch (error) {
			logError = error instanceof Error ? error.message : 'Не удалось отменить загрузку';
		}
	};

	// Уход со страницы прерывает локальные запросы: поздний ответ не сохранит файл.
	$effect(() => () => {
		cancelLocalRequest();
	});

	$effect(() => {
		getInfo()
			.then((info) => {
				apiFeatures = info?.oc.api_features ?? [];
			})
			.catch(() => {
				apiFeatures = [];
			})
			.finally(() => {
				featuresLoaded = true;
			});
	});

	// Список журналов нужен сразу при входе на страницу, а не после клика:
	// ждём только снапшот возможностей, чтобы не дёргать неподдерживаемый API.
	$effect(() => {
		if (autoLoadDone || !featuresLoaded || !logsSupported) return;
		autoLoadDone = true;
		void loadLogs();
	});
</script>

<div class="flex min-w-0 max-w-3xl flex-col gap-5">
	<!--
		Заголовок страницы уже показан в статусбаре (`page.data.title`), поэтому
		здесь он только для структуры документа — визуальная строка дублировала
		бы его (layout-guide §6.7).
	-->
	<h1 class="sr-only">Журналы ректификации</h1>

	<!-- Строка состояния: число файлов и действия одной линией -->
	<div
		class="border-base-content/10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b pb-3"
	>
		{#if logFiles.length > 0}
			<dl class="m-0 flex flex-wrap items-baseline gap-x-4 gap-y-1">
				<div class="flex items-baseline gap-1.5">
					<dt class="text-base-content/60 text-xs uppercase">Доступно журналов</dt>
					<dd class="text-sm font-semibold tabular-nums">{logFiles.length}</dd>
				</div>
			</dl>
		{/if}

		<div class="flex shrink-0 items-center gap-2">
			{#if transferActive}
				<button class="btn btn-ghost btn-sm" type="button" onclick={cancelLog}>Отменить</button>
			{:else}
				<button
					class="btn btn-primary btn-sm"
					type="button"
					onclick={loadLogs}
					disabled={!logsSupported || listLoading}
				>
					{#if listLoading}
						<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
					{:else}
						<Reload class="size-4 shrink-0" aria-hidden="true" />
					{/if}
					Обновить
				</button>
			{/if}
		</div>
	</div>

	{#if !logsSupported}
		<div class="alert alert-warning alert-soft" role="alert">
			<AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
			<span class="text-sm">Для журналов требуется версия API SSVC {logsMinApi} или новее.</span>
		</div>
	{/if}

	<!-- Ход операции: список, приём файла, сохранение, итог или ошибка -->
	{#if listLoading}
		<p
			class="text-base-content/60 flex items-center gap-2 text-sm"
			role="status"
			aria-live="polite"
		>
			<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
			Получение списка журналов…
		</p>
	{:else if transferActive}
		<div class="flex min-w-0 flex-col gap-1.5" role="status" aria-live="polite">
			<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<span class="text-sm">
					{#if localState === 'starting'}
						Запуск передачи
						{#if activeFile}<span class="font-semibold tabular-nums">{activeFile}</span>{/if}…
					{:else if localState === 'waiting'}
						Загрузка журнала <span class="font-semibold tabular-nums">{activeFile}</span>…
					{:else}
						Сохранение файла <span class="font-semibold tabular-nums">{activeFile}</span>…
					{/if}
				</span>
				{#if progressTotal > 0}
					<!-- Нулевой размер не создаёт строку «0 / 0» (5.4). -->
					<span class="text-base-content/60 text-xs tabular-nums">
						{progressReceived} / {progressTotal} · {progressPercent} %
					</span>
				{/if}
			</div>
			{#if progressTotal > 0}
				<progress
					class="progress progress-primary w-full"
					value={progressReceived}
					max={progressTotal}
					aria-label="Прогресс передачи журнала"
				></progress>
			{/if}
		</div>
	{:else if localState === 'done'}
		<p class="text-success text-sm">Журнал сохранён.</p>
	{:else if localState === 'cancelled'}
		<p class="text-base-content/60 text-sm">Загрузка отменена.</p>
	{:else if localState === 'error' || logError || logStatus?.status === 'error'}
		<div class="alert alert-error alert-soft" role="alert">
			<AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
			<span class="text-sm"
				>{logError || logErrorText(logStatus?.error) || 'Ошибка передачи журнала'}</span
			>
		</div>
	{/if}

	<!--
		Список файлов: строки-кнопки, прокручивается страница, а не список
		(§6.5). Ширину ограничивает корневой контейнер страницы: растянутая на
		Full HD строка оставляла между именем файла и «Скачать» полосу в тысячу
		пикселей (§5.1), а обрезка только списка разъезжалась с кнопкой
		«Обновить» в строке состояния.
	-->
	{#if logFiles.length > 0}
		<section class="flex min-w-0 flex-col gap-1.5">
			<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 class="text-base-content/50 text-xs font-semibold tracking-wide uppercase">
					Доступные журналы
				</h2>
				<span class="text-base-content/60 text-xs">Нажмите на файл, чтобы скачать</span>
			</div>

			<ul class="m-0 flex list-none flex-col p-0">
				{#each logFiles as file (file)}
					<li class="border-base-content/10 border-b last:border-b-0">
						<button
							type="button"
							class="hover:bg-base-content/5 flex w-full items-center justify-between
							       gap-3 rounded-lg px-1 py-2 text-left transition
							       disabled:cursor-not-allowed disabled:opacity-50"
							class:text-primary={activeFile === file}
							disabled={transferActive && activeFile !== file}
							aria-label={activeFile === file && transferActive
								? `Идёт передача журнала ${file}`
								: `Скачать журнал ${file}`}
							onclick={() => requestLog(file)}
						>
							<span class="flex min-w-0 items-center gap-2">
								<FileText class="text-base-content/40 size-4 shrink-0" aria-hidden="true" />
								<span class="truncate text-sm font-semibold tabular-nums">{file}</span>
							</span>
							<span class="text-base-content/60 flex shrink-0 items-center gap-1.5 text-xs">
								{#if activeFile === file && transferActive}
									<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
								{:else}
									<Download class="size-4 shrink-0" aria-hidden="true" />
									<span>Скачать</span>
								{/if}
							</span>
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{:else if logsSupported && !listLoading && !transferActive && !logError && localState !== 'error'}
		<p class="text-base-content/60 text-sm">
			{listLoaded ? 'На контроллере нет сохранённых журналов.' : 'Список журналов пока не получен.'}
		</p>
	{/if}
</div>
