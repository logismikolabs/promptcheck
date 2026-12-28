import type { Check, CheckType, EvalCase } from './types.js';

const KNOWN_CHECKS = new Set<string>([
  'contains',
  'not_contains',
  'equals',
  'regex',
  'json_valid',
  'json_fields',
  'max_length',
  'min_length',
]);

function validateCheck(entry: unknown, where: string): Check {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new Error(`${where}: check must be an object`);
  }
  const record = entry as Record<string, unknown>;
  const type = record.type;
  if (typeof type !== 'string' || !KNOWN_CHECKS.has(type)) {
    throw new Error(`${where}: unknown check type "${String(type)}"`);
  }
  const check: Check = { type: type as CheckType };
  if (typeof record.value === 'string' || typeof record.value === 'number') check.value = record.value;
  if (typeof record.pattern === 'string') check.pattern = record.pattern;
  if (Array.isArray(record.required)) {
    check.required = record.required.filter((item): item is string => typeof item === 'string');
  }
  return check;
}

/** Parse a JSONL case file: one JSON object per line, blank lines ignored. */
export function parseCasesJsonl(text: string, source = 'cases'): EvalCase[] {
  const cases: EvalCase[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '') return;
    const where = `${source}:${index + 1}`;

    let doc: unknown;
    try {
      doc = JSON.parse(trimmed) as unknown;
    } catch (error) {
      throw new Error(`${where}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
    }
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) {
      throw new Error(`${where}: case must be a JSON object`);
    }
    const record = doc as Record<string, unknown>;
    const id = record.id;
    const input = record.input;
    if (typeof id !== 'string' || id.trim() === '') {
      throw new Error(`${where}: "id" must be a non-empty string`);
    }
    if (seen.has(id)) throw new Error(`${where}: duplicate id "${id}"`);
    if (typeof input !== 'string') throw new Error(`${where}: "input" must be a string`);

    const evalCase: EvalCase = { id, input };
    if (typeof record.system === 'string') evalCase.system = record.system;
    if (typeof record.maxTokens === 'number') evalCase.maxTokens = record.maxTokens;
    if (Array.isArray(record.tags)) {
      evalCase.tags = record.tags.filter((tag): tag is string => typeof tag === 'string');
    }
    if (record.checks !== undefined) {
      if (!Array.isArray(record.checks)) throw new Error(`${where}: "checks" must be an array`);
      evalCase.checks = record.checks.map((entry, checkIndex) =>
        validateCheck(entry, `${where} check ${checkIndex + 1}`),
      );
    }

    seen.add(id);
    cases.push(evalCase);
  });

  if (cases.length === 0) throw new Error(`${source}: no cases found`);
  return cases;
}
