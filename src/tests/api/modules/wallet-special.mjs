// Wallet read-only samples aligned with app-monorepo 69a579bad8. Both POSTs
// use one immutable, unsigned, zero-value transfer to the same public account.
import { ACCOUNTS, NETWORKS } from '../swap/data/fixtures.mjs';
import { count, decimal, define, empty, failed, object, passed, positive, text } from './checks.mjs';

const networkId = NETWORKS.ethereum.id;
const accountAddress = ACCOUNTS.evm;
const encodedTx = Object.freeze({chainId:1,from:accountAddress,to:accountAddress,value:'0x0',data:'0x'});
const transaction = Object.freeze({networkId,accountAddress,encodedTx});
const evmAddress = /^0x[0-9a-f]{40}$/i;
const canonical = (network,address) => network.startsWith('evm--') ? address.toLowerCase() : address;
const matches = (network,value,expected) => text(value) &&
  canonical(network,value) === canonical(network,expected);

function sample(id,name,method,route,query,sourceIds,verify) {
  const path = '/wallet/v1/account/' + route;
  const tc = define(id,'wallet',name,path,query,null,(data) => {
    if (!object(data) || data.error || data.success === false) return failed('钱包查询失败或返回结构异常');
    if (Object.hasOwn(data,'networkId') && data.networkId !== query.networkId) return failed('回显网络与请求不符');
    for (const key of ['accountAddress','fromAddress','toAddress']) {
      if (Object.hasOwn(query,key) && Object.hasOwn(data,key) && !matches(query.networkId,data[key],query[key])) {
        return failed(key + ' 与请求不匹配');
      }
    }
    return verify(data,query);
  });
  return {...tc,method,query:Object.freeze(query),sourceIds};
}

function resolveName(data) {
  // ServiceNameResolver consumes IResolveNameResp.showSymbol. The API also
  // spells it shownSymbol. ENS records can change, so check the address shape.
  if (!text(data.shownSymbol ?? data.showSymbol) || !Array.isArray(data.names) ||
      !data.names.every(item => text(item?.subtype) && text(item.value))) {
    return failed('域名解析列表或网络标识异常');
  }
  const results = data.names.filter(item => item.subtype === 'eth');
  if (!results.length || !results.every(r => evmAddress.test(r.value) && !/^0x0{40}$/i.test(r.value))) {
    return failed('域名未解析到有效的以太坊地址');
  }
  return passed('已核对以太坊域名记录和地址格式');
}

function checkBadges(data) {
  if (data.isContract !== true) return failed('目标 USDC 合约缺少正确的合约标记');
  if (!['0','1','2'].includes(data.interacted)) return failed('地址交互标记超出枚举');
  for (const field of ['isScam','isCex']) {
    if (Object.hasOwn(data,field) && typeof data[field] !== 'boolean') return failed(field + ' 应为布尔值');
  }
  for (const field of ['label','cexLabel']) {
    if (Object.hasOwn(data,field) && typeof data[field] !== 'string') return failed(field + ' 应为字符串');
  }
  if (Object.hasOwn(data,'badges') &&
      (!Array.isArray(data.badges) || !data.badges.every(b => text(b?.type) && text(b.label)))) {
    return failed('地址标签列表或标签内容异常');
  }
  return passed('已核对 USDC 合约标记、地址交互枚举和标签');
}

// Compare validated decimal strings without rounding sub-Gwei differences.
function exceeds(a,b) {
  const [left,fracA=''] = a.replace(/^0+(?=\d)/,'').split('.');
  const [right,fracB=''] = b.replace(/^0+(?=\d)/,'').split('.');
  if (left.length !== right.length) return left.length > right.length;
  const precision = Math.max(fracA.length,fracB.length);
  return left === right ? fracA.padEnd(precision,'0') > fracB.padEnd(precision,'0') : left > right;
}

const gasLimit = item => text(item?.gasLimit) && /^\d+$/.test(item.gasLimit) && positive(item.gasLimit);
function estimate(data) {
  if (data.nativeSymbol !== 'ETH' || data.nativeDecimals !== 18 || data.feeDecimals !== 9 ||
      !text(data.feeSymbol) || data.feeSymbol.toLowerCase() !== 'gwei') {
    return failed('以太坊原生币或手续费单位、精度不符');
  }
  if (data.isEIP1559 !== true || !decimal(data.baseFee) ||
      !Array.isArray(data.gasEIP1559) || !data.gasEIP1559.length) {
    return failed('缺少有效的 EIP-1559 费率或基础费');
  }
  for (const [i,tier] of data.gasEIP1559.entries()) {
    if (!gasLimit(tier) || !positive(tier.maxFeePerGas) || !decimal(tier.maxPriorityFeePerGas) ||
        exceeds(tier.maxPriorityFeePerGas,tier.maxFeePerGas)) {
      return failed('gasEIP1559[' + i + '] 燃料上限无效或优先费超过最高费');
    }
  }
  if (Object.hasOwn(data,'gas') && (!Array.isArray(data.gas) ||
      !data.gas.every(tier => gasLimit(tier) && positive(tier.gasPrice)))) {
    return failed('传统费率或燃料上限异常');
  }
  return passed('已核对以太坊费率单位和 ' + data.gasEIP1559.length + ' 档 EIP-1559 估费');
}

function parse(data,query) {
  const to = data.parsedTx?.to;
  if (!matches(query.networkId,data.accountAddress,query.accountAddress) ||
      !matches(query.networkId,to?.address,query.encodedTx.to)) {
    return failed('交易解析的账户或目标地址与样本不符');
  }
  if (data.type !== 'send' || !object(data.display) ||
      !count(to.riskLevel) || typeof to.isContract !== 'boolean' ||
      (Object.hasOwn(data,'isConfirmationRequired') && typeof data.isConfirmationRequired !== 'boolean')) {
    return failed('零值转账解析类型、展示数据或风险标记异常');
  }
  return passed('已核对零值交易解析的类型、双方地址和风险标记');
}

function nftList(data,query) {
  if (!Array.isArray(data.data)) return failed('NFT 列表结构异常');
  if (!data.data.length) return empty('当前账户无 NFT，未核验藏品明细');
  const seen = new Set();
  for (const [i,item] of data.data.entries()) {
    if (!object(item) || !text(item.collectionAddress)) return failed('NFT[' + i + '] 缺少集合地址');
    // ServiceNFT.fetchNFTDetails uses the address alone for a nil itemId.
    // Only Solana list responses have been verified to use this identity.
    const addressOnly = query.networkId === 'sol--101' && item.itemId == null;
    if (!addressOnly && !text(item.itemId)) return failed('NFT[' + i + '] 藏品编号 itemId 缺失或无效');
    if (!text(item.collectionType) || typeof item.collectionName !== 'string' ||
        typeof item.collectionSymbol !== 'string' || !positive(item.amount) ||
        (Object.hasOwn(item,'networkId') && item.networkId !== query.networkId) ||
        (Object.hasOwn(item,'riskLevel') && !count(item.riskLevel)) ||
        (item.metadata != null && !object(item.metadata))) {
      return failed('NFT[' + i + '] 网络、藏品身份、数量或元数据异常');
    }
    const key = JSON.stringify([canonical(query.networkId,item.collectionAddress),item.itemId ?? null]);
    if (seen.has(key)) return failed('NFT[' + i + '] 藏品标识重复');
    seen.add(key);
  }
  return passed('已核对 ' + seen.size + ' 条 NFT 的藏品标识、数量和唯一性');
}

export const specialCases = [
  sample('API-WALLET-020','Ethereum · ENS 域名解析','GET','resolve-name',
    {networkId,name:'vitalik.eth'},[7211346,4333676],resolveName),
  sample('API-WALLET-021','Ethereum · USDC 地址标签','GET','badges',
    {networkId,fromAddress:accountAddress,toAddress:NETWORKS.ethereum.usdc},[],checkBadges),
  sample('API-WALLET-022','Ethereum · 零值交易手续费预估','POST','estimate-fee',transaction,[4333665],estimate),
  sample('API-WALLET-023','Ethereum · 零值交易解析','POST','parse-transaction',transaction,[7590462,6916478],parse),
];

export function nftListCase(id,networkId,label,accountAddress) {
  return sample(id,label + ' · NFT 列表','GET','nft/list',
    {networkId,accountAddress,limit:'20'},[4328324],nftList);
}
