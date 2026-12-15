/** Minimal step tracker for API cases — avoids desktop ui-registry. */
export function createStepTracker(testId) {
  const steps = [];
  const errors = [];
  return {
    testId,
    steps,
    errors,
    add(name, status, detail = '') {
      if (status === 'passed' && /^SKIP:/.test(detail)) status = 'skipped';
      steps.push({ name, status, detail, time: new Date().toISOString() });
      const icon = status === 'passed' ? 'OK' : status === 'skipped' ? 'SKIP' : 'FAIL';
      console.log(`  [${icon}] ${name}${detail ? ` — ${detail}` : ''}`);
      if (status === 'failed') errors.push(`${name}: ${detail}`);
    },
    result() {
      const passed = steps.filter((s) => s.status === 'passed').length;
      const failed = steps.filter((s) => s.status === 'failed').length;
      const skipped = steps.filter((s) => s.status === 'skipped').length;
      return {
        status: failed ? 'failed' : passed ? 'passed' : 'skipped',
        partial: passed > 0 && skipped > 0,
        steps,
        errors,
        summary: { passed, failed, skipped, total: steps.length },
      };
    },
  };
}
