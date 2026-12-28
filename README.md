# promptcheck

> Regression tests and cost/latency budgets for LLM features: JSONL eval cases, deterministic checks, record/replay cassettes, baseline diffs, and CI-friendly reports.

`promptcheck` is a zero-dependency TypeScript CLI and library for testing LLM-powered features the way you test everything else. Write eval cases as JSONL, attach deterministic checks, run them against any OpenAI-compatible `/chat/completions` endpoint, record the outputs into a cassette so CI can replay them with no API key, and fail the build when a case regresses, a budget is exceeded, or cost and latency drift past tolerance.

## What it does

- **Deterministic checks**: `contains`, `not_contains`, `equals`, `regex`, `json_valid`, `json_fields`, `max_length`, `min_length`. JSON checks accept plain output, fenced ```` ```json ```` blocks, and the first `{...}` object in the text.
- **Budgets**: `maxCostUsd`, `maxTotalTokens`, `maxP95LatencyMs`, and `maxFailedCases`, evaluated from real token usage and measured latency.
- **Record and replay**: `--mode record` calls the provider and writes a cassette keyed by case id, model, system prompt, and input; `--mode replay` needs no API key and produces reproducible token, cost, and latency numbers for CI.
- **Baseline regressions**: `--update-baseline` stores per-case pass state and run metrics; later runs fail when a passing case starts failing, or when total cost or p95 latency grows beyond tolerance (defaults: 10% cost, 15% latency).
- **Reports**: a terminal summary, a Markdown report for CI artefacts, and JSON results.

## Install and run from source

```bash
git clone https://github.com/logismikolabs/promptcheck.git
cd promptcheck
npm install
npm run build
node dist/cli.js --help
```

The package publishes a `promptcheck` bin when installed. Node.js 20+ provides `fetch`; there are no runtime dependencies.

## Quick start

`cases.jsonl`, one case per line:

```jsonl
{"id":"refund-window","input":"How long do refunds take?","checks":[{"type":"contains","value":"30 days"}],"tags":["support"]}
{"id":"ticket-json","input":"Return a JSON object with answer and confidence.","checks":[{"type":"json_valid"},{"type":"json_fields","required":["answer","confidence"]}]}
```

`promptcheck.json` (optional; every value has a CLI flag equivalent):

```json
{
  "model": "gpt-4o-mini",
  "baseUrl": "https://api.openai.com/v1",
  "apiKeyEnv": "OPENAI_API_KEY",
  "pricing": { "inputPer1M": 0.15, "outputPer1M": 0.6 },
  "budgets": { "maxCostUsd": 0.05, "maxP95LatencyMs": 4000, "maxTotalTokens": 12000 },
  "costTolerancePct": 10,
  "latencyTolerancePct": 15
}
```

Prices in that example are placeholders: use your provider's current published rates.

Record outputs once, then replay them in CI with no key:

```bash
export OPENAI_API_KEY=...
promptcheck run --cases cases.jsonl --mode record --update-baseline --report report.md

# later, in CI (replay mode needs no API key)
promptcheck run --cases cases.jsonl --mode replay --report report.md
```

Modes:

| Mode | Behaviour |
| --- | --- |
| `auto` (default) | Replay a case when the cassette has an entry, otherwise call the provider |
| `replay` | Only use the cassette; a missing entry fails the case |
| `record` | Always call the provider and write the cassette to `--cassette` |
| `live` | Always call the provider and ignore the cassette |

The command exits `0` when every case passes and budgets and regressions are clean, `1` when any check fails or a budget or baseline regression trips, and `2` on usage or configuration errors.

## Checks reference

| Check | Argument | Passes when |
| --- | --- | --- |
| `contains` | `value` | Output contains the substring |
| `not_contains` | `value` | Output does not contain the substring |
| `equals` | `value` | Trimmed output equals the trimmed value |
| `regex` | `pattern` | Output matches the regular expression |
| `json_valid` | none | Output parses as JSON |
| `json_fields` | `required` | Parsed JSON object has every listed top-level field |
| `max_length` | `value` | Unicode code-point length is at most the value |
| `min_length` | `value` | Unicode code-point length is at least the value |

## Library

```ts
import { parseCasesJsonl, createOpenAiCompatibleProvider, runCases, summarize, checkBudgets } from 'promptcheck';

const cases = parseCasesJsonl(jsonlText, 'cases.jsonl');
const provider = createOpenAiCompatibleProvider({ baseUrl: 'https://api.openai.com/v1', apiKey: process.env.OPENAI_API_KEY! });
const outcome = await runCases({
  cases,
  model: 'gpt-4o-mini',
  mode: 'auto',
  provider,
  pricing: { inputPer1M: 0.15, outputPer1M: 0.6 },
});
const summary = summarize(outcome.results);
const violations = checkBudgets(summary, { maxCostUsd: 0.05 });
```

Exports include every function used by the CLI plus the `EvalCase`, `Check`, `CaseResult`, `RunSummary`, `Baseline`, `Cassette`, and `ChatProvider` types.

## Limits, stated plainly

- **No model-judged scoring in v0.1.** Every check is deterministic. A semantic or LLM-judge scorer can be layered on top using the exported `CaseResult` outputs.
- **OpenAI-compatible chat only.** The provider posts to `${baseUrl}/chat/completions` and expects `choices[0].message.content` plus `usage.prompt_tokens` / `usage.completion_tokens`. Gateways that implement that shape work; provider-specific APIs do not.
- **Cost is computed from a pricing table you supply.** If a provider omits usage, token counts are 0 and cost budgets see 0. Set the prices in config or with `--pricing`.
- **Replay latency is recorded latency.** Timings from a cassette are the ones measured when recording, which makes budget checks reproducible but not a live performance measurement.
- **Cassette keys ignore temperature and max tokens.** Changing those does not invalidate existing entries; changing model, system prompt, or input does.
- **`auto` mode does not modify the cassette file.** Only `--mode record` writes it.

## Development

```bash
npm run typecheck
npm run typecheck:tests
npm run build
npm test
```

## License

[MIT](./LICENSE) Copyright (c) 2026 [logismikolabs](https://github.com/logismikolabs)
