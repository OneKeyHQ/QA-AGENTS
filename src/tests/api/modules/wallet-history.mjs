// POST /wallet/v1/account/history/list. ServiceHistory.fetchAccountOnChainHistory
// and ServiceAccount.getAccountAddressInfoForApi, app-monorepo 69a579bad8.
import { count, empty, failed, object, passed, text } from './checks.mjs';

const allNetworkId = 'onekeyall--0';
const firstPage = { limit: 20, onlySafe: true, withoutDust: true, isForceRefresh: false };

function historyAccount({ networkId, accountAddress, xpub }) {
  if (!text(networkId) || networkId === allNetworkId || !(text(accountAddress) || text(xpub))) {
    throw new Error('历史查询需要单链网络和对应的公开地址或 xpub');
  }
  const account = { networkId };
  if (text(accountAddress)) account.accountAddress = accountAddress;
  if (text(xpub)) account.xpub = xpub;
  return Object.freeze(account);
}

export function historyBody(account, onlySafe = true) {
  if (typeof onlySafe !== 'boolean') throw new Error('onlySafe 必须为布尔值');
  return Object.freeze({ ...historyAccount(account), ...firstPage, isAllNetwork: false, onlySafe });
}

export function allHistoryBody(accounts) {
  if (!Array.isArray(accounts) || !accounts.length) throw new Error('所有网络历史查询缺少账户');
  return Object.freeze({
    networkId: allNetworkId, accountAddress: 'AllNetworkMockAddress',
    allNetworkAccounts: Object.freeze(accounts.map(historyAccount)), ...firstPage, isAllNetwork: true,
  });
}

function rowProblem(row, query) {
  if (!object(row)) return ' 应为交易对象';
  if (query.isAllNetwork) {
    // VaultBase.fixOnChainHistoryAccountData matches by chain and, for UTXO,
    // the xpub embedded in key. Not every chain has to appear on this page.
    if (!text(row.key)) return '.key 缺失或为空';
    const xpub = row.key.split('_', 2)[1];
    const accounts = query.allNetworkAccounts.filter(a => a.networkId === row.networkId);
    if (!accounts.length) return '.networkId 缺失或超出请求范围';
    if (!accounts.some(a => !a.xpub || a.xpub === xpub)) return '.key 与请求账户不匹配';
  } else if (Object.hasOwn(row, 'networkId') && row.networkId !== query.networkId) {
    return '.networkId 与请求网络不一致';
  }
  if (!text(row.tx)) return '.tx 缺失或为空';
  if (!count(row.timestamp) || !row.timestamp) return '.timestamp 应为正整数';
  if (!['0', '1', '2'].includes(row.status)) return '.status 不属于交易状态枚举';
  for (const field of ['sends', 'receives']) {
    if (Object.hasOwn(row, field) && !(Array.isArray(row[field]) && row[field].every(object))) {
      return '.' + field + ' 应为转账对象数组';
    }
  }
}

export function checkHistory(data, query) {
  if (!object(data) || data.error || data.success === false || !Array.isArray(data.data)) {
    return failed('历史查询异常或缺少 data.data 交易数组');
  }
  // Apifox requires data and tokens. Validate the other dictionaries when sent.
  if (!object(data.tokens)) return failed('历史 data.tokens 缺失或格式异常');
  for (const key of ['nfts', 'addressMap']) {
    if (Object.hasOwn(data, key) && !object(data[key])) return failed('历史 data.' + key + ' 应为对象');
  }
  for (const key of ['hasMore', 'hasMoreSource']) {
    if (Object.hasOwn(data, key) && typeof data[key] !== 'boolean') {
      return failed('历史 data.' + key + ' 应为布尔值');
    }
  }
  // Some chains paginate by page without a cursor, others return numeric offsets.
  const { next } = data;
  if (next != null && next !== '' && !text(next) && !count(next)) return failed('历史 data.next 游标异常');
  if (!data.data.length) return empty('本页无交易历史，未核验交易明细和风险标记');
  let markers = 0;
  for (const [index, row] of data.data.entries()) {
    const issue = rowProblem(row, query);
    if (issue) return failed('历史 data.data[' + index + ']' + issue);
    // Apifox AccountHistoryTxDetail makes riskLevel optional. Omission does
    // not imply a risk score of zero, which is itself a valid reported score.
    if (Object.hasOwn(row, 'riskLevel')) {
      if (!count(row.riskLevel)) return failed('历史 data.data[' + index + '].riskLevel 应为非负整数');
      markers++;
    }
  }
  const total = data.data.length;
  const summary = '已核验 ' + total + ' 条交易历史和状态';
  if (!markers) {
    const reason = summary + '，本页未返回风险标记（riskLevel）';
    // API-WALLET-016 explicitly tests the unfiltered risk markers.
    return query.onlySafe === false ? empty(reason) : passed(reason);
  }
  return passed(summary + '，风险标记已核验 ' + markers + '/' + total + ' 条' +
    (markers < total ? '，其余未返回' : ''));
}
