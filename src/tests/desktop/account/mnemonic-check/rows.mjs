import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CASE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../docs/qa/testcases/cases/account/2026-12-16_Account-导入助记词地址公钥私钥检查.md');

// query 是链选择器搜索词。chain 是主页网络行的 testid。
// derivation 只在该网络有多条派生规则时存在。
export const CHAINS = {
  Akash: { query: ['Akash'], chain: 'cosmos--akashnet-2' },
  algorand: { query: ['Algorand'], chain: 'algo--4160' },
  Aptos: { query: ['Aptos'], chain: 'aptos--1' },
  Astar: { query: ['Astar'], chain: 'dot--astar' },
  Babylon: { query: ['Babylon'], chain: 'cosmos--bbn-1' },
  BCH: { query: ['Bitcoin Cash'], chain: 'bch--0' },
  BenFen: { query: ['BFC', 'BenFen'], chain: 'bfc--mainnet' },
  BTC: { query: ['Bitcoin'], chain: 'btc--0', derivation: 'select-item-account-derivation-network-btc--0' },
  cardano: { query: ['Cardano'], chain: 'ada--0' },
  Celestia: { query: ['Celestia'], chain: 'cosmos--celestia' },
  CFX: { query: ['Conflux'], chain: 'cfx--1029' },
  cosmos: { query: ['Cosmos'], chain: 'cosmos--cosmoshub-4' },
  'Cronos POS Chain': { query: ['Cronos POS'], chain: 'cosmos--crypto-org-chain-mainnet-1' },
  DOGE: { query: ['Dogecoin'], chain: 'doge--0' },
  ETH: { query: ['Ethereum'], chain: 'evm--1', derivation: 'select-item-account-derivation-network-evm--1' },
  'Fetch.ai': { query: ['Fetch'], chain: 'cosmos--fetchhub-4' },
  FIL: { query: ['Filecoin'], chain: 'fil--314' },
  kaspa: { query: ['Kaspa'], chain: 'kaspa--kaspa', derivation: 'select-item-account-derivation-network-kaspa--kaspa' },
  'KUSAMA AssetHub': { query: ['Kusama', 'KSM', 'KUSAMA'], chain: 'dot--kusama-assethub' },
  LTC: { query: ['Litecoin'], chain: 'ltc--0', derivation: 'select-item-account-derivation-network-ltc--0' },
  Monero: { query: ['Monero'], chain: 'xmr--0', derivation: 'select-item-account-derivation-network-xmr--0' },
  near: { query: ['Near'], chain: 'near--0' },
  Nervos: { query: ['Nervos'], chain: 'nervos--mainnet' },
  Neurai: { query: ['Neurai'], chain: 'neurai--0' },
  nexa: { query: ['Nexa'], chain: 'nexa--0' },
  Nostr: { query: ['Nostr'], chain: 'nostr--0' },
  Osmosis: { query: ['Osmosis'], chain: 'cosmos--osmosis-1' },
  'Polkadot AssetHub': { query: ['Polkadot'], chain: 'dot--asset-hub' },
  Secret: { query: ['Secret'], chain: 'cosmos--secret-4' },
  SOL: { query: ['Solana'], chain: 'sol--101', derivation: 'select-item-account-derivation-network-sol--101' },
  Starknet: { query: ['Starknet'], chain: 'starknet--mainnet', derivation: 'select-item-account-derivation-network-starknet--mainnet' },
  Stellar: { query: ['Stellar'], chain: 'stellar--mainnet' },
  sui: { query: ['SUI'], chain: 'sui--mainnet' },
  Ton: { query: ['TON', 'Open Network'], chain: 'ton--mainnet' },
  Tron: { query: ['Tron'], chain: 'tron--0x2b6653dc' },
};

export function loadRows(label) {
  const rows = [];
  for (const line of readFileSync(CASE_FILE, 'utf8').split('\n')) {
    if (!line.startsWith('|')) continue;
    const cols = line.split('|').slice(1, -1).map((item) => item.trim());
    if (cols.length < 8 || !/^\d+$/.test(cols[0])) continue;
    const [bits, network, path, priv, pub, address1, address20, address50] = cols;
    if (label && bits !== label) continue;
    const chain = CHAINS[network];
    if (!chain) throw new Error(`no chain id for ${network}`);
    rows.push({
      label: bits, network, path, priv, pub, address1, address20, address50, chain,
    });
  }
  if (!rows.length) throw new Error(`no case rows for ${label || 'all'}`);
  return rows;
}

export function matchPathOption(casePath, options) {
  const rule = casePath.trim();
  const textOf = (option) => String(option.text || option).replace(/\s+/g, ' ').trim();
  const find = (pred) => options.find((option) => pred(textOf(option)));
  if (!rule || rule === 'N/A') return null;
  if (rule === 'bip44') return find((text) => /^BIP44/i.test(text));
  if (/^ledger live$/i.test(rule)) return find((text) => text.startsWith('Ledger Live'));
  if (rule === 'Ledger Legacy') return find((text) => text.startsWith('Ledger Legacy'));
  if (rule === 'Legacy') return find((text) => text.startsWith('Legacy') && !text.startsWith('Ledger'));
  if (rule === 'Native SegWit') return find((text) => text.startsWith('Native'));
  if (rule === 'Nested SegWit') return find((text) => text.startsWith('Nested'));
  if (rule === 'Taproot') return find((text) => text.startsWith('Taproot'));
  if (/^onekey$/i.test(rule)) return find((text) => text.startsWith('OneKey'));
  if (rule === 'Official') return find((text) => /Official/i.test(text));
  if (/cake wallet/i.test(rule)) return find((text) => text.startsWith('Cake'));
  if (rule === 'Argent') return find((text) => text.startsWith('Argent'));
  if (rule === 'OpenZeppelin') return find((text) => /Open\s?Zeppelin/i.test(text));
  return find((text) => text.startsWith(rule));
}
