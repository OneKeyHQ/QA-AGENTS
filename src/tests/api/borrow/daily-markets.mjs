import { createHash } from 'node:crypto';

const SCOPE = { networkId: 'sol--101', provider: 'kamino' };
const MAX_MARKETS = 5;
const text = value => typeof value === 'string' && !!value.trim();
// Match the reader's Base58 guard without folding case. Reserves are never sent.
const marketKey = value => typeof value === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
const reserveKey = value => text(value) && !/[\s{}?&#=]/.test(value);
const failed = reason => ({ status: 'failed', reason });
const blocked = (id, reason) => ({ id, status: 'blocked', reason, attempts: 0 });
const unavailable = reason => ({ status: 'blocked', reason, halt: true });
const missing = reason => ({ status: 'blocked', reason, refresh: true });

function selectMarkets(data, target) {
  const items = data?.markets;
  if (!Array.isArray(items) || items.some(m => !text(m?.provider) || !text(m.networkId))) {
    return failed('市场目录结构异常');
  }
  const addresses = new Set();
  for (const item of items) {
    if (Object.hasOwn(item, 'network') && item.network?.networkId !== item.networkId) {
      return failed('市场目录内外网络标识不一致');
    }
    if (item.provider !== SCOPE.provider || item.networkId !== SCOPE.networkId) continue;
    if (!text(item.name) || !marketKey(item.marketAddress)) return failed('市场名称或地址无效');
    if (addresses.has(item.marketAddress)) return failed('市场地址重复');
    addresses.add(item.marketAddress);
  }
  if (target && !addresses.has(target)) return missing('目录中缺少指定市场');
  if (!addresses.size) return { status: 'blocked', reason: '未找到目标网络和协议的市场' };
  // Stable order even if the service reorders markets between checks.
  const selected = target ? [target] : [...addresses].sort();
  return { status: 'passed', reason: `已匹配 ${selected.length} 个市场`, selected };
}

// An echo is optional. Check only market and reserve identity fields, not unrelated
// addresses or networks inside links, promotional content or rewards.
function matchesScope(entry, expected) {
  const sources = [entry, entry?.network, entry?.market, entry?.market?.network, entry?.token];
  return sources.every(source => source == null || Object.keys(expected).every(key =>
    !Object.hasOwn(source, key) || source[key] === expected[key]));
}

function checkReserves(body, expected, target) {
  const { data } = body;
  if (!data?.overview || typeof data.overview !== 'object' || Array.isArray(data.overview)) {
    return failed('储备概览结构异常');
  }
  const matches = entry => matchesScope(entry, expected);
  if (![body, data, data.overview].every(matches)) return failed('储备响应与请求的市场、网络或协议不一致');
  // Empty lists are valid for anonymous queries. Supply and borrow can share a reserve.
  for (const group of ['supply', 'borrow', 'supplied', 'borrowed']) {
    if (!matches(data[group])) return failed('储备分组与请求的市场、网络或协议不一致');
    const assets = data[group]?.assets;
    if (group === 'supplied' || group === 'borrowed') {
      if (Array.isArray(assets) && !assets.every(matches)) return failed('持仓与请求的市场、网络或协议不一致');
      continue;
    }
    if (!Array.isArray(assets)) return failed('储备列表结构异常');
    const seen = new Set();
    for (const asset of assets) {
      if (!matches(asset)) return failed('资产与请求的市场、网络或协议不一致');
      if (!reserveKey(asset?.reserveAddress)) return failed('储备地址无效');
      if (seen.has(asset.reserveAddress)) return failed('同一列表储备地址重复');
      seen.add(asset.reserveAddress);
    }
  }
  if (target && !data.supply.assets.some(asset => asset.reserveAddress === target)) {
    return missing('存入列表缺少指定储备');
  }
  return { status: 'passed', reason: target ? '已匹配指定存入储备' : '已核对存入和借入储备目录' };
}

async function query(get, endpoint, params, inspect) {
  let response;
  try {
    response = await get(endpoint, { ...params });
  } catch (error) {
    if (error?.code === 'TIMEOUT') return unavailable('请求超时');
    if (error?.code === 'NETWORK') return unavailable('网络不可达');
    return failed('查询执行异常');
  }
  const { status, body } = response ?? {};
  if ([401, 403, 429].includes(status)) {
    return unavailable(status === 429 ? '接口限流' : '访问被拒绝');
  }
  if (status !== 200) return failed('接口响应状态异常');
  if (!Number.isFinite(body?.code)) return failed('响应或业务码无效');
  if (body.code === 20344) return unavailable('业务限频，code=20344');
  if (body.code !== 0) return failed('业务码非零');
  return inspect(body);
}

// Refresh only an explicitly named target missing from an otherwise valid directory.
// Project just the public fields so the addresses never reach reports.
export function createMarketChecks(get, { marketAddress, reserveAddress } = {},
  { stopped = new Map(), shouldStop = () => false } = {}) {
  async function check(id, read) {
    if (shouldStop()) return { row: blocked(id, '本轮已停止，未查询') };
    if (stopped.has('earn')) return { row: blocked(id, 'Earn 服务已暂停，' + stopped.get('earn')) };
    const first = await read();
    const refresh = first.refresh && !shouldStop();
    const result = refresh ? await read() : first;
    const row = { id, status: result.status, reason: result.reason, attempts: refresh ? 2 : 1 };
    if (refresh) row.firstReason = first.reason;
    if (result.halt) stopped.set('earn', result.reason);
    return { row, selected: result.selected };
  }

  // Share only the current round's directory, including a failed lookup.
  let directory;
  function markets() {
    if ((marketAddress !== undefined && !marketKey(marketAddress)) ||
        (reserveAddress !== undefined && !reserveKey(reserveAddress))) {
      return { row: blocked('BORROW-01', '目标地址配置无效') };
    }
    return directory ??= check('BORROW-01', () =>
      query(get, 'markets', {}, body => selectMarkets(body.data, marketAddress)));
  }

  async function reserves() {
    const { selected } = await markets();
    if (!selected) return [blocked('BORROW-03', '前置市场未确认')];
    if (reserveAddress && selected.length > 1) {
      return [blocked('BORROW-03', '多个市场，请指定目标市场后再筛选储备')];
    }
    const rows = [];
    for (const current of selected.slice(0, MAX_MARKETS)) {
      const id = marketAddress ? 'BORROW-03'
        : 'BORROW-03-' + createHash('sha256').update(current).digest('hex').slice(0, 12);
      const params = { ...SCOPE, marketAddress: current };
      const result = await check(id, () => query(get, 'reserves', params,
        body => checkReserves(body, params, reserveAddress)));
      rows.push(result.row);
    }
    if (selected.length > MAX_MARKETS) {
      rows.push(blocked('BORROW-COVERAGE', `已达单轮上限，另有 ${selected.length - MAX_MARKETS} 个市场未覆盖`));
    }
    return rows;
  }
  return { markets: async () => (await markets()).row, reserves };
}

export async function runDailyMarkets(get, pins, options) {
  const checks = createMarketChecks(get, pins, options);
  return [await checks.markets(), ...await checks.reserves()];
}
