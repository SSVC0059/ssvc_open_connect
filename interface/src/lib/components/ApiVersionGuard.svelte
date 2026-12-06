<script lang="ts">
	import { getInfo, infoCacheVersion, resetInfoCache, sendCommand } from '$lib/api/ssvcApi';
	import { apiGateState, type ApiGateState } from '$lib/actions/versioning';

	let {
		requiredVersion,
		message = 'Этот функционал не поддерживается вашей версией API.',
		unknownMessage = 'Версия API SSVC не получена: контроллер не ответил на запрос VERSION.',
	} = $props<{
		// Версию с двузначным minor передавайте строкой: число 1.10 в JS равно 1.1.
		// Не задано — берётся oc.api_min из /rest/oc/info, чтобы порог UI не
		// расходился с минимальной версией, которой живёт бэкенд.
		requiredVersion?: number | string;
		message?: string;
		unknownMessage?: string;
	}>();

	let isLoading = $state(true);
	let isRetrying = $state(false);
	let retryFailed = $state(false);
	// Сведения о контроллере вообще не пришли (сеть, авторизация, 5xx). Это не
	// то же, что «пришли, но без версии SSVC»: во втором случае виноват UART,
	// в первом — сам запрос к нашему контроллеру.
	let infoUnavailable = $state(false);
	let currentVersion = $state<string | undefined>(undefined);
	// Минимальная версия API с самого контроллера (oc.api_min). Собственный
	// порог страницы мог отставать от бэкенда: страница проверяла 1.6, а
	// прошивка считает совместимой только 1.7 и выше.
	let deviceMinApi = $state<string | undefined>(undefined);

	const requiredApi = $derived(
		requiredVersion !== undefined ? String(requiredVersion) : (deviceMinApi ?? '1.7')
	);

	// Одно место решает, что показать: «версия неизвестна» и «слишком старая» —
	// разные состояния, и советовать обновление прошивки во втором случае нельзя.
	const gateState: ApiGateState = $derived(
		apiGateState({
			loading: isLoading,
			infoUnavailable,
			deviceVersion: currentVersion,
			requiredVersion: requiredApi,
		})
	);

	async function loadVersion(isActive: () => boolean = () => true) {
		isLoading = true;
		// Сбрасываем версию прошлого подключения: если getInfo() не вернёт api
		// или запрос упадёт, гейт не должен считать старую версию актуальной.
		currentVersion = undefined;
		deviceMinApi = undefined;
		infoUnavailable = false;
		// Старая ошибка отправки не должна пережить перечитывание: иначе после
		// реконнекта висит «не удалось отправить запрос», хотя не отправляли.
		retryFailed = false;
		try {
			const info = await getInfo();
			// Ответ мог прийти уже после размонтирования или после сброса кеша:
			// писать состояние в этом случае нельзя, иначе гейт покажет версию
			// прошлого подключения.
			if (!isActive()) {
				return;
			}
			infoUnavailable = !info;
			if (info?.ssvc?.api) {
				currentVersion = info.ssvc.api;
			}
			if (info?.oc?.api_min) {
				deviceMinApi = info.oc.api_min;
			}
		} catch (error) {
			console.error('Failed to check version:', error);
			if (isActive()) {
				infoUnavailable = true;
			}
		} finally {
			if (isActive()) {
				isLoading = false;
			}
		}
	}

	$effect(() => {
		// Перечитываем версию API при сбросе кеша (переподключение к контроллеру):
		// иначе уже смонтированный гейт останется с версией прошлого подключения.
		void $infoCacheVersion;
		let isMounted = true;
		void loadVersion(() => isMounted);

		return () => {
			isMounted = false;
		};
	});

	/**
	 * Просит контроллер повторить VERSION и перечитывает сведения.
	 *
	 * Команда идёт через очередь UART и может ждать: до 3 попыток по 3 с с
	 * паузами 2 с, плюс ожидание в очереди. Поэтому одного фиксированного
	 * ожидания мало — опрашиваем /rest/oc/info, пока версия не появится, один
	 * разовая команда не даст ложного «ничего не произошло».
	 */
	async function requestVersionAgain() {
		isRetrying = true;
		retryFailed = false;
		try {
			const result = await sendCommand('version');
			if (!result.success) {
				retryFailed = true;
				return;
			}
			// Сброс кеша заставит $effect перечитать /rest/oc/info. Повторяем
			// проверку до ~16 с: это верхняя граница одной VERSION-команды с
			// тремя попытками и паузами между ними.
			const deadline = Date.now() + 16000;
			while (Date.now() < deadline) {
				resetInfoCache();
				await new Promise((resolve) => setTimeout(resolve, 2000));
				if (currentVersion) {
					return;
				}
			}
		} catch (error) {
			console.error('Failed to request SSVC version:', error);
			retryFailed = true;
		} finally {
			isRetrying = false;
		}
	}
</script>

<div class="version-guard">
	{#if gateState === 'loading'}
		<p>Проверка версии API...</p>
	{:else if gateState === 'unknown'}
		<div class="unsupported-banner is-unknown">
			<p>{unknownMessage}</p>
			<p class="version-info">
				Ответ на <code>VERSION</code> не получен, поэтому доступность полей проверить нельзя.
			</p>
			{#if retryFailed}
				<p class="retry-error">Не удалось отправить запрос версии. Проверьте связь с контроллером.</p>
			{/if}
			<button
				type="button"
				class="retry-button"
				disabled={isRetrying}
				onclick={() => requestVersionAgain()}
			>
				{isRetrying ? 'Запрашиваем версию…' : 'Запросить версию снова'}
			</button>
		</div>
	{:else if gateState === 'too_old'}
		<div class="unsupported-banner">
			<p>{message}</p>
			<p class="version-info">
				(Требуется версия API: {requiredApi}, текущая: {currentVersion})
			</p>
		</div>
	{:else if gateState === 'unavailable'}
		<!-- Сведения не пришли вовсе (сеть или 5xx): это не «версия слишком
		     старая», поэтому нет ни совета обновлять SSVC, ни кнопки VERSION. -->
		<div class="unsupported-banner is-unknown">
			<p>Не удалось получить сведения о контроллере. Проверьте связь и обновите страницу.</p>
		</div>
	{/if}
</div>

<style>

		.unsupported-banner {
			padding: 0.75rem 1rem;
			margin-bottom: 1rem;
			border: 1px solid var(--yellow-300);
			background-color: var(--yellow-100);
			color: var(--yellow-800);
			border-radius: 0.5rem;
			text-align: center;
			font-size: 0.9rem;
			font-weight: 500;
		}

		/* Неизвестная версия — не ошибка совместимости: нейтральный, а не
		   предупреждающий оттенок, чтобы не выглядело как «нужно обновлять». */
		.unsupported-banner.is-unknown {
			border-color: var(--gray-300, #d1d5db);
			background-color: var(--gray-100, #f3f4f6);
			color: var(--gray-800, #1f2937);
		}

	.unsupported-banner p {
		margin: 0;
	}

	.version-info {
		font-size: 0.8rem;
		opacity: 0.8;
		margin-top: 0.25rem;
	}

	.retry-error {
		margin-top: 0.25rem;
		font-size: 0.8rem;
		color: var(--red-600, #dc2626);
	}

	.retry-button {
		margin-top: 0.6rem;
		padding: 0.35rem 0.9rem;
		border: 1px solid currentColor;
		border-radius: 0.375rem;
		background: transparent;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
	}

	.retry-button:disabled {
		opacity: 0.6;
		cursor: progress;
	}
</style>
