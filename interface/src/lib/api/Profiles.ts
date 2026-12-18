import { apiFetch } from '$lib/api/ssvcApi';
import type { Profile, Profiles } from '$lib/types/ssvc';
import { normalizeProfile } from '$lib/utils/deepMerge';

export async function getProfiles(): Promise<Profiles> {
	const response = await apiFetch<Profiles>('/rest/profiles');
	return response.success ? response.data : [];
}

export async function getActiveProfile(): Promise<Profiles | null> {
	const response = await apiFetch<Profiles>('/rest/profiles/active');
	return response.success ? response.data : null;
}

// Объединенный метод для установки активного профиля и его применения
export async function setActiveAndApplyProfile(id: string): Promise<boolean> {
	const response = await apiFetch(`/rest/profiles/set-active`, 'POST', { id });
	return response.success;
}

export async function createProfiles(name: string, content: any = null): Promise<Profiles | null> {
	if (content) {
		const response = await apiFetch<Profiles>('/rest/profiles', 'POST', { name, content });
		return response.success ? response.data : null;
	}
	const response = await apiFetch<Profiles>('/rest/profiles', 'POST', { name });
	return response.success ? response.data : null;
}

export async function updateProfileMeta(
	id: string,
	newName: string): Promise<boolean> {
	const response = await apiFetch(`/rest/profiles/meta`, 'PUT', { id, name: newName });
	return response.success;
}

export async function copyProfiles(sourceId: string, newName: string): Promise<Profiles | null> {
	const response = await apiFetch<Profiles>(`/rest/profiles/copy`, 'POST', { sourceId, newName });
	return response.success ? response.data : null;
}

export async function deleteProfiles(id: string): Promise<boolean> {
	const response = await apiFetch(`/rest/profiles/delete`, 'DELETE', { id });
	return response.success;
}

export async function getProfileContent(id: string ): Promise<Profile | null> {
	const response = await apiFetch<any>(`/rest/profiles/content?id=${id}`);
	if (!response.success || response.data == null) {
		return null;
	}
	return normalizeProfile(response.data as Partial<Profile>);
}

export async function saveCurrentSettingsToProfile(
	id: string,
	options: { stabilizationSec?: number } = {}
): Promise<boolean> {
	const body: Record<string, unknown> = { id };
	if (typeof options.stabilizationSec === 'number' && Number.isFinite(options.stabilizationSec)) {
		body.stabilizationSec = Math.round(options.stabilizationSec);
	}
	const response = await apiFetch(`/rest/profiles/save`, 'POST', body);
	return response.success;
}

export async function updateProfileContent(id: string, content: any): Promise<boolean> {
	const response = await apiFetch(`/rest/profiles/content`, 'POST', {
		id: String(id),
		content
	});
	return response.success;
}

export async function deleteProfileContent(id: string, keys: string[]): Promise<boolean> {
	const content: { [key: string]: null } = {};
	for (const key of keys) {
		content[key] = null;
	}
	const response = await apiFetch(`/rest/profiles/content`, 'POST', { id, content });
	return response.success;
}
