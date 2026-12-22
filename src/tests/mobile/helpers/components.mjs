// Mobile step tracker — mirrors src/tests/helpers/components.mjs but operates
// on a WDIO driver instead of a Playwright page. Same SSE log format so the
// Dashboard frontend renders mobile results identically.

import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

// Keep progress scoped to one case even when multiple devices run in parallel.
const stepListener = new AsyncLocalStorage();
export function withStepListener(listener, fn, signal, state = {}) {
  return stepListener.run({ listener, signal, state }, fn);
}

// A cooperative stop blocks new actions, not rollback of this case's changes.
// A failed rollback invalidates the device baseline for every later case.
export async function restoreStep(driver, t, name, fn) {
  const store = stepListener.getStore();
  try {
    return await withStepListener(store?.listener, () => strictStep(driver, t, name, fn), undefined, store?.state);
  } catch (e) {
    t.restoreFailed = true;
    if (store?.state) store.state.restoreFailed = true;
    if (e && typeof e === 'object') e.fatalRestore = true;
    throw e;
  }
}

export function createStepTracker(testId) {
  const steps = [];
  const errors = [];
  return {
    testId, steps, errors, restoreFailed: false,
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
        ...(this.restoreFailed ? { fatalRestore: true } : {}),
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
export async function strictStep(driver, t, name, fn, screenshotDir) {
  stepListener.getStore()?.signal?.throwIfAborted();
  try {
    const detail = await fn();
    t.add(name, 'passed', detail || '');
    return true;
  } catch (e) {
    t.add(name, 'failed', e?.message || String(e));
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

/**
 * Same contract as desktop's safeStep: a failed step is recorded and returns
 * false so the caller decides which dependent steps and restores still run.
 * A stop request is not a step failure and still propagates.
 */
export async function safeStep(driver, t, name, fn, screenshotDir) {
  stepListener.getStore()?.signal?.throwIfAborted();
  try {
    return await strictStep(driver, t, name, fn, screenshotDir);
  } catch {
    return false;
  }
}
