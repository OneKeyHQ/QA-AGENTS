import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const root = new URL('../../docs/skills/apifox-testcase-generator/', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const collection = name => JSON.parse(read('output/' + name + '-Apifox-TestCases.json'));
const cases = group => group.item.flatMap(item => item.item ? cases(item) : [item]);
const script = (item, type) => item.event?.find(e => e.listen === type)?.script.exec.join('\n');
const parse = collection('Transaction-Parse');
const borrow = cases(collection('5.19.0-Borrow'));
const guide = read('SKILL.md').split('#### 规则 2：统一后置断言脚本')[1]
  .split('```javascript')[1].split('```')[0].trim();

// No network, secrets or live environment. A skipped assertion never counts as a pass.
function execute(source, { body, status = 200, vars = {}, env = {}, contracts = {}, skip = true }) {
  const results = { passed: 0, skipped: 0 };
  function check(name, fn) { fn(); results.passed++; }
  if (skip) check.skip = name => { assert.match(name, /未验证/); results.skipped++; };
  const pm = {
    variables: {
      get: key => vars[key] ?? env[key],
      set: (key, value) => { vars[key] = value; },
      replaceIn: value => value,
    },
    environment: {
      get: key => env[key], set: (key, value) => { env[key] = value; },
      unset: key => { delete env[key]; },
    },
    collectionVariables: { get: key => contracts[key] },
    response: { code: status, responseTime: 50, json: () => { if (body instanceof Error) throw body; return body; }, to: { have: { status: v => assert.equal(status, v) } } },
    test: check,
    expect: actual => ({ to: {
      eql: value => assert.equal(actual, value),
      be: {
        get true() { assert.equal(actual, true); },
        get false() { assert.equal(actual, false); },
        below: value => assert.ok(actual < value),
        above: value => assert.ok(actual > value),
      },
    } }),
  };
  runInNewContext(source, { pm }, { timeout: 500 });
  return results;
}

function parsed(...labels) {
  return { code: 0, data: { display: { components: [
    { type: 'address', label: 'To', tags: labels.map(value => ({ value })) },
  ] } } };
}

for (const [name, source] of [['guide', guide], ['export', script(parse, 'test')]]) {
  test(`transaction ${name} enforces each requested tag even when absent`, () => {
    for (const [flag, example] of Object.entries({
      FIRST_TRANSFER: 'Initial Transfer', TRANSFERRED: 'Transferred', CEX: 'Coinbase',
      SCAM: 'Malicious', CONTRACT_TAG: 'Contract', CONTRACT: '合约',
    })) {
      const vars = { ['EXPECT_' + flag]: 'true' };
      for (const body of [parsed(), { code: 0, data: {} }]) {
        assert.throws(() => execute(source, { vars, body }), assert.AssertionError, flag);
      }
      assert.ok(execute(source, { vars, body: parsed(example) }).passed);
    }
    const first = { EXPECT_FIRST_TRANSFER: true };
    const body = parsed('Initial Transfer');
    assert.throws(() => execute(source, { body, vars: first, status: 500 }), assert.AssertionError);
    assert.throws(() => execute(source, { body: { ...body, code: 1 }, vars: first }), assert.AssertionError);
    assert.throws(() => execute(source, { body, vars: { ...first, EXPECT_CEX: true } }), assert.AssertionError);
    assert.throws(() => execute(source, { body: parsed('Initial Transfer', 'Transferred'), vars: first }), assert.AssertionError);
    assert.throws(() => execute(source, { body: parsed() }), assert.AssertionError);
    const parsedContract = parsed();
    parsedContract.data.parsedTx = { to: { isContract: true } };
    assert.ok(execute(source, { body: parsedContract, vars: { EXPECT_CONTRACT: true } }).passed);
    assert.throws(() => execute(source, { body: parsedContract, vars: { EXPECT_CONTRACT_TAG: true } }), assert.AssertionError);
  });
}

test('each transaction request sets its own expectations in a shared collection run', () => {
  const vars = {};
  const examples = {
    FIRST_TRANSFER: 'Initial Transfer', TRANSFERRED: 'Transferred', CEX: 'Binance',
    SCAM: 'Scam', CONTRACT: 'Contract',
  };
  const rows = cases(parse);
  assert.ok(rows.length);
  for (const row of rows) {
    execute(script(parse, 'prerequest') || '', { vars });
    execute(script(row, 'prerequest'), { vars });
    const exchange = row.name.match(/\b(Binance|Coinbase|OKX|Kraken)\b/)?.[1];
    const tags = Object.keys(examples).filter(flag => vars['EXPECT_' + flag])
      .map(flag => flag === 'CEX' ? exchange : examples[flag]);
    assert.ok(tags.length, row.name);
    const post = script(parse, 'test');
    assert.ok(execute(post, { vars, body: parsed(...tags) }).passed);
    if (exchange) {
      const body = parsed('Initial Transfer', 'Bybit');
      assert.throws(() => execute(post, { vars, body }), assert.AssertionError, row.name);
    }
    for (const tag of tags) {
      const body = parsed(...tags.filter(other => other !== tag));
      assert.throws(() => execute(post, { vars, body }), assert.AssertionError, row.name);
    }
  }
});

const borrowCase = id => borrow.find(row => row.name.startsWith(id + '-'));
test('Borrow generation reuses verified dependency scripts and does not suggest stale selectors', () => {
  const skill = read('SKILL.md');
  const examples = JSON.parse(read('templates/testcase-template.json')).extractionExamples;
  for (const [name, id] of [['marketAddress', '01'], ['reserveAddress', '03']]) {
    const item = borrowCase(id);
    assert.deepEqual(examples[name].prerequest, script(item, 'prerequest').split('\n'));
    assert.deepEqual(examples[name].code, script(item, 'test').split('\n'));
  }
  assert.doesNotMatch(skill, /markets\[0\]|supply\.items|check-amount\?amount=|qpu5ak/);
  assert.ok(skill.includes('(' + borrow.length + ' 个用例)'));
  assert.match(skill, /marketAddress.*reserveAddress.*accountAddress.*action.*amount/);
});
const runBorrow = (id, phase, input) => execute(script(borrowCase(id), phase), input);
const market = { networkId: 'sol--101', provider: 'kamino', marketAddress: 'test-market', name: 'Test' };
const markets = (...entries) => ({ code: 0, data: { markets: entries } });
const reserves = (...entries) => ({
  code: 0, data: { overview: {}, supply: { assets: entries }, borrow: { assets: [] } },
});

test('Borrow selects the requested Kamino market and reserve and invalidates stale dependencies', () => {
  const env = { marketAddress: 'old-market', reserveAddress: 'old-reserve', orderId: 'old-order' };
  const vars = {};
  const pre = id => runBorrow(id, 'prerequest', { env, vars });
  const post = (id, body, status) => runBorrow(id, 'test', { env, vars, body, status });
  const other = { ...market, provider: 'aave', marketAddress: 'other' };
  for (const id of ['03', 'E01', 'E02', 'E03', 'E04']) assert.throws(() => pre(id));
  const another = { ...market, marketAddress: 'another' };
  pre('01');
  assert.ok(!env.marketAddress && !env.reserveAddress && !env.orderId);
  for (const body of [markets(other), markets({ ...market, networkId: 'other' }), markets(market, another),
    markets({ ...market, marketAddress: '   ' }), { ...markets(market), code: 2 }]) {
    assert.throws(() => post('01', body));
    assert.ok(!env.marketAddress);
  }
  assert.throws(() => post('01', markets(market), 500));
  assert.throws(() => pre('03'));
  assert.throws(() => pre('E01'));
  env.BORROW_MARKET_ADDRESS = market.marketAddress;
  post('01', markets(other, another, market));
  assert.equal(env.marketAddress, market.marketAddress);
  pre('E01');
  pre('E02');
  pre('03');
  assert.throws(() => pre('E03'));
  const a = { reserveAddress: 'a' }, b = { reserveAddress: 'b' };
  for (const body of [reserves(), reserves(a, b), reserves({ reserveAddress: '' }), { ...reserves(a), code: 1 }]) {
    assert.throws(() => post('03', body));
    assert.ok(!env.reserveAddress);
  }
  env.BORROW_RESERVE_ADDRESS = 'b';
  post('03', reserves(a, b));
  assert.equal(env.reserveAddress, 'b');
  pre('E03');
  pre('E04');
  assert.throws(() => runBorrow('E03', 'prerequest', { env }));
  env.marketAddress = 'other';
  assert.throws(() => pre('E04'));
  env.marketAddress = market.marketAddress;
  pre('03');
  assert.ok(!env.reserveAddress);
  assert.throws(() => pre('E03'));
});

test('Borrow automatically selects unique valid entries without pinning an address', () => {
  const state = { env: {}, vars: {} };
  runBorrow('01', 'prerequest', state);
  runBorrow('01', 'test', { ...state, body: markets({ ...market, networkId: 'other' }, market) });
  runBorrow('03', 'prerequest', state);
  runBorrow('03', 'test', { ...state, body: reserves({ reserveAddress: 'valid' }) });
  runBorrow('E04', 'prerequest', state);
  assert.equal(state.env.reserveAddress, 'valid');
  runBorrow('01', 'prerequest', state);
  assert.throws(() => runBorrow('01', 'test', { ...state, body: { code: 1 } }));
  assert.throws(() => runBorrow('E01', 'prerequest', state));
  assert.throws(() => runBorrow('E04', 'prerequest', state));
});

for (const id of ['E01', 'E02', 'E03', 'E04']) {
  const amount = id === 'E03' || id === 'E04';
  const field = amount ? 'amount' : 'networkId';
  const reason = 'fixture-' + id;
  const rejected = { code: 987, message: field + ' ' + reason };
  const alert = { type: 'warning', text: { text: reason } };
  const checked = (...alerts) => ({ code: 0, data: { result: false, alerts } });
  const run = (body, contract, status = 200, skip = true) => runBorrow(id, 'test', {
    body, status, skip, contracts: { ['BORROW_' + id + '_CONTRACT']: JSON.stringify(contract) },
  });
  test('Borrow ' + id + ' changes only the targeted request input', () => {
    const { method, url } = borrowCase(id).request;
    const query = Object.fromEntries(url.query.map(q => [q.key, q.value]));
    assert.equal(method, 'GET');
    assert.deepEqual(Object.fromEntries(new URL(url.raw).searchParams), query);
    const baseline = Object.fromEntries(borrowCase(amount ? '12' : '03').request.url.query.map(q => [q.key, q.value]));
    if (!amount) delete baseline.accountAddress; // optional on reserves
    if (id === 'E01') delete baseline.networkId;
    else baseline[field] = { E02: 'invalid-network', E03: '-1', E04: '999999999999' }[id];
    assert.deepEqual(query, baseline);
  });
  test('Borrow ' + id + ' cannot hide broken responses behind missing or misconfigured contracts', () => {
    for (const status of [302, 401, 403, 404, 408, 429, 500, 503]) {
      assert.throws(() => run(rejected, undefined, status));
      assert.throws(() => run(rejected, { ...rejected, status }, status));
    }
    for (const body of [null, {}, [], '', new SyntaxError('invalid JSON'), { code: '987', message: reason }, { code: 1 },
      { ...rejected, message: '  ' }, { code: 0, data: {} }, { code: 0, data: { result: true } },
      { ...rejected, data: { result: true } }, checked(), checked({}), checked({ type: 'warning' })]) {
      assert.throws(() => run(body), assert.AssertionError);
    }
    const candidate = amount ? checked(alert) : rejected;
    assert.deepEqual(run(candidate), { passed: 0, skipped: 1 });
    assert.throws(() => run(candidate, undefined, 200, false), /未验证/);
  });
  test('Borrow ' + id + ' requires exact status, code and rejection evidence', () => {
    const success = { passed: 1, skipped: 0 };
    const contract = { status: 200, ...rejected };
    assert.deepEqual(run(rejected, contract), success);
    assert.deepEqual(run(rejected, { ...contract, status: 422 }, 422), success);
    assert.throws(() => run(rejected, contract, 422));
    assert.throws(() => run({ ...rejected, code: 12 }, contract));
    assert.throws(() => run({ ...rejected, error: { field: 'provider', reason } }, contract));
    assert.throws(() => run(rejected, { ...contract, reason }));
    assert.throws(() => run(rejected, { ...contract, status: '200' }));
    assert.throws(() => run({ ...rejected, message: rejected.message + ' wrong' }, contract));
    assert.throws(() => run({ ...rejected, code: 0 }, { ...contract, code: 0 }));
    const structured = { code: 987, error: { field, reason } };
    const expected = { status: 200, code: 987, field, reason };
    assert.deepEqual(run(structured, expected), success);
    assert.throws(() => run({ ...structured, error: { field: 'provider', reason } }, expected));
    assert.throws(() => run({ ...structured, error: { field, reason: 'wrong' } }, expected));
    if (!amount) return;
    const legacy = { status: 200, code: 0, reason };
    assert.deepEqual(run(checked({ code: reason }), legacy), success);
    assert.throws(() => run(checked({ code: 'wrong-account' }), legacy));
    const business = { status: 200, code: 0, alertType: alert.type, alertText: reason };
    assert.deepEqual(run(checked(alert), business), success);
    assert.throws(() => run(checked({ ...alert, type: 'other' }, { ...alert, text: { text: 'other' } }), business));
    assert.throws(() => run({ code: 0, data: { result: true, alerts: [alert] } }, business));
    assert.throws(() => run(checked(alert), { ...business, status: 422 }, 422));
  });
}
