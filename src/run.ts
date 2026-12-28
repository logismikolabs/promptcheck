import { evaluateChecks } from './checks.js';
import { cassetteKey, emptyCassette, storeCompletion } from './cassette.js';
import type { Cassette } from './cassette.js';
import { costOf } from './budget.js';
import type { ChatMessage, ChatProvider, CompletionResult } from './provider.js';
import type { CaseResult, EvalCase, Pricing } from './types.js';

export type RunMode = 'auto' | 'replay' | 'record' | 'live';

export interface RunOptions {
  cases: EvalCase[];
  model: string;
  mode: RunMode;
  cassette?: Cassette;
  provider?: ChatProvider;
  pricing: Pricing;
  /** Default system prompt used when a case does not define its own. */
  system?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface RunOutcome {
  results: CaseResult[];
  cassette: Cassette;
  replayed: number;
  called: number;
}

function failureResult(evalCase: EvalCase, error: string): CaseResult {
  return {
    id: evalCase.id,
    tags: evalCase.tags ?? [],
    passed: false,
    checks: [],
    output: '',
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 0,
    costUsd: 0,
    error,
  };
}

export async function runCases(options: RunOptions): Promise<RunOutcome> {
  const cassette = options.cassette ?? emptyCassette();
  const results: CaseResult[] = [];
  let replayed = 0;
  let called = 0;

  for (const evalCase of options.cases) {
    const system = evalCase.system ?? options.system ?? '';
    const key = cassetteKey(evalCase.id, options.model, system, evalCase.input);
    const stored = cassette.entries[key];

    if (options.mode === 'replay' || (options.mode === 'auto' && stored !== undefined)) {
      if (!stored) {
        results.push(failureResult(evalCase, `No cassette entry for "${evalCase.id}" (${key})`));
        continue;
      }
      replayed += 1;
      const output = stored.text;
      const checks = evaluateChecks(evalCase.checks ?? [], output);
      results.push({
        id: evalCase.id,
        tags: evalCase.tags ?? [],
        passed: checks.every((check) => check.passed),
        checks,
        output,
        inputTokens: stored.inputTokens,
        outputTokens: stored.outputTokens,
        latencyMs: stored.latencyMs,
        costUsd: costOf(stored.inputTokens, stored.outputTokens, options.pricing),
      });
      continue;
    }

    if (!options.provider) {
      const hint =
        options.mode === 'auto'
          ? 'no cassette entry and no provider configured (set the API key environment variable or use --mode replay)'
          : 'no provider configured';
      results.push(failureResult(evalCase, `Cannot run "${evalCase.id}": ${hint}`));
      continue;
    }

    const messages: ChatMessage[] = [];
    if (system !== '') messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: evalCase.input });

    const maxTokens = evalCase.maxTokens ?? options.maxTokens;
    let completion: CompletionResult;
    try {
      completion = await options.provider.complete({
        model: options.model,
        messages,
        ...(maxTokens !== undefined ? { maxTokens } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
      });
    } catch (error) {
      results.push(failureResult(evalCase, `Provider error: ${error instanceof Error ? error.message : String(error)}`));
      continue;
    }

    called += 1;
    storeCompletion(cassette, key, evalCase.id, options.model, completion);

    const checks = evaluateChecks(evalCase.checks ?? [], completion.text);
    results.push({
      id: evalCase.id,
      tags: evalCase.tags ?? [],
      passed: checks.every((check) => check.passed),
      checks,
      output: completion.text,
      inputTokens: completion.inputTokens,
      outputTokens: completion.outputTokens,
      latencyMs: completion.latencyMs,
      costUsd: costOf(completion.inputTokens, completion.outputTokens, options.pricing),
    });
  }

  return { results, cassette, replayed, called };
}
