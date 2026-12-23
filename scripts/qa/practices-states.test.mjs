import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { checkProbes, generate, replay } from './states/model.mjs';

const { QA_STATE_MODEL: selected, QA_STATE_PATH: path, QA_STATE_SEED } = process.env;
if (QA_STATE_SEED !== undefined) assert.match(QA_STATE_SEED, /^-?\d+$/, '无效的种子');
const seed = QA_STATE_SEED === undefined ? undefined : Number(QA_STATE_SEED);
const modules = ['swap', 'perps', 'defi', 'wallet'];
if (path && !selected) throw Error('请指定重放模型 QA_STATE_MODEL');
const runQuotes = !selected || /^swap-\d\d-app$/.test(selected);
const cases = runQuotes ? (await import('./states/swap-quote.mjs')).quoteCases : [];
if (selected !== undefined && !modules.some(key => selected === key || selected === key + '-app') &&
    !cases.some(({ id }) => selected === 'swap-' + id + '-app')) throw Error('未知状态模型 ' + selected);

for (const key of modules) {
  if (selected && selected !== key && selected !== key + '-app') continue;
  const rules = await import('./states/' + key + '.mjs');
  for (const [name, spec] of [[key, rules[key]], [key + '-app', rules[key + 'App']]]) {
    if (selected && selected !== name) continue;
    test(name + ' · PBT + MBT', async t => {
      if (spec === null && name.endsWith('-app') && !selected)
        return t.skip('缺同级 app-monorepo 源文件或对应依赖，未验证 App 判断');
      assert.equal(spec?.name, name, '缺少模型或本地 App 依赖 ' + name);
      const evidence = path ? {} : await checkProbes(spec);
      const result = await generate(spec, { seed, path });
      t.diagnostic(JSON.stringify({ name, path, ...result, ...evidence }));
      if (!path) await assert.rejects(replay(spec, spec.example.slice(0, -1)), /结束检查/);
    });
  }
}

for (const { id, title, spec, examples } of cases) {
  const name = 'swap-' + id + '-app';
  if (selected && selected !== name) continue;
  test('Swap ' + id + ' · ' + title, async t => {
    if (!spec && !selected) return t.skip('缺本地 App 源文件或依赖，未执行 ' + name);
    assert.equal(spec?.name, name, '缺少本地 App 依赖 ' + name);
    let steps = 0;
    if (!path) {
      for (const example of examples) steps += await replay(spec, example);
      await assert.rejects(replay(spec, examples[0].slice(0, -1)), /结束检查/);
    }
    const result = await generate(spec, { seed, path });
    t.diagnostic(JSON.stringify({ name, path, fixedPaths: path ? 0 : examples.length, fixed: steps, ...result }));
  });
}

if (!selected) {
  const action = { op: 'read', value: 0 };
  const fixture = {
    name: 'sample', end() { }, start: () => ({ model: {}, real: {} }), example: [action],
    predict: (_, a) => a.value, observe: (_, a) => a.value,
    paths: fc.array(fc.nat(1000), { minLength: 1, maxLength: 10 })
      .map(values => values.map(value => ({ op: 'read', value }))),
  };
  test('只有指定步骤读数不符才算检出，清理异常保留首错', async () => {
    for (const mutate of [x => x, () => { throw Error('读取中断'); }]) {
      await assert.rejects(checkProbes({ ...fixture, probes: [{ label: '故障未命中', at: 0, mutate }] }));
    }
    await assert.rejects(replay({ ...fixture, observe: () => -1, close() { throw Error('未恢复'); } }, [action]),
      e => e instanceof AggregateError && e.errors[0].divergence.index === 0 && e.errors[1].message === '未恢复');
  });
  test('缩减后只重放一次同一反例，不继续执行相邻样本', async () => {
    let failure;
    const broken = { ...fixture, observe: (_, a) => a.value >= 10 ? -1 : a.value };
    await assert.rejects(generate(broken), e => {
      failure = e;
      return e.path.includes(':') && e.cause.divergence.op === 'read';
    });
    let count = 0;
    const start = () => { count++; return fixture.start(); };
    await assert.rejects(generate({ ...broken, start }, failure), e => e.message === failure.message);
    assert.equal(count, 1);
    assert.equal((await generate(fixture, failure)).runs, 1);
    await assert.rejects(generate(fixture, { path: '2048' }), /超出生成范围/);
  });
}
