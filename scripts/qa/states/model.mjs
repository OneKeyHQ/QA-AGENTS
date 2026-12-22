// Each run starts from scratch. The oracle never sees the observed state or a response.
import assert from 'node:assert/strict';
import fc from 'fast-check';

export async function replay(spec, path, probe) {
  assert.ok(Array.isArray(path) && path.length > 0 && path.length <= 80, '路径为空或超过 80 步');
  const { model, real } = spec.start();
  assert.notEqual(model, real);
  let completed = 0, failure;
  const commands = path.map((action, index) => ({
    check: () => true, // An inapplicable step must fail, not be silently skipped.
    toString: () => action.op,
    async run(m, r) {
      const expected = structuredClone(spec.predict(m, structuredClone(action)));
      const read = await spec.observe(r, structuredClone(action));
      assert.ok(expected != null && read != null, '缺失预期或读数');
      const actual = probe?.at === index ? probe.mutate(structuredClone(read)) : read;
      try { assert.deepStrictEqual(actual, expected); }
      catch (e) {
        e.divergence = { index, op: action.op };
        throw e;
      }
      completed++;
    },
  }));
  try {
    await fc.asyncModelRun(() => ({ model, real }), commands);
    assert.equal(completed, path.length);
    await spec.end(model, real, path);
    return completed;
  } catch (e) {
    e.message = spec.name + ' 第 ' + (completed + 1) + ' 步 ' + (path[completed]?.op ?? '结束检查') + '\n' + e.message;
    failure = e;
    throw e;
  } finally {
    try { await spec.close?.(real); }
    catch (cleanup) {
      if (!failure) throw cleanup;
      throw new AggregateError([failure, cleanup], failure.message + '\n清理失败 ' + cleanup.message);
    }
  }
}

// Tamper only with evidence at the specified step. A crash, a timeout or an
// independent failure earlier in the trace must never be credited as a detection.
export async function checkProbes(spec) {
  const fixed = await replay(spec, spec.example);
  for (const probe of spec.probes) {
    const { at, label } = probe;
    assert.ok(Number.isInteger(at) && at >= 0 && at < fixed, label);
    await assert.rejects(replay(spec, spec.example, probe),
      e => e.code === 'ERR_ASSERTION' && e.divergence?.index === at, label);
  }
  return { fixed, probes: spec.probes.map(p => p.label) };
}

export async function generate(spec, { seed = 20261221, runs = 48, path = '' } = {}) {
  assert.ok(Number.isInteger(seed) && (seed | 0) === seed, '需要有符号 32 位种子');
  assert.ok(Number.isInteger(runs) && runs > 0 && runs <= 2048, '生成轮数范围 1 至 2048');
  assert.match(path, /^(?:\d+(?::\d+)*)?$/, '无效的重放路径');
  // fc.check({path}) continues through siblings. Select only the requested
  // counterexample, using the same singleton tuple as fc.asyncProperty.
  let paths = spec.paths;
  if (path) {
    assert.ok(path.length <= 4096 && Number(path.split(':')[0]) < 2048, '重放超出生成范围');
    const [sample] = fc.sample(fc.tuple(paths), { seed, path, numRuns: 1 });
    assert.ok(sample, '重放路径没有对应样本');
    paths = fc.constant(sample[0]);
    runs = 1;
  }
  let commands = 0;
  const sequences = new Set(), transitions = new Set();
  const prop = fc.asyncProperty(paths, async actions => {
    commands += await replay(spec, actions);
    sequences.add(JSON.stringify(actions));
    for (let i = 1; i < actions.length; i++)
      transitions.add(actions[i - 1].op + ' → ' + actions[i].op);
  });
  const result = await fc.check(prop, { seed, numRuns: runs, endOnFailure: !!path });
  if (result.failed) {
    const location = { seed, path: path || result.counterexamplePath, version: fc.__version };
    const error = new Error(spec.name + ' ' + JSON.stringify(location) + '\n' +
      (result.errorInstance?.message ?? '状态序列未完成') + '\n' + JSON.stringify(result.counterexample?.[0]),
      { cause: result.errorInstance });
    throw Object.assign(error, location);
  }
  assert.ok(result.numRuns > 0 && commands > 0, '重放未执行任何动作');
  assert.equal(result.numRuns, runs);
  return { seed, runs: result.numRuns, commands, uniquePaths: sequences.size, transitions: transitions.size };
}
