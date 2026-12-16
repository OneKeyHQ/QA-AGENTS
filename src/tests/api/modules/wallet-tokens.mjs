// Wallet Home mirrors ServiceToken.fetchAccountTokensInternal and VaultBase at
// app-monorepo 69a579bad8. The "all networks" screen still sends one chain per POST.
import { ACCOUNTS, NETWORKS } from '../swap/data/fixtures.mjs';
import { count, empty, failed, object, passed, text } from './checks.mjs';

const noTokens = Object.freeze([]);
const {ethereum} = NETWORKS;
const stablecoins = new Map([
  [ethereum.usdc.toLowerCase(), 'USDC'],
  [ethereum.usdt.toLowerCase(), 'USDT'],
]);

export function tokenBody({networkId,accountAddress,xpub}, isAllNetwork = false) {
  if (!text(networkId) || (!text(accountAddress) && !text(xpub))) {
    throw new Error('代币列表缺少网络或可查询的账户');
  }
  return Object.freeze({
    networkId, ...(text(accountAddress) ? {accountAddress} : {}), ...(text(xpub) ? {xpub} : {}),
    contractList:noTokens, hiddenTokens:noTokens, unblockedTokens:noTokens, blockedTokens:noTokens,
    withoutDappToken:true, withoutWalletToken:false,
    ...(isAllNetwork ? {isAllNetwork:true, isForceRefresh:false} : {}),
  });
}

export function tokenSearchBody() {
  return Object.freeze({networkId:ethereum.id, accountAddress:ACCOUNTS.evm,
    contractList:Object.freeze([ethereum.usdc,ethereum.usdt])});
}

const normalize = (networkId,address) => networkId.startsWith('evm--') ? address.toLowerCase() : address;
function sameAccount(data, {networkId,accountAddress,xpub}) {
  return (!Object.hasOwn(data,'networkId') || data.networkId === networkId) &&
    (!Object.hasOwn(data,'xpub') || data.xpub === xpub) &&
    (!Object.hasOwn(data,'accountAddress') || (text(accountAddress) && text(data.accountAddress) &&
      normalize(networkId,data.accountAddress) === normalize(networkId,accountAddress)));
}

function validInfo(token,query) {
  return object(token) && sameAccount(token,query) && text(token.symbol) && text(token.name) &&
    count(token.decimals) && typeof token.address === 'string' &&
    (token.isNative === true || text(token.address)) &&
    (!Object.hasOwn(token,'isNative') || typeof token.isNative === 'boolean');
}

// tokenValueUtils.ts accepts both numeric and string quotes. A missing price
// or fiat value means unavailable, never an inferred zero or missing balance.
function numeric(value,signed=false) {
  if (typeof value === 'number') return Number.isFinite(value) && (signed || value >= 0);
  return text(value) && /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) &&
    (signed || !value.startsWith('-')) && Number.isFinite(Number(value));
}

// Wallet token/list and token/search use "--" when a quote is unavailable.
const unavailablePrice = price => price == null || price === '--';
const quoteNote = n => n ? '，其中 ' + n + ' 条暂无报价' : '';

function balanceIssue(entry) {
  if (!object(entry)) return '余额数据缺失';
  for (const key of ['balance','balanceParsed']) {
    if (!text(entry[key]) || !numeric(entry[key])) return key + ' 缺失或格式异常';
  }
  for (const key of ['fiatValue','price','price24h']) {
    if (key === 'price' && unavailablePrice(entry.price)) continue;
    if (entry[key] != null && !numeric(entry[key],key === 'price24h')) return key + ' 格式异常';
  }
}

export function checkTokens(data,query) {
  if (!object(data) || !sameAccount(data,query)) return failed('代币列表网络或账户不匹配');
  const {networkId} = query;
  const prefix = networkId + '_' + normalize(networkId,query.xpub || query.accountAddress) + '_';
  let rows = 0;
  let unavailable = 0;
  for (const name of ['tokens','riskTokens','smallBalanceTokens']) {
    const group = data[name];
    if (!object(group) || !Array.isArray(group.data) || !object(group.map) || typeof group.keys !== 'string') {
      return failed(name + ' 代币分组结构异常');
    }
    if (group.fiatValue != null && !numeric(group.fiatValue)) return failed(name + ' 法币总值异常');
    const seen = new Set();
    for (const [i,token] of group.data.entries()) {
      const path = name + '.data[' + i + ']';
      if (!validInfo(token,query)) return failed(path + ' 代币身份、精度或所属网络异常');
      const key = token.$key;
      if (!text(key) || !normalize(networkId,key).startsWith(prefix)) {
        return failed(path + ' 代币键与当前网络或账户不符');
      }
      if (seen.has(key)) return failed(path + ' 代币键重复');
      seen.add(key);
      if (!Object.hasOwn(group.map,key)) return failed(path + ' 缺少对应余额');
      const entry = group.map[key];
      const issue = balanceIssue(entry);
      if (issue) return failed(path + ' 对应的 ' + issue);
      if (unavailablePrice(entry.price)) unavailable++;
    }
    if (Object.keys(group.map).length !== seen.size) return failed(name + ' 有未匹配的余额记录');
    rows += seen.size;
  }
  if (!rows) return empty('该账户代币列表为空，未核验具体资产');
  return passed('已核对普通、风险和小额分组的代币身份与余额，共 ' + rows + ' 条' + quoteNote(unavailable));
}

export function checkTokenSearch(data,query=tokenSearchBody()) {
  if (!Array.isArray(data) || data.length !== stablecoins.size) return failed('批量详情未精确返回两个目标代币');
  const pending = new Map(stablecoins);
  let unavailable = 0;
  for (const [i,entry] of data.entries()) {
    const path = '代币详情[' + i + ']';
    if (!object(entry) || !sameAccount(entry,query) || !validInfo(entry.info,query)) {
      return failed(path + ' 网络、账户或代币信息异常');
    }
    const {address,symbol,decimals,isNative} = entry.info;
    const key = address.toLowerCase();
    if (pending.get(key) !== symbol || decimals !== 6 || isNative === true) {
      return failed(path + ' 合约重复、币种或精度不匹配');
    }
    pending.delete(key);
    const issue = balanceIssue(entry);
    if (issue) return failed(path + ' ' + issue);
    if (unavailablePrice(entry.price)) unavailable++;
  }
  return passed('已核对 Ethereum USDC、USDT 合约、精度及余额' + quoteNote(unavailable));
}
