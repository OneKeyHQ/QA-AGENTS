// OK-67767, app-monorepo 428cbae14a. The session requests ONE set of
// wallets per verified recipient and destination, never per source token.
import { createHash } from 'node:crypto';
import { empty, failed, object, passed, text } from './checks.mjs';
import { recipientAddress } from './perps-recipient.mjs';

const spot = '0x6d1e7cde53ba9467b783cb7c530ce054';
const perp = '0x00000000000000000000000000000000';
const modes = new Set(['unifiedAccount', 'portfolioMargin', 'disabled', 'default', 'dexAbstraction']);

export function addressQuery(mode) {
  if (!modes.has(mode)) throw new TypeError('未确认 Hyperliquid 账户模式，不能确定充值目标');
  return {
    recipientAddress, destinationChainType: 'ethereum', destinationChainId: '1337',
    destinationTokenAddress: mode === 'unifiedAccount' ? spot : perp,
  };
}

const sameHex = (a, b) => text(a) && a.toLowerCase() === b.toLowerCase();
const family = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,19}$/i.test(value);
const evm = type => type === 'ethereum' || type === 'evm';
const isBitcoin = type => type === 'bitcoin' || type === 'btc';
const addressKey = (type, value) => evm(type) || (isBitcoin(type) && /^bc1/i.test(value))
  ? value.toLowerCase() : value;
const sha = bytes => createHash('sha256').update(bytes).digest();

function base58(address) {
  if (address.length > 44) return;
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = 0n;
  for (const ch of address) {
    const digit = alphabet.indexOf(ch);
    if (digit < 0) return;
    n = n * 58n + BigInt(digit);
  }
  const bytes = [];
  while (n) {
    bytes.push(Number(n & 255n));
    n >>= 8n;
  }
  for (let i = 0; address[i] === '1'; ++i) bytes.push(0);
  return Buffer.from(bytes.reverse());
}

// BIP 173/350. Only the Bitcoin mainnet HRP "bc" is accepted.
function segwit(address) {
  if (address.length > 74 || address.length < 14 ||
      (address !== address.toLowerCase() && address !== address.toUpperCase())) return false;
  const words = [...address.slice(3).toLowerCase()].map(c => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c));
  const version = words[0];
  if (version > 16 || words.includes(-1)) return false;
  const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let check = 1;
  for (const word of [3, 3, 0, 2, 3, ...words]) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ word;
    for (let i = 0; i < 5; ++i) if (top & (1 << i)) check ^= generators[i];
  }
  const bits = (words.length - 7) * 5; // Exclude version and checksum.
  const pad = bits % 8;
  const length = Math.floor(bits / 8);
  return check === (version === 0 ? 1 : 0x2bc830a3) && pad < 5 &&
    (words.at(-7) & ((1 << pad) - 1)) === 0 && length >= 2 && length <= 40 &&
    (version !== 0 || length === 20 || length === 32);
}

function validAddress(type, address) {
  if (evm(type)) return /^0x[0-9a-fA-F]{40}$/.test(address) && !/^0x0+$/.test(address);
  if (isBitcoin(type) && /^bc1/i.test(address)) return segwit(address);
  const decoded = base58(address);
  if (type === 'solana' || type === 'sol') return decoded?.length === 32 && decoded.some(b => b !== 0);
  if (!isBitcoin(type) && type !== 'tron') return undefined;
  if (decoded?.length !== 25 || !decoded.subarray(1, 21).some(b => b !== 0)) return false;
  const versionOK = type === 'tron' ? decoded[0] === 0x41 : [0, 5].includes(decoded[0]);
  return versionOK && sha(sha(decoded.subarray(0, 21))).subarray(0, 4).equals(decoded.subarray(21));
}

function checkEnvelope(body, query) {
  if (!object(query) || Object.keys(query).length !== 4 || !sameHex(query.recipientAddress, recipientAddress) ||
      query.destinationChainType !== 'ethereum' || query.destinationChainId !== '1337' ||
      ![spot, perp].includes(query.destinationTokenAddress)) return '充值地址请求不属于核准的账户和目标';
  if (!object(body) || body.code !== 0 || body.error || body.success === false || !object(body.data)) {
    return '充值地址业务码或响应结构异常';
  }
  const { sessionId, depositWalletId, depositAddress, sourceChainType, wallets, echo } = body.data;
  if (!text(sessionId) || !text(depositWalletId) || !text(depositAddress) ||
      !family(sourceChainType) || !Array.isArray(wallets)) return '充值会话、钱包标识、默认地址或钱包列表异常';
  if (!object(echo) || !sameHex(echo.recipientAddress, query.recipientAddress) ||
      echo.destinationChainType !== query.destinationChainType ||
      echo.destinationChainId !== query.destinationChainId ||
      !sameHex(echo.destinationTokenAddress, query.destinationTokenAddress)) return '充值地址回显的收款账户或目标不符';
}

// Match pickUnifoldDepositWallet: primary wins, otherwise use the first wallet
// for this chain type. Verify every row before projecting any catalog coverage.
function walletIndex(data) {
  const groups = new Map(), owners = new Map();
  for (const row of data.wallets) {
    if (!object(row) || !family(row.chainType) || !text(row.address) || row.address.length > 128 ||
        /\s/.test(row.address) || typeof row.isPrimary !== 'boolean') return failed('充值钱包字段缺失或类型异常');
    const type = row.chainType.toLowerCase();
    const key = addressKey(type, row.address);
    if (!groups.has(type)) groups.set(type, { selected: row });
    const group = groups.get(type);
    if (row.isPrimary) {
      if (group.primary) group.error = '同链家族返回多个主钱包';
      group.primary = true;
      group.selected = row;
    }
    if (owners.has(key)) {
      const owner = owners.get(key);
      group.error = owner === type ? '同链家族返回重复钱包地址' : '不同链家族误用相同充值地址';
      groups.get(owner).error = group.error;
    }
    owners.set(key, type);
    const valid = validAddress(type, row.address);
    if (valid === false) group.error ??= '充值地址格式、网络或校验和异常';
    if (valid === undefined) group.unknown = true;
  }
  const type = data.sourceChainType.toLowerCase();
  const group = groups.get(type);
  if (!group) return { groups, error: '默认充值地址的链家族缺少对应钱包' };
  if (validAddress(type, data.depositAddress) === false ||
      addressKey(type, data.depositAddress) !== addressKey(type, group.selected.address)) {
    group.error ??= '默认充值地址与来源链选中钱包不符';
  }
  return { groups };
}

// Only short public catalog labels may reach reports. Do not include raw
// addresses, session/deposit identifiers or provider error messages.
function sources(catalog, data) {
  if (!Array.isArray(catalog) || !catalog.length) return;
  const hidden = new Set([data.sessionId, data.depositWalletId, data.depositAddress,
    ...data.wallets.map(w => w.address)].map(v => v.toLowerCase()));
  const label = value => text(value) && /^[\p{L}\p{N}\p{Sc}_.+() /-]{1,32}$/u.test(value) &&
    !/0x[\da-f]{8}|[A-Za-z0-9]{22}/i.test(value) && !hidden.has(value.toLowerCase());
  const rows = [], seen = new Set();
  for (const asset of catalog) {
    if (!object(asset) || !label(asset.symbol) || !Array.isArray(asset.chains) || !asset.chains.length) return;
    for (const chain of asset.chains) {
      if (!object(chain) || !family(chain.chain_type) || !label(chain.chain_type) || !label(chain.chain_id) ||
          !label(chain.chain_name) || typeof chain.token_address !== 'string') return;
      const type = chain.chain_type.toLowerCase();
      const id = JSON.stringify([asset.symbol, type, chain.chain_id, addressKey(type, chain.token_address)]);
      if (seen.has(id)) return;
      seen.add(id);
      rows.push({ symbol: asset.symbol, chainType: type, chainId: chain.chain_id, network: chain.chain_name,
        token: chain.token_address });
    }
  }
  return rows;
}

export function checkAddress(body, query, catalog) {
  const error = checkEnvelope(body, query);
  if (error) return failed(error);
  const result = walletIndex(body.data);
  if (!result.groups) return result;
  const rows = sources(catalog, body.data);
  if (!rows) return failed('来源目录为空、包含重复组合或来源标识无效');
  const coverage = rows.map(({ token, ...source }) => {
    const type = source.chainType;
    const group = result.groups.get(type);
    let verdict;
    if (!group) verdict = failed('目录有该链但未返回对应钱包，客户端将过滤该来源');
    else if (group.error) verdict = failed(group.error);
    else if (addressKey(type, token) === addressKey(type, group.selected.address)) {
      verdict = failed('充值地址与来源代币合约相同');
    } else if (group.unknown) verdict = empty('已匹配钱包，该链地址格式尚未支持校验');
    else verdict = passed('已匹配该链家族的充值地址');
    return { ...source, ...verdict };
  });
  const issue = result.error ?? coverage.find(r => r.status === 'failed')?.reason ??
    [...result.groups.values()].find(g => g.error)?.error;
  if (issue) return { ...failed(issue), coverage };
  if (coverage.some(r => r.status === 'skipped')) return { ...empty('部分来源地址格式尚未验证'), coverage };
  return { ...passed('已核对账户与目标回显、充值地址及所有来源组合'), coverage };
}
