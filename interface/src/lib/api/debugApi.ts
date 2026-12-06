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

export async function downloadDebugLog(): Promise<Blob> {
	const response = await debugFetch('/rest/debug/log?download=1');
	return await response.blob();
}

export async function downloadDebugReport(): Promise<Blob> {
	const response = await debugFetch('/rest/debug/report?download=1');
	return await response.blob();
}

export function saveBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = filename;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	URL.revokeObjectURL(url);
}
