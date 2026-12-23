// Inject only the quote reader. This path never calls the panel, pricing or build.
import { setImmediate as nextTurn } from 'node:timers/promises';
import fc from 'fast-check';
import { runDailyQuotes } from '../../../src/tests/api/daily-quotes.mjs';
import { appFunctions } from './app.mjs';

const providers = ['0x', '1inch', 'okx'];
const valid = ['ok', 'ok', 'ok'];
const reply = values => ({ op: 'reply', values });
const recover = [{ op: 'query' }, reply(valid)];
const example = [
  { op: 'query' }, reply(['wrongPair', 'expired', 'ok']), reply(['ok', 'ok', 'zero']),
  { op: 'query' }, { op: 'stop' }, reply(['expired', 'ok', 'ok']), ...recover,
];
const value = fc.constantFrom('ok', 'expired', 'zero', 'missing', 'unsupported', 'wrongPair');
const batch = fc.tuple(value, value, value);
const round = fc.tuple(batch, batch, fc.boolean()).map(([first, second, stop]) => {
  const refresh = first.some(v => ['expired', 'zero', 'missing'].includes(v));
  return [{ op: 'query' }, ...(stop ? [{ op: 'stop' }] : []), reply(first),
    ...(!stop && refresh ? [reply(second)] : [])];
});
const start = () => ({ model: {}, real: {} });

function predict(m, { op, values }) {
  if (op === 'query') Object.assign(m, { first: null, stopped: false });
  if (op === 'stop') m.stopped = true;
  if (op === 'reply') {
    const status = values.map(v => v === 'ok' ? 'passed' : v === 'wrongPair' ? 'failed' : 'skipped');
    if (!m.stopped && !m.first && values.some(v => ['expired', 'missing', 'zero'].includes(v))) {
      m.first = status;
    } else {
      const attempts = m.first ? 2 : 1;
      return { calls: attempts, rows: providers.map((provider, i) => ({
        id: provider + '-ethereum-native-usdc', attempts,
        status: m.first?.[i] === 'failed' ? 'failed' : status[i],
        retained: Boolean(m.first && m.first[i] !== 'passed'),
      })) };
    }
  }
  return { calls: m.first ? 2 : 1, rows: null };
}

function snapshot(values) {
  const data = values.flatMap((v, i) => v === 'missing' ? [] : [{
    provider: providers[i], toAmount: v === 'zero' ? '0.0' : '0.000000000000000001',
    expiredTime: v === 'expired' ? 0 : 1,
    ...(v === 'wrongPair' && { kind: 'buy' }),
    ...(v === 'unsupported' && { errorMessage: '不支持该交易对' }),
  }]);
  return { status: 200, body: { code: 0, data } };
}

async function observe(r, { op, values }) {
  if (op === 'query') {
    if (r.pending) throw Error('上轮询价尚未完成');
    Object.assign(r, { calls: 0, stopped: false, rows: null, pending: null, error: null });
    runDailyQuotes(route => {
      if (route !== 'quote' || ++r.calls > 2 || r.pending) throw Error('意外请求');
      return new Promise(resolve => { r.pending = resolve; });
    }, () => r.stopped).then(rows => { r.rows = rows; }, e => { r.error = e; });
  }
  if (op === 'stop') r.stopped = true;
  if (op === 'reply') {
    if (!r.pending) throw Error('没有待完成的询价');
    const deliver = r.pending;
    r.pending = null;
    deliver(snapshot(values));
  }
  // Drain just this turn's in-memory callbacks. Never wait on an unissued read.
  await nextTurn();
  if (r.error) throw r.error;
  if (!r.rows && !r.pending) throw Error('询价未完成且没有刷新请求');
  return { calls: r.calls, rows: r.rows && r.rows.map(({ id, attempts, status, firstReason }) =>
    ({ id, attempts, status, retained: Boolean(firstReason) })) };
}

const pass = index => x => ({ ...x, rows: x.rows.map((row, i) => i === index ? { ...row, status: 'passed' } : row) });
export const swap = {
  name: 'swap', example, start, predict, observe,
  end(m, r) {
    if (r.pending || !r.rows?.every(row => row.status === 'passed')) throw Error('未恢复完整报价');
  },
  close(r) {
    r.stopped = true;
    r.pending?.({ status: 503 });
  },
  paths: fc.array(round, { minLength: 2, maxLength: 6 }).map(rounds => [...rounds.flat(), ...recover]),
  probes: [
    { label: '刷新覆盖首轮交易对错误', at: 2, mutate: pass(0) },
    { label: '拼接上轮有效报价', at: 2, mutate: pass(2) },
    { label: '停止后仍刷新', at: 5, mutate: x => ({ ...x, calls: 2 }) },
  ],
};

// Optional App pure functions. The harness supplies event timing and input changes,
// not a live subscription. A retained quote can be visible without being actionable.
export function loadSwapProgress(extra = [], bindings = {}) {
  return appFunctions('packages/kit/src/states/jotai/contexts/swap/quoteProgress.ts', [
    'ESwapQuoteUiPhase', 'isSwapQuoteActionable', 'hasSwapQuoteEventTotalCount',
    'hasSwapZeroProviderQuoteEvent', 'isSwapZeroProviderQuoteCompleted', 'getSwapQuoteProgressState',
    'isSwapQuoteFromCurrentEvent', 'isSwapQuoteProvenForCurrentRequest', 'isSameSwapQuoteAmountValue',
    'selectSwapCurrentEventQuotes', 'buildSwapQuoteProviderKey',
    ...extra,
  ], { bigNumber: true, bindings });
}
const app = loadSwapProgress();
const receive = id => ({ op: 'receive', id });
const request = (amount, id) => [{ op: 'lock', amount }, { op: 'begin', id }];
const cancel = { op: 'cancel' };
function sequence(n, order) {
  const a = String(n), b = String(n + 1);
  return [
    ...request(a, 'first'), receive('first'), ...request(a + '.0', 'refresh'),
    ...request(b, 'other'), ...request(a, 'current'), receive('first'),
    ...order.map(receive), cancel, receive('current'), ...request(b, 'reopen'), receive('reopen'), cancel,
  ];
}
function predictApp(m, a) {
  if (a.op === 'lock') {
    if (m.amount !== Number(a.amount)) m.shown = null;
    Object.assign(m, { amount: Number(a.amount), active: null, current: false });
  }
  if (a.op === 'begin') m.active = a.id;
  if (a.op === 'cancel') Object.assign(m, { amount: null, active: null, current: false, shown: null });
  const accepted = a.op === 'receive' && m.active === a.id;
  if (accepted) Object.assign(m, { shown: a.id, current: true });
  const pending = m.active && !m.current;
  const phase = pending ? (m.shown ? 'staleRefreshing' : 'waiting') : (m.shown ? 'hasQuote' : 'idle');
  return { phase, display: m.shown, proven: m.current, accepted };
}

function observeApp(r, a) {
  if (a.op === 'lock' || a.op === 'cancel') {
    const retained = a.amount && r.display && app.isSameSwapQuoteAmountValue({
      currentAmount: a.amount, requestAmount: r.display.fromAmount,
    });
    Object.assign(r, { input: a.amount, event: undefined, list: [], display: retained ? r.display : undefined });
  }
  if (a.op === 'begin') {
    r.requests ??= new Map();
    r.requests.set(a.id, r.input);
    r.event = a.id;
  }
  const incoming = a.op === 'receive' && { eventId: a.id, fromAmount: r.requests.get(a.id), toAmount: '1' };
  if (incoming) r.list.push(incoming);
  const quoteEventTotalCount = { count: r.event ? 1 : 0, eventId: r.event };
  const [current] = r.event ? app.selectSwapCurrentEventQuotes({
    quotes: r.list, quoteEventTotalCount, currentEventProviderKeys: [],
  }) : [];
  const context = { quoteEventTotalCount, quoteLoading: false, quoteEventFetching: Boolean(r.event && !current) };
  const view = app.getSwapQuoteProgressState({ ...context, quoteCurrentSelect: current, previousQuote: r.display });
  r.display = view.displayQuote;
  const proof = quote => app.isSwapQuoteProvenForCurrentRequest({
    ...context, quote, quoteActionLocked: Boolean(r.input && !r.event),
    requestMatchesCurrentInput: Boolean(r.input && quote) && app.isSameSwapQuoteAmountValue({
      currentAmount: r.input, requestAmount: quote.fromAmount,
    }),
  });
  return { phase: view.phase, display: r.display?.eventId ?? null, proven: proof(r.display),
    accepted: Boolean(incoming && proof(incoming)) };
}
const ids = ['refresh', 'current', 'other'];
export const swapApp = !app ? null : {
  name: 'swap-app', start, predict: predictApp, observe: observeApp, example: sequence(1, ids),
  end(m, r) {
    if (m.amount !== null || r.input || r.display || r.list.length) throw Error('取消后仍有报价状态');
  },
  paths: fc.tuple(fc.integer({ min: 1, max: 10000 }), fc.shuffledSubarray(ids, { minLength: 3 }))
    .map(([n, order]) => sequence(n, order)),
  probes: [
    { label: '新请求尚无事件编号时允许旧报价', at: 3, mutate: x => ({ ...x, proven: true }) },
    { label: '刷新时丢失可展示的旧报价', at: 4, mutate: x => ({ ...x, display: null }) },
    { label: '金额改回原值后误用旧事件', at: 9, mutate: x => ({ ...x, accepted: true }) },
    { label: '取消后接受迟到的响应', at: 14, mutate: x => ({ ...x, accepted: true }) },
  ],
};
