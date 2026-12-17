import { getAuthHeaders } from './ssvcApi';
import type { DebugStatus } from '$lib/types/debug';

async function debugFetch(path: string, init: RequestInit = {}): Promise<Response> {
	const response = await fetch(path, {
		...init,
		cache: 'no-store',
		headers: {
			...getAuthHeaders(),
			...init.headers
		}
	});

	if (!response.ok) {
		let message = `${response.status} ${response.statusText}`;
		try {
			const body = (await response.json()) as { error?: unknown };
			if (typeof body.error === 'string') {
				message = body.error;
			}
		} catch {
			// Тело не JSON — оставляем HTTP-статус.
		}
		throw new Error(message);
	}

	return response;
}

export async function fetchDebugStatus(): Promise<DebugStatus> {
	const response = await debugFetch('/rest/debug/status');
	return (await response.json()) as DebugStatus;
}

export async function fetchDebugLog(): Promise<string> {
	const response = await debugFetch('/rest/debug/log');
	return await response.text();
}

export async function clearDebugLog(): Promise<void> {
	await debugFetch('/rest/debug/log', { method: 'DELETE' });
}

export interface DebugBundleDownload {
	blob: Blob;
	/** Кольцо RAM-лога не инициализировано: в файле есть отчёт, но нет журнала. */
	logUnavailable: boolean;
}

export async function downloadDebugBundle(): Promise<DebugBundleDownload> {
	const response = await debugFetch('/rest/debug/bundle?download=1');
	const contentType = response.headers.get('content-type') ?? '';
	// Старая прошивка без /rest/debug/bundle отвечает SPA-страницей с 200:
	// не сохраняем HTML как .txt вместо файла диагностики.
	if (!contentType.startsWith('text/plain')) {
		throw new Error(
			'Контроллер не вернул файл диагностики: возможно, прошивка и веб-интерфейс разных версий. Обновите прошивку.'
		);
	}
	const logUnavailable = response.headers.get('x-debug-log-status') === 'unavailable';
	return { blob: await response.blob(), logUnavailable };
}

export function saveBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = filename;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	// Отложенный revoke: браузер может начать скачивание уже после клика.
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
