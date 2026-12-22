import { isDeepStrictEqual } from 'node:util';
import { CHANNELS, pairCases, SMOKE_CHANNELS } from './swap/data/channels.mjs';
import { isQuoteUnavailableMessage, isUnsupportedPairMessage } from './swap/lib/skip.mjs';

const failed = reason => ({ status: 'failed', reason });
const skipped = (reason, refresh = false) => ({ status: 'skipped', reason, refresh });
const blocked = reason => ({ status: 'blocked', reason });

// Independent of the mutable smoke registry. One daily run checks this exact
// sell pair and these providers together, or sends no request at all.
const plan = [
  { id: '0x-ethereum-native-usdc', channel: '0x', provider: 'Swap0x' },
  { id: '1inch-ethereum-native-usdc', channel: '1inch', provider: 'Swap1inch' },
  { id: 'okx-ethereum-native-usdc', channel: 'okx', provider: 'SwapOKX' },
];

export const quoteIds = Object.freeze(plan.map(c=>c.id));

function plannedCases() {
  if (SMOKE_CHANNELS.length !== plan.length) return null;
  const cases = [];
  for (const { id, channel, provider } of plan) {
    const config = CHANNELS[channel];
    if (!SMOKE_CHANNELS.includes(channel) || config?.provider !== provider ||
        (config.quoteModeByNetwork?.ethereum ?? config.quoteMode) !== 'json') return null;
    const items = pairCases(channel, { suite: 'smoke' });
    if (items.length !== 1 || items[0].id !== id || items[0].channel !== channel) return null;
    if (cases.length && !isDeepStrictEqual(items[0].params, cases[0].params)) return null;
    cases.push({ id, channel, provider, params: items[0].params });
  }
  return cases;
}

// Preserve decimal precision, including amounts smaller than one JS number can represent.
function decimal(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value);
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) return null;
  if (!text.includes('.')) return text;
  let end = text.length;
  while (text[end - 1] === '0') end--;
  return text.slice(0, text[end - 1] === '.' ? end - 1 : end);
}

function providerNames(entry) {
  return [entry.provider, entry.info?.provider]
    .filter(value => typeof value === 'string' && value.trim())
    .map(value => value.trim().toLowerCase());
}

function unavailable(source) {
  const message = source.errorMessage || source.message;
  if (source.expired === true || /报价(?:已)?过期|quote (?:has )?expired/i.test(message)) {
    return skipped('报价已过期', true);
  }
  if (isUnsupportedPairMessage(message)) return skipped('没有支持的报价结果');
  if (source.errorMessage || isQuoteUnavailableMessage(message)) return skipped('没有支持的报价结果', true);
}

function matchesPair(part, params) {
  if ('kind' in part && part.kind !== params.kind) return false;
  for (const side of ['from', 'to']) {
    const network = side + 'NetworkId';
    const address = side + 'TokenAddress';
    const info = side + 'TokenInfo';
    const matchesAddress = value => typeof value === 'string' && value.toLowerCase() === params[address].toLowerCase();
    if (network in part && part[network] !== params[network]) return false;
    if (address in part && !matchesAddress(part[address])) return false;
    if (!(info in part)) continue;
    const token = part[info];
    if (!token || typeof token !== 'object' || Array.isArray(token)) return false;
    if ('networkId' in token && token.networkId !== params[network]) return false;
    if ('contractAddress' in token && !matchesAddress(token.contractAddress)) return false;
    if ('isNative' in token && token.isNative !== (params[address] === '')) return false;
  }
  return true;
}

function checkQuote(data, { channel, provider, params }) {
  const aliases = [provider.toLowerCase(), channel.toLowerCase()];
  const matches = name => aliases.includes(name);
  const candidates = data.filter(item => providerNames(item).some(matches));
  if (candidates.length > 1) return failed('目标渠道返回多条报价，无法唯一确定');
  const [entry] = candidates;
  if (!entry) return skipped('没有支持的报价结果', true);
  if (!providerNames(entry).every(matches)) return failed('报价渠道标识冲突');
  if (entry.info != null && (typeof entry.info !== 'object' || Array.isArray(entry.info))) {
    return failed('渠道报价结构异常');
  }

  const issue = unavailable(entry) || (entry.info && unavailable(entry.info));
  if (issue) return issue;

  // IFetchQuoteResult.expiredTime is a duration in seconds. expirationTime
  // belongs to limit orders and does not describe this sell quote.
  if ('expiredTime' in entry) {
    if (!Number.isFinite(entry.expiredTime)) return failed('报价有效期格式异常');
    if (entry.expiredTime <= 0) return skipped('报价已过期', true);
  }

  const amount = entry.toAmount ?? entry.info?.toAmount;
  const output = decimal(amount);
  if (amount == null || amount === '' || output === '0') {
    return skipped('没有支持的报价结果', true);
  }
  if (output === null || (entry.info?.toAmount != null && decimal(entry.info.toAmount) !== output)) {
    return failed('报价输出金额格式异常或不一致');
  }

  // The smoke fixtures are Ethereum sell quotes. Check any echoed fields against
  // this request without inferring missing prices, pair identities or a fixed TTL.
  for (const part of [entry, entry.info]) {
    if (!part) continue;
    if (!matchesPair(part, params)) return failed('报价方向、网络或交易对不一致');
    for (const key of ['fromAmount', 'fromTokenAmount']) {
      if (key in part && decimal(part[key]) !== decimal(params.fromTokenAmount)) {
        return failed('报价输入金额不一致');
      }
    }
  }
  return { status: 'passed', reason: '命中目标渠道且报价有效' };
}

async function snapshot(get, cases) {
  const all = result => cases.map(() => result);
  let response;
  try {
    response = await get('quote', { ...cases[0].params });
  } catch (err) {
    if (err?.code === 'TIMEOUT') return all(skipped('询价超时'));
    if (err?.code === 'NETWORK') return all(blocked('接口连接受阻'));
    return all(failed('询价请求异常'));
  }
  const { status, body } = response ?? {};
  if ([502, 503, 504].includes(status)) return all(skipped('询价网关暂不可用'));
  if ([401, 403, 429].includes(status)) return all(blocked('询价访问受限'));
  if (status !== 200) return all(failed('询价响应状态异常'));
  if (body?.code !== 0) return all(failed('询价业务码缺失或异常'));
  if (!Array.isArray(body.data) || body.data.some(item => !item || !providerNames(item).length)) {
    return all(failed('报价列表结构异常'));
  }
  const issue = unavailable(body);
  if (issue) return all(issue);
  return cases.map(c => checkQuote(body.data, c));
}

export async function runDailyQuotes(get, shouldStop = () => false) {
  let cases;
  try {
    cases = plannedCases();
  } catch {
    // pairCases can reject invalid network definitions before a request exists.
    cases = null;
  }
  if (!cases) return plan.map(({ id }) => ({ id, ...blocked('询价配置与巡检计划不一致'), attempts: 0 }));

  const first = await snapshot(get, cases);
  const refresh = first.some(row => row.refresh) && !shouldStop();
  const latest = refresh ? await snapshot(get, cases) : first;
  return cases.map(({ id }, i) => {
    // Never combine successes from different snapshots or erase a contract failure.
    const { status, reason } = first[i].status === 'failed' ? first[i] : latest[i];
    return {
      id, status, reason, attempts: refresh ? 2 : 1,
      ...(refresh && first[i].status !== 'passed' ? { firstReason: first[i].reason } : {}),
    };
  });
}
