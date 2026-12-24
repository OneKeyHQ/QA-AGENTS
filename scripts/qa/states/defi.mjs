// Real Kamino directory cache and service pause map. Only the readers are replaced.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { appFunctions } from './app.mjs';
import { cases as portfolio, positionsPath } from '../../../src/tests/api/modules/wallet-defi.mjs';
import { createMarketChecks } from '../../../src/tests/api/borrow/daily-markets.mjs';
import { cases, runCase } from '../../../src/tests/api/modules/index.mjs';

const ids = { earn: 'API-DEFI-003', portfolio: 'API-DEFI-005' };
const chainIds = [...new Set(portfolio.filter(tc => tc.path === positionsPath).flatMap(tc => tc.query.networkId))];
const api = Object.fromEntries(Object.entries(ids).map(([op, id]) => [op, cases.find(c => c.id === id)]));
const scope = { networkId: 'sol--101', provider: 'kamino' };
const addresses = { A: 'A'.repeat(40), B: 'B'.repeat(40) };
const action = (op, response = 'ok') => ({ op, response });
const round = market => ({ op: 'round', market, response: 'ok' });
const recover = market => [round(market), action('reserves'), action('earn'), action('portfolio')];
const example = [
  { ...round('A'), response: 'refresh' }, action('reserves', 'stale'),
  { op: 'market', market: 'B', response: 'missing' }, action('reserves'),
  { op: 'market', market: 'B', response: 'ok' }, action('reserves', 'refresh'),
  action('reserves', 'limited'), action('earn'), action('portfolio'),
  round('A'), action('portfolio', 'incomplete'), action('portfolio', 'duplicate'),
  action('portfolio', 'timeout'), action('earn'), action('reserves'), ...recover('B'),
];

const market = fc.constantFrom('A', 'B');
const common = ['ok', 'timeout', 'limited'];
const directory = fc.constantFrom(...common, 'refresh', 'missing', 'duplicate');
const operation = fc.oneof(
  fc.record({ op: fc.constantFrom('round', 'market'), market, response: directory }),
  fc.record({ op: fc.constant('reserves'), response: fc.oneof(directory, fc.constant('stale')) }),
  fc.record({ op: fc.constant('earn'), response: fc.constantFrom(...common, 'stale') }),
  fc.record({ op: fc.constant('portfolio'), response: fc.constantFrom(...common, 'duplicate', 'incomplete') }),
);
const paths = fc.tuple(market, directory, fc.array(operation, { maxLength: 12 }))
  .map(([target, response, steps]) => [
    { ...round(target), response }, action('reserves'), ...steps, ...recover(target === 'A' ? 'B' : 'A'),
  ]);

// The model records eligibility only. No production response checker feeds this oracle.
function predict(m, { op, market, response }) {
  if (op === 'round') Object.assign(m, { earn: false, wallet: false, passed: new Set() });
  const wallet = op === 'portfolio';
  const paused = wallet ? m.wallet : m.earn;
  const allowed = !paused && (op !== 'reserves' || m.ready);
  const attempts = !allowed ? 0 : ['refresh', 'missing'].includes(response) ? 2 : 1;
  const halt = ['limited', 'timeout'].includes(response);
  if (allowed && halt) m[wallet ? 'wallet' : 'earn'] = true;
  const status = !allowed || halt || response === 'missing' ? 'blocked'
    : ['stale', 'duplicate', 'incomplete'].includes(response) ? 'failed' : 'passed';
  if (market) {
    m.market = market;
    m.ready = status === 'passed';
  }
  if (status === 'passed') m.passed.add(op);
  const endpoint = market ? 'markets' : op === 'reserves' ? 'reserves-' + m.market : ids[op];
  return { status, attempts, calls: Array(attempts).fill(endpoint), earnPaused: m.earn, walletPaused: m.wallet };
}

function reply(r, name, params) {
  if (name === 'reserves') {
    const match = Object.keys(addresses).find(k => addresses[k] === params.marketAddress);
    const correct = params.provider === 'kamino' && params.networkId === 'sol--101';
    r.calls.push('reserves-' + (correct && match ? match : 'unexpected'));
  } else r.calls.push(name);
  const mode = r.response;
  if (mode === 'timeout') throw Object.assign(Error('offline'), { code: 'TIMEOUT' });
  if (mode === 'limited') return { status: 429 };
  const absent = mode === 'missing' || (mode === 'refresh' && r.calls.length === 1);
  const other = r.market === 'A' ? 'B' : 'A';
  const ok = data => ({ status: 200, body: { code: 0, message: 'OK', data } });
  if (name === 'markets') {
    const list = absent ? [other] : mode === 'duplicate' ? [r.market, r.market] : [other, r.market];
    return ok({ markets: list.map(key => ({ ...scope, name: key, marketAddress: addresses[key] })) });
  }
  if (name === 'reserves') {
    const asset = { reserveAddress: absent ? 'other' : 'selected' };
    return ok({ overview: { marketAddress: addresses[mode === 'stale' ? other : r.market] },
      supply: { assets: mode === 'duplicate' ? [asset, asset] : [asset] },
      borrow: { assets: [{ reserveAddress: 'selected' }] } });
  }
  if (name === ids.earn) return ok([{ networkId: 'evm--1', provider: 'pendle',
    symbol: mode === 'stale' ? 'USDC' : 'sUSDe', apy: '-0.1', timestamp: 1700000000000 }]);
  if (name === ids.portfolio) return ok({ networkIds: mode === 'duplicate' ? [...chainIds, chainIds[0]]
    : mode === 'incomplete' ? chainIds.slice(1) : chainIds });
  throw Error('未知的离线读取');
}

async function observe(r, { op, market, response }) {
  r.calls = [];
  r.response = response;
  const read = (name, params) => reply(r, name, params);
  if (op === 'round') r.stopped = new Map();
  let row;
  if (market) {
    r.market = market;
    r.checks = createMarketChecks(read, { marketAddress: addresses[market], reserveAddress: 'selected' },
      { stopped: r.stopped });
    row = await r.checks.markets();
  } else if (op === 'reserves') {
    [row] = await r.checks.reserves();
  } else {
    // This model checks complete test directories. Production filters by the live directory.
    row = await runCase(api[op], read, r.stopped, undefined, 'test');
  }
  return { status: row.status, attempts: row.attempts, calls: r.calls,
    earnPaused: r.stopped.has('earn'), walletPaused: r.stopped.has('wallet') };
}

export const defi = {
  name: 'defi', example, paths, start: () => ({ model: {}, real: {} }), predict, observe,
  end(m, r) {
    assert.ok(m.ready && !m.earn && !m.wallet && ['reserves', 'earn', 'portfolio'].every(op => m.passed.has(op)));
    assert.deepEqual(r.calls, [ids.portfolio]);
  },
  probes: [
    { label: '缺市场重复刷新', at: 0, mutate: x => ({ ...x, calls: [...x.calls, 'markets'] }) },
    { label: '旧市场储备被误接收', at: 1, mutate: x => ({ ...x, status: 'passed' }) },
    { label: '切市场失败仍沿用旧目录', at: 3, mutate: x => ({ ...x, calls: ['reserves-A'] }) },
    { label: 'Borrow 限频误停 Wallet', at: 6, mutate: x => ({ ...x, walletPaused: true }) },
    { label: '遗漏已注册网络却通过', at: 10, mutate: x => ({ ...x, status: 'passed' }) },
  ],
};

// BorrowDataGate and BorrowHome use these App decisions. The inputs represent
// controlled renders, not live requests or the scheduling of React effects.
const app = appFunctions('packages/kit/src/views/Borrow/borrowDataStatus.ts',
  ['EBorrowDataStatus', 'deriveBorrowDataStatus', 'isBorrowReservesPending', 'hasBorrowReservesForMarket']);
function screens(first, cycles) {
  const path = [{ op: 'activate', market: first }, { op: 'waitAccount' }, { op: 'load' }, { op: 'ready' }];
  let current = first;
  for (const { refreshError, late, retry } of cycles) {
    const next = current === 'A' ? 'B' : 'A';
    path.push({ op: 'refresh' }, { op: refreshError ? 'error' : 'ready' }, { op: 'switch', market: next });
    if (late) path.push({ op: 'stale', owner: current });
    if (retry) path.push({ op: 'error' }, { op: 'load' });
    path.push({ op: 'ready' });
    current = next;
  }
  return [...path, { op: 'hide' }, { op: 'resume' }];
}

export const defiApp = !app ? null : {
  name: 'defi-app', start: () => ({ model: { owned: false }, real: { active: false } }),
  example: screens('A', [{ refreshError: true, late: true, retry: true }]),
  paths: fc.tuple(market, fc.array(fc.record({ refreshError: fc.boolean(), late: fc.boolean(), retry: fc.boolean() }),
    { minLength: 1, maxLength: 5 })).map(args => screens(...args)),
  predict(m, a) {
    if (a.market) m.selected = a.market;
    if (a.op === 'switch') m.owned = false;
    if (a.op === 'stale') assert.notEqual(a.owner, m.selected);
    if (a.op === 'ready') m.owned = true;
    if (a.op === 'resume') m.restored = m.hidden && m.owned;
    m.hidden = a.op === 'hide';
    const phase = { activate: 'LoadingMarkets', waitAccount: 'WaitingForAccount', load: 'LoadingReserves',
      switch: 'LoadingReserves', stale: 'LoadingReserves', refresh: 'Refreshing',
      error: m.owned ? 'Ready' : 'Error', ready: 'Ready', hide: 'Idle', resume: 'Ready' }[a.op];
    return { phase, owned: m.owned, pending: /^(Loading|Waiting)/.test(phase) };
  },
  observe(r, a) {
    if (a.market) r.marketKey = a.market;
    if (a.op === 'ready' || a.op === 'stale') {
      r.data = { assets: [] };
      r.ownerMarketKey = a.owner ?? r.marketKey;
    }
    const wasViewActive = r.active;
    r.active = a.op !== 'hide';
    const owned = app.hasBorrowReservesForMarket(r);
    const phase = app.deriveBorrowDataStatus({
      isViewActive: r.active, wasViewActive, hasMarket: !!r.marketKey, marketsLoading: false,
      hasFetchKey: a.op !== 'waitAccount', shouldWaitForAccount: a.op === 'waitAccount',
      isCurrentFetchKey: !['switch', 'stale'].includes(a.op), hasOwnedReservesResult: owned,
      hasCachedReserves: owned, reservesLoading: ['load', 'refresh'].includes(a.op), hasReservesError: a.op === 'error',
    });
    return { phase, owned, pending: app.isBorrowReservesPending(phase) };
  },
  end(m, r) { assert.ok(m.restored && r.active && r.ownerMarketKey === m.selected); },
  probes: [
    { label: '刷新失败清除有效缓存', at: 5, mutate: x => ({ ...x, phase: 'Error' }) },
    { label: '切换市场后展示旧储备', at: 7, mutate: x => ({ ...x, owned: true }) },
    { label: '无缓存错误误记就绪', at: 8, mutate: x => ({ ...x, phase: 'Ready' }) },
  ],
};
