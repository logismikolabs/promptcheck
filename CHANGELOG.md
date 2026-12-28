# Changelog

All notable changes to this project will be documented in this file.

## 0.1.0 - 2026-12-28

- Initial release of `promptcheck`: JSONL eval cases with deterministic checks (`contains`, `not_contains`, `equals`, `regex`, `json_valid`, `json_fields`, `max_length`, `min_length`).
- OpenAI-compatible chat completions provider, record and replay cassettes keyed by case id, model, system prompt, and input, and `auto`, `replay`, `record`, and `live` modes.
- Budgets for total cost, total tokens, p95 latency, and failed cases, baseline regression diffs with cost and latency tolerances, and Markdown and JSON reports.
