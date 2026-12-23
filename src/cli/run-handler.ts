// src/cli/run-handler.ts
// CLI wrapper around test-executor + test-registry.
// Provides synchronous "run → wait → JSON output" for orchestration.

import { resolve } from 'node:path';
import { getTestRegistry, type TestGroup } from '../dashboard/test-registry.js';
import { startRun, onEvent, getState, validateCaseIds, selectsCosmosPreview, type RunEvent } from '../dashboard/test-executor.js';

interface CaseResult {
  id: string;
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs?: number;
  error?: string | null;
  partial?: boolean;
  context?: RunEvent['context'];
  steps?: RunEvent['steps'];
  rowResults?: RunEvent['rowResults'];
  blocked?: boolean;
}

interface RunOutput {
  ok: boolean;
  exitCode: number;
  summary: {
    passed: number;
    failed: number;
    skipped: number;
    total: number;
    durationMs: number;
  };
  cases: CaseResult[];
  timestamp: string;
}

function matches(group: TestGroup, input: string) {
  const key = input.toLowerCase();
  return group.platform === key || group.category.toLowerCase() === key ||
    group.file.toLowerCase().startsWith(key) || group.group.toLowerCase() === key;
}

// API IDs include lowercase channel keys. Resolve names from the actual API
// registry before importing any UI modules, some of which run on import.
async function registryFor(inputs: string[]) {
  if (selectsCosmosPreview(inputs)) {
    const { config } = await import('dotenv');
    config({ path: resolve(import.meta.dirname, '../../.env'), quiet: true });
    return getTestRegistry('cosmos-preview');
  }
  if (inputs.some(v => /^(desktop|web|extension|mobile)(\/|$)/i.test(v))) return getTestRegistry();
  const api = await getTestRegistry('api');
  const ids = new Set(api.flatMap(g => g.cases.map(c => c.id)));
  return inputs.every(v => /^(?:api[/-]|borrow-)/i.test(v) || ids.has(v) || api.some(g => matches(g, v)))
    ? api : getTestRegistry();
}

/**
 * Resolve case IDs from a filter string.
 * Filters: platform (e.g. "desktop"), category (e.g. "perps"),
 * file glob (e.g. "desktop/perps/*"), or comma-separated IDs.
 */
export async function resolveIds(filter: string, registry?: TestGroup[]): Promise<string[]> {
  filter = filter.trim();
  if (!filter) throw new Error('A test suite filter is required');
  const ids = filter.split(',').map(s => s.trim());
  registry ??= await registryFor(ids);

  // A single API case may use a lowercase channel key.
  if (filter.includes(',') || /^[A-Z].*-/.test(filter) || registry.some(g => g.cases.some(c => c.id === filter))) {
    validateCaseIds(ids, registry);
    return ids;
  }

  // Filter by platform, category, or file path prefix
  const matched = registry.filter(g => matches(g, filter));

  if (matched.length === 0) {
    throw new Error(`No test groups matching filter: "${filter}". Available: ${registry.map(g => g.file).join(', ')}`);
  }

  return matched.flatMap(g => g.cases.map(c => c.id));
}

/**
 * Run specific case IDs and return structured JSON output.
 */
export async function runCases(selection: string[] | string, json: boolean): Promise<RunOutput> {
  const state = getState();
  if (state.running) {
    throw new Error('A test run is already in progress. Use "status --json" to check.');
  }

  // Registry imports (including dotenv) can print before dispatch.
  const { log, error } = console;
  if (json) console.log = console.error = () => {};
  try {
    const registry = await registryFor(typeof selection === 'string' ? selection.split(',').map(s => s.trim()) : selection);
    const ids = typeof selection === 'string' ? await resolveIds(selection, registry) : selection;
    return await execute(ids, registry);
  } finally {
    if (json) {
      console.log = log;
      console.error = error;
    }
  }
}

function execute(caseIds: string[], registry: TestGroup[]): Promise<RunOutput> {
  const startTime = Date.now();

  // Collect events
  const caseResults = new Map<string, CaseResult>();
  const caseNames = new Map<string, string>();

  // Pre-populate names from registry
  for (const group of registry) {
    for (const c of group.cases) {
      caseNames.set(c.id, c.name);
    }
  }

  for (const id of caseIds) {
    caseResults.set(id, {
      id,
      name: caseNames.get(id) ?? id,
      status: 'skipped',
      error: null,
    });
  }

  return new Promise<RunOutput>((resolve) => {
    const unsubscribe = onEvent((event: RunEvent) => {
      if (event.id && caseResults.has(event.id)) {
        const entry = caseResults.get(event.id)!;
        if (event.event === 'start') {
          entry.status = 'skipped'; // will be overwritten
        } else if (event.event === 'pass') {
          entry.status = 'passed';
          entry.durationMs = event.duration;
        } else if (event.event === 'fail') {
          entry.status = 'failed';
          entry.durationMs = event.duration;
          entry.error = event.error ?? null;
        } else if (event.event === 'skip') {
          entry.status = 'skipped';
          entry.durationMs = event.duration;
          entry.error = event.error ?? null;
        }
        if (event.partial) entry.partial = true;
        if (selectsCosmosPreview([event.id]) && ['pass', 'fail', 'skip'].includes(event.event)) {
          entry.context = event.context;
          entry.steps = event.steps;
          entry.rowResults = event.rowResults;
          entry.blocked = event.blocked;
        }
      }

      if (event.event === 'done' || event.event === 'stopped') {
        unsubscribe();
        const cases = caseIds.map(id => caseResults.get(id)!);
        const passed = cases.filter(c => c.status === 'passed').length;
        const failed = cases.filter(c => c.status === 'failed').length;
        const skipped = cases.filter(c => c.status === 'skipped').length;
        const totalDuration = Date.now() - startTime;

        const output: RunOutput = {
          // A skip isn't a process failure, but it cannot count as a full pass.
          ok: cases.length > 0 && passed === cases.length,
          exitCode: failed > 0 ? 1 : 0,
          summary: { passed, failed, skipped, total: cases.length, durationMs: totalDuration },
          cases,
          timestamp: new Date().toISOString(),
        };

        resolve(output);
      }
    });

    startRun(caseIds, registry).catch((err) => {
      unsubscribe();
      resolve({
        ok: false,
        exitCode: 1,
        summary: { passed: 0, failed: caseIds.length, skipped: 0, total: caseIds.length, durationMs: Date.now() - startTime },
        cases: caseIds.map(id => ({
          id,
          name: caseNames.get(id) ?? id,
          status: 'failed' as const,
          error: err.message,
        })),
        timestamp: new Date().toISOString(),
      });
    });
  });
}
