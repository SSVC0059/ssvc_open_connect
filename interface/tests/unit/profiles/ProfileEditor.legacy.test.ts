/**
 * Аварийный путь редактора: `?wizard=0` возвращает прежнюю форму.
 *
 * После включения мастера по умолчанию старая форма должна оставаться рабочей,
 * пока в ней живут «Реле OC» и часть сценариев сохранения.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';

import { createDefaultProfile } from '@ssvc/rectification';

import ProfileEditor from '$lib/components/profiles/ProfileEditor.svelte';
import type { Profile } from '$lib/types/ssvc';

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/?wizard=0'), data: {} }
}));
vi.mock('$lib/api/Profiles', () => ({ getProfileContent: vi.fn() }));
vi.mock('$lib/api/ssvcApi', () => ({
	getInfo: vi.fn().mockResolvedValue({ oc: { api_features: [] } }),
	infoCacheVersion: {
		subscribe: (run: (value: number) => void) => {
			run(0);
			return () => {};
		}
	},
	fetchRelayRuleMetadata: vi.fn()
}));

function makeProfileInfo(): Profile {
	return {
		...(createDefaultProfile() as unknown as Profile),
		id: '',
		name: 'Тестовый профиль',
		createdAt: ''
	};
}

describe('ProfileEditor: старая форма (?wizard=0)', () => {
	it('показывает прежнюю форму без шагов мастера', async () => {
		render(ProfileEditor, {
			props: { profileInfo: makeProfileInfo(), onSave: vi.fn(), onCancel: vi.fn() }
		});

		expect(await screen.findByText('Параметры процесса')).toBeInTheDocument();
		expect(screen.queryByTestId('step-indicator')).toBeNull();
		expect(screen.getByText('Настройки отбора по фракциям')).toBeInTheDocument();
	});
});
