// Mobile step tracker — mirrors src/tests/helpers/components.mjs but operates
// on a WDIO driver instead of a Playwright page. Same SSE log format so the
// Dashboard frontend renders mobile results identically.

import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

// Keep progress scoped to one case even when multiple devices run in parallel.
const stepListener = new AsyncLocalStorage();
export function withStepListener(listener, fn, signal) {
  return stepListener.run({ listener, signal }, fn);
}

// A cooperative stop blocks new actions, not rollback of this case's changes.
export function restoreStep(driver, t, name, fn) {
  return withStepListener(stepListener.getStore()?.listener, () => safeStep(driver, t, name, fn));
}

export function createStepTracker(testId) {
  const steps = [];
  const errors = [];
  return {
    testId, steps, errors,
    add(name, status, detail = '') {
      const step = { name, status, detail, time: new Date().toISOString() };
      steps.push(step);
      stepListener.getStore()?.listener?.(step);
      const icon = status === 'passed' ? 'OK' : status === 'skipped' ? 'SKIP' : 'FAIL';
      console.log(`  [${icon}] ${name}${detail ? ` — ${detail}` : ''}`);
      if (status === 'failed') errors.push(`${name}: ${detail}`);
    },
    skip(name, reason) {
      this.add(name, 'skipped', reason);
    },
    result() {
      const passed = steps.filter(s => s.status === 'passed').length;
      const failed = steps.filter(s => s.status === 'failed').length;
      const skipped = steps.filter(s => s.status === 'skipped').length;
      return {
        status: failed ? 'failed' : skipped || !passed ? 'skipped' : 'passed',
        ...(skipped || !steps.length ? {
          reason: steps.find(s => s.status === 'skipped')?.detail || '没有执行任何步骤',
        } : {}),
        steps, errors,
        summary: { passed, failed, skipped, total: steps.length },
      };
    },
  };
}

/**
 * Stop the current flow at the first failure. The runner catches per-case;
 * finally blocks can still restore navigation. Omit screenshots on sensitive UI.
 */
export async function safeStep(driver, t, name, fn, screenshotDir) {
  stepListener.getStore()?.signal?.throwIfAborted();
  try {
    const detail = await fn();
    t.add(name, 'passed', detail || '');
    return true;
  } catch (e) {
    t.add(name, 'failed', e.message || String(e));
    const failName = `${t.testId || 'unknown'}-${name.replace(/[\s/\\:]+/g, '-').slice(0, 40)}-fail`;
    if (screenshotDir && driver.saveScreenshot) {
      try {
        mkdirSync(screenshotDir, { recursive: true });
        await driver.saveScreenshot(resolve(screenshotDir, `${failName}.png`));
      } catch {}
    }
    throw e;
  }
}
