/**
 * Профили: переход с телеметрии по шестерёнке передаёт `?profile=<id>`, и
 * вкладка «Профили» должна открыть именно этот профиль, даже если первым в
 * списке идёт другой.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';

const pageUrlRef = vi.hoisted(() => ({
	href: 'http://test/oc/settings?tab=profiles&profile=2'
}));

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(pageUrlRef.href);
		},
		data: {}
	}
}));

vi.mock('svelte-modals', () => ({
	modals: { open: vi.fn(), close: vi.fn() }
}));

vi.mock('$lib/components/ConfirmDialog.svelte', async () => {
	const { default: M } = await import('../../mocks/MockStep.svelte');
	return { default: M };
});
vi.mock('$lib/components/InputDialog.svelte', async () => {
	const { default: M } = await import('../../mocks/MockStep.svelte');
	return { default: M };
});
vi.mock('$lib/components/profiles/ProfileViewer.svelte', async () => {
	const { default: M } = await import('../../mocks/MockStep.svelte');
	return { default: M };
});
vi.mock('$lib/components/profiles/ProfileEditor.svelte', async () => {
	const { default: M } = await import('../../mocks/MockStep.svelte');
	return { default: M };
});

vi.mock('$lib/components/toasts/notifications', () => ({
	notifications: { success: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));

vi.mock('$lib/stores/readOnly', async () => {
	const { writable } = await import('svelte/store');
	return {
		readOnly: writable(false),
		readOnlyInitialized: writable(true),
		refreshReadOnlyState: vi.fn(),
		setReadOnlyState: vi.fn()
	};
});

vi.mock('$lib/api/Profiles', () => ({
	getProfiles: vi.fn(),
	getProfileContent: vi.fn(),
	setActiveAndApplyProfile: vi.fn(),
	createProfiles: vi.fn(),
	copyProfiles: vi.fn(),
	deleteProfiles: vi.fn(),
	updateProfileMeta: vi.fn(),
	updateProfileContent: vi.fn(),
	saveCurrentSettingsToProfile: vi.fn()
}));

import ProfileManager from '$lib/components/profiles/ProfileManager.svelte';
import { getProfiles } from '$lib/api/Profiles';

const PROFILES = [
	{ id: '1', name: 'Первый', isApplied: true },
	{ id: '2', name: 'Второй', isApplied: false }
];

describe('ProfileManager: выбор профиля из URL', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		pageUrlRef.href = 'http://test/oc/settings?tab=profiles&profile=2';
		vi.mocked(getProfiles).mockResolvedValue(PROFILES as never);
	});

	it('открывает профиль из ?profile=, а не первый в списке', async () => {
		render(ProfileManager);

		await waitFor(() => {
			expect(screen.getByRole('heading', { level: 3, name: 'Второй' })).toBeInTheDocument();
		});
	});

	it('без ?profile= открывает первый профиль списка', async () => {
		pageUrlRef.href = 'http://test/oc/settings?tab=profiles';
		render(ProfileManager);

		await waitFor(() => {
			expect(screen.getByRole('heading', { level: 3, name: 'Первый' })).toBeInTheDocument();
		});
	});
});
