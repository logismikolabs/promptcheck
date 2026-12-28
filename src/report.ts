import type { BudgetViolation, CaseResult, Regression, RunSummary } from './types.js';

export interface ReportInput {
  summary: RunSummary;
  results: CaseResult[];
  budgetViolations: BudgetViolation[];
  regressions: Regression[];
  model?: string;
  mode?: string;
  baselineNote?: string;
  replayed?: number;
  called?: number;
}

function formatUsd(value: number): string {
  return `$${value.toFixed(4)}`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|');
}

export function formatText(input: ReportInput): string {
  const { summary } = input;
  const lines: string[] = [];
  lines.push(
    `promptcheck: ${summary.total} cases, ${summary.passed} passed, ${summary.failed} failed ` +
      `(pass rate ${(summary.passRate * 100).toFixed(1)}%)`,
  );
  lines.push(
    `  tokens: ${summary.totalInputTokens} in / ${summary.totalOutputTokens} out, ` +
      `cost ${formatUsd(summary.totalCostUsd)}, mean ${Math.round(summary.meanLatencyMs)} ms, p95 ${Math.round(summary.p95LatencyMs)} ms`,
  );
  if (input.replayed !== undefined || input.called !== undefined) {
    lines.push(`  provider calls: ${input.called ?? 0}, replayed from cassette: ${input.replayed ?? 0}`);
  }
  for (const result of input.results) {
    if (result.passed) continue;
    const reason = result.error ?? result.checks.find((check) => !check.passed)?.message ?? 'failed';
    lines.push(`  FAIL ${result.id}: ${reason}`);
  }
  for (const violation of input.budgetViolations) {
    lines.push(`  BUDGET ${violation.metric}: ${violation.message}`);
  }
  for (const regression of input.regressions) {
    lines.push(`  REGRESSION ${regression.caseId}: ${regression.message}`);
  }
  if (input.baselineNote) lines.push(`  baseline: ${input.baselineNote}`);
  return lines.join('\n');
}

export function formatMarkdown(input: ReportInput): string {
  const { summary } = input;
  const lines: string[] = [];
  lines.push('# promptcheck report', '');
  if (input.model) lines.push(`- Model: \`${input.model}\``);
  if (input.mode) lines.push(`- Mode: ${input.mode}`);
  lines.push(
    `- Cases: ${summary.total} (${summary.passed} passed, ${summary.failed} failed, pass rate ${(summary.passRate * 100).toFixed(1)}%)`,
  );
  lines.push(`- Tokens: ${summary.totalInputTokens} input / ${summary.totalOutputTokens} output`);
  lines.push(`- Cost: ${formatUsd(summary.totalCostUsd)}`);
  lines.push(`- Latency: mean ${Math.round(summary.meanLatencyMs)} ms, p95 ${Math.round(summary.p95LatencyMs)} ms`);
  if (input.replayed !== undefined || input.called !== undefined) {
    lines.push(`- Provider calls: ${input.called ?? 0} (replayed from cassette: ${input.replayed ?? 0})`);
  }
  if (input.baselineNote) lines.push(`- Baseline: ${input.baselineNote}`);
  lines.push('');

  lines.push('## Budgets', '');
  if (input.budgetViolations.length === 0) {
    lines.push('All configured budgets passed.');
  } else {
    for (const violation of input.budgetViolations) {
      lines.push(`- \`${violation.metric}\`: ${violation.message}`);
    }
  }
  lines.push('');

  lines.push('## Regressions', '');
  if (input.regressions.length === 0) {
    lines.push('No regressions against the baseline.');
  } else {
    for (const regression of input.regressions) {
      lines.push(`- ${regression.message}`);
    }
  }
  lines.push('');

  lines.push('## Cases', '');
  lines.push('| Case | Tags | Result | Latency | Tokens (in/out) | Cost |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const result of input.results) {
    const tags = result.tags.length > 0 ? result.tags.join(', ') : '-';
    const status = result.passed ? 'pass' : 'fail';
    lines.push(
      `| \`${escapeCell(result.id)}\` | ${escapeCell(tags)} | ${status} | ${Math.round(result.latencyMs)} ms | ` +
        `${result.inputTokens}/${result.outputTokens} | ${formatUsd(result.costUsd)} |`,
    );
  }
  lines.push('');

  const failed = input.results.filter((result) => !result.passed);
  if (failed.length > 0) {
    lines.push('## Failures', '');
    for (const result of failed) {
      lines.push(`### \`${result.id}\``, '');
      if (result.error) lines.push(`- \`error\`: ${result.error}`);
      for (const check of result.checks) {
        lines.push(`- ${check.passed ? 'pass' : 'fail'} \`${check.type}\`: ${check.message}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}
