import type { Check, CheckType, EvalCase } from './types.js';

const KNOWN_CHECKS = new Set<string>([
  'contains',
  'not_contains',
  'equals',
  'regex',
  'not_regex',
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
  const value = record.value;
  if (value !== undefined) {
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new Error(`${where}: "value" must be a string or number`);
    }
    check.value = value;
  }
  if (typeof record.pattern === 'string') check.pattern = record.pattern;

  switch (type) {
    case 'contains':
    case 'not_contains':
    case 'equals':
      if (value === undefined) throw new Error(`${where}: ${type} needs a "value"`);
      break;
    case 'regex':
    case 'not_regex': {
      const pattern = check.pattern ?? (typeof value === 'string' ? value : '');
      if (pattern === '') throw new Error(`${where}: ${type} needs a non-empty "pattern"`);
      try {
        new RegExp(pattern);
      } catch (error) {
        throw new Error(`${where}: invalid regex "${pattern}" (${error instanceof Error ? error.message : String(error)})`);
      }
      check.pattern = pattern;
      break;
    }
    case 'json_fields': {
      if (!Array.isArray(record.required)) {
        throw new Error(`${where}: json_fields needs a "required" array of field names`);
      }
      const required = record.required.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
      if (required.length === 0 || required.length !== record.required.length) {
        throw new Error(`${where}: json_fields "required" must be a non-empty array of strings`);
      }
      check.required = required;
      break;
    }
    case 'max_length':
    case 'min_length': {
      const numeric =
        typeof value === 'number'
          ? value
          : typeof value === 'string' && value.trim() !== ''
            ? Number(value)
            : Number.NaN;
      if (!Number.isFinite(numeric) || numeric < 0) {
        throw new Error(`${where}: ${type} needs a non-negative number "value"`);
      }
      check.value = numeric;
      break;
    }
    default:
      break;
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
