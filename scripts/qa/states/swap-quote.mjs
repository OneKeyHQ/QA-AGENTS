// Controlled Desktop 0x sell quotes. Call the App's guards, not its UI, network or order builder.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { appFunctions } from './app.mjs';
import { loadSwapProgress } from './swap.mjs';

// Loading a single case must not depend on the other cases' optional helpers.
const selected = process.env.QA_STATE_MODEL;
const needs = id => !selected || selected === 'swap-' + id + '-app';
const resetSwapQuote = needs('02') || needs('04') || needs('12') ? (await import('./swap-reset.mjs')).resetSwapQuote : null;

const kit = 'packages/kit/src/';
const pair = {
  fromToken: { networkId: 'evm--1', contractAddress: '', symbol: 'ETH', decimals: 18, isNative: true },
  toToken: { networkId: 'evm--1', contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', symbol: 'USDC', decimals: 6 },
};
// Identity is constant for this fixture. The cross-network token normalizer is outside this test.
const equalTokenNoCaseSensitive = ({ token1, token2 }) => token1.networkId === token2.networkId &&
  token1.contractAddress.toLowerCase() === token2.contractAddress.toLowerCase();

function loadQuoteChecks() {
  const kinds = appFunctions('packages/shared/types/swap/types.ts',
    ['ESwapQuoteKind', 'ESwapTabSwitchType', 'EProtocolOfExchange']);
  const sort = appFunctions('packages/shared/src/utils/swapQuoteSortUtils.ts', ['selectBestQuote']);
  if (!kinds || !sort) return null;
  const progress = loadSwapProgress([
    'selectSwapCurrentQuote', 'hasSwapCurrentEventProvider', 'resolveSwapQuoteForDisplay',
    'isSwapQuoteInputAmountValid', 'isSwapQuoteInputAmountMatched', 'isSwapQuoteRequestForCurrentInput',
    'isSwapOrBridgeQuoteType', 'shouldShowSwapQuoteRequestLoading', 'shouldShowSwapQuoteActionLoading',
    ...(needs('01') ? ['buildSwapManualProviderSelectionIntent'] : []),
    ...(needs('09') ? ['isSwapQuoteManualRefreshRequired', 'shouldOfferSwapQuoteRefresh',
      'isSwapNoProviderSupportsTrade'] : []),
    'ESwapQuoteRefreshAction', 'resolveSwapQuoteRefreshAction',
  ], { ...kinds, ...sort, equalTokenNoCaseSensitive });
  if (!progress) return null;
  const ingress = appFunctions(kit + 'states/jotai/contexts/swap/actions.ts',
    ['isQuoteEventProtocolForCurrentSwapType', 'isCurrentQuoteEventParams'], {
      expose: ['isCurrentQuoteEventParams'],
      bindings: { ...kinds, equalTokenNoCaseSensitive, isSameSwapQuoteAmountValue: progress.isSameSwapQuoteAmountValue },
    });
  const input = appFunctions(kit + 'utils/validateAmountInput.ts', ['validateAmountInput']);
  const decimal = appFunctions(kit + 'views/Swap/utils/utils.ts', ['truncateDecimalPlaces']);
  return ingress && input && decimal && { ...progress, ...ingress, ...input, ...decimal };
}
const app = loadQuoteChecks();
const routes = needs('13') && appFunctions('packages/shared/src/routes/swap.ts', ['EModalSwapRoutes']);
const focus = routes && appFunctions(kit + 'views/Swap/hooks/useSwapQuote.ts',
  ['getActiveQuoteRoute', 'isSwapQuoteTabEffectivelyVisible', 'shouldKeepSwapQuoteAliveOnFocusLoss'],
  { bindings: routes });
const preserve = needs('13') && appFunctions(kit + 'views/Swap/utils/swapColdStartTokenCacheUtils.ts',
  ['hasSwapUserInputAmount', 'shouldPreserveSwapUserInputAmountOnAccountSwitch']);

// Use different values for each round, including identical payment amounts.
// gasUnits are 0.00001 ETH. Only estimatedFeeFiatValue exists on the App quote.
const fixed = { a: '0.01', b: '0.005', offset: 0, gas: 20, reverse: false, wei: 1 };
const weiText = n => n ? '0.' + String(n).padStart(18, '0') : '0';
const samples = fc.record({
  a: fc.integer({ min: 1001, max: 1899 }).map(n => '0.0' + n),
  b: fc.integer({ min: 1, max: 999 }).map(n => '0.0' + String(n).padStart(4, '0')),
  offset: fc.nat(499), gas: fc.integer({ min: 10, max: 80 }), reverse: fc.boolean(),
  wei: fc.oneof(fc.constantFrom(0, 1, 2), fc.integer({ min: 3, max: 999 })),
});
const descriptions = {
  '02': '0、1、2 wei 与无报价后恢复', '05': '相同支付额的两种返回顺序',
  '06': '末轮失败与重试前后迟到', '07': '0x 零值和缺字段后重试',
  '08': '到期刷新与同轮预估费用', '11': '同额主动刷新',
  '12': '清空后迟到再重填', '13': '退出再同额重进',
};
function trace(id, { a, b, offset, gas, reverse, wei }) {
  const start = (key, amount, op = 'input') => [{ op, key, amount }, { op: 'begin', key }];
  const reply = (key, result = 'ok') => {
    const [cents, extra] = { first: [2510, 0], other: [1230, -2], last: [2540, 4],
      retry: [2560, 2], retryB: [1230, -2], tiny: [0, 0] }[key];
    return { op: 'reply', key, result, receive: ((cents + offset) / 100).toFixed(2), gasUnits: gas + extra };
  };
  const first = start('first', a), other = start('other', b), last = start('last', a);
  const baseline = [...first, reply('first')];
  const late = reply('first');
  const exit = { op: 'exit' };
  // Independent expected review samples from the manual table, not the response builder.
  const [input, cents, units] = ['07', '12'].includes(id) ? [b, 1230, -2] :
    id === '06' ? [a, 2560, 2] : [a, 2540, 4];
  const done = { op: 'review', input, receive: ((cents + offset) / 100).toFixed(2), usd: (gas + units) / 40 };
  switch (id) {
    case '02': return [...baseline, ...(wei === 0 ? [{ op: 'reset', amount: '0' }]
      : [...start('tiny', weiText(wei)), reply('tiny', 'empty')]), ...last, reply('last'), done];
    case '05': return [...first, ...other, ...last, ...(reverse
      ? [late, reply('last'), reply('other')] : [reply('other'), reply('last'), late]), done];
    case '06': return [...first, ...other, ...last, reply('last', 'error'), reply('other'),
      ...(reverse ? [] : [late]), ...start('retry', a), ...(reverse ? [late] : []), reply('retry'), done];
    case '07': return [...baseline, ...other, reply('other', reverse ? 'missing' : 'zero'),
      ...start('retryB', b), reply('retryB'), done];
    case '08': return [...baseline, ...start('last', a, 'expiry'), reply('last'), done];
    case '11': return [...baseline, ...start('last', a, 'refresh'), reply('last'), done];
    case '12': return [...(reverse ? [...baseline, ...start('last', a, 'refresh')] : first),
      { op: 'reset', amount: '' }, reply(reverse ? 'last' : 'first'), ...other, reply('other'), done];
    case '13': return [...first, exit, ...start('last', a, 'reopen'), late, reply('last'), done, exit];
    default: throw Error('未知 Swap 用例');
  }
}

// Oracle tracks logical rounds. It does not call any App functions.
function predict(m, a) {
  let accepted = false;
  switch (a.op) {
    case 'input': case 'reopen': case 'refresh': case 'expiry':
      if (m.input !== a.amount) m.shown = null;
      Object.assign(m, { input: a.amount, visible: true, ticket: a.key, waiting: true,
        phase: m.shown ? 'hasQuote' : 'idle', ready: false });
      break;
    case 'begin':
      assert.equal(m.ticket, a.key);
      m.phase = m.shown ? 'staleRefreshing' : 'waiting';
      break;
    case 'reply':
      accepted = m.ticket === a.key;
      if (accepted) {
        m.ticket = null;
        m.waiting = false;
        m.ready = a.result === 'ok';
        m.phase = m.ready ? 'hasQuote' : a.result === 'error' ? 'error' : 'zeroProvider';
        m.shown = m.ready ? [a.key, m.input, a.receive, a.gasUnits / 40] : null;
      }
      break;
    case 'reset': case 'exit':
      if (a.op === 'reset') m.input = a.amount;
      Object.assign(m, { visible: a.op !== 'exit', waiting: false, ready: false, ticket: null, shown: null, phase: 'idle' });
      break;
    case 'review':
      assert.ok(m.ready && m.shown);
      assert.deepEqual(m.shown.slice(1), [a.input, a.receive, a.usd], '核对支付量、接收量和同轮预估费用');
      m.reviewed = true;
      break;
    default: throw Error('未知报价动作');
  }
  return { input: m.input, visible: m.visible, valid: m.input !== '' && m.input !== '0',
    accepted, phase: m.phase, waiting: m.waiting, shown: m.shown, proven: m.ready, eligible: m.ready };
}

function read(r, accepted) {
  const valid = app.isSwapQuoteInputAmountValid({ quoteKind: 'sell', hasTokenPair: true,
    fromTokenAmount: { value: r.input, isInput: true }, toTokenAmount: { value: '', isInput: false } });
  const matches = app.isSwapQuoteRequestForCurrentInput({ ...pair, currentSwapType: 'swap',
    quoteKind: 'sell', fromAmount: r.input, toAmount: '', quoteRequest: r.lock });
  const quoteEventTotalCount = { count: r.event ? Math.max(1, r.list.length) : 0, eventId: r.event };
  const context = { quoteEventTotalCount, quoteEventCompleted: r.complete, quoteLoading: false,
    quoteEventFetching: Boolean(r.event && !r.complete), quoteEventError: r.error };
  const keys = r.list.map(q => app.buildSwapQuoteProviderKey(q));
  const selection = { ...context, currentEventProviderKeys: keys };
  const quotes = app.selectSwapCurrentEventQuotes({ ...selection, quotes: r.list });
  const current = app.selectSwapCurrentQuote({ ...selection, currentEventSortedQuotes: quotes,
    selectionIntent: r.intent });
  const state = app.getSwapQuoteProgressState({ ...context, quoteCurrentSelect: current, previousQuote: r.previous });
  const quote = app.resolveSwapQuoteForDisplay({ phase: state.phase, displayQuote: state.displayQuote });
  const shown = quote ? [quote.eventId, quote.fromAmount, quote.toAmount, quote.fee.estimatedFeeFiatValue] : null;
  const proven = app.isSwapQuoteProvenForCurrentRequest({ ...context, quote, quoteActionLocked: r.active,
    requestMatchesCurrentInput: matches });
  const amountMatches = app.isSwapQuoteInputAmountMatched({ quote: current, fromAmount: r.input, toAmount: '' });
  const isRefreshQuote = r.checkRetry && app.isSwapQuoteManualRefreshRequired({
    shouldRefreshQuote: r.refresh, quoteRequestMatchesCurrentInput: matches,
  });
  const waiting = r.visible && (app.shouldShowSwapQuoteRequestLoading({
    swapType: 'swap', hasCurrentActionableQuote: state.hasActionableQuote && amountMatches,
    hasValidInput: valid, isQuoteRequestStarting: matches && r.active && !r.event,
    quoteEventCompleted: r.complete, quoteRequestMatchesInput: matches,
  }) || app.shouldShowSwapQuoteActionLoading({ ...state, isQuoteEventSettlingForAction: false,
    manualRefreshRequired: Boolean(isRefreshQuote), isWaitingAutoSlippage: false }));
  // This is the quote-side prerequisite, not an observation of a rendered Review button.
  const eligible = Boolean(r.visible && valid && proven && state.hasActionableQuote && amountMatches && !waiting);
  if (r.checkRetry) {
    const unsupported = app.isSwapNoProviderSupportsTrade({ ...context, quote: current,
      zeroProviderQuoteCompleted: app.isSwapZeroProviderQuoteCompleted(context),
      quoteResultPairNoMatch: false, quoteRequestMatchesCurrentInput: matches });
    r.canRetry = !waiting && !unsupported && app.shouldOfferSwapQuoteRefresh({ ...context,
      hasValidQuoteInput: valid, isRefreshQuote, quoteResultNoMatch: false, quoteResultNoMatchDebounced: false });
  }
  r.previous = quote;
  return { input: r.input, visible: r.visible, valid, accepted, phase: state.phase, waiting, shown, proven, eligible };
}

async function observe(r, a) {
  let accepted = false;
  switch (a.op) {
    case 'input': case 'refresh': case 'expiry': case 'reopen': {
      if (a.op === 'expiry') {
        // The scheduler tick is injected. No wall-clock sleeps or inferred Desktop TTL.
        const action = app.resolveSwapQuoteRefreshAction({ automaticRefreshCount: 0, maxAutomaticRefreshCount: 5 });
        assert.equal(action.action, 'autoRequest');
      }
      if (a.op === 'reopen') {
        r.visible = focus.isSwapQuoteTabEffectivelyVisible({ isFocus: true, isHiddenModel: false });
        assert.equal(r.input, a.amount);
      }
      assert.ok(app.validateAmountInput(a.amount, 18));
      r.input = app.truncateDecimalPlaces(a.amount, 18);
      if (r.previous?.fromAmount !== r.input) r.previous = undefined;
      r.lock = { ...pair, type: 'swap', kind: 'sell', protocol: 'Swap', fromTokenAmount: r.input };
      r.requests.set(a.key, r.lock);
      Object.assign(r, { id: a.key, active: true, list: [], event: undefined, complete: false, error: undefined });
      break;
    }
    case 'begin': r.event = a.key; break;
    case 'reply': {
      const params = r.requests.get(a.key);
      assert.ok(params);
      accepted = app.isCurrentQuoteEventParams({ ...pair, currentSwapType: 'swap', currentQuoteRequestId: r.id,
        quoteRequestActive: r.active, quoteRequestId: a.key, fromTokenAmount: r.lock.fromTokenAmount,
        params, tokenPairs: params });
      if (!accepted) break;
      r.active = false;
      r.complete = true;
      if (a.result === 'error') r.error = { message: 'offline quote failed' };
      else if (a.result !== 'empty') {
        const quote = { eventId: a.key, kind: 'sell', info: { provider: 'Swap0x', providerName: '0x' },
          fromAmount: params.fromTokenAmount, fee: { estimatedFeeFiatValue: (a.gasUnits * 2500) / 100000 } };
        if (a.result !== 'missing') quote.toAmount = a.result === 'zero' ? '0' : a.receive;
        Object.assign(quote, { fromTokenInfo: pair.fromToken, toTokenInfo: pair.toToken, protocol: 'Swap' });
        if (a.competitor) {
          // A higher output is first. Only explicit selection should pick 0x.
          r.list.push({ ...quote, info: { provider: 'alternate', providerName: 'Alternate' }, toAmount: a.competitor });
          r.intent = app.buildSwapManualProviderSelectionIntent(quote);
        }
        r.list.push(quote);
      }
      break;
    }
    case 'reset': {
      assert.ok(app.validateAmountInput(a.amount, 18));
      const reset = await resetSwapQuote({ id: r.id, amount: a.amount, previousQuote: r.previous });
      Object.assign(r, { active: reset.active, input: reset.input, list: reset.quotes,
        previous: undefined, event: undefined, complete: false, error: undefined });
      break;
    }
    case 'exit': {
      r.visible = focus.isSwapQuoteTabEffectivelyVisible({ isFocus: false, isHiddenModel: false });
      assert.equal(focus.shouldKeepSwapQuoteAliveOnFocusLoss('Home'), false);
      const keep = preserve.shouldPreserveSwapUserInputAmountOnAccountSwitch({
        fromTokenAmount: { value: r.input, isInput: true },
      });
      if (!keep) r.input = '';
      Object.assign(r, { active: false, event: undefined, list: [], previous: undefined, complete: false });
      break;
    }
    case 'review':
      // Re-read the eligible quote at the boundary. No confirmation UI is mounted.
      assert.ok(r.complete && !r.active);
      break;
    default: throw Error('未知报价读数');
  }
  return read(r, accepted);
}

// A final quote alone is not sufficient evidence of the intended interruption.
function verifyFlow(id, path) {
  const ops = path.map(step => step.op);
  const replies = path.filter(step => step.op === 'reply');
  const order = replies.map(step => step.key).join(' ');
  const checkpoints = {
    '02': (path.some(a => a.op === 'reset' && a.amount === '0') && order === 'first last') ||
      (order === 'first tiny last' && replies[1].result === 'empty'),
    '05': ['other last first', 'first last other'].includes(order),
    '06': replies[0]?.result === 'error' && order === 'last other first retry',
    '07': ['missing', 'zero'].includes(replies[1]?.result) && order === 'first other retryB',
    '08': ops.includes('expiry') && order === 'first last',
    '11': ops.includes('refresh') && !ops.includes('reset') && order === 'first last',
    '12': path.some(a => a.op === 'reset' && a.amount === '') && replies.at(-1)?.key === 'other' &&
      path[ops.indexOf('reset') + 1]?.op === 'reply',
    '13': ops.indexOf('exit') > 0 && ops.indexOf('reopen') > ops.indexOf('exit') && order === 'first last',
  };
  assert.ok(checkpoints[id], '缺少 Swap ' + id + ' 的关键操作');
}

export const quoteCases = Object.entries(descriptions).sort().map(([id, title]) => {
  const variants = id === '02' ? [0, 1, 2].map(wei => ({ wei }))
    : ['05', '06', '07', '12'].includes(id) ? [{ reverse: false }, { reverse: true }] : [{}];
  const available = app && (!['02', '12'].includes(id) || resetSwapQuote) && (id !== '13' || (focus && preserve));
  const spec = available ? {
    name: 'swap-' + id + '-app', paths: samples.map(data => trace(id, data)), predict, observe,
    start: () => ({ model: {}, real: { visible: true, requests: new Map() } }),
    end(m, r, path) {
      assert.ok(m.reviewed && path.at(-1).op === (id === '13' ? 'exit' : 'review'));
      assert.equal(r.active, false);
      verifyFlow(id, path);
    },
  } : null;
  return { id, title, spec, examples: variants.map(v => trace(id, { ...fixed, ...v })) };
});

if (['01', '03', '04', '09', '10'].some(needs)) {
  const { routineCases } = await import('./swap-routine.mjs');
  quoteCases.push(...routineCases({ app, pair, equalTokenNoCaseSensitive, resetSwapQuote,
    predict, observe, read, fixed, samples }));
  quoteCases.sort((a, b) => a.id.localeCompare(b.id));
}
