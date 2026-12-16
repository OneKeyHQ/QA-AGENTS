// Fixed Wallet API samples only. Neither a remote directory nor a panel input can
// supply a new network, URL, transaction or account to the reader.
import { ACCOUNTS } from '../swap/data/fixtures.mjs';
import { networks, nftNetworks, excludedNetworks, testUnavailable } from './wallet-networks.mjs';
import { walletSamples } from './wallet-samples.mjs';
import { walletGet, checkAccount, checkAddress } from './account.mjs';
import { tokenBody, tokenSearchBody, checkTokens, checkTokenSearch } from './wallet-tokens.mjs';
import { historyBody, allHistoryBody, checkHistory } from './wallet-history.mjs';
import { specialCases, nftListCase } from './wallet-special.mjs';
import { count, define, failed, object, passed, text } from './checks.mjs';

const eth = 'evm--1';
const account = networkId => ({
  networkId, accountAddress:networkId.startsWith('evm--') ? ACCOUNTS.evm : walletSamples[networkId],
});
// ServiceAccountProfile.fetchAccountNativeBalance → VaultBase.fetchAccountDetailsByApi
// (app-monorepo 428cbae14a). These are single public addresses, not xpub accounts.
// Starknet uses RPC in the client. Its Wallet API case only checks server support.
const netWorthNetworks = new Set([
  'algo--4160', 'alph--mainnet', 'aptos--1', 'bfc--mainnet',
  'cosmos--akashnet-2', 'cosmos--bbn-1', 'cosmos--celestia', 'cosmos--cosmoshub-4',
  'cosmos--crypto-org-chain-mainnet-1', 'cosmos--fetchhub-4', 'cosmos--juno-1',
  'cosmos--noble-1', 'cosmos--osmosis-1', 'cosmos--secret-4',
  'dot--asset-hub', 'dot--astar', 'dot--bifrost', 'dot--hydration',
  'dot--kusama', 'dot--kusama-assethub', 'dot--polkadot',
  'fil--314', 'kaspa--kaspa', 'near--0', 'neo--3', 'neurai--0', 'nexa--0',
  'starknet--mainnet', 'sui--mainnet', 'ton--mainnet', 'xrp--0', 'zec--0',
]);
const id = n => 'API-WALLET-' + String(n).padStart(3,'0');
// Keep the five registered cases per network for explicit skip reporting.
// The aggregate request must never include either account, even in a partial selection.
const skippedChains = new Map([
  ['xmr--0','Monero 隐私链，按用户要求跳过'],
  ['nostr--0','Nostr 全链查询按用户要求跳过'],
]);
export const walletSkipReason = chain => skippedChains.get(chain);
const accounts = networks.filter(n=>!skippedChains.has(n.networkId))
  .map(n=>account(n.networkId)).filter(a=>text(a.accountAddress));
const covered = networks.filter(n=>text(account(n.networkId).accountAddress));
const label = n => n.name + ' · ' + n.networkId;
const networkLabels = new Map(covered.map(n=>[n.networkId,label(n)]));
export function walletGroup({path,query}) {
  if (path.endsWith('/validate-address')) return '地址校验';
  if (path.endsWith('/get-account')) return '账户详情';
  if (path.endsWith('/token/list')) return query.isAllNetwork?'所有网络代币':'单链代币';
  if (path.endsWith('/history/list') && !query.isAllNetwork && query.onlySafe) return '单链历史';
  return '目录、批量及专项';
}

export function walletFilters(tc) {
  return {walletGroup:walletGroup(tc),walletNetwork:networkLabels.get(tc.query.networkId)};
}

export function walletChain(tc) {
  if (tc?.module==='wallet' && networkLabels.has(tc.query.networkId)) return tc.query.networkId;
}

// Keep restrictions on the same per-queue Map as transport pauses. A new
// environment clears it. A directory can remove targets, never supply values.
export const unavailableKey = chain => 'wallet:unavailable:'+chain;
export function seedWalletTestSubset(stopped) {
  if (stopped.has('wallet:test-directory')) return;
  for (const key of testUnavailable) {
    stopped.set(unavailableKey(key),key+' 测试环境未上架，按已核对的测试目录跳过');
  }
}

export function applyWalletDirectory(stopped,result,environment) {
  // A fresh full response replaces only network exclusions. A service pause
  // belongs to the queue and must survive a refresh or resume.
  if (environment==='test') stopped.set('wallet:test-directory','已核对本轮测试目录');
  stopped.delete('wallet:directory-invalid');
  for (const {networkId} of networks) stopped.delete(unavailableKey(networkId));
  for (const key of result.delisted??[]) {
    stopped.set(unavailableKey(key),key+' '+(environment==='test'?'测试':'生产')+'环境已下架，本轮跳过');
  }
  for (const key of result.missingInTest??result.missingInProduction??[]) {
    stopped.set(unavailableKey(key),key+' '+(environment==='test'?'测试':'生产')+'环境未上架，本轮跳过');
  }
}

export function walletBatchQuery(query,stopped) {
  const field=query.networkIdList?'networkIdList':query.allNetworkAccounts?'allNetworkAccounts':null;
  if (!field || !stopped?.size) return query;
  const items=query[field].filter(item=>!stopped.has(unavailableKey(typeof item==='string'?item:item.networkId)));
  if (items.length===query[field].length) return query;
  if (!items.length) return null;
  return Object.freeze({...query,[field]:Object.freeze(items)});
}
const untested = networks.filter(n=>!covered.includes(n)).map(n=>n.networkId);
const evm = accounts.filter(a=>a.networkId.startsWith('evm--'));
const primary = account(eth);
const targets = new Map();
const base = '/wallet/v1/';
const addressSources = [7211342,4328006];
const historySources = [7211344,4332903];

function directory(data,query,_body,environment) {
  if (!Array.isArray(data) || !data.length) return failed('Wallet 网络目录为空或非数组');
  const seen = new Set(), active = new Set(), retired = new Set();
  for (const n of data) {
    if (!object(n) || !text(n.id) || !/^[a-z0-9-]+--[a-z0-9._-]+$/i.test(n.id) ||
        n.id.length > 70 || !text(n.name) || typeof n.isTestnet !== 'boolean' || !['LISTED','TRASH'].includes(n.status) ||
        seen.has(n.id) || (query.onlyEvmNetworks && !n.id.startsWith('evm--'))) {
      return failed('网络编号、名称、类型或上下架状态异常，或目录含重复网络');
    }
    seen.add(n.id);
    if (excludedNetworks.includes(n.id)) continue;
    if (!n.isTestnet && n.status === 'LISTED') active.add(n.id);
    if (!n.isTestnet && n.status === 'TRASH') retired.add(n.id);
  }
  const expected = new Set(networks.filter(n=>!query.onlyEvmNetworks || n.serverEvm).map(n=>n.networkId));
  const test=environment==='test';
  const added = test ? [] : [...active].filter(k=>!expected.has(k));
  const missing = [...expected].filter(k=>!active.has(k) && !retired.has(k));
  const delisted=[...expected].filter(k=>retired.has(k));
  const matched=expected.size-missing.length-delisted.length;
  if (!matched) return failed('网络目录没有可核对的已上架主网');
  if (added.length || missing.length || delisted.length) {
    const reason=[
      added.length && '新增主网尚未覆盖 ' + added.slice(0,15).join('、'),
      missing.length && (test?'测试目录未上架 ':'生产目录未上架 ')+missing.join('、'),
      delisted.length && (test?'测试目录已下架 ':'生产目录已下架 ')+delisted.join('、'),
    ].filter(Boolean).join('，');
    // Only the complete directory can narrow the queue. An EVM delta
    // intentionally omits presets and never adds or removes request targets.
    const scope = query.onlyEvmNetworks ? {} : {
      ...(delisted.length ? {delisted} : {}),
      ...(missing.length ? (test ? {missingInTest:missing} : {missingInProduction:missing}) : {}),
    };
    if (added.length) return {...failed(reason+'，请核实新增网络'),directoryValid:true,...scope};
    return {status:'skipped',reason:reason+(query.onlyEvmNetworks?'，仅核对增量差异':'，本轮自动过滤'),...scope};
  }
  return passed('已核对 ' + matched + ' 条上架主网' +
    (!query.onlyEvmNetworks && untested.length ? '，未纳入公开地址查询 ' + untested.join('、') : ''));
}

function batchAddress(data,query) {
  if (!object(data)) return failed('批量地址校验结果缺失');
  const ids = query.networkIdList;
  for (const key of ids) {
    if (!object(data[key]) || typeof data[key].isValid !== 'boolean') return failed('地址校验漏项或缺少有效标记 ' + key);
    if (key.startsWith('evm--') && !data[key].isValid) return failed('公开地址未通过校验 ' + key);
    if (['sol--101','tron--0x2b6653dc'].includes(key) && data[key].isValid) return failed('错误接受其他链地址 ' + key);
  }
  return Object.keys(data).length === ids.length ? passed('批量地址校验覆盖 ' + ids.length + ' 条网络')
    : failed('返回了请求范围外网络');
}

function post(n, name, endpoint, query, sourceIds, verify) {
  const tc = define(id(n),'wallet',name,base+'account/'+endpoint,query,null,(data,params) => {
    if (data.error || data.success === false) return failed('钱包查询返回业务异常');
    if (data.networkId != null && data.networkId !== params.networkId) return failed('钱包查询回显网络不一致');
    return verify(data,params);
  });
  return {...tc,query,sourceIds,method:'POST'};
}

// Public reference IDs from the maintained ETH sample. Bind both detail
// lookups to the exact item, never to an arbitrary first result in a later run.
const txid = '0xe4626052097a320a7bda53fea968486403452f86516ed236d7284f3a26827982';
const nftId = '0xd4416b13d2b3a9abae7acd5d6c2bbdbe25686401:1520342758924394820852364298825618340143590073135627179929030481979190002038';
function transaction(data) {
  const tx = data?.data;
  if (!object(tx) || tx.tx?.toLowerCase?.() !== txid.toLowerCase() || (tx.networkId != null && tx.networkId !== eth)) {
    return failed('交易详情缺失或交易哈希、网络与请求不符');
  }
  const hasRisk = Object.hasOwn(tx,'riskLevel');
  if (!count(tx.timestamp) || !tx.timestamp || (hasRisk && !count(tx.riskLevel)) || !['0','1','2'].includes(tx.status) ||
      ![tx.sends,tx.receives].every(items=>Array.isArray(items) && items.every(object))) {
    return failed('交易时间、风险等级、状态或转账明细异常');
  }
  return passed('已核对交易哈希、时间、状态与转账明细，'+(hasRisk?'风险标记格式正确':'本次未返回风险标记'));
}
function nftDetail(items) {
  const row = items?.[0];
  if (!Array.isArray(items) || items.length !== 1 || !object(row) || !text(row.collectionAddress) ||
      (Object.hasOwn(row,'networkId') && row.networkId!==eth) ||
      !text(row.itemId) || (row.collectionAddress+':'+row.itemId).toLowerCase() !== nftId.toLowerCase() ||
      !object(row.metadata) || !text(row.amount) || !/^\d+$/.test(row.amount)) return failed('NFT 详情、目标集合或编号不符');
  return passed('已核对目标 NFT 合约、编号、数量和元数据');
}

const extra = [
  walletGet(11,'目录 · Wallet 全部网络','network/list/all',{},[],directory),
  walletGet(12,'目录 · 服务端 EVM 网络','network/list',{onlyEvmNetworks:'true'},[],directory),
  post(13,'批量校验 · EVM 同地址','validate-address-batch',
    {networkIdList:evm.map(a=>a.networkId),accountAddress:primary.accountAddress},[],batchAddress),
  post(14,'批量校验 · 跨链地址格式','validate-address-batch',
    {networkIdList:[eth,'sol--101','tron--0x2b6653dc','aptos--1','sui--mainnet'],accountAddress:primary.accountAddress},[],batchAddress),
  post(15,'所有网络 · 聚合交易历史','history/list',allHistoryBody(accounts),historySources,checkHistory),
  post(16,'风险标记 · Ethereum 未过滤交易','history/list',historyBody(primary,false),[7211357,6868510],checkHistory),
  post(17,'代币详情 · Ethereum USDC 和 USDT','token/search',tokenSearchBody(),[7211347,4333689],checkTokenSearch),
  ...specialCases,
  post(24,'历史详情 · Ethereum 已有交易','history/detail',{...primary,txid},[4333723],transaction),
  post(25,'NFT 详情 · Ethereum 已有藏品','nft/detail',
    {...primary,nftIds:[nftId],isAllNetwork:false,isForceRefresh:false},[4334001],nftDetail),
  ...nftNetworks.map((key,i)=>nftListCase(id(30+i), key, label(networks.find(n=>n.networkId===key)),account(key).accountAddress)),
];
for (const n of covered) {
  const {slot,networkId} = n, a = account(networkId);
  // Keep the legacy Ethereum/Solana codes and avoid sending those calls twice.
  if (![eth,'sol--101'].includes(networkId)) {
    extra.push(walletGet(100+slot,'地址校验 · '+label(n),'account/validate-address',a,addressSources,checkAddress));
  }
  if (networkId !== eth) {
    const detail=netWorthNetworks.has(networkId) ? {...a,withNetWorth:true} : a;
    extra.push(walletGet(250+slot,'账户详情 · '+label(n),'account/get-account',detail,[4336997],checkAccount));
  }
  extra.push(
    post(400+slot,'代币列表 · '+label(n),'token/list',tokenBody(a),[7211341,4327952],checkTokens),
    post(550+slot,'交易历史 · '+label(n),'history/list',historyBody(a),historySources,checkHistory),
    post(700+slot,'所有网络 · 代币列表 · '+label(n),'token/list',tokenBody(a,true),[7211341,4327952],checkTokens),
  );
}

function freeze(value) {
  if (value && typeof value==='object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
const reads = new Set(['network/list','network/list/all','account/validate-address','account/get-account',
  'account/resolve-name','account/badges','account/nft/list']);
const jsonReads = new Set(['account/validate-address-batch','account/token/list','account/token/search',
  'account/history/list','account/history/detail','account/nft/detail','account/estimate-fee','account/parse-transaction']);

// Keep the extended queue in operation order. A slow chain RPC must not
// prevent validation on every later network in the directory.
export const cases = Object.freeze(extra.sort((a,b)=>a.id.localeCompare(b.id)).map(tc=>{
  const {path,method='GET'} = tc;
  const endpoint = path.slice(base.length);
  const allowed = method==='GET' ? reads : method==='POST' ? jsonReads : undefined;
  if (!path.startsWith(base) || !allowed?.has(endpoint) || targets.has(tc.id)) {
    throw new Error('未登记的 Wallet 请求 '+tc.id);
  }
  const query = freeze(tc.query);
  targets.set(tc.id,Object.freeze({service:'wallet',path,method,query,
    ...(endpoint==='account/token/list' ? {flag:'home-token-list'} : {})}));
  return Object.freeze({...tc,query,method,sourceIds:freeze(tc.sourceIds)});
}));
export const walletRequest = key => targets.get(key);
