// Keep the directory and list checks usable even without a local App checkout.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { cases, runCase } from '../../../src/tests/api/modules/index.mjs';
import { tokenBody } from '../../../src/tests/api/modules/wallet-tokens.mjs';
import { appFunctions } from './app.mjs';

const chains = ['evm--1', 'evm--10'];
const list = chains.map(id => cases.find(c => c.module === 'wallet' && c.path.endsWith('/token/list')
  && !c.query.isAllNetwork && c.query.networkId === id));
const directory = cases.find(c => c.id === 'API-WALLET-011');
const select = (account, chain) => ({ op: 'select', account, chain });
const refresh = visible => ({ op: 'directory', visible });
const read = kind => ({ op: 'list', kind });
const first = select('A', 0);
const reset = [refresh(chains), first, read('valid')];
const example = [...reset, select('B', 0), read('foreign'), read('empty'), read('zero'),
  select('B', 1), read('wrongNetwork'), refresh([chains[0]]), read('valid'), ...reset];

function predict(m, a) {
  if (a.op === 'select') {
    m.network = chains[a.chain];
    return { account: a.account, network: m.network };
  }
  // The fixture only lists a subset of production networks. The missing
  // networks are excluded by a valid directory, not a transport failure.
  if (a.op === 'directory') {
    m.visible = a.visible;
    return { status: 'skipped', calls: 1 };
  }
  if (a.op !== 'list') throw Error('未知 Wallet 动作');
  if (!m.visible.includes(m.network)) return { status: 'skipped', calls: 0 };
  const status = { empty: 'skipped', foreign: 'failed', wrongNetwork: 'failed', duplicate: 'failed',
    valid: 'passed', zero: 'passed', noPrice: 'passed' }[a.kind];
  return { status, calls: 1 };
}

function payload({ networkId, accountAddress }, kind) {
  const group = () => ({ keys: '', data: [], map: {} });
  const body = { tokens: group(), riskTokens: group(), smallBalanceTokens: group() };
  if (kind === 'empty') return body;
  if (kind === 'wrongNetwork') networkId = chains.find(id => id !== networkId);
  if (kind === 'foreign') accountAddress = accountAddress === 'A' ? 'B' : 'A';
  const key = networkId + '_' + accountAddress.toLowerCase() + '_native';
  const token = { $key: key, symbol: 'ETH', name: 'Ether', address: '', isNative: true, decimals: 18 };
  const balance = kind === 'zero' ? '0' : '1';
  body.tokens = { keys: 'local', data: kind === 'duplicate' ? [token, token] : [token],
    map: { [key]: { balance: balance === '0' ? '0' : '1' + '0'.repeat(18), balanceParsed: balance,
      price: kind === 'noPrice' ? '--' : '1' } } };
  return body;
}

async function observe(r, a) {
  if (a.op === 'select') {
    r.target = list[a.chain];
    r.query = tokenBody({ networkId: r.target.query.networkId, accountAddress: a.account });
    return { account: r.query.accountAddress, network: r.query.networkId };
  }
  const isDirectory = a.op === 'directory';
  let calls = 0;
  const row = await runCase(isDirectory ? directory : r.target, () => {
    calls++;
    // Keep one unrelated chain listed even when both requested chains disappear.
    const data = isDirectory
      ? [...a.visible, 'evm--137'].map(id => ({ id, name: id, isTestnet: false, status: 'LISTED' }))
      : payload(r.query, a.kind);
    return { status: 200, body: { code: 0, data }, query: isDirectory ? {} : r.query };
  }, r.stopped, undefined, 'test');
  return { status: row.status, calls };
}

const switchTo = fc.tuple(fc.constantFrom('A', 'B'), fc.integer({ min: 0, max: 1 })).map(v => select(...v));
const operation = fc.oneof(switchTo, fc.subarray(chains).map(refresh),
  fc.constantFrom('valid', 'empty', 'zero', 'noPrice', 'foreign', 'duplicate', 'wrongNetwork').map(read));
export const wallet = {
  name: 'wallet', example, start: () => ({ model: {}, real: { stopped: new Map() } }), predict, observe,
  end(m, r, path) {
    assert.deepEqual(path.slice(-3), reset);
    assert.equal(r.query.accountAddress, 'A');
    assert.equal(r.query.networkId, chains[0]);
  },
  paths: fc.array(operation, { minLength: 2, maxLength: 14 }).map(ops => [...reset, ...ops, read('valid'), ...reset]),
  probes: [
    { label: '接收了前一账户余额', at: 4, mutate: x => ({ ...x, status: 'passed' }) },
    { label: '把空列表当成已验证的零余额', at: 5, mutate: x => ({ ...x, status: 'passed' }) },
    { label: '网络下架后仍发出读取', at: 10, mutate: x => ({ ...x, calls: 1 }) },
  ],
};

// Match TokenListBlock's in-flight owner check. The model invalidates tickets
// by selection, independently of the App's epoch and active-account fields.
const app = appFunctions('packages/kit/src/views/Home/components/TokenListBlock/homeTokenListRequestOwner.ts',
  ['isHomeTokenListRequestOwnerCurrent']);
const active = { op: 'activate' }, issue = { op: 'issue' }, late = { op: 'return', slot: 0 };
const latest = { op: 'return', slot: -1 };
const visit = target => [target, issue, latest, active, issue, latest, late];
const route = steps => [first, active, issue, latest, ...steps.flatMap(visit), ...visit(first)];
const choices = [first, select('B', 0), select('A', 1), select('B', 1)];
const ordered = fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 1, maxLength: 5 }).map(deltas => {
  let i = 0;
  const visits = deltas.map(n => {
    i = (i + n) % choices.length;
    return choices[i];
  });
  if (i === 0) visits.push(choices[1]); // Always switch before returning home.
  return route(visits);
});
export const walletApp = !app ? null : {
  name: 'wallet-app', paths: ordered, example: route([choices[1], choices[3]]),
  end(m, r, path) {
    assert.deepEqual(path.slice(-7), visit(first));
    assert.ok(m.ready && r.active.indexedAccountId === 'A' && r.active.networkId === chains[0]);
  },
  start: () => ({ model: { valid: new Set(), next: 0 }, real: { epoch: 0, tickets: [] } }),
  predict(m, a) {
    switch (a.op) {
      case 'select': m.ready = false; m.valid.clear(); return { ready: false };
      case 'activate': m.ready = true; return { ready: true };
      case 'issue':
        if (m.ready) m.valid.add(m.next);
        m.next++;
        return { issued: m.next };
      case 'return': return { current: m.valid.has(a.slot === 0 ? 0 : m.next - 1) };
      default: throw Error('未知余额操作');
    }
  },
  observe(r, a) {
    switch (a.op) {
      case 'select':
        r.epoch++;
        r.selected = { walletId: 'test', networkId: chains[a.chain], indexedAccountId: a.account };
        return { ready: false };
      case 'activate':
        r.active = { ...r.selected, accountId: r.selected.indexedAccountId + '@' + r.selected.networkId };
        return { ready: true };
      case 'issue':
        r.tickets.push({ ...r.active, epoch: r.epoch });
        return { issued: r.tickets.length };
      case 'return': {
        const { walletId, networkId, indexedAccountId, accountId } = r.active;
        const activeAccount = { wallet: { id: walletId }, network: { id: networkId },
          account: { id: accountId }, indexedAccount: { id: indexedAccountId } };
        return { current: app.isHomeTokenListRequestOwnerCurrent({ owner: r.tickets.at(a.slot),
          currentEpoch: r.epoch, activeAccount, selectedAccount: r.selected }) };
      }
      default: throw Error('未知余额操作');
    }
  },
  probes: [
    { label: '选择已更新但仍接受旧活动账户', at: 6, mutate: () => ({ current: true }) },
    { label: '切回原账户后误接纳第一轮结果', at: 24, mutate: () => ({ current: true }) },
  ],
};
