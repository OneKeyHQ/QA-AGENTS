// Public GET queries only. The reader supplies the host, method and public headers.
import { ACCOUNTS, NETWORKS } from '../swap/data/fixtures.mjs';

const ethereum = { networkId: NETWORKS.ethereum.id, accountAddress: ACCOUNTS.evm };
const solana = { networkId: NETWORKS.solana.id, accountAddress: ACCOUNTS.sol };
// Wallet-最近转账 §2.1: source networks for the shared Ethereum query.
const evmPool = new Set([
  ethereum.networkId, NETWORKS.bsc.id, NETWORKS.polygon.id, NETWORKS.arbitrum.id,
  NETWORKS.avalanche.id, NETWORKS.optimism.id, NETWORKS.base.id,
  'evm--4663', // Robinhood
]);
const passed = reason => ({ status: 'passed', reason });
const failed = reason => ({ status: 'failed', reason });
const text = value => typeof value === 'string' && !!value.trim();
const decimal = value => typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value);
const success = body => body?.code === 0 && !body.error && body.success !== false;

function sameAddress(value, expected, networkId) {
  return typeof value === 'string' && (networkId.startsWith('evm--')
    ? value.toLowerCase() === expected.toLowerCase()
    : value === expected);
}

function echoesRequest(source, query) {
  return Object.entries(query).every(([key, expected]) => {
    if (!Object.hasOwn(source, key)) return true;
    if (key === 'accountAddress' || key === 'toAccountAddress') {
      return sameAddress(source[key], expected, query.networkId);
    }
    return source[key] === expected || (key === 'limit' && source[key] === Number(expected));
  });
}

function wallet(number, name, path, query, sourceIds, verify) {
  return {
    id: 'API-WALLET-' + String(number).padStart(3, '0'), module: 'wallet', name,
    path: '/wallet/v1/' + path, query, sourceIds,
    check(body, _snapshot, environment='production') {
      if (Number.isSafeInteger(body?.code) && body.code !== 0) return failed('接口业务码异常，code=' + body.code);
      if (!success(body) || body.data == null) return failed('业务码或响应数据无效');
      if (!echoesRequest(body, query) || !echoesRequest(body.data, query)) {
        return failed('响应身份与本次请求不一致');
      }
      return verify(body.data, query, body, environment);
    },
  };
}

function validation(data, query, body) {
  if (typeof body.message !== 'string' || data.isValid !== true) return failed('公开测试地址未被确认为有效');
  if (Object.hasOwn(data, 'address') && !sameAddress(data.address, query.accountAddress, query.networkId)) {
    return failed('校验结果对应其他地址');
  }
  return passed('公开测试地址有效');
}

// Apifox GetAccountDetailResponse allows data.address to be omitted.
function account(data, query) {
  if (typeof data !== 'object' || Array.isArray(data)) return failed('账户详情结构异常');
  if (Object.hasOwn(data,'isContract') && typeof data.isContract !== 'boolean') return failed('合约标记应为布尔值');
  const hasAddress = Object.hasOwn(data, 'address');
  if (hasAddress && !sameAddress(data.address, query.accountAddress, query.networkId)) {
    return failed('账户详情地址不匹配');
  }
  let verified = hasAddress || typeof data.isContract === 'boolean';
  for (const key of ['balance', 'balanceParsed']) {
    if (!Object.hasOwn(data, key)) continue;
    const cardanoZero = query.networkId === 'ada--0' && data[key] === 0;
    if (!cardanoZero && !decimal(data[key])) return failed('账户余额格式异常');
    verified = true;
  }
  for (const key of ['txCount', 'transactionCount']) {
    if (!Object.hasOwn(data, key)) continue;
    if (!Number.isSafeInteger(data[key]) || data[key] < 0) {
      return failed('交易笔数格式异常');
    }
    verified = true;
  }
  if (query.withNetWorth === true) {
    const hasWorth = Object.hasOwn(data, 'netWorth');
    if (hasWorth && !decimal(data.netWorth)) return failed('账户净值格式异常');
    const hasBalance = Object.hasOwn(data, 'balance') || Object.hasOwn(data, 'balanceParsed');
    if (!hasBalance && !hasWorth) {
      return failed(Object.keys(data).length ? '账户详情未返回余额或净值' : '账户详情返回空对象，未取得余额或净值');
    }
    return passed(hasBalance ? (hasWorth ? '已核对余额和净值' : '已核对余额，未返回净值') : '已核对净值，未返回余额');
  }
  if (!verified) return failed('缺少可核验的账户详情字段');
  return passed(hasAddress ? '账户地址匹配，已核对返回字段' : '已核对返回的账户详情字段');
}

// Wallet-最近转账 §2.1–2.3 and app IFetchTransferRecipientsResp. EVM pools
// recipients across chains, whereas Solana addresses must preserve case.
function recipients(payload, query) {
  const rows = payload.data;
  if (payload.supported !== true || !Array.isArray(rows)) return failed('收款人支持标识或列表结构异常');
  if (rows.length > Number(query.limit)) return failed('收款记录超过请求条数');
  if (!rows.length) return { status: 'skipped', reason: '列表为空，未验证记录过滤和排序' };
  const evm = query.networkId === ethereum.networkId;
  const format = evm ? /^0x[0-9a-f]{40}$/i : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const seen = new Set();
  let previous = Infinity;
  for (const row of rows) {
    if (!text(row?.address) || !format.test(row.address)) return failed('收款地址格式异常');
    if (Object.hasOwn(row, 'networkId') && !(evm ? evmPool.has(row.networkId) : row.networkId === query.networkId)) {
      return failed('收款记录来自其他网络');
    }
    const key = evm ? row.address.toLowerCase() : row.address;
    if (seen.has(key)) return failed('收款地址重复');
    seen.add(key);
    if (!Number.isSafeInteger(row.time) || row.time <= 0 || row.time > previous) {
      return failed('收款记录时间或倒序异常');
    }
    previous = row.time;
    if (Object.hasOwn(row, 'amount') && (!decimal(row.amount) || !/[1-9]/.test(row.amount))) {
      return failed('收款记录含零金额或金额格式异常');
    }
    // useRecentRecipientsData filters contracts for display. Validate every row here.
    if ((Object.hasOwn(row, 'isContract') && typeof row.isContract !== 'boolean') ||
        (Object.hasOwn(row, 'isScam') && row.isScam !== false) ||
        (typeof row.status === 'string' && /^(failed|dropped)$/i.test(row.status)) ||
        [row.type, row.txType].some(value => typeof value === 'string' && /functionCall|swap|exchange/i.test(value))) {
      return failed('收款记录含应过滤的交易或异常标记');
    }
  }
  return passed('已核对收款人地址、网络、顺序和交易标记');
}

function fiatList(data, query, body) {
  if (!Array.isArray(data) || typeof body.message !== 'string') return failed('法币代币目录结构异常');
  if (!data.length) return { status: 'blocked', reason: '当前目录无可验证代币' };
  if (!data.every(token => token?.networkId === query.networkId && text(token.name) &&
      text(token.symbol) && typeof token.address === 'string' && token.address === token.address.trim())) {
    return failed('代币身份或所属网络无效');
  }
  return passed('法币代币目录的网络与资产字段有效');
}

export { wallet as walletGet, account as checkAccount, validation as checkAddress };

export const cases = [
  wallet(1, '钱包健康响应', 'health', {}, [], (data, _query, body) =>
    typeof body.message === 'string' && data === 'ok' ? passed('健康状态正常') : failed('健康标记异常')),
  wallet(2, '以太坊公开地址校验', 'account/validate-address', ethereum, [7211342, 4328006], validation),
  wallet(3, 'Solana 公开地址校验', 'account/validate-address', solana, [7211342, 4328006], validation),
  wallet(4, '以太坊账户详情', 'account/get-account', { ...ethereum }, [4336997], account),
  wallet(5, '以太坊跨链最近转账', 'account/transfer-recipient', { ...ethereum, limit: '20' }, [8145020], recipients),
  wallet(6, 'Solana 最近转账', 'account/transfer-recipient', { ...solana, limit: '10' }, [8145020], recipients),
  wallet(7, '以太坊最近转账仅取一条', 'account/transfer-recipient', { ...ethereum, limit: '1' }, [8145020], recipients),
  wallet(8, '以太坊法币买入代币列表', 'fiat-pay/list', { networkId: ethereum.networkId, type: 'buy' },
    [7211352, 4334366], fiatList),
  wallet(9, '以太坊法币卖出代币列表', 'fiat-pay/list', { networkId: ethereum.networkId, type: 'sell' },
    [7211352, 4334366], fiatList),
  wallet(10, '以太坊地址交互状态', 'account/interacted', { ...ethereum, toAccountAddress: NETWORKS.ethereum.usdc },
    [4334006], data => ['0', '1', '2'].includes(data.status)
      ? passed('交互状态属于接口定义的枚举') : failed('交互状态不在接口枚举内')),
  {
    // The health schema declares a JSON object but no specific data fields.
    id: 'API-REBATE-001', module: 'rebate', name: '返佣公开健康检查',
    path: '/rebate/v1/health', query: {}, sourceIds: [],
    check(body) {
      return success(body) ? passed('仅确认返佣服务可用性') : failed('返佣健康接口未返回成功业务码');
    },
  },
];
