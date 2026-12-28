import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { CompletionResult } from './provider.js';

export interface CassetteEntry {
  id: string;
  model: string;
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface Cassette {
  version: 1;
  entries: Record<string, CassetteEntry>;
}

export function cassetteKey(id: string, model: string, system: string, input: string): string {
  const hash = createHash('sha256').update(JSON.stringify([model, system, input])).digest('hex').slice(0, 16);
  return `${id}:${hash}`;
}

export function emptyCassette(): Cassette {
  return { version: 1, entries: {} };
}

export function lookupCassette(cassette: Cassette, key: string): CassetteEntry | undefined {
  return cassette.entries[key];
}

export function storeCompletion(
  cassette: Cassette,
  key: string,
  id: string,
  model: string,
  completion: CompletionResult,
): void {
  cassette.entries[key] = {
    id,
    model,
    text: completion.text,
    inputTokens: completion.inputTokens,
    outputTokens: completion.outputTokens,
    latencyMs: completion.latencyMs,
  };
}

/** Load a cassette file, returning undefined when the file does not exist yet. */
export async function loadCassette(file: string): Promise<Cassette | undefined> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Cannot parse cassette ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof parsed !== 'object' || parsed === null) throw new Error(`Cassette ${file} must be a JSON object`);
  const record = parsed as { version?: unknown; entries?: unknown };
  if (record.version !== 1) throw new Error(`Cassette ${file} must have "version": 1`);
  if (typeof record.entries !== 'object' || record.entries === null || Array.isArray(record.entries)) {
    throw new Error(`Cassette ${file} must have an "entries" object`);
  }
  return parsed as Cassette;
}

export async function saveCassette(file: string, cassette: Cassette): Promise<void> {
  await writeFile(file, `${JSON.stringify(cassette, null, 2)}\n`, 'utf8');
}
