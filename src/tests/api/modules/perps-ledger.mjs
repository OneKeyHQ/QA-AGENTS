// Hyperliquid InfoClient, app-monorepo 428cbae14a. These two read-only /info
// methods return a JSON array and a JSON string, without the OneKey envelope.
import { object, text, count, decimal, signedDecimal, empty, failed, passed } from './checks.mjs';
import { recipientAddress } from './perps-recipient.mjs';

const user = recipientAddress.toLowerCase();
const twoYears = 730 * 86_400_000;
const quantum = 10_000;
const address = value => typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value);
const hash = value => typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value);

// ServiceHyperliquid.getUserNonFundingLedgerUpdates. The client requests
// the entire window, then filters and caps results locally, never server-side.
function ledgerQuery() {
  const endTime = Math.floor(Date.now() / quantum) * quantum;
  return { type: 'userNonFundingLedgerUpdates', user, startTime: endTime - twoYears, endTime };
}

const filtered = new Set([
  'spotTransfer', 'vaultDistribution', 'vaultWithdraw', 'vaultDeposit',
  'spotGenesis', 'cStakingTransfer', 'vaultLeaderCommission', 'rewardsClaim',
]);
const transfers = new Set(['send', 'internalTransfer', 'subAccountTransfer']);
const feeRequired = new Set(['withdraw', 'internalTransfer', 'send', 'vaultCreate']);

// Validate fields used by AccountRow. The fee is supplied by the route and
// may be in a different asset. Do not compare it to the principal or assume $1.
function deltaError(delta) {
  if ((feeRequired.has(delta.type) || 'fee' in delta) && !decimal(delta.fee)) {
    return 'fee 应为非负十进制字符串';
  }
  if (transfers.has(delta.type)) {
    if (!address(delta.user) || !address(delta.destination)) return '转账双方地址格式异常';
    if (delta.user.toLowerCase() !== user && delta.destination.toLowerCase() !== user) {
      return '转账双方均非查询账户';
    }
  }
  switch (delta.type) {
    case 'funding':
      return '类型属于资金费流水，不应出现在非资金费账本';
    case 'accountClassTransfer':
      if (typeof delta.toPerp !== 'boolean') return '划转方向 toPerp 缺失或异常';
      break;
    case 'deposit':
    case 'withdraw':
    case 'internalTransfer':
    case 'subAccountTransfer':
    case 'vaultCreate':
      break;
    case 'send':
      if (!text(delta.token) || !decimal(delta.amount)) return '转账币种或 amount 异常';
      if ('usdcValue' in delta && !decimal(delta.usdcValue)) return '转账估值 usdcValue 异常';
      if ('nativeTokenFee' in delta && !decimal(delta.nativeTokenFee)) return '原生币手续费异常';
      return;
    case 'liquidation':
      if (!signedDecimal(delta.accountValue)) return '清算金额 accountValue 异常';
      return;
    case 'deployGasAuction':
    case 'borrowLend':
    case 'activateDexAbstraction':
      if (!decimal(delta.amount) || !text(delta.token)) return '账本币种或 amount 异常';
      return;
    default:
      // New delta types are displayed by name. Never interpret one as a deposit.
      return;
  }
  if (!decimal(delta.usdc)) return 'usdc 应为非负十进制字符串';
}

function ledger(rows, query = ledgerQuery()) {
  if (!object(query) || query.type !== 'userNonFundingLedgerUpdates' || query.user !== user ||
      !address(user) || Object.keys(query).length !== 4 || !count(query.startTime) ||
      !count(query.endTime) || query.endTime % quantum !== 0 || query.endTime - query.startTime !== twoYears) {
    return failed('账户历史查询类型、账户或两年毫秒时间窗口不符');
  }
  if (!Array.isArray(rows)) return failed('Hyperliquid 非资金费账本应返回数组');
  if (!rows.length) return empty('测试账户近两年无非资金费账本记录');

  const visible = [];
  for (const [i, row] of rows.entries()) {
    const invalid = detail => failed('账户历史第 ' + (i + 1) + ' 条记录的' + detail);
    if (!object(row) || !object(row.delta) || !text(row.delta.type)) return invalid('账本类型缺失');
    if (!count(row.time) || row.time < query.startTime || row.time > query.endTime) {
      return invalid('time 不是查询窗口内的毫秒时间戳');
    }
    if (!hash(row.hash)) return invalid('交易哈希格式异常');
    if (filtered.has(row.delta.type)) continue;
    const issue = deltaError(row.delta);
    if (issue) return invalid(issue);
    visible.push(row);
  }
  if (!visible.length) return empty('账本仅含客户端账户历史不展示的类型');

  // Match the client projection: latest 200 followed by hash deduplication.
  // Never require the server to pre-sort, truncate or remove repeated events.
  const latest = visible.sort((a, b) => b.time - a.time).slice(0, 200);
  const unique = new Set(latest.map(row => row.hash));
  return passed('已核对账本时间、哈希及已知类型的金额和费用，账户历史去重后 ' + unique.size + ' 条');
}

// Unifold OK-67767: only unifiedAccount routes to Spot. The client explicitly
// recognises dexAbstraction in addition to the four SDK 0.33.3 response types.
const perpModes = new Set(['portfolioMargin', 'disabled', 'default', 'dexAbstraction']);
const modeQuery = () => ({ type: 'userAbstraction', user });
function mode(value, query = modeQuery()) {
  if (!object(query) || query.type !== 'userAbstraction' || query.user !== user ||
      !address(user) || Object.keys(query).length !== 2) return failed('收款账户模式查询类型或账户不符');
  if (value === 'unifiedAccount') return passed('收款账户模式对应 HyperCore 现货 USDC');
  if (perpModes.has(value)) return passed('收款账户模式对应 HyperCore 永续 USDC');
  return failed('收款账户模式缺失或客户端无法识别，不能推断充值目标');
}

const info = { module: 'perps', service: 'hyperliquid', method: 'POST', path: '/info' };
export const cases = [
  { ...info, id: 'API-PERPS-018', name: '账户历史 · 非资金费账本', sourceIds: [],
    get query() { return ledgerQuery(); }, check: ledger },
  { ...info, id: 'API-PERPS-019', name: '链上充值 · 收款账户模式', sourceIds: [],
    get query() { return modeQuery(); }, check: mode },
];
