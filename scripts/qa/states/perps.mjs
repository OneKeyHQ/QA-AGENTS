// Controlled form snapshots, real Desktop QA checks. No trading, price feed or browser.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { appFunctions } from './app.mjs';
import { readCachedCatalog } from '../../../src/tests/shared/perps/catalog-cache.mjs';
import { instrumentBoundaryReady } from '../../../src/tests/shared/perps/instrument-readiness.mjs';
import { assertAdvancedFormReset, assertReturnToStandard } from '../../../src/tests/shared/perps/form-mode-evidence.mjs';
import { assertMinimumToastDisplay, minimumToastAmount } from '../../../src/tests/shared/perps/minimum-toast.mjs';
import { restoreFormBaseline } from '../../../src/tests/shared/perps/form-restoration.mjs';

const advanced = {
  市价止盈止损: ['trigger', 'market'], 限价止盈止损: ['trigger', 'limit'],
  分段委托: ['scale', 'limit'], 分时委托: ['twap', 'market'],
};
const original = { coin: 'BTC', type: 'limit', orderMode: 'standard', size: '0.125', price: '71500', side: 'long' };
const correction = quote => [{ op: 'small', ...quote }, { op: 'fill' }];
function route({ coin, reverse, replace, quote, extra, side, target, standard }) {
  const commit = reverse ? ['form', 'native'] : ['native', 'form'];
  return [
    { op: 'catalog', replace, coin }, { op: 'ticker', coin }, ...commit.map(op => ({ op, coin })),
    ...correction({ ...quote, unit: 'token' }), ...correction(quote), ...extra.flatMap(correction),
    { op: 'populate', side }, { op: 'advanced', target }, { op: 'standard', target: standard },
    { op: 'ticker', coin: 'BTC' }, ...commit.map(op => ({ op, coin: 'BTC' })),
    // A late previous-market form must make the boundary unreadable again.
    { op: 'form', coin }, { op: 'form', coin: 'BTC' }, { op: 'restore' },
  ];
}
const quote = fc.record({ price: fc.integer({ min: 500, max: 5000 }), leverage: fc.constantFrom(1, 5, 20),
  unit: fc.constantFrom('usd', 'margin')});
const example = route({ coin: 'ETH', reverse: true, replace: true, side: 'short', target: '限价止盈止损',
  standard: '市价单', quote: { price: 3200, leverage: 20, unit: 'margin' }, extra: []});

// Ordinary perpetual orders only (§8). Four places are a synthetic input step.
// Compute whole lots first, then round up cents. TWAP and scale are mode checks only.
function minimum({ price, leverage, unit }, coin) {
  const lots = Math.ceil(10 * 10000 / price);
  if (unit === 'token') return (lots / 10000).toFixed(4) + ' ' + coin;
  const cents = Math.ceil(lots * price / (100 * (unit === 'margin' ? leverage : 1)));
  return '$' + (cents / 100).toFixed(2);
}

function predict(m, a) {
  switch (a.op) {
    case 'catalog': return { loads: 2, retained: a.replace, catalog: a.coin };
    case 'ticker': case 'native': case 'form':
      m[a.op] = a.coin;
      m.ready = m.native === m.ticker && m.form === m.ticker;
      return { ready: m.ready, coin: m.ticker };
    case 'small':
      assert.ok(m.ready && m.mode === 'standard');
      m.label = minimum(a, m.ticker);
      return { label: m.label, below: true };
    case 'fill':
      assert.ok(m.label);
      m.size = String(Number.parseFloat(m.label.replace('$', '')));
      m.label = null;
      return { size: m.size, below: false };
    case 'populate':
      m.side = a.side;
      return { coin: m.ticker, size: m.size, side: m.side, bbo: true, tpsl: true };
    case 'advanced': case 'standard':
      m.mode = a.op;
      return { coin: m.ticker, size: m.size, side: m.side, bbo: false, tpsl: false, tab: a.target };
    case 'restore':
      assert.ok(m.ready && m.ticker === 'BTC' && m.mode === 'standard' && !m.label);
      m.restored = true;
      return { ...original };
    default: throw Error('未知 Perps 操作');
  }
}

// Two readers share one pending catalog. Drop it to simulate a forced refresh,
// or let the rejection evict it. A late rejection cannot evict the fresh read.
async function catalog(a) {
  const cache = new WeakMap(), page = {}, old = Promise.withResolvers();
  let loads = 0;
  const load = () => readCachedCatalog(cache, page, () => ++loads === 1 ? old.promise : a.coin);
  const first = load();
  assert.equal(load(), first);
  if (a.replace) {
    cache.delete(page);
    await load();
  }
  old.reject(Error('offline'));
  await assert.rejects(first, /offline/);
  const retained = cache.has(page);
  const current = await load();
  return { loads, retained, catalog: current };
}

const summary = d => ({ coin: d.coin, size: d.size, side: d.side, bbo: !!d.bboPriceMode, tpsl: d.hasTpsl });
async function observe(r, a) {
  const d = r.draft;
  switch (a.op) {
    case 'catalog': return catalog(a);
    case 'ticker': case 'native': case 'form': {
      if (a.op === 'ticker') r.header = a.coin;
      if (a.op === 'native') r.state.native = [a.coin];
      if (a.op === 'form') {
        d.coin = a.coin;
        r.state.instruments = [{ mode: 'perp', coin: a.coin }];
      }
      return { ready: instrumentBoundaryReady(r.state, r.header + 'USDC'), coin: r.header };
    }
    case 'small': {
      const p = BigInt(a.price), lots = (100000n + p - 1n) / p;
      const divisor = a.unit === 'margin' ? BigInt(a.leverage) : 1n;
      const cents = (lots * p + 100n * divisor - 1n) / (100n * divisor);
      const label = a.unit === 'token' ? '0.' + String(lots).padStart(4, '0') + ' ' + d.coin
        : '$' + cents / 100n + '.' + String(cents % 100n).padStart(2, '0');
      const text = '仓位大小必须至少 ' + label + '\n填入最小金额';
      assertMinimumToastDisplay(text, minimum(a, d.coin));
      r.input = minimumToastAmount(text, a.unit, d.coin);
      r.lots = lots; r.price = p; r.divisor = divisor; r.unit = a.unit;
      return { label, below: (lots - 1n) * p < 100000n };
    }
    case 'fill': {
      d.size = r.input;
      const [whole, part = ''] = d.size.split('.');
      const units = BigInt(whole + part.padEnd(4, '0'));
      const lots = r.unit === 'token' ? units : units * r.divisor / r.price;
      assert.ok(lots >= r.lots);
      r.input = null;
      return { size: d.size, below: lots * r.price < 100000n };
    }
    case 'populate':
      Object.assign(d, { side: a.side, sizeInputMode: 'manual', sizePercent: 0, price: String(r.price),
        hasTpsl: true, bboPriceMode: { type: 'queue' }, tpValue: '120', slValue: '80',
        tpTriggerPx: '120', slTriggerPx: '80', tpGainPercent: '5', slLossPercent: '6', tpType: 'percent', slType: 'percent' });
      return summary(d);
    case 'advanced': {
      const [orderMode, type] = advanced[a.target];
      r.draft = { ...d, orderMode, type, hasTpsl: false, bboPriceMode: null, tpValue: '', slValue: '',
        tpTriggerPx: '', slTriggerPx: '', tpGainPercent: '', slLossPercent: '', tpType: 'price', slType: 'price' };
      assertAdvancedFormReset(d, r.draft, a.target);
      return { ...summary(r.draft), tab: a.target };
    }
    case 'standard':
      r.draft = { ...d, orderMode: 'standard', type: a.target === '市价单' ? 'market' : 'limit' };
      assertReturnToStandard(d, r.draft, a.target);
      return { ...summary(r.draft), tab: a.target };
    case 'restore':
      await restoreFormBaseline(original, x => { r.draft = structuredClone(x); }, () => r.draft);
      return { ...r.draft };
    default: throw Error('未知 Perps 操作');
  }
}

export const perps = {
  name: 'perps', example,
  paths: fc.record({ coin: fc.constantFrom('ETH', 'SOL'), reverse: fc.boolean(), replace: fc.boolean(),
    quote, extra: fc.array(quote, { maxLength: 3 }), side: fc.constantFrom('long', 'short'),
    target: fc.constantFrom(...Object.keys(advanced)), standard: fc.constantFrom('市价单', '限价单') }).map(route),
  start: () => ({ model: { ticker: 'BTC', form: 'BTC', native: 'BTC', mode: 'standard' },
    real: { draft: { ...original }, header: 'BTC', state: { instruments: [{ mode: 'perp', coin: 'BTC' }], native: ['BTC'], spot: [] } } }),
  predict, observe,
  end(m, r) { assert.ok(m.restored && !r.input); assert.deepEqual(r.draft, original); },
  probes: [
    { label: '旧目录失败误删新缓存', at: 0, mutate: x => ({ ...x, retained: false }) },
    { label: '标题先切换就误判表单就绪', at: 1, mutate: x => ({ ...x, ready: true }) },
    { label: '币种提示沿用旧市场', at: 4, mutate: x => ({ ...x, label: x.label.replace('ETH', 'BTC') }) },
    { label: '切到高级模式仍保留最优价', at: 9, mutate: x => ({ ...x, bbo: true }) },
  ],
};

// SizeInput.tsx checks this guard when the reference price changes (OK-58621).
// Only the skip decision is App code. Edits and a prior conversion are controlled.
const app = appFunctions('packages/kit/src/views/Perp/components/TradingPanel/inputs/sizeInputConversion.ts',
  ['canSkipPerpsSizePriceConversion']);
function priceChanges(unit, amount, switches) {
  const other = unit === 'usd' ? 'margin' : 'usd';
  return [
    { op: 'pending', unit, amount: String(amount) }, { op: 'switch', unit: other },
    ...switches.map(unit => ({ op: 'switch', unit })), { op: 'switch', unit },
    { op: 'converted', value: '0.5' }, { op: 'switch', unit: 'token' }, { op: 'clear' },
  ];
}
export const perpsApp = !app ? null : {
  name: 'perps-app', start: () => ({ model: {}, real: {} }),
  example: priceChanges('usd', 250, []),
  end(m, r) {
    assert.ok(m.pending === null && !m.token);
    assert.deepEqual([r.tokenValue, r.usdAmount, r.marginAmount], ['', '', '']);
  },
  paths: fc.tuple(fc.constantFrom('usd', 'margin'), fc.integer({ min: 1, max: 10000 }),
    fc.array(fc.constantFrom('usd', 'token', 'margin'), { maxLength: 6 })).map(args => priceChanges(...args)),
  predict(m, a) {
    if (a.unit) m.selected = a.unit;
    if (a.op === 'pending') m.pending = a.unit;
    if (a.op === 'converted') m.token = true;
    if (a.op === 'clear') { m.pending = null; m.token = false; }
    return { recalculate: !!m.token || m.selected === m.pending };
  },
  observe(r, a) {
    if (a.op === 'pending' || a.op === 'clear') Object.assign(r, { tokenValue: '', usdAmount: '', marginAmount: '' });
    if (a.unit) r.inputMode = a.unit;
    if (a.op === 'pending') r[a.unit + 'Amount'] = a.amount;
    if (a.op === 'converted') r.tokenValue = a.value;
    return { recalculate: !app.canSkipPerpsSizePriceConversion(r) };
  },
  probes: [
    { label: '价格补齐却跳过待换算金额', at: 0, mutate: () => ({ recalculate: false }) },
    { label: '错误沿用非当前单位的输入', at: 1, mutate: () => ({ recalculate: true }) },
    { label: '清空后旧值仍触发换算', at: 5, mutate: () => ({ recalculate: true }) },
  ],
};
