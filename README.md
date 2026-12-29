<p align="center">
  <img src="./assets/social-preview.svg" alt="promptcheck by Logismiko Labs: regression tests and budgets for LLM features" width="100%" />
</p>

# promptcheck

> Regression tests and cost/latency budgets for LLM features: JSONL eval cases, deterministic checks, record/replay cassettes, baseline diffs, and CI-friendly reports.

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white" alt="TypeScript 7.0" />
  <img src="https://img.shields.io/badge/Dependencies-0-0D9488" alt="Zero dependencies" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A520-339933?logo=node.js&logoColor=white" alt="Node.js >= 20" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-0D9488" alt="License: MIT" /></a>
  <a href="https://github.com/logismikolabs"><img src="https://img.shields.io/badge/by-Logismiko_Labs-0B1220?logo=github&logoColor=2DD4BF" alt="by Logismiko Labs" /></a>
  <a href="https://github.com/logismikolabs/promptcheck/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/logismikolabs/promptcheck/ci.yml?branch=main" alt="CI" /></a>
  <a href="https://www.npmjs.com/package/@logismikolabs/promptcheck"><img src="https://img.shields.io/npm/v/@logismikolabs/promptcheck?label=npm" alt="npm version" /></a>
  <a href="https://github.com/logismikolabs/promptcheck/releases"><img src="https://img.shields.io/github/v/release/logismikolabs/promptcheck" alt="Latest release" /></a>
</p>

<p align="center">
  <a href="https://logismikolabs.github.io/promptcheck/"><img src="https://img.shields.io/badge/Documentation-334155?style=for-the-badge" alt="Documentation" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Quick_Start-0F766E?style=for-the-badge" alt="Quick Start" /></a>
  <a href="#checks-reference"><img src="https://img.shields.io/badge/Checks-334155?style=for-the-badge" alt="Checks" /></a>
  <a href="#library"><img src="https://img.shields.io/badge/Library-334155?style=for-the-badge" alt="Library" /></a>
</p>

`promptcheck` is a zero-dependency TypeScript CLI and library for testing LLM-powered features the way you test everything else. Write eval cases as JSONL, attach deterministic checks, run them against any OpenAI-compatible `/chat/completions` endpoint, record the outputs into a cassette so CI can replay them with no API key, and fail the build when a case regresses, a budget is exceeded, or cost and latency drift past tolerance.

## What it does

- **Deterministic checks**: `contains`, `not_contains`, `equals`, `regex`, `not_regex`, `json_valid`, `json_fields`, `max_length`, `min_length`. JSON checks accept plain output, fenced ```` ```json ```` blocks, and the first `{...}` object in the text. Case files are validated when parsed: a check with a missing value, an empty or invalid regex, a non-numeric length limit, or no required fields fails with the line number instead of passing silently.
- **Budgets**: `maxCostUsd`, `maxTotalTokens`, `maxP95LatencyMs`, and `maxFailedCases`, evaluated from real token usage and measured latency.
- **Record and replay**: `--mode record` calls the provider and writes a cassette keyed by case id, model, system prompt, and input; `--mode replay` needs no API key and produces reproducible token, cost, and latency numbers for CI.
- **Baseline regressions**: `--update-baseline` stores per-case pass state and run metrics; later runs fail when a passing case starts failing, or when total cost or p95 latency grows beyond tolerance (defaults: 10% cost, 15% latency).
- **Reports**: a terminal summary, a Markdown report for CI artefacts, and JSON results.

## Installation

Install from npm:

```bash
npm install -D @logismikolabs/promptcheck
```

Or run it without installing it first:

```bash
npx @logismikolabs/promptcheck --help
```

Or run directly from source:

```bash
git clone https://github.com/logismikolabs/promptcheck.git
cd promptcheck
npm install
npm run build
node dist/cli.js --help
```

The package publishes a `promptcheck` bin when installed. Node.js 20+ provides `fetch`; there are no runtime dependencies.

## GitHub Actions

```yaml
- uses: logismikolabs/promptcheck@v0.1.0
  with:
    args: run --cases cases.jsonl --mode replay --report report.md
```

`args` is passed straight to the `promptcheck` CLI, and `version` selects the npm release to run (default `latest`).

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
| `not_regex` | `pattern` | Output does not match the regular expression |
| `json_valid` | none | Output parses as JSON |
| `json_fields` | `required` | Parsed JSON object has every listed top-level field |
| `max_length` | `value` | Unicode code-point length is at most the value |
| `min_length` | `value` | Unicode code-point length is at least the value |

## Library

```ts
import { parseCasesJsonl, createOpenAiCompatibleProvider, runCases, summarize, checkBudgets } from '@logismikolabs/promptcheck';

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

## Ecosystem

- [Documentation site](https://logismikolabs.github.io/promptcheck/): features, workflow, and quick start.
- Writing: [Evaluating AI features](https://logismikolabs.com/writing/evaluating-ai-features.html), [Guarding LLM cost](https://logismikolabs.com/writing/guarding-llm-cost.html), and [Prompt pipelines](https://logismikolabs.com/writing/prompt-pipeline.html).
- [Logismiko Labs](https://github.com/logismikolabs): the other open-source tools and standards from this studio.
- Need help fixing what these checks find? See [Logismiko Labs services](https://logismikolabs.com/#services).

## Development

```bash
npm run typecheck
npm run typecheck:tests
npm run build
npm test
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for release history.

## License

MIT © [logismikolabs](https://github.com/logismikolabs)

---

<p align="center">
  <a href="https://github.com/logismikolabs">
    <img src="./assets/logismikolabs.jpg" alt="Logismiko Labs: Measured tools for shipping software." width="560" />
  </a>
</p>
<p align="center">
  Built and maintained by <a href="https://github.com/logismikolabs"><strong>Logismiko Labs</strong></a> · <a href="mailto:logismikolabs@gmail.com">logismikolabs@gmail.com</a>
</p>
