export type CheckType =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'regex'
  | 'not_regex'
  | 'json_valid'
  | 'json_fields'
  | 'max_length'
  | 'min_length';

export interface Check {
  type: CheckType;
  /** String or number argument used by contains, equals, and the length checks. */
  value?: string | number;
  /** Regular expression source for the regex check. */
  pattern?: string;
  /** Required top-level fields for the json_fields check. */
  required?: string[];
}

export interface EvalCase {
  id: string;
  input: string;
  system?: string;
  checks?: Check[];
  tags?: string[];
  maxTokens?: number;
}

export interface CheckOutcome {
  type: string;
  passed: boolean;
  message: string;
}

export interface CaseResult {
  id: string;
  tags: string[];
  passed: boolean;
  checks: CheckOutcome[];
  output: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  costUsd: number;
  error?: string;
}

export interface Pricing {
  inputPer1M: number;
  outputPer1M: number;
}

export interface Budgets {
  maxCostUsd?: number;
  maxTotalTokens?: number;
  maxP95LatencyMs?: number;
  maxFailedCases?: number;
}

export interface BudgetViolation {
  metric: string;
  message: string;
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  p95LatencyMs: number;
  meanLatencyMs: number;
}

export interface BaselineCase {
  passed: boolean;
  costUsd: number;
  latencyMs: number;
  outputTokens: number;
}

export interface Baseline {
  version: 1;
  createdAt: string;
  model?: string;
  summary: RunSummary;
  cases: Record<string, BaselineCase>;
}

export interface Regression {
  caseId: string;
  message: string;
}
