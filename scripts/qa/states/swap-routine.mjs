// The five routine Desktop cases share the quote model and its generated market data.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { buildPreview } from './swap-review.mjs';
import { swapFields } from './swap-fields.mjs';

const selected = process.env.QA_STATE_MODEL;
const needs = id => !selected || selected === 'swap-' + id + '-app';
const maxSwapQuote = needs('03') && (await import('./swap-max.mjs')).maxSwapQuote;
const failSwapRequest = needs('09') && (await import('./swap-retry.mjs')).failSwapRequest;
const returns = ['03', '04', '10'];
const createCancellation = returns.some(needs) && (await import('./swap-cancel.mjs')).createSwapCancellation;

const cases = {
  '01': '指定 0x 与原生 ETH 确认步骤', '03': '连续 Max 只预留一次 Gas',
  '04': '改填与清空后整串输入同额，分别确认', '09': '首次询价启动失败后重试',
  '10': '两轮确认取消与延迟清理',
};
const eth = wei => wei === 0n ? '0' : '0.' + String(wei).padStart(18, '0').replace(/0+$/, '');
const maxSample = { balance: 20_000_000_000_000_000n, reserve: 1_000_000_000_000_000n };
const balances = fc.record({
  balance: fc.bigInt({ min: maxSample.balance, max: 50_000_000_000_000_000n }),
  reserve: fc.bigInt({ min: 0n, max: 2_000_000_000_000_000n }),
});

function trace(id, { a, b, gas, offset, reverse }, { balance, reserve } = maxSample) {
  const price = n => ((n + offset) / 100).toFixed(2);
  const round = (key, amount, cents, extra, options = {}) => [
    { op: 'input', key, amount, ...options }, { op: 'begin', key },
    { op: 'reply', key, result: 'ok', receive: price(cents), gasUnits: gas + extra },
  ];
  const first = round('first', a, 2510, 0);
  const other = round('other', b, 1230, -2, { typed: true });
  const preview = { op: 'preview' }, cancel = { op: 'cancel' }, drain = { op: 'drain' };
  switch (id) {
    case '01':
      first[2].competitor = price(2610);
      return [...first, preview];
    case '03':
      return [...first, ...round('max', eth(balance - reserve), 4750, 1, {
        op: 'max', balance: eth(balance), reserveGas: eth(reserve),
      }), preview, cancel, drain];
    case '04':
      return [...first, ...other, preview, cancel, drain, { op: 'reset', amount: '' },
        ...round('pasted', b, reverse ? 1230 : 1247, 3, { typed: false }), preview, cancel, drain];
    case '09':
      return [first[0], { op: 'fail' }, ...round('retry', a, 2560, 2), preview];
    case '10':
      return [...first, preview, cancel, ...(reverse ? [] : [drain]), ...other, preview,
        ...(reverse ? [drain] : []), cancel, drain];
  }
}

function expectedReview(m) {
  assert.ok(m.ready && m.shown && !m.waiting && !m.dialog.open);
  const [event, pay, receive, usd] = m.shown;
  assert.ok(pay === m.input && Number(receive) > 0 && usd > 0);
  m.reviews.push(event);
  Object.assign(m.dialog, { open: true, amount: pay });
  return { event, pay, receive, usd, type: 'swap', network: ['evm--1', 'evm--1'],
    pair: ['ETH', 'USDC'], contracts: ['', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'], native: true,
    provider: ['Swap0x', '0x'], feeLevel: true, steps: [['send_tx', 'ready']] };
}

function actualReview(r) {
  const state = buildPreview({ input: r.input, receive: r.receive, quote: r.previous });
  const { preSwapData: data, steps, quoteResult } = state;
  r.dialog?.open(state);
  return { event: quoteResult.eventId, pay: data.fromTokenAmount, receive: data.toTokenAmount,
    usd: data.fee?.estimatedFeeFiatValue, type: data.swapType,
    network: [data.fromToken.networkId, data.toToken.networkId], pair: [data.fromToken.symbol, data.toToken.symbol],
    contracts: [data.fromToken.contractAddress, data.toToken.contractAddress?.toLowerCase()], native: data.fromToken.isNative,
    provider: [data.providerInfo.provider, data.providerInfo.providerName], feeLevel: data.supportNetworkFeeLevel,
    steps: steps.map(step => [step.type, step.status]) };
}

const expectedRounds = { '01': ['first'], '03': ['max'], '04': ['other', 'pasted'], '09': ['retry'], '10': ['first', 'other'] };

// A coherent last quote can still mask a dropped action or an ineffective fixture.
function verifyRoutine(id, path) {
  const [a, b, paste] = path.filter(s => s.op === 'input' || s.op === 'max');
  const [first, other, last] = path.filter(s => s.op === 'reply');
  switch (id) {
    case '01':
      assert.ok(Number(first.competitor) > Number(first.receive));
      break;
    case '03':
      assert.ok(b.op === 'max' && Number(b.amount) > 0);
      break;
    case '04': {
      const reset = path.findIndex(s => s.op === 'reset' && s.amount === '');
      assert.ok(reset > 0 && path[reset + 1] === paste && path[reset - 1].op === 'drain');
      assert.ok(b.typed === true && paste.typed === false && a.amount !== b.amount && b.amount === paste.amount);
      assert.notEqual(other.gasUnits, last.gasUnits);
      break;
    }
    case '09':
      assert.ok(path[1].op === 'fail' && path[2] === b && a.amount === b.amount);
      break;
    case '10':
      assert.ok(a.amount !== b.amount && first.receive !== other.receive && first.gasUnits !== other.gasUnits);
      assert.equal(path.filter(s => s.op === 'cancel').length, 2);
      break;
  }
}

export function routineCases({ app, pair, equalTokenNoCaseSensitive, resetSwapQuote, predict, observe, read, fixed, samples }) {
  return Object.entries(cases).filter(([id]) => needs(id)).map(([id, title]) => {
    const cancel = returns.includes(id);
    const available = app && swapFields && buildPreview && (!cancel || createCancellation) &&
      (id !== '03' || maxSwapQuote) && (id !== '04' || resetSwapQuote) && (id !== '09' || failSwapRequest);
    const spec = available ? {
      name: 'swap-' + id + '-app',
      paths: id === '03' ? fc.tuple(samples, balances).map(([s, funds]) => trace(id, s, funds))
        : samples.map(s => trace(id, s)),
      start: () => ({
        model: { reviews: [], dialog: { open: false, pending: 0, amount: null } },
        real: { visible: true, checkRetry: id === '09', requests: new Map(), dialog: cancel ? createCancellation() : null },
      }),
      predict(m, a) {
        const dialog = m.dialog;
        if (a.op === 'preview') return { review: expectedReview(m), dialog: cancel ? dialog : undefined };
        if (a.op === 'cancel') {
          assert.ok(dialog.open);
          dialog.open = false;
          dialog.pending++;
          return dialog;
        }
        if (a.op === 'drain') {
          assert.equal(dialog.pending, 1);
          if (!dialog.open) dialog.amount = null;
          dialog.pending = 0;
          return dialog;
        }
        assert.ok(!dialog.open);
        if (a.op === 'fail') {
          assert.ok(m.waiting && !m.shown && m.ticket === 'first');
          Object.assign(m, { ticket: null, waiting: false, phase: 'zeroProvider' });
          return { input: m.input, visible: true, valid: true, accepted: false, phase: m.phase,
            waiting: false, shown: null, proven: false, eligible: false, retry: true };
        }
        const result = predict(m, a.op === 'max' ? { ...a, op: 'input' } : a);
        if (id === '09') result.retry = false;
        return result;
      },
      async observe(r, a) {
        if (a.op === 'preview') {
          assert.ok(read(r, false).eligible, '本轮报价不可确认');
          return { review: actualReview(r), dialog: r.dialog?.read() };
        }
        if (a.op === 'cancel' || a.op === 'drain') {
          r.dialog[a.op]();
          return r.dialog.read();
        }
        if (a.op === 'fail') {
          Object.assign(r, failSwapRequest({ id: r.id }));
          const result = read(r, false);
          return { ...result, retry: r.canRetry };
        }
        if (a.op === 'max') {
          const result = maxSwapQuote({ balance: a.balance, reserveGas: a.reserveGas });
          assert.deepEqual(result, { input: a.amount, repeated: a.amount, sufficient: true });
          a = { ...a, op: 'input', amount: result.repeated };
        } else if (a.op === 'input' || a.op === 'reset') {
          if (a.key === 'retry') assert.ok(r.canRetry);
          r.refresh = false;
          a.amount = swapFields.pay({ ...a, fromToken: pair.fromToken });
          if (r.previous && a.amount !== r.input)
            assert.equal(app.isSwapQuoteInputAmountMatched({ quote: r.previous, fromAmount: a.amount, toAmount: '' }), false);
        }
        const result = await observe(r, a);
        if (result.eligible) {
          r.receive = swapFields.receive({ ...pair, quote: r.previous, equalTokenNoCaseSensitive });
          assert.equal(r.receive, a.receive, '接收框须取本轮报价');
        }
        if (r.checkRetry) result.retry = r.canRetry;
        return result;
      },
      end(m, r, path) {
        assert.deepEqual(m.reviews, expectedRounds[id]);
        assert.equal(path.at(-1).op, cancel ? 'drain' : 'preview');
        if (cancel) assert.deepEqual(r.dialog.read(), { open: false, amount: null, pending: 0 });
        verifyRoutine(id, path);
      },
    } : null;
    const variants = ['04', '10'].includes(id) ? [false, true] : [false];
    const examples = variants.map(reverse => trace(id, { ...fixed, reverse }));
    if (id === '03') {
      for (const reserve of [0n, maxSample.reserve - 1n, maxSample.reserve + 1n])
        examples.push(trace(id, fixed, { ...maxSample, reserve }));
      // A legitimate Max press can write the same value as the existing input.
      examples.push(trace(id, { ...fixed, a: '0.01899' }, { ...maxSample, reserve: 1_010_000_000_000_000n }));
    }
    return { id, title, spec, examples };
  });
}
