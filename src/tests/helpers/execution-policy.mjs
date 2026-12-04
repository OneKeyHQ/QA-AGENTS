const sensitiveAssignment = /(\b["']?(?:password|walletPassword|mnemonic|seed|privateKey|authorization|accessToken|refreshToken|apiKey)["']?\s*[=:]\s*)(?:Bearer\s+[^\s,;]+|"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/giu;

export function redactExecutionText(text) {
  return typeof text === 'string' ? text.replace(sensitiveAssignment, '$1[REDACTED]') : text;
}

// Failure evidence may contain nested transport metadata as well as text.
export function redactExecutionValue(value, seen = new WeakSet()) {
  if (typeof value === 'string') return redactExecutionText(value);
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  const result = Array.isArray(value) ? value.map(item => redactExecutionValue(item, seen))
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
      /^(?:password|walletPassword|mnemonic|seed|privateKey|authorization|accessToken|refreshToken|apiKey)$/iu.test(key)
        ? '[REDACTED]' : redactExecutionValue(item, seen)]));
  seen.delete(value);
  return result;
}

// A failed cleanup invalidates the baseline for every later case in this queue.
export function mustStopAfterResult(result) {
  return Boolean(result?.fatalRestore || result?.steps?.some(step =>
    step.status === 'failed' && /^恢复/.test(step.name)));
}
export function markRestoreFailure(result, error, name = '恢复用户状态') {
  const message = error?.message ?? String(error);
  if (!result) {
    const failure = new Error(`${name}: ${message}`, { cause: error });
    failure.fatalRestore = true;
    return failure;
  }
  result.status = 'failed';
  result.fatalRestore = true;
  result.steps ??= [];
  result.errors ??= [];
  result.steps.push({ name, status: 'failed', detail: message });
  result.errors.push(`${name}: ${message}`);
  result.summary = {
    passed: result.steps.filter(s => s.status === 'passed').length,
    failed: result.steps.filter(s => s.status === 'failed').length,
    skipped: result.steps.filter(s => s.status === 'skipped').length,
    total: result.steps.length,
  };
  return result;
}

// A folder run must honor the same cleanup boundary as a case run.
export async function runUntilRestoreFailure(items, runItem) {
  const results=[];
  for(const item of items) {
    const result=await runItem(item);
    results.push(result);
    if(mustStopAfterResult(result)) break;
  }
  return results;
}

// Keep module summaries consistent with their actual case results.
export function summarizeCaseResults(results, planned = results.length) {
  const passed = results.filter(r => r.status === 'passed' && !mustStopAfterResult(r)).length;
  const skipped = results.filter(r => r.status === 'skipped' && !mustStopAfterResult(r)).length;
  const failed = results.length - passed - skipped;
  const notRun = Math.max(0, planned - results.length);
  return {
    status: failed ? 'failed' : skipped || notRun || !results.length ? 'skipped' : 'passed',
    passed, failed, skipped, notRun, total: results.length, planned,
    fatalRestore: results.some(mustStopAfterResult),
  };
}
