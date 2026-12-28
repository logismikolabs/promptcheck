# Contributing to promptcheck

Thank you for your interest in contributing to `promptcheck`!

## Development Setup

1. Ensure Node.js `>= 20.0.0` is installed.
2. Run:

```bash
npm install
npm run typecheck
npm run typecheck:tests
npm run build
npm test
```

## Adding a Feature or Fix

- **Checks:** implement deterministic checks in `src/checks.ts` and document them in the README checks table and in `docs/index.html`; new check types also need validation in `src/cases.ts`.
- **Providers and cassettes:** the OpenAI-compatible provider lives in `src/provider.ts`; cassette keys and file format live in `src/cassette.ts` (changing key inputs invalidates recorded entries).
- **Budgets and baselines:** cost, latency, and token maths live in `src/budget.ts`; baseline comparisons live in `src/compare.ts`.
- **Docs site:** update `docs/index.html` when flags or checks change; keep version strings and install commands in sync with `package.json` and the published npm release.
- **Style:** never use em dashes (`U+2014`) in prose, comments, or documentation. Always run `npm run typecheck`, `npm run build`, and `npm test` before opening a PR.
