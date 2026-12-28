#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { numberFlag, parseCli, stringFlag } from './args.js';
import type { FlagKind } from './args.js';
import { checkBudgets, summarize } from './budget.js';
import { parseCasesJsonl } from './cases.js';
import { loadCassette, saveCassette } from './cassette.js';
import { buildBaseline, compareToBaseline } from './compare.js';
import { createOpenAiCompatibleProvider } from './provider.js';
import type { ChatProvider } from './provider.js';
import { formatMarkdown, formatText } from './report.js';
import type { ReportInput } from './report.js';
import { runCases } from './run.js';
import type { RunMode } from './run.js';
import type { Baseline, Budgets, Pricing, Regression } from './types.js';

const USAGE = `promptcheck run --cases <file> [options]

Runs JSONL evaluation cases against an OpenAI-compatible chat endpoint
(or replays recorded outputs), applies deterministic checks, and enforces
cost, latency, token, and baseline budgets.

Options:
  --cases <file>          JSONL case file (required)
  --config <file>         JSON config file (defaults: promptcheck.json if present)
  --model <name>          Model name (required unless set in config)
  --base-url <url>        OpenAI-compatible base URL (default: https://api.openai.com/v1)
  --api-key-env <VAR>     Environment variable holding the API key (default: OPENAI_API_KEY)
  --mode <mode>           auto (default), replay, record, or live
  --cassette <file>       Cassette JSON file (default: .promptcheck/cassette.json)
  --system <text>         Default system prompt for cases that do not set one
  --temperature <n>       Sampling temperature
  --max-tokens <n>        Default completion token limit
  --pricing <file>        JSON file with inputPer1M and outputPer1M
  --budgets <file>        JSON file with budget limits
  --baseline <file>       Baseline JSON file (default: .promptcheck/baseline.json)
  --update-baseline       Write the current run as the new baseline
  --cost-tolerance <pct>  Allowed total cost growth (default: 10)
  --latency-tolerance <pct> Allowed p95 latency growth (default: 15)
  --report <file>         Write a Markdown report
  --json <file>           Write machine-readable results
  --help                  Show this help`;

const SPEC: Record<string, FlagKind> = {
  help: 'boolean',
  cases: 'string',
  config: 'string',
  model: 'string',
  'base-url': 'string',
  'api-key-env': 'string',
  mode: 'string',
  cassette: 'string',
  system: 'string',
  temperature: 'string',
  'max-tokens': 'string',
  pricing: 'string',
  budgets: 'string',
  baseline: 'string',
  'update-baseline': 'boolean',
  'cost-tolerance': 'string',
  'latency-tolerance': 'string',
  report: 'string',
  json: 'string',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

function numberOf(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

async function readTextFile(file: string): Promise<string> {
  return readFile(resolve(process.cwd(), file), 'utf8');
}

async function readJsonFile(file: string): Promise<unknown> {
  const text = await readTextFile(file);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Cannot parse ${file} as JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function toBudgets(record: Record<string, unknown>): Budgets {
  const budgets: Budgets = {};
  const maxCostUsd = numberOf(record, 'maxCostUsd');
  if (maxCostUsd !== undefined) budgets.maxCostUsd = maxCostUsd;
  const maxTotalTokens = numberOf(record, 'maxTotalTokens');
  if (maxTotalTokens !== undefined) budgets.maxTotalTokens = maxTotalTokens;
  const maxP95LatencyMs = numberOf(record, 'maxP95LatencyMs');
  if (maxP95LatencyMs !== undefined) budgets.maxP95LatencyMs = maxP95LatencyMs;
  const maxFailedCases = numberOf(record, 'maxFailedCases');
  if (maxFailedCases !== undefined) budgets.maxFailedCases = maxFailedCases;
  return budgets;
}

function toPricing(record: Record<string, unknown>, base: Pricing): Pricing {
  return {
    inputPer1M: numberOf(record, 'inputPer1M') ?? base.inputPer1M,
    outputPer1M: numberOf(record, 'outputPer1M') ?? base.outputPer1M,
  };
}

function toBaseline(doc: unknown, file: string): Baseline {
  if (!isRecord(doc) || doc.version !== 1 || !isRecord(doc.cases) || !isRecord(doc.summary)) {
    throw new Error(`Baseline ${file} is not a promptcheck baseline (version 1)`);
  }
  return doc as unknown as Baseline;
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseCli(argv, SPEC);
  const flags = parsed.flags;
  if (!parsed.command || flags.help === true) {
    console.log(USAGE);
    return 0;
  }
  if (parsed.command !== 'run') {
    throw new Error(`Unknown command ${parsed.command}. Run promptcheck --help for usage.`);
  }

  const configFile = stringFlag(flags, 'config') ?? 'promptcheck.json';
  let config: Record<string, unknown> = {};
  try {
    const doc = await readJsonFile(configFile);
    if (!isRecord(doc)) throw new Error(`Config ${configFile} must be a JSON object`);
    config = doc;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || stringFlag(flags, 'config') !== undefined) throw error;
  }

  const casesFile = stringFlag(flags, 'cases');
  if (!casesFile) throw new Error('run needs --cases <file>');

  const model = stringFlag(flags, 'model') ?? textOf(config, 'model');
  if (!model) throw new Error('run needs --model <name> (or "model" in the config file)');

  const modeRaw = stringFlag(flags, 'mode') ?? textOf(config, 'mode') ?? 'auto';
  if (modeRaw !== 'auto' && modeRaw !== 'replay' && modeRaw !== 'record' && modeRaw !== 'live') {
    throw new Error(`--mode must be auto, replay, record, or live (got ${modeRaw})`);
  }
  const mode: RunMode = modeRaw;

  const cases = parseCasesJsonl(await readTextFile(casesFile), casesFile);

  let pricing: Pricing = { inputPer1M: 0, outputPer1M: 0 };
  if (isRecord(config.pricing)) pricing = toPricing(config.pricing, pricing);
  const pricingFile = stringFlag(flags, 'pricing');
  if (pricingFile) {
    const doc = await readJsonFile(pricingFile);
    if (!isRecord(doc)) throw new Error(`Pricing file ${pricingFile} must be a JSON object`);
    pricing = toPricing(doc, pricing);
  }

  let budgets: Budgets = isRecord(config.budgets) ? toBudgets(config.budgets) : {};
  const budgetsFile = stringFlag(flags, 'budgets');
  if (budgetsFile) {
    const doc = await readJsonFile(budgetsFile);
    if (!isRecord(doc)) throw new Error(`Budgets file ${budgetsFile} must be a JSON object`);
    budgets = { ...budgets, ...toBudgets(doc) };
  }

  const baseUrl = stringFlag(flags, 'base-url') ?? textOf(config, 'baseUrl') ?? 'https://api.openai.com/v1';
  const apiKeyEnv = stringFlag(flags, 'api-key-env') ?? textOf(config, 'apiKeyEnv') ?? 'OPENAI_API_KEY';
  const apiKey = process.env[apiKeyEnv];
  let provider: ChatProvider | undefined;
  if (apiKey) {
    provider = createOpenAiCompatibleProvider({ baseUrl, apiKey });
  } else if (mode === 'live' || mode === 'record') {
    throw new Error(`Environment variable ${apiKeyEnv} is not set; it is required in ${mode} mode`);
  }

  const cassetteFile = stringFlag(flags, 'cassette') ?? textOf(config, 'cassette') ?? '.promptcheck/cassette.json';
  const cassette = mode === 'live' ? undefined : await loadCassette(resolve(process.cwd(), cassetteFile));

  const system = stringFlag(flags, 'system') ?? textOf(config, 'system');
  const temperature = numberFlag(flags, 'temperature') ?? numberOf(config, 'temperature');
  const maxTokens = numberFlag(flags, 'max-tokens') ?? numberOf(config, 'maxTokens');

  const outcome = await runCases({
    cases,
    model,
    mode,
    pricing,
    ...(cassette ? { cassette } : {}),
    ...(provider ? { provider } : {}),
    ...(system !== undefined ? { system } : {}),
    ...(temperature !== undefined ? { temperature } : {}),
    ...(maxTokens !== undefined ? { maxTokens } : {}),
  });

  if (mode === 'record') {
    await saveCassette(resolve(process.cwd(), cassetteFile), outcome.cassette);
    console.log(`cassette written to ${cassetteFile}`);
  }

  const summary = summarize(outcome.results);
  const budgetViolations = checkBudgets(summary, budgets);

  const baselineFile = stringFlag(flags, 'baseline') ?? textOf(config, 'baseline') ?? '.promptcheck/baseline.json';
  const costTolerancePct = numberFlag(flags, 'cost-tolerance') ?? numberOf(config, 'costTolerancePct') ?? 10;
  const latencyTolerancePct = numberFlag(flags, 'latency-tolerance') ?? numberOf(config, 'latencyTolerancePct') ?? 15;

  let regressions: Regression[] = [];
  let baselineNote: string | undefined;

  if (flags['update-baseline'] === true) {
    const baseline = buildBaseline({ summary, results: outcome.results, model });
    await writeFile(resolve(process.cwd(), baselineFile), `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
    baselineNote = `written to ${baselineFile}`;
  } else {
    let existing: Baseline | undefined;
    try {
      existing = toBaseline(await readJsonFile(baselineFile), baselineFile);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (existing) {
      regressions = compareToBaseline({ summary, results: outcome.results }, existing, {
        costTolerancePct,
        latencyTolerancePct,
      });
      baselineNote = `compared against the baseline created ${existing.createdAt}`;
    } else {
      baselineNote = `no baseline at ${baselineFile} (pass --update-baseline to create one)`;
    }
  }

  const reportInput: ReportInput = {
    summary,
    results: outcome.results,
    budgetViolations,
    regressions,
    model,
    mode,
    replayed: outcome.replayed,
    called: outcome.called,
    ...(baselineNote !== undefined ? { baselineNote } : {}),
  };

  console.log(formatText(reportInput));

  const report = stringFlag(flags, 'report');
  if (report) {
    await writeFile(resolve(process.cwd(), report), formatMarkdown(reportInput), 'utf8');
    console.log(`report written to ${report}`);
  }

  const jsonFile = stringFlag(flags, 'json');
  if (jsonFile) {
    const payload = {
      summary,
      budgetViolations,
      regressions,
      results: outcome.results.map((result) => ({
        id: result.id,
        passed: result.passed,
        error: result.error,
        checks: result.checks,
        latencyMs: result.latencyMs,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costUsd: result.costUsd,
      })),
    };
    await writeFile(resolve(process.cwd(), jsonFile), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  }

  return summary.failed > 0 || budgetViolations.length > 0 || regressions.length > 0 ? 1 : 0;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(`promptcheck: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  });
