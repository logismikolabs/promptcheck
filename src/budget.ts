import type { Budgets, BudgetViolation, CaseResult, Pricing, RunSummary } from './types.js';

/** Cost in USD for a completion given per-million-token prices. */
export function costOf(inputTokens: number, outputTokens: number, pricing: Pricing): number {
  return (inputTokens / 1_000_000) * pricing.inputPer1M + (outputTokens / 1_000_000) * pricing.outputPer1M;
}

/** Nearest-rank percentile of unsorted values; returns 0 for an empty list. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index]!;
}

export function summarize(results: CaseResult[]): RunSummary {
  const total = results.length;
  const passed = results.filter((result) => result.passed).length;
  const latencies = results.map((result) => result.latencyMs);
  const totalInputTokens = results.reduce((sum, result) => sum + result.inputTokens, 0);
  const totalOutputTokens = results.reduce((sum, result) => sum + result.outputTokens, 0);
  const totalCostUsd = results.reduce((sum, result) => sum + result.costUsd, 0);
  const meanLatencyMs = total === 0 ? 0 : latencies.reduce((sum, value) => sum + value, 0) / total;

  return {
    total,
    passed,
    failed: total - passed,
    passRate: total === 0 ? 1 : passed / total,
    totalInputTokens,
    totalOutputTokens,
    totalCostUsd,
    p95LatencyMs: percentile(latencies, 95),
    meanLatencyMs,
  };
}

export function checkBudgets(summary: RunSummary, budgets: Budgets): BudgetViolation[] {
  const violations: BudgetViolation[] = [];

  if (budgets.maxCostUsd !== undefined && summary.totalCostUsd > budgets.maxCostUsd) {
    violations.push({
      metric: 'totalCostUsd',
      message: `total cost $${summary.totalCostUsd.toFixed(4)} exceeds budget $${budgets.maxCostUsd.toFixed(4)}`,
    });
  }
  if (budgets.maxTotalTokens !== undefined) {
    const totalTokens = summary.totalInputTokens + summary.totalOutputTokens;
    if (totalTokens > budgets.maxTotalTokens) {
      violations.push({
        metric: 'totalTokens',
        message: `total tokens ${totalTokens} exceed budget ${budgets.maxTotalTokens}`,
      });
    }
  }
  if (budgets.maxP95LatencyMs !== undefined && summary.p95LatencyMs > budgets.maxP95LatencyMs) {
    violations.push({
      metric: 'p95LatencyMs',
      message: `p95 latency ${Math.round(summary.p95LatencyMs)} ms exceeds budget ${budgets.maxP95LatencyMs} ms`,
    });
  }
  if (budgets.maxFailedCases !== undefined && summary.failed > budgets.maxFailedCases) {
    violations.push({
      metric: 'failedCases',
      message: `${summary.failed} failed cases exceed budget ${budgets.maxFailedCases}`,
    });
  }

  return violations;
}
