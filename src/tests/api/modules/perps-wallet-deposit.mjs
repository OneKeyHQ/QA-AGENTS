// Wallet-funded Perps only. These pure contracts do not send requests, follow
// returned transactions or read wallet state. Transport and approval live outside.
import { NETWORKS } from '../swap/data/fixtures.mjs';
import { recipientAddress } from './perps-recipient.mjs';
import { object, text, count, decimal, positive, failed, passed, empty } from './checks.mjs';

// app-monorepo 428cbae14a, shared/types/hyperliquid/perp.constants.ts:60,158.
const depositContract = '0x2df1c51e09aecf9cacb7bc98cb1742757f163df7';
const { ethereum, arbitrum, optimism, polygon, base, solana } = NETWORKS;
// LI.FI publishes the Perps variant on chain 1337 with six decimals and
// the bridge USDC contract. Its Spot token has a different address/precision.
// https://li.quest/v1/tokens?chains=1337
const hyperCorePerps = { id:'evm--1337', usdc:arbitrum.usdc };
const sameHex = (a, b) => text(a) && text(b) && a.toLowerCase() === b.toLowerCase();
const address = s => text(s) && /^0x[\da-f]{40}$/i.test(s) && !/^0x0+$/i.test(s);
const hash = s => text(s) && /^0x[\da-f]{64}$/i.test(s) && !/^0x0+$/i.test(s);
const orderKey = s => text(s) && s.length<=256 && !/[\s\p{Cc}]/u.test(s);
const exact = (actual, expected) => object(actual) && object(expected) &&
  Object.keys(actual).length === Object.keys(expected).length &&
  Object.entries(expected).every(([k, v]) => Object.hasOwn(actual, k) && actual[k] === v);

// Match the network AND the official USDC contract. USDC.e needs a quote.
export function isDirectDeposit(networkId, contractAddress) {
  return networkId === arbitrum.id && sameHex(contractAddress, arbitrum.usdc);
}

// ServiceSwap.fetchPerpDepositQuote. The amount is in token units. This is
// a fixed sample, not a minimum or a claim about the sender's balance.
export function quoteQuery() {
  return {
    fromNetworkId: ethereum.id, fromTokenAmount: '20', fromTokenAddress: ethereum.usdc,
    userAddress: recipientAddress, receivingAddress: recipientAddress, tradeSource: 'perps',
  };
}

function envelope(body) {
  if (Number.isSafeInteger(body?.code) && body.code !== 0) return failed('钱包存款业务码异常，code=' + body.code);
  if (!object(body) || body.code !== 0 || body.error || body.success === false || !object(body.data)) {
    return failed('钱包存款响应缺少有效业务码或数据对象');
  }
}

const usdc = (token, network) => object(token) && token.networkId === network.id &&
  sameHex(token.contractAddress, network.usdc) && token.symbol === 'USDC' && token.decimals === 6 &&
  (!('isNative' in token) || token.isNative === false);
const inputAmount = value => positive(value) && /^0*20(?:\.0+)?$/.test(value);

function quoteFields(row, query) {
  if (!object(row) || row.error || row.errorMessage || row.success === false) return '报价包含渠道错误或缺少结果';
  for (const [field, expected] of Object.entries(query)) {
    if (!(field in row)) continue;
    const matches = field.endsWith('Address') ? sameHex(row[field], expected) :
      field === 'fromTokenAmount' ? inputAmount(row[field]) : row[field] === expected;
    if (!matches) return '报价回显与请求不一致，字段 ' + field;
  }
  if ('fromAmount' in row && !inputAmount(row.fromAmount)) return '报价输入金额与请求不一致';
  if ('toAmount' in row && !positive(row.toAmount)) return '报价预计到账额不是正十进制金额';
  if ('fromTokenInfo' in row && !usdc(row.fromTokenInfo, ethereum)) return '报价来源网络、USDC 合约或精度异常';
  if ('toTokenInfo' in row && !usdc(row.toTokenInfo, hyperCorePerps)) return '报价目标须为 HyperCore 永续 USDC（网络、合约、精度）';
  if ('allowanceResult' in row) {
    const a = row.allowanceResult;
    if (!object(a) || !address(a.allowanceTarget) || !decimal(a.amount) ||
        ('shouldResetApprove' in a && typeof a.shouldResetApprove !== 'boolean')) {
      return '报价授权目标、金额或重置标记异常';
    }
  }
}

// ITransaction is optional. Only check its shape, not whether it is safe to sign.
function validTx(tx, sender) {
  if (text(tx)) return true;
  return object(tx) && address(tx.to) && (!('from' in tx) || sameHex(tx.from, sender)) &&
    text(tx.data) && /^0x(?:[\da-f]{2})+$/i.test(tx.data) &&
    text(tx.value) && /^(?:\d+|0x[\da-f]+)$/i.test(tx.value);
}

export function checkQuote(body, query) {
  if (!exact(query, quoteQuery()) || !address(recipientAddress) ||
      isDirectDeposit(query.fromNetworkId, query.fromTokenAddress)) return failed('钱包存款报价请求与固定用例不符');
  const error = envelope(body);
  if (error) return error;
  const { data } = body;
  const result = data.result;
  if (!object(result) || !['fromAmount', 'toAmount', 'fromTokenInfo', 'toTokenInfo'].every(k => k in result)) {
    return failed('钱包存款报价缺少来源、目标资产或金额');
  }
  // usePerpDeposit.buildQuoteRes accepts a flat response and an optional inner result.
  const rows = [data, result];
  if ('result' in result) rows.push(result.result);
  for (const row of rows) {
    const reason = quoteFields(row, query);
    if (reason) return failed(reason);
  }
  const info = result.result?.info ?? result.info;
  if (!object(info) || !text(info.provider) || !text(info.providerName)) return failed('钱包存款报价渠道信息异常');
  if ('orderId' in data && !orderKey(data.orderId)) return failed('钱包存款报价订单编号异常');
  if (!('tx' in data)) return empty('询价有效，未返回 tx，无法验证构建');
  if (!validTx(data.tx, query.userAddress)) return failed('钱包存款报价交易结构或发送方异常');
  return passed('已核对钱包存款报价、资产、金额、渠道及构建交易结构，未提交交易');
}

// The Solana source identifier is a base58-encoded 64-byte signature, not a
// 32-byte account. Count leading zero bytes; character count alone is ambiguous.
function solanaSignature(s) {
  if (!text(s) || s.length < 64 || s.length > 88) return false;
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let value = 0n;
  for (const char of s) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return false;
    value = 58n * value + BigInt(digit);
  }
  return value !== 0n && s.match(/^1*/)[0].length + Math.ceil(value.toString(16).length / 2) === 64;
}

// Use a verified source receipt, even if the ledger also includes its hash.
// Never derive this identifier from a ledger entry, session or new quote.
const evmSources = new Set([ethereum.id, arbitrum.id, optimism.id, polygon.id, base.id, NETWORKS.bsc.id, 'evm--999']);
export function statusQuery(sample) {
  if (!object(sample) || Object.keys(sample).some(k => !['networkId', 'txId', 'isArbUSDCToken', 'orderId'].includes(k))) return;
  const { networkId, txId, isArbUSDCToken, orderId } = sample;
  if (typeof isArbUSDCToken !== 'boolean' || (isArbUSDCToken && networkId !== arbitrum.id)) return;
  if (networkId === solana.id ? !solanaSignature(txId) : !evmSources.has(networkId) || !hash(txId)) return;
  if (orderId !== undefined && (!orderKey(orderId) || sameHex(orderId, txId))) return;
  // ServiceSwap.utils.buildPerpDepositOrderStatusRequestParams uses receivedAddress.
  return {
    networkId, txId, isArbUSDCToken, toPerpDepositTokenAddress: depositContract,
    receivedAddress: recipientAddress, ...(orderId ? { orderId } : {}),
  };
}

// ESwapTxHistoryStatus: the query contract includes unsuccessful and non-final states.
const states = new Set(['success', 'failed', 'refunded', 'expired', 'pending', 'depositSuccess',
  'canceled', 'canceling', 'partiallyFilled']);
export function checkStatus(body, query) {
  if (!object(query)) return failed('钱包存款状态查询缺少来源交易样本');
  const { networkId, txId, isArbUSDCToken, orderId } = query;
  if (!exact(query, statusQuery({ networkId, txId, isArbUSDCToken, orderId }))) {
    return failed('钱包存款状态查询的来源交易、收款账户或路径不符');
  }
  const error = envelope(body);
  if (error) return error;
  const { data } = body;
  if (!states.has(data.state)) return failed('钱包存款订单状态 state 缺失或未知');
  if (data.state==='failed' && data.stateDetail==='Tx-State invalid orderId') {
    return {status:'blocked', reason:'Tx-State invalid orderId，未能核对历史订单'};
  }
  const sameSource = value => networkId === solana.id ? value === txId : sameHex(value, txId);
  if (('txId' in data && !sameSource(data.txId)) ||
      ('networkId' in data && data.networkId !== networkId) ||
      ('isArbUSDCToken' in data && data.isArbUSDCToken !== isArbUSDCToken) ||
      ('orderId' in data && (!orderKey(data.orderId) || (orderId && data.orderId !== orderId))) ||
      ('toPerpDepositTokenAddress' in data && !sameHex(data.toPerpDepositTokenAddress, depositContract)) ||
      ['receivedAddress', 'receivingAddress'].some(k => k in data && !sameHex(data[k], recipientAddress))) {
    return failed('钱包存款状态回显与来源交易、订单或收款路径不一致');
  }
  if ('swapOrderHash' in data) {
    const ids = data.swapOrderHash;
    if (!object(ids) || ('fromTxHash' in ids && !sameSource(ids.fromTxHash)) ||
        ['bridgeHash', 'toTxHash', 'refundHash'].some(k => k in ids && !text(ids[k]))) {
      return failed('钱包存款状态的来源交易不匹配或跨链交易标识异常');
    }
  }
  if (['timestamp', 'blockNumber'].some(k => k in data && !count(data[k])) ||
      ['dealReceiveAmount', 'gasFee', 'gasFeeFiatValue'].some(k => k in data && !decimal(data[k]))) {
    return failed('钱包存款状态的时间、区块、实收金额或费用异常');
  }
  return passed('已核对订单状态查询，state=' + data.state + '，未核验资金到账');
}
