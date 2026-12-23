import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VECTOR_FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../docs/qa/test-data/account/mnemonic-check/vectors.json',
);

// 网络映射以稳定 chain id 为键；query 是链选择器搜索词，chain 是主页网络行 testid。
export const NETWORK_CATALOG = {
  'cosmos--akashnet-2': { network: 'Akash', query: ['Akash'], chain: 'cosmos--akashnet-2' },
  'algo--4160': { network: 'algorand', query: ['Algorand'], chain: 'algo--4160' },
  'aptos--1': { network: 'Aptos', query: ['Aptos'], chain: 'aptos--1' },
  'dot--astar': { network: 'Astar', query: ['Astar'], chain: 'dot--astar' },
  'cosmos--bbn-1': { network: 'Babylon', query: ['Babylon'], chain: 'cosmos--bbn-1' },
  'bch--0': { network: 'BCH', query: ['Bitcoin Cash'], chain: 'bch--0' },
  'bfc--mainnet': { network: 'BenFen', query: ['BFC', 'BenFen'], chain: 'bfc--mainnet' },
  'btc--0': { network: 'BTC', query: ['Bitcoin'], chain: 'btc--0', derivation: 'select-item-account-derivation-network-btc--0' },
  'ada--0': { network: 'cardano', query: ['Cardano'], chain: 'ada--0' },
  'cosmos--celestia': { network: 'Celestia', query: ['Celestia'], chain: 'cosmos--celestia' },
  'cfx--1029': { network: 'CFX', query: ['Conflux'], chain: 'cfx--1029' },
  'cosmos--cosmoshub-4': { network: 'cosmos', query: ['Cosmos'], chain: 'cosmos--cosmoshub-4' },
  'cosmos--crypto-org-chain-mainnet-1': { network: 'Cronos POS Chain', query: ['Cronos POS'], chain: 'cosmos--crypto-org-chain-mainnet-1' },
  'doge--0': { network: 'DOGE', query: ['Dogecoin'], chain: 'doge--0' },
  'evm--1': { network: 'ETH', query: ['Ethereum'], chain: 'evm--1', derivation: 'select-item-account-derivation-network-evm--1' },
  'cosmos--fetchhub-4': { network: 'Fetch.ai', query: ['Fetch'], chain: 'cosmos--fetchhub-4' },
  'fil--314': { network: 'FIL', query: ['Filecoin'], chain: 'fil--314' },
  'kaspa--kaspa': { network: 'kaspa', query: ['Kaspa'], chain: 'kaspa--kaspa', derivation: 'select-item-account-derivation-network-kaspa--kaspa' },
  'dot--kusama-assethub': { network: 'KUSAMA AssetHub', query: ['Kusama', 'KSM', 'KUSAMA'], chain: 'dot--kusama-assethub' },
  'ltc--0': { network: 'LTC', query: ['Litecoin'], chain: 'ltc--0', derivation: 'select-item-account-derivation-network-ltc--0' },
  'xmr--0': { network: 'Monero', query: ['Monero'], chain: 'xmr--0', derivation: 'select-item-account-derivation-network-xmr--0' },
  'near--0': { network: 'near', query: ['Near'], chain: 'near--0' },
  'nervos--mainnet': { network: 'Nervos', query: ['Nervos'], chain: 'nervos--mainnet' },
  'neurai--0': { network: 'Neurai', query: ['Neurai'], chain: 'neurai--0' },
  'nexa--0': { network: 'nexa', query: ['Nexa'], chain: 'nexa--0' },
  'nostr--0': { network: 'Nostr', query: ['Nostr'], chain: 'nostr--0' },
  'cosmos--osmosis-1': { network: 'Osmosis', query: ['Osmosis'], chain: 'cosmos--osmosis-1' },
  'dot--asset-hub': { network: 'Polkadot AssetHub', query: ['Polkadot'], chain: 'dot--asset-hub' },
  'cosmos--secret-4': { network: 'Secret', query: ['Secret'], chain: 'cosmos--secret-4' },
  'sol--101': { network: 'SOL', query: ['Solana'], chain: 'sol--101', derivation: 'select-item-account-derivation-network-sol--101' },
  'starknet--mainnet': { network: 'Starknet', query: ['Starknet'], chain: 'starknet--mainnet', derivation: 'select-item-account-derivation-network-starknet--mainnet' },
  'stellar--mainnet': { network: 'Stellar', query: ['Stellar'], chain: 'stellar--mainnet' },
  'sui--mainnet': { network: 'sui', query: ['SUI'], chain: 'sui--mainnet' },
  'ton--mainnet': { network: 'Ton', query: ['TON', 'Open Network'], chain: 'ton--mainnet' },
  'tron--0x2b6653dc': { network: 'Tron', query: ['Tron'], chain: 'tron--0x2b6653dc' },
};

export const CHAINS = Object.fromEntries(
  Object.values(NETWORK_CATALOG).map((item) => [item.network, item]),
);

function readVectors() {
  return JSON.parse(readFileSync(VECTOR_FILE, 'utf8'));
}

export function loadSamples() {
  const data = readVectors();
  if (data.status !== 'permanently-public-qa-vector') {
    throw new Error(`mnemonic vectors are not approved public QA data: ${data.status}`);
  }
  return data.samples;
}

export function loadRows(label) {
  const data = readVectors();
  if (data.status !== 'permanently-public-qa-vector') {
    throw new Error(`mnemonic vectors are not approved public QA data: ${data.status}`);
  }
  const sampleId = label ? `M${label}` : null;
  const rows = data.vectors
    .filter((row) => !sampleId || row.sampleId === sampleId)
    .map((row) => {
      const catalog = NETWORK_CATALOG[row.networkId];
      if (!catalog) throw new Error(`no UI network mapping for ${row.networkId}`);
      if (catalog.network !== row.network) {
        throw new Error(`network name mismatch for ${row.networkId}: ${row.network} != ${catalog.network}`);
      }
      return {
        label: String(data.samples.find((sample) => sample.id === row.sampleId)?.wordCount ?? ''),
        networkId: row.networkId,
        network: row.network,
        path: row.path,
        priv: row.privateKey1 ?? 'N/A',
        pub: row.publicKey1 ?? 'N/A',
        address1: row.address1,
        address20: row.address20,
        address50: row.address50,
        chain: catalog,
      };
    });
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
