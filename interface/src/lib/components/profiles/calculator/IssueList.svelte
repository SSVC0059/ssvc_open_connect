<script lang="ts">
	/**
	 * Список проблем модели: ошибки и предупреждения с severity, полем и кодом.
	 *
	 * Без бизнес-логики: проблемы уже пришли из `analytics.issues`. Компонент
	 * только группирует их по severity и (необязательно) отдаёт действие
	 * «Перейти» вызывающему шагу.
	 */

	import type { CalcIssue } from '@ssvc/rectification';

	import { ACTION_LABELS, ISSUE_LABELS, SEVERITY_LABELS, fieldLabel } from './calculatorLabels';

	interface Props {
		issues: readonly CalcIssue[];
		/** Если задан, у каждой проблемы появляется кнопка «Перейти». */
		onNavigate?: (issue: CalcIssue) => void;
	}

	let { issues, onNavigate }: Props = $props();

	const errors = $derived(issues.filter((issue) => issue.severity === 'error'));
	const warnings = $derived(issues.filter((issue) => issue.severity === 'warning'));
</script>

<div class="issue-list" data-testid="issue-list">
	{#if issues.length === 0}
		<p class="issue-empty">{ISSUE_LABELS.empty}</p>
	{:else}
		{#if errors.length > 0}
			<section
				class="issue-group issue-group--error"
				role="alert"
				aria-label={ISSUE_LABELS.errorsTitle(errors.length)}
			>
				<h3 class="issue-group-title">{ISSUE_LABELS.errorsTitle(errors.length)}</h3>
				<ul class="issue-items">
					{#each errors as issue, index (issue.code + ':' + index)}
						<li class="issue-item" data-severity={issue.severity} data-code={issue.code}>
							<div class="issue-meta">
								<span class="issue-severity">{SEVERITY_LABELS[issue.severity]}</span>
								{#if issue.field}
									<span class="issue-field">
										{fieldLabel(issue.field)}
										<code>{issue.field}</code>
									</span>
								{/if}
								<code class="issue-code">{issue.code}</code>
							</div>
							<p class="issue-message">{issue.message}</p>
							{#if onNavigate}
								<button type="button" class="issue-action" onclick={() => onNavigate?.(issue)}>
									{ACTION_LABELS.navigate}
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if warnings.length > 0}
			<section
				class="issue-group issue-group--warning"
				role="status"
				aria-label={ISSUE_LABELS.warningsTitle(warnings.length)}
			>
				<h3 class="issue-group-title">{ISSUE_LABELS.warningsTitle(warnings.length)}</h3>
				<ul class="issue-items">
					{#each warnings as issue, index (issue.code + ':' + index)}
						<li class="issue-item" data-severity={issue.severity} data-code={issue.code}>
							<div class="issue-meta">
								<span class="issue-severity">{SEVERITY_LABELS[issue.severity]}</span>
								{#if issue.field}
									<span class="issue-field">
										{fieldLabel(issue.field)}
										<code>{issue.field}</code>
									</span>
								{/if}
								<code class="issue-code">{issue.code}</code>
							</div>
							<p class="issue-message">{issue.message}</p>
							{#if onNavigate}
								<button type="button" class="issue-action" onclick={() => onNavigate?.(issue)}>
									{ACTION_LABELS.navigate}
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</div>

<style>
	.issue-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.issue-empty {
		margin: 0;
		font-size: 0.9rem;
		opacity: 0.75;
	}

	.issue-group {
		padding: 0.75rem;
		border-radius: var(--border-radius);
		border-left: 3px solid;
		background-color: var(--color-base-200);
	}

	.issue-group--error {
		border-left-color: var(--color-error);
		background-color: color-mix(in oklab, var(--color-error) 15%, transparent);
	}

	.issue-group--warning {
		border-left-color: var(--color-warning);
		background-color: color-mix(in oklab, var(--color-warning) 15%, transparent);
	}

	.issue-group-title {
		margin: 0 0 0.5rem;
		font-size: 0.95rem;
		font-weight: 600;
	}

	.issue-items {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.issue-item {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.5rem 0.6rem;
		border-radius: var(--border-radius);
		background-color: color-mix(in oklab, var(--color-base-100) 70%, transparent);
	}

	.issue-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem 0.6rem;
		font-size: 0.75rem;
	}

	.issue-severity {
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.02em;
	}

	.issue-group--error .issue-severity {
		color: var(--color-error);
	}

	.issue-group--warning .issue-severity {
		color: var(--color-warning);
	}

	.issue-field {
		display: inline-flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 0.35rem;
		min-width: 0;
	}

	.issue-field code,
	.issue-code {
		font-family: monospace;
		font-size: 0.72rem;
		opacity: 0.7;
		/* Путь поля — одно длинное слово (`ssvcSettings.late_heads[1]`):
		   без переноса оно распирало карточку и обрезалось в узкой сводке. */
		overflow-wrap: anywhere;
	}

	.issue-message {
		margin: 0;
		font-size: 0.85rem;
		line-height: 1.4;
	}

	.issue-action {
		align-self: flex-start;
		min-height: 36px;
		padding: 0.25rem 0.7rem;
		border: 1px solid color-mix(in oklab, var(--color-base-content) 30%, transparent);
		border-radius: var(--border-radius);
		background-color: var(--color-base-200);
		color: inherit;
		font: inherit;
		font-size: 0.8rem;
		cursor: pointer;
	}

	.issue-action:hover {
		background-color: var(--color-base-300);
	}

	.issue-action:focus-visible {
		outline: 2px solid var(--primary-500);
		outline-offset: 1px;
	}
</style>
