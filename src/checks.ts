import type { Check, CheckOutcome } from './types.js';

type JsonParseResult = { ok: true; value: unknown } | { ok: false; error: string };

function truncate(text: string, max = 80): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > max ? `${single.slice(0, max - 3)}...` : single;
}

function parseJsonOutput(output: string): JsonParseResult {
  const candidates: string[] = [output.trim()];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(output);
  if (fenced && fenced[1]) candidates.push(fenced[1].trim());
  const first = output.indexOf('{');
  const last = output.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(output.slice(first, last + 1));

  let lastError = 'output is not valid JSON';
  for (const candidate of candidates) {
    if (candidate === '') continue;
    try {
      return { ok: true, value: JSON.parse(candidate) as unknown };
    } catch (error) {
      lastError = `output is not valid JSON (${error instanceof Error ? error.message : String(error)})`;
    }
  }
  return { ok: false, error: lastError };
}

export function evaluateCheck(check: Check, output: string): CheckOutcome {
  switch (check.type) {
    case 'contains': {
      if (check.value === undefined) {
        return { type: check.type, passed: false, message: 'contains needs a value' };
      }
      const value = String(check.value);
      const passed = output.includes(value);
      return {
        type: check.type,
        passed,
        message: passed ? `output contains "${truncate(value)}"` : `output does not contain "${truncate(value)}"`,
      };
    }
    case 'not_contains': {
      if (check.value === undefined) {
        return { type: check.type, passed: false, message: 'not_contains needs a value' };
      }
      const value = String(check.value);
      const passed = !output.includes(value);
      return {
        type: check.type,
        passed,
        message: passed ? `output does not contain "${truncate(value)}"` : `output unexpectedly contains "${truncate(value)}"`,
      };
    }
    case 'equals': {
      if (check.value === undefined) {
        return { type: check.type, passed: false, message: 'equals needs a value' };
      }
      const expected = String(check.value);
      const passed = output.trim() === expected.trim();
      return {
        type: check.type,
        passed,
        message: passed
          ? 'output matches the expected string'
          : `expected "${truncate(expected)}" but got "${truncate(output)}"`,
      };
    }
    case 'regex': {
      const pattern = check.pattern ?? String(check.value ?? '');
      try {
        const passed = new RegExp(pattern).test(output);
        return {
          type: check.type,
          passed,
          message: passed ? `output matches /${pattern}/` : `output does not match /${pattern}/`,
        };
      } catch (error) {
        return {
          type: check.type,
          passed: false,
          message: `invalid regex /${pattern}/: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    }
    case 'not_regex': {
      const pattern = check.pattern ?? String(check.value ?? '');
      try {
        const passed = !new RegExp(pattern).test(output);
        return {
          type: check.type,
          passed,
          message: passed ? `output does not match /${pattern}/` : `output unexpectedly matches /${pattern}/`,
        };
      } catch (error) {
        return {
          type: check.type,
          passed: false,
          message: `invalid regex /${pattern}/: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    }
    case 'json_valid': {
      const parsed = parseJsonOutput(output);
      return {
        type: check.type,
        passed: parsed.ok,
        message: parsed.ok ? 'output is valid JSON' : parsed.error,
      };
    }
    case 'json_fields': {
      const required = check.required ?? [];
      if (required.length === 0) {
        return { type: check.type, passed: false, message: 'json_fields needs at least one required field' };
      }
      const parsed = parseJsonOutput(output);
      if (!parsed.ok) return { type: check.type, passed: false, message: parsed.error };
      if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
        return { type: check.type, passed: false, message: 'JSON output is not an object' };
      }
      const record = parsed.value as Record<string, unknown>;
      const missing = required.filter((field) => !Object.prototype.hasOwnProperty.call(record, field));
      return {
        type: check.type,
        passed: missing.length === 0,
        message:
          missing.length === 0
            ? `JSON has required fields: ${required.join(', ')}`
            : `JSON is missing fields: ${missing.join(', ')}`,
      };
    }
    case 'max_length': {
      const limit = Number(check.value ?? 0);
      if (!Number.isFinite(limit) || limit < 0) {
        return { type: check.type, passed: false, message: 'max_length needs a non-negative number value' };
      }
      const length = [...output].length;
      return {
        type: check.type,
        passed: length <= limit,
        message: length <= limit ? `length ${length} is within ${limit}` : `length ${length} exceeds ${limit}`,
      };
    }
    case 'min_length': {
      const limit = Number(check.value ?? 0);
      if (!Number.isFinite(limit) || limit < 0) {
        return { type: check.type, passed: false, message: 'min_length needs a non-negative number value' };
      }
      const length = [...output].length;
      return {
        type: check.type,
        passed: length >= limit,
        message: length >= limit ? `length ${length} meets ${limit}` : `length ${length} is below ${limit}`,
      };
    }
    default:
      return { type: String(check.type), passed: false, message: 'unknown check type' };
  }
}

/** Evaluate every check in order, returning one outcome per check. */
export function evaluateChecks(checks: Check[], output: string): CheckOutcome[] {
  return checks.map((check) => evaluateCheck(check, output));
}
