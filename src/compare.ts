import type { Baseline, BaselineCase, CaseResult, Regression, RunSummary } from './types.js';

export interface CompareOptions {
  /** Allowed growth of total cost in percent. Defaults to 10. */
  costTolerancePct?: number;
  /** Allowed growth of p95 latency in percent. Defaults to 15. */
  latencyTolerancePct?: number;
}

export function buildBaseline(input: {
  summary: RunSummary;
  results: CaseResult[];
  model?: string;
  createdAt?: string;
}): Baseline {
  const cases: Record<string, BaselineCase> = {};
  for (const result of input.results) {
    cases[result.id] = {
      passed: result.passed,
      costUsd: result.costUsd,
      latencyMs: result.latencyMs,
      outputTokens: result.outputTokens,
    };
  }
  const baseline: Baseline = {
    version: 1,
    createdAt: input.createdAt ?? new Date().toISOString(),
    summary: input.summary,
    cases,
  };
  if (input.model !== undefined) baseline.model = input.model;
  return baseline;
}

/** Check that the current run is no worse than the baseline. */
export function compareToBaseline(
  current: { summary: RunSummary; results: CaseResult[] },
  baseline: Baseline,
  options: CompareOptions = {},
): Regression[] {
  const regressions: Regression[] = [];

  for (const result of current.results) {
    const previous = baseline.cases[result.id];
    if (previous && previous.passed && !result.passed) {
      regressions.push({
        caseId: result.id,
        message: `case "${result.id}" passed in the baseline and fails now`,
      });
    }
  }

  const costTolerance = options.costTolerancePct ?? 10;
  if (
    baseline.summary.totalCostUsd > 0 &&
    current.summary.totalCostUsd > baseline.summary.totalCostUsd * (1 + costTolerance / 100)
  ) {
    const change = ((current.summary.totalCostUsd / baseline.summary.totalCostUsd - 1) * 100).toFixed(1);
    regressions.push({
      caseId: '*',
      message: `total cost grew ${change}%, above the ${costTolerance}% tolerance`,
    });
  }

  const latencyTolerance = options.latencyTolerancePct ?? 15;
  if (
    baseline.summary.p95LatencyMs > 0 &&
    current.summary.p95LatencyMs > baseline.summary.p95LatencyMs * (1 + latencyTolerance / 100)
  ) {
    const change = ((current.summary.p95LatencyMs / baseline.summary.p95LatencyMs - 1) * 100).toFixed(1);
    regressions.push({
      caseId: '*',
      message: `p95 latency grew ${change}%, above the ${latencyTolerance}% tolerance`,
    });
  }

  return regressions;
}
