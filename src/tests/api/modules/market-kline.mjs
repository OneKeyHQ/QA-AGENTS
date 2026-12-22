import { NETWORKS } from '../swap/data/fixtures.mjs';
import { define, object, count, decimal, failed, passed, empty } from './checks.mjs';
import { panelTokens } from './market-panel-tokens.mjs';

// Follow the client's period selector (market-rules §5.1), not the broader
// OpenAPI enum. Keep the original IDs even when the display order changes.
const periods = [
  ['013', '1m', 60], ['015', '5m', 300], ['016', '15m', 900], ['017', '30m', 1800],
  ['003', '1H', 3600], ['019', '4H', 14400],
  ['023', '1D', 86400], ['025', '1W', 604800], ['026', '1M', null],
];
const usdc = { label: 'Solana', symbol: 'USDC', networkId: NETWORKS.solana.id, tokenAddress: NETWORKS.solana.usdc };
const day = 86400;
// OpenAPI specifies Unix seconds but no candle time zone. The same UTC
// instant must be on one consistent calendar grid for the entire series.
const offsets = [0, 8 * 3600];

function closedWindow(interval, seconds, span) {
  const now = new Date();
  let first, end;
  if (interval === '1M') {
    const monthStart = delta => Math.min(...offsets.map(offset => {
      const local = new Date(now.getTime() + offset * 1000);
      return Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + delta, 1) / 1000 - offset;
    }));
    first = monthStart(-12);
    end = monthStart(0);
  } else {
    // Leave a full week behind when the server's first weekday is unspecified.
    const unit = Math.min(seconds, day);
    end = Math.min(...offsets.map(offset =>
      Math.floor((now.getTime() / 1000 + offset) / unit) * unit - offset));
    if (interval === '1W') end -= seconds;
    first = end - (span ?? 12 * seconds);
  }
  return { timeFrom: String(first), timeTo: String(end - 1) };
}

// Long-form OHLC fields are decimal strings. Never lose the last significant
// digit when comparing near-equal prices via an intermediate JS Number.
function above(a, b) {
  const [ai, af = ''] = a.split('.'), [bi, bf = ''] = b.split('.');
  const whole = Math.max(ai.length, bi.length), places = Math.max(af.length, bf.length);
  return ai.padStart(whole, '0') + af.padEnd(places, '0') >
    bi.padStart(whole, '0') + bf.padEnd(places, '0');
}

function candles(data, query, target, seconds, span) {
  const { networkId, tokenAddress, interval } = target;
  const { points, total } = data;
  if (!object(data) || !Array.isArray(points) || !count(total) || total < points.length) {
    return failed('K 线数据结构或总数异常');
  }
  const from = Number(query.timeFrom), to = Number(query.timeTo);
  const sameAddress = value => value === tokenAddress || (networkId.startsWith('evm--') &&
    typeof value === 'string' && value.toLowerCase() === tokenAddress.toLowerCase());
  if (query.interval !== interval || query.networkId !== networkId || !sameAddress(query.tokenAddress) ||
      !count(from) || !count(to) || from >= to ||
      (span !== undefined && to - from + 1 !== span) ||
      ('tokenAddress' in data && !sameAddress(data.tokenAddress)) ||
      ['networkId','interval'].some(key => key in data && data[key] !== query[key])) {
    return failed('K 线网络、代币、周期或时间窗口不匹配');
  }
  if (!points.length) return total ? failed('K 线总数与空列表矛盾') : empty(interval + ' 已收盘区间无 K 线数据');
  let previous, compact, grids = offsets;
  for (const p of points) {
    if (!object(p) || ('t' in p) === ('time' in p)) return failed('K 线时间字段缺失或冲突');
    // Client compact numbers and OpenAPI long-form strings are distinct layouts.
    compact ??= 't' in p;
    if (compact !== ('t' in p)) return failed('同一批 K 线混用两种字段格式');
    const t = compact ? p.t : p.time;
    if (!count(t) || t < from || t > to || (previous !== undefined && t <= previous)) {
      return failed('K 线时间越界、倒序或重复');
    }
    // Sparse trading may leave gaps. Never require a point for every bucket.
    grids = grids.filter(offset => interval === '1M'
      ? (t + offset) % day === 0 && new Date((t + offset) * 1000).getUTCDate() === 1
      : (t + offset) % Math.min(day, seconds) === 0);
    if (!grids.length || (seconds && previous !== undefined && (t - previous) % seconds)) {
      return failed('K 线时间未按所选周期对齐');
    }
    previous = t;
    const prices = compact ? [p.o,p.h,p.l,p.c,p.v] : [p.open,p.high,p.low,p.close,p.volume];
    if (!prices.every(compact ? Number.isFinite : decimal)) return failed('K 线价格或成交量格式异常');
    const [open,high,low,close,volume] = prices;
    const greater = compact ? (a,b) => a>b : above;
    if ((compact ? low <= 0 || volume < 0 : !/[1-9]/.test(low)) || greater(open,high) ||
        greater(close,high) || greater(low,open) || greater(low,close)) {
      return failed('K 线开高低收关系或成交量异常');
    }
  }
  return passed('已核对 ' + interval + ' 已收盘 K 线的时间、开高低收和成交量');
}

function klineCase(id, { label, symbol, networkId, tokenAddress }, interval, span) {
  const [, , seconds] = periods.find(([, key]) => key === interval);
  const target = { networkId, tokenAddress, interval };
  return define(
    'API-MARKET-' + id, 'market', label + ' ' + symbol + ' 已收盘 K 线 · ' + interval,
    '/utility/v2/market/token/kline', () => ({ ...target, ...closedWindow(interval, seconds, span) }), 7554032,
    (data, query) => candles(data, query, target, seconds, span),
  );
}

export const cases = periods.map(([id, interval]) => klineCase(id, usdc, interval));

// Market API c418aac361. Preserve the panel's token order, including its
// wrapped-native contracts. Each query ends before the open candle.
const sample = symbol => panelTokens.find(t => t.symbol === symbol);
const opWeth = '0x4200000000000000000000000000000000000006';
const hourly = [
  sample('TRUMP'),
  { label: 'Solana', symbol: 'SOL', networkId: 'sol--101', tokenAddress: 'So11111111111111111111111111111111111111112' },
  { label: 'BSC', symbol: 'BNB', networkId: 'evm--56', tokenAddress: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c' },
  { label: 'Ethereum', symbol: 'LINK', networkId: 'evm--1', tokenAddress: '0x514910771AF9Ca656af840dff83E8264EcF986CA' },
  { label: 'Ethereum', symbol: 'ETH', networkId: 'evm--1', tokenAddress: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' },
  sample('AERO'),
  { label: 'Base', symbol: 'ETH', networkId: 'evm--8453', tokenAddress: opWeth },
  sample('AAVE'),
  { label: 'Arbitrum', symbol: 'ETH', networkId: 'evm--42161', tokenAddress: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' },
  sample('JOE'),
  { label: 'Avalanche', symbol: 'AVAX', networkId: 'evm--43114', tokenAddress: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7' },
  sample('VELO'),
  { label: 'Optimism', symbol: 'ETH', networkId: 'evm--10', tokenAddress: opWeth },
];
const spans = { '1m': 7200, '15m': day, '1H': 7 * day, '4H': 14 * day, '1D': 90 * day, '1W': 365 * day };
function panelCase(id, asset, interval, ...refs) {
  const tc = klineCase(id, asset, interval, spans[interval]);
  tc.panelRefs = Object.freeze(refs);
  return tc;
}

// The panel includes TRUMP 1H in both groups. Keep both references but
// schedule one GET. Do not spread the case object: query is a live getter.
export const panelKlines = [
  ...hourly.map((asset, i) => panelCase(301 + i, asset, '1H',
    'MARKET-KLINE-' + String(i + 1).padStart(3, '0'), ...(i === 0 ? ['MARKET-KLINE-INT-003'] : []))),
  panelCase(314, hourly[0], '1m', 'MARKET-KLINE-INT-001'),
  panelCase(315, hourly[0], '15m', 'MARKET-KLINE-INT-002'),
  panelCase(316, hourly[0], '4H', 'MARKET-KLINE-INT-004'),
  panelCase(317, hourly[0], '1D', 'MARKET-KLINE-INT-005'),
  panelCase(318, hourly[0], '1W', 'MARKET-KLINE-INT-006'),
];
