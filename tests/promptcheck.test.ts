import { describe, expect, it } from 'vitest';
import { evaluateCheck, evaluateChecks } from '../src/checks.js';
import { parseCasesJsonl } from '../src/cases.js';
import { checkBudgets, costOf, percentile, summarize } from '../src/budget.js';
import { buildBaseline, compareToBaseline } from '../src/compare.js';
import { cassetteKey, emptyCassette, loadCassette, saveCassette } from '../src/cassette.js';
import { createOpenAiCompatibleProvider } from '../src/provider.js';
import type { ChatProvider } from '../src/provider.js';
import { runCases } from '../src/run.js';
import { formatMarkdown, formatText } from '../src/report.js';
import type { CaseResult, RunSummary } from '../src/types.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('checks', () => {
  it('passes and fails deterministic checks', () => {
    expect(evaluateCheck({ type: 'contains', value: '30 days' }, 'Refunds within 30 days.').passed).toBe(true);
    expect(evaluateCheck({ type: 'not_contains', value: 'never' }, 'Refunds within 30 days.').passed).toBe(true);
    expect(evaluateCheck({ type: 'equals', value: ' yes ' }, 'yes').passed).toBe(true);
    expect(evaluateCheck({ type: 'regex', pattern: '\\d+ days' }, 'Refunds within 30 days.').passed).toBe(true);
    expect(evaluateCheck({ type: 'regex', pattern: '[' }, 'anything').passed).toBe(false);
    expect(evaluateCheck({ type: 'not_regex', pattern: 'error' }, 'All good').passed).toBe(true);
    expect(evaluateCheck({ type: 'not_regex', pattern: 'error' }, 'An error occurred').passed).toBe(false);
    expect(evaluateCheck({ type: 'max_length', value: 5 }, 'longer text').passed).toBe(false);
    expect(evaluateCheck({ type: 'min_length', value: 5 }, 'longer text').passed).toBe(true);
    expect(evaluateCheck({ type: 'contains' }, 'anything').passed).toBe(false);
    expect(evaluateCheck({ type: 'json_fields', required: [] }, '{"answer":"yes"}').passed).toBe(false);
  });

  it('parses JSON, including fenced blocks, and checks required fields', () => {
    expect(evaluateCheck({ type: 'json_valid' }, '{"ok":true}').passed).toBe(true);
    expect(evaluateCheck({ type: 'json_valid' }, 'Here you go:\n```json\n{"ok":true}\n```').passed).toBe(true);
    expect(evaluateCheck({ type: 'json_valid' }, 'not json').passed).toBe(false);

    const fields = evaluateCheck({ type: 'json_fields', required: ['answer', 'confidence'] }, '{"answer":"yes"}');
    expect(fields.passed).toBe(false);
    expect(fields.message).toContain('confidence');
    expect(evaluateCheck({ type: 'json_fields', required: ['answer'] }, '{"answer":"yes"}').passed).toBe(true);
    expect(evaluateCheck({ type: 'json_fields', required: ['toString'] }, '{"answer":"yes"}').passed).toBe(false);
  });

  it('evaluates every check in a case', () => {
    const outcomes = evaluateChecks(
      [
        { type: 'contains', value: 'refund' },
        { type: 'max_length', value: 10 },
      ],
      'refund policy details here',
    );
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]?.passed).toBe(true);
    expect(outcomes[1]?.passed).toBe(false);
  });
});

describe('case parsing', () => {
  it('parses valid JSONL and ignores blank lines', () => {
    const cases = parseCasesJsonl(
      [
        '',
        '{"id":"refund","input":"What is the refund window?","checks":[{"type":"contains","value":"30 days"}],"tags":["support"]}',
        '{"id":"json","input":"Return JSON","checks":[{"type":"json_fields","required":["answer"]}]}',
      ].join('\n'),
      'cases.jsonl',
    );
    expect(cases).toHaveLength(2);
    expect(cases[0]?.checks?.[0]?.type).toBe('contains');
    expect(cases[0]?.tags).toEqual(['support']);
  });

  it('rejects invalid lines with the line number', () => {
    expect(() => parseCasesJsonl('{"id":"a"', 'cases.jsonl')).toThrow('cases.jsonl:1');
    expect(() => parseCasesJsonl('{"id":"a","input":"x"}\n{"id":"a","input":"y"}', 'cases.jsonl')).toThrow('duplicate id');
    expect(() => parseCasesJsonl('{"id":"a","input":"x","checks":[{"type":"nope"}]}', 'cases.jsonl')).toThrow('unknown check type');
    expect(() => parseCasesJsonl('{"id":"a","input":"x","checks":[{"type":"contains"}]}', 'cases.jsonl')).toThrow('needs a "value"');
    expect(() => parseCasesJsonl('{"id":"a","input":"x","checks":[{"type":"regex","pattern":"["}]}', 'cases.jsonl')).toThrow('invalid regex');
    expect(() => parseCasesJsonl('{"id":"a","input":"x","checks":[{"type":"regex"}]}', 'cases.jsonl')).toThrow('pattern');
    expect(() => parseCasesJsonl('{"id":"a","input":"x","checks":[{"type":"max_length","value":-1}]}', 'cases.jsonl')).toThrow('non-negative');
    expect(() => parseCasesJsonl('{"id":"a","input":"x","checks":[{"type":"json_fields"}]}', 'cases.jsonl')).toThrow('required');
    expect(() => parseCasesJsonl('{"id":"a","input":"x","checks":[{"type":"json_fields","required":[]}]}', 'cases.jsonl')).toThrow('required');
    expect(() => parseCasesJsonl('', 'cases.jsonl')).toThrow('no cases found');
  });
});

describe('budgets', () => {
  const pricing = { inputPer1M: 2, outputPer1M: 4 };

  function result(id: string, passed: boolean, latencyMs: number, inputTokens = 1000, outputTokens = 500): CaseResult {
    return {
      id,
      tags: [],
      passed,
      checks: [],
      output: 'x',
      inputTokens,
      outputTokens,
      latencyMs,
      costUsd: costOf(inputTokens, outputTokens, pricing),
    };
  }

  it('computes costs and percentiles', () => {
    expect(costOf(1000, 500, pricing)).toBeCloseTo(0.004, 10);
    expect(percentile([], 95)).toBe(0);
    expect(percentile([400, 100, 300, 200], 50)).toBe(200);
    expect(percentile([400, 100, 300, 200], 95)).toBe(400);
  });

  it('summarises and enforces budgets', () => {
    const summary = summarize([result('a', true, 100), result('b', false, 300)]);
    expect(summary.total).toBe(2);
    expect(summary.failed).toBe(1);
    expect(summary.passRate).toBe(0.5);
    expect(summary.p95LatencyMs).toBe(300);

    const violations = checkBudgets(summary, { maxCostUsd: 0.001, maxTotalTokens: 100, maxP95LatencyMs: 200, maxFailedCases: 0 });
    expect(violations.map((violation) => violation.metric).sort()).toEqual([
      'failedCases',
      'p95LatencyMs',
      'totalCostUsd',
      'totalTokens',
    ]);
    expect(checkBudgets(summary, {})).toEqual([]);
  });

  it('compares runs against a baseline and detects regressions', () => {
    const previous = summarize([result('a', true, 100), result('b', true, 100)]);
    const baseline = buildBaseline({ summary: previous, results: [result('a', true, 100), result('b', true, 100)], model: 'm' });
    expect(baseline.cases.a?.passed).toBe(true);

    const currentResults = [result('a', true, 100), result('b', false, 100)];
    const current = summarize(currentResults);
    const regressions = compareToBaseline({ summary: current, results: currentResults }, baseline);
    expect(regressions.some((regression) => regression.caseId === 'b')).toBe(true);

    const expensiveResults = [
      result('a', true, 400, 2000, 1000),
      result('b', true, 400, 2000, 1000),
    ];
    const expensive = summarize(expensiveResults);
    const growth = compareToBaseline({ summary: expensive, results: expensiveResults }, baseline);
    expect(growth.some((regression) => regression.message.includes('total cost grew'))).toBe(true);
    expect(growth.some((regression) => regression.message.includes('p95 latency grew'))).toBe(true);
  });
});

describe('run, cassette and provider', () => {
  function fakeProvider(text: string): ChatProvider {
    return {
      name: 'fake',
      async complete() {
        return { text, inputTokens: 12, outputTokens: 8, latencyMs: 40 };
      },
    };
  }

  const cases = parseCasesJsonl(
    '{"id":"refund","input":"Refund window?","checks":[{"type":"contains","value":"30 days"}]}\n' +
      '{"id":"fallback","input":"Something else?","checks":[{"type":"contains","value":"30 days"}]}',
    'cases.jsonl',
  );

  it('calls the provider, evaluates checks and records cassette entries', async () => {
    const outcome = await runCases({
      cases: [cases[0]!],
      model: 'test-model',
      mode: 'record',
      provider: fakeProvider('Refunds within 30 days.'),
      pricing: { inputPer1M: 2, outputPer1M: 4 },
    });
    expect(outcome.called).toBe(1);
    expect(outcome.replayed).toBe(0);
    expect(outcome.results[0]?.passed).toBe(true);
    expect(Object.keys(outcome.cassette.entries)).toHaveLength(1);
    expect(outcome.results[0]?.costUsd).toBeCloseTo(costOf(12, 8, { inputPer1M: 2, outputPer1M: 4 }), 10);
  });

  it('replays from a cassette without a provider', async () => {
    const recorded = await runCases({
      cases: [cases[0]!],
      model: 'test-model',
      mode: 'record',
      provider: fakeProvider('Refunds within 30 days.'),
      pricing: { inputPer1M: 0, outputPer1M: 0 },
    });
    const replayed = await runCases({
      cases: [cases[0]!],
      model: 'test-model',
      mode: 'replay',
      cassette: recorded.cassette,
      pricing: { inputPer1M: 0, outputPer1M: 0 },
    });
    expect(replayed.replayed).toBe(1);
    expect(replayed.results[0]?.passed).toBe(true);

    const missing = await runCases({
      cases: [cases[1]!],
      model: 'test-model',
      mode: 'replay',
      cassette: emptyCassette(),
      pricing: { inputPer1M: 0, outputPer1M: 0 },
    });
    expect(missing.results[0]?.passed).toBe(false);
    expect(missing.results[0]?.error).toContain('No cassette entry');
  });

  it('detects failing checks and provider errors', async () => {
    const failing = await runCases({
      cases: [cases[0]!],
      model: 'test-model',
      mode: 'live',
      provider: fakeProvider('No refunds.'),
      pricing: { inputPer1M: 0, outputPer1M: 0 },
    });
    expect(failing.results[0]?.passed).toBe(false);
    expect(failing.results[0]?.checks[0]?.message).toContain('does not contain');

    const broken: ChatProvider = {
      name: 'broken',
      async complete() {
        throw new Error('boom');
      },
    };
    const errored = await runCases({
      cases: [cases[0]!],
      model: 'test-model',
      mode: 'live',
      provider: broken,
      pricing: { inputPer1M: 0, outputPer1M: 0 },
    });
    expect(errored.results[0]?.error).toContain('Provider error: boom');
  });

  it('keys cassettes by model, system prompt and input', () => {
    expect(cassetteKey('a', 'm', 's', 'x')).toBe(cassetteKey('a', 'm', 's', 'x'));
    expect(cassetteKey('a', 'm', 's', 'x')).not.toBe(cassetteKey('a', 'm', 's', 'y'));
  });

  it('loads and saves cassette files and treats a missing file as undefined', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promptcheck-'));
    try {
      const file = join(dir, 'cassette.json');
      expect(await loadCassette(file)).toBeUndefined();
      const cassette = emptyCassette();
      await saveCassette(file, cassette);
      expect(await loadCassette(file)).toEqual(cassette);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('builds the OpenAI-compatible request and reads usage', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), body: typeof init?.body === 'string' ? init.body : '' });
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '30 days' } }],
          usage: { prompt_tokens: 7, completion_tokens: 3 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1/',
      apiKey: 'secret',
      fetchImpl: fakeFetch,
    });
    const result = await provider.complete({
      model: 'test-model',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 16,
      temperature: 0,
    });
    expect(calls[0]?.url).toBe('https://example.test/v1/chat/completions');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({ model: 'test-model', max_tokens: 16 });
    expect(result).toMatchObject({ text: '30 days', inputTokens: 7, outputTokens: 3 });

    const failing = createOpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret',
      fetchImpl: (async () => new Response('nope', { status: 500 })) as typeof fetch,
    });
    await expect(failing.complete({ model: 'm', messages: [] })).rejects.toThrow('HTTP 500');
  });
});

describe('reports', () => {
  it('renders text and markdown summaries with failures and budgets', () => {
    const summary: RunSummary = {
      total: 1,
      passed: 0,
      failed: 1,
      passRate: 0,
      totalInputTokens: 10,
      totalOutputTokens: 5,
      totalCostUsd: 0.004,
      p95LatencyMs: 50,
      meanLatencyMs: 50,
    };
    const result: CaseResult = {
      id: 'refund',
      tags: ['support'],
      passed: false,
      checks: [{ type: 'contains', passed: false, message: 'output does not contain "30 days"' }],
      output: 'no',
      inputTokens: 10,
      outputTokens: 5,
      latencyMs: 50,
      costUsd: 0.004,
    };
    const input = {
      summary,
      results: [result],
      budgetViolations: [{ metric: 'totalCostUsd', message: 'total cost $0.0040 exceeds budget $0.0010' }],
      regressions: [{ caseId: 'refund', message: 'case "refund" passed in the baseline and fails now' }],
      model: 'test-model',
      mode: 'replay',
    };

    const text = formatText(input);
    expect(text).toContain('1 cases, 0 passed, 1 failed');
    expect(text).toContain('FAIL refund');
    expect(text).toContain('BUDGET totalCostUsd');

    const markdown = formatMarkdown(input);
    expect(markdown).toContain('# promptcheck report');
    expect(markdown).toContain('## Budgets');
    expect(markdown).toContain('## Regressions');
    expect(markdown).toContain('## Failures');
    expect(markdown).toContain('`refund`');
  });
});
