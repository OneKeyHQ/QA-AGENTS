// Public labels for the shareable report. Never copy a URL, request body or
// response text from a trace. Only recognized network IDs resolve to labels.
import { cases } from './modules/index.mjs';
import { networks } from './modules/wallet-networks.mjs';
import { positionsPath } from './modules/wallet-defi.mjs';
import { perpsActions, scheduledChecks } from './perps-deposit.mjs';
import { CHANNELS, pairCases } from './swap/data/channels.mjs';
import { safeText } from './failure-evidence.mjs';

const definitions = new Map([...cases,...scheduledChecks,...perpsActions].map(tc=>[tc.id,tc]));
const labels = new Map(networks.map(n=>[n.networkId,n.name]));
labels.set('evm--30','Rootstock');
const networkName = id => labels.get(id) || '网络待核实';
const perpsNetworks = new Map([
  ['API-PERPS-018','Hyperliquid'], ['API-PERPS-019','Hyperliquid'],
  ['API-PERPS-020','多链 → HyperCore'], ['API-PERPS-021','Ethereum → HyperCore'],
  ['API-PERPS-022','Arbitrum → HyperCore'], ['API-PERPS-024','Arbitrum → HyperCore'],
  ['API-PERPS-025','BNB Chain → HyperCore'],
]);

function networkFor(tc,row) {
  if (perpsNetworks.has(tc.id)) return perpsNetworks.get(tc.id);
  const query=tc.query ?? {};
  const actual=row.failureTraces?.[0]?.query;
  if (tc.id==='API-PERPS-023') return (labels.get(actual?.networkId) || '来源链待核实')+' → HyperCore';
  if (query.destinationChainId) return 'HyperCore';
  if (query.allNetworkAccounts) return '多网络聚合';
  if (query.networkIdList) return '多网络批量';
  if (tc.path===positionsPath) {
    const planned=[query.networkId].flat();
    const ids=row.portfolioNetworks ?? planned;
    if (!Array.isArray(ids) || !ids.length || ids.some(id=>!planned.includes(id))) return '网络待核实';
    return ids.map(networkName).join('、');
  }
  if (query.networkId==='' || query.networkId==='onekeyall--0') return '全部网络';
  return query.networkId ? networkName(query.networkId) : '不限定网络';
}

const swapRoutes=new Map([
  ['quote','GET /swap/v1/quote'],['quote-events','GET /swap/v1/quote/events'],
  ['tokens','GET /swap/v1/tokens'],['build-tx','POST /swap/v1/build-tx'],
]);
let swapCases;
function swapTarget(row) {
  swapCases ??= new Map(Object.keys(CHANNELS).flatMap(key=>pairCases(key,{suite:'full'})
    .map(({id,params,channel})=>[id,{channel,from:params.fromNetworkId,to:params.toNetworkId}])));
  const pair=swapCases.get(row.id);
  const network=pair ? [...new Set([pair.from,pair.to])].map(networkName).join(' → ') : '网络待核实';
  const route=row.lastRoute ?? (row.sent?'build-tx':row.mode==='sse'?'quote-events':'quote');
  const channel=pair && CHANNELS[pair.channel];
  return {network,endpoint:swapRoutes.get(route),label:channel?.displayName ?? channel?.provider.slice(4)};
}

function target(row) {
  if (row.scope==='swap') return swapTarget(row);
  if (row.scope==='borrow') {
    const path=row.id==='BORROW-01'?'markets':/^BORROW-03(?:-|$)/.test(row.id)?'reserves':null;
    return {network:'Solana',label:'Kamino',endpoint:path && 'GET /earn/v1/borrow/'+path};
  }
  const tc=definitions.get(row.id);
  if (!tc) return {network:'网络待核实'};
  let label=row.walletGroup;
  if (label==='单链历史') label='交易历史';
  if (label==='目录、批量及专项') label=tc.name.split(' · ')[0];
  if (tc.path===positionsPath) label=tc.query.isForceRefresh?'持仓刷新':'钱包持仓';
  if (row.scope==='perps') label=tc.name.split(' · ').at(-1);
  return {network:networkFor(tc,row),label,endpoint:(tc.method??'GET')+' '+tc.path};
}

function delivery(row) {
  if (row.id==='API-PERPS-024' && row.sourceId==='API-PERPS-018') return '复用本轮账本';
  if (!row.attempts) return '未发送';
  const http=row.http ?? row.failureTraces?.[0]?.status;
  if (http==='TIMEOUT') return '已发出后超时';
  return Number.isInteger(http) ? 'HTTP '+http : '已发出';
}

// Keep every distinct cause and endpoint. Coalesce identical failures across
// networks without erasing which networks were affected.
export function issueGroups(rows,{modules,envLabel},mixed,standaloneWallet) {
  const groups=new Map();
  for (const row of rows) {
    const {network,endpoint,label}=target(row);
    const title=[mixed && envLabel(row.environment),!standaloneWallet && modules[row.scope],label]
      .filter(Boolean).join(' · ');
    const outcome=delivery(row);
    const cause=safeText(row.reason.trim() || '原因待核实');
    const key=JSON.stringify([title,endpoint,outcome,cause]);
    if (!groups.has(key)) groups.set(key,{title,endpoint,networks:new Set(),outcome,cause,count:0});
    const group=groups.get(key);
    group.networks.add(network);
    group.count++;
  }
  return [...groups.values()];
}
