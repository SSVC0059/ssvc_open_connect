/**
 * Шаг «Проверка» (Task 13): таймлайн, блокировка сохранения и «Перейти».
 *
 * Сумма сегментов таймлайна равняется `timers.total_process` модели — это
 * инвариант шага: стабилизация показана отдельно, но время голов в модели её
 * уже содержит, поэтому `stabilization + (heads − stabilization) = heads`.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';

import {
	DistillationCycleModel,
	createDefaultProfile,
	type CalcIssue,
	type RectificationProfile
} from '@ssvc/rectification';

import CalculatorStepReview from '$lib/components/profiles/calculator/CalculatorStepReview.svelte';
import ResultTimeline from '$lib/components/profiles/calculator/ResultTimeline.svelte';
import { ACTION_LABELS } from '$lib/components/profiles/calculator/calculatorLabels';
import { stepForIssue } from '$lib/components/profiles/calculator/calculatorSchema';
import type { ReviewCalculatorState } from '$lib/components/profiles/calculator/reviewModel';
import { timelineSegments } from '$lib/components/profiles/calculator/timelineSegments';

const model = new DistillationCycleModel();

interface MockState {
	readonly state: ReviewCalculatorState;
	readonly goTo: ReturnType<typeof vi.fn>;
}

/** Мок состояния мастера: только то, что читает шаг «Проверка». */
function makeState(
	options: {
		profile?: RectificationProfile;
		issues?: CalcIssue[];
		feasible?: boolean;
	} = {}
): MockState {
	const profile = options.profile ?? createDefaultProfile();
	const analytics = model.calculateProcess(profile).analytics;
	const issues = options.issues ?? analytics.issues;
	const goTo = vi.fn(() => true);
	const state: ReviewCalculatorState = {
		draft: profile,
		analytics,
		issues,
		feasible: options.feasible ?? analytics.feasible,
		goTo
	};
	return { state, goTo };
}

/** Профиль с включёнными подголовниками (поздняя фракция на клапане 3). */
function profileWithLateHeads(): RectificationProfile {
	const profile = createDefaultProfile();
	profile.late_heads.enabled = true;
	profile.tails.enabled = false;
	return profile;
}

/** Профиль с включёнными хвостами вместо подголовников. */
function profileWithTails(): RectificationProfile {
	const profile = createDefaultProfile();
	profile.late_heads.enabled = false;
	profile.tails.enabled = true;
	return profile;
}

describe('ResultTimeline: сумма сегментов', () => {
	it.each([
		['по умолчанию', createDefaultProfile()],
		['с подголовниками', profileWithLateHeads()],
		['с хвостами', profileWithTails()]
	])('равна timers.total_process (%s)', (_name, profile) => {
		const analytics = model.calculateProcess(profile).analytics;
		const segments = timelineSegments(analytics);
		const sum = segments.reduce((total, segment) => total + segment.seconds, 0);

		expect(sum).toBeCloseTo(analytics.timers.total_process, 6);
		expect(segments.map((segment) => segment.key)).toEqual([
			'stabilization',
			'heads',
			'late_heads',
			'hearts',
			'tails'
		]);
		// Стабилизация входит в heads для отображения, но в сегментах — отдельно.
		expect(segments[0].seconds).toBe(analytics.stabilizationSec);
		expect(segments[1].seconds).toBe(
			Math.max(0, analytics.timers.heads - analytics.stabilizationSec)
		);
	});

	it('сумма отрисованных data-seconds равна timers.total_process', () => {
		const analytics = model.calculateProcess(profileWithLateHeads()).analytics;
		const { container } = render(ResultTimeline, { props: { analytics } });

		const rendered = [...container.querySelectorAll<HTMLElement>('[data-seconds]')].map((element) =>
			Number(element.dataset.seconds)
		);
		const sum = rendered.reduce((total, seconds) => total + seconds, 0);

		expect(rendered).toHaveLength(5);
		expect(sum).toBeCloseTo(analytics.timers.total_process, 6);
	});
});

describe('CalculatorStepReview: сохранение', () => {
	it('кнопка доступна при feasible=true', () => {
		const { state } = makeState();

		render(CalculatorStepReview, { props: { calculator: state } });

		expect(screen.getByTestId('review-save')).toBeEnabled();
		expect(screen.getByRole('button', { name: ACTION_LABELS.save })).toBeEnabled();
	});

	it('кнопка disabled при feasible=false', () => {
		const { state } = makeState({ feasible: false });

		render(CalculatorStepReview, { props: { calculator: state } });

		expect(screen.getByTestId('review-save')).toBeDisabled();
		expect(screen.getByRole('button', { name: ACTION_LABELS.save })).toBeDisabled();
	});
});

describe('CalculatorStepReview: «Перейти»', () => {
	it('переходит на шаг проблемы и ищет поле по data-field', async () => {
		const user = userEvent.setup();
		const issue: CalcIssue = {
			code: 'VALVE_BW_INVALID',
			severity: 'error',
			field: 'ssvcSettings.valve_bw[0]',
			message: 'Пропускная способность клапана должна быть больше нуля.'
		};
		const { state, goTo } = makeState({ issues: [issue], feasible: false });

		render(CalculatorStepReview, { props: { calculator: state } });
		await user.click(screen.getByRole('button', { name: ACTION_LABELS.navigate }));

		expect(goTo).toHaveBeenCalledTimes(1);
		expect(goTo).toHaveBeenCalledWith(stepForIssue(issue));
		expect(stepForIssue(issue)).toBe(2);
	});

	it('без field переходит на шаг проблемы, но фокус не ищет', async () => {
		const user = userEvent.setup();
		const issue: CalcIssue = {
			code: 'HEARTS_TARGET_UNREACHABLE',
			severity: 'warning',
			message: 'Целевая скорость недостижима.'
		};
		const { state, goTo } = makeState({ issues: [issue], feasible: false });

		render(CalculatorStepReview, { props: { calculator: state } });
		await user.click(screen.getByRole('button', { name: ACTION_LABELS.navigate }));

		// Проблема без поля относится к шагу «Проверка» (4): переход есть, поля нет.
		expect(goTo).toHaveBeenCalledWith(4);
	});

	it('клик по сегменту стабилизации ведёт на шаг 1, по сегменту голов — на шаг 3', async () => {
		const user = userEvent.setup();
		const { state, goTo } = makeState();

		render(CalculatorStepReview, { props: { calculator: state } });
		await user.click(screen.getByTestId('timeline-segment-stabilization'));

		expect(goTo).toHaveBeenLastCalledWith(1);

		await user.click(screen.getByTestId('timeline-segment-heads'));
		expect(goTo).toHaveBeenLastCalledWith(3);
	});
});

describe('CalculatorStepReview: карточки', () => {
	it('показывает фракции, остаток, время, КПН и допущения', () => {
		const { state } = makeState();

		render(CalculatorStepReview, { props: { calculator: state } });

		expect(screen.getByTestId('review-fractions')).toBeInTheDocument();
		expect(screen.getByTestId('review-residue-ml')).toBeInTheDocument();
		expect(screen.getByTestId('review-residual-fortress')).toBeInTheDocument();
		expect(screen.getByTestId('review-total-time')).toBeInTheDocument();
		expect(screen.getByTestId('review-kpn')).toBeInTheDocument();
		expect(screen.getByTestId('review-assumptions')).toBeInTheDocument();
		expect(screen.getByTestId('result-timeline')).toBeInTheDocument();
		expect(screen.getByTestId('issue-list')).toBeInTheDocument();
	});
});
