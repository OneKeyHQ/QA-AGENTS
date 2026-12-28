// Wallet production. Keep each numeric slot stable across
// directory reorderings. The final flag denotes network/list?onlyEvmNetworks=true.
// list/all also includes presets. Never use a live response as an outbound target.
// Product exclusions take precedence over a stale LISTED in either endpoint.
// Never reuse a removed slot, even if the network disappears from the directory.
export const delistedB2 = 'evm--223';
export const excludedNetworks = Object.freeze([
  'evm--1284', 'evm--53456', delistedB2, 'dynex--0', 'dot--bifrost-ksm', 'evm--61900',
  'evm--1100',       // 5 Dymension
  'evm--1111',       // 6 WEMIX3.0
  'evm--1116',       // 7 Core
  'evm--1666600000', // 16 Harmony
  'evm--34443',      // 34 Mode
  'evm--48900',      // 45 Zircuit
  'evm--6001',       // 54 BounceBit
  'evm--810180',     // 64 zkLink Nova
]);
// Used for Test panel selections until a valid full directory is available.
// The Test directory on 2026-12-15 explicitly marked both as TRASH.
export const testUnavailable = Object.freeze(['evm--100', 'evm--1101']);

export const networks = Object.freeze([
  [0, 'evm--1', 'Ethereum', true],
  [1, 'evm--10', 'Optimism', true],
  [2, 'evm--10001', 'EthereumPoW', true],
  [3, 'evm--1030', 'Conflux eSpace', true],
  [4, 'evm--1088', 'Metis'],
  [9, 'evm--130', 'Unichain', true],
  [10, 'evm--1313161554', 'Aurora', true],
  [11, 'evm--1329', 'Sei', true],
  [12, 'evm--137', 'Polygon', true],
  [13, 'evm--14', 'Flare', true],
  [14, 'evm--143', 'Monad', true],
  [15, 'evm--146', 'Sonic', true],
  [17, 'evm--167000', 'Taiko', true],
  [18, 'evm--1672', 'Pharos', true],
  [19, 'evm--169', 'Manta Pacific', true],
  [20, 'evm--177', 'HashKey Chain', true],
  [21, 'evm--196', 'X Layer', true],
  [22, 'evm--200901', 'Bitlayer', true],
  [23, 'evm--2020', 'Ronin', true],
  [24, 'evm--20250217', 'Xphere Mainnet', true],
  [25, 'evm--204', 'opBNB', true],
  [26, 'evm--21970', 'APChain', true],
  [27, 'evm--2222', 'Kava', true],
  [29, 'evm--25', 'Cronos', true],
  [30, 'evm--288', 'Boba', true],
  [32, 'evm--314', 'Filecoin FEVM', true],
  [33, 'evm--324', 'zkSync Era', true],
  [35, 'evm--369', 'PulseChain', true],
  [36, 'evm--4200', 'Merlin', true],
  [37, 'evm--42161', 'Arbitrum', true],
  [38, 'evm--42220', 'Celo'],
  [39, 'evm--43114', 'Avalanche', true],
  [41, 'evm--4663', 'Robinhood', true],
  [42, 'evm--4689', 'IoTex', true],
  [43, 'evm--47763', 'Neo X Mainnet', true],
  [44, 'evm--480', 'World Chain', true],
  [46, 'evm--50', 'XDC Network', true],
  [47, 'evm--5000', 'Mantle', true],
  [48, 'evm--5042', 'Arc', true],
  [49, 'evm--534352', 'Scroll', true],
  [51, 'evm--56', 'BNB Chain', true],
  [52, 'evm--5680', 'SCDO Shard0', true],
  [53, 'evm--59144', 'Linea', true],
  [55, 'evm--60808', 'BOB', true],
  [56, 'evm--61', 'Ethereum Classic', true],
  [58, 'evm--648', 'Endurance', true],
  [60, 'evm--747474', 'Katana', true],
  [61, 'evm--7560', 'Cyber', true],
  [62, 'evm--7777777', 'Zora'],
  [63, 'evm--800001', 'OctaSpace', true],
  [65, 'evm--8217', 'Kaia'],
  [66, 'evm--8453', 'Base', true],
  [67, 'evm--9745', 'Plasma', true],
  [68, 'evm--9798', 'Data Trade Chain', true],
  [69, 'evm--988', 'Stable', true],
  [70, 'evm--999', 'HyperEVM', true],
  [71, 'evm--99901', 'Elysium', true],
  [121, 'evm--100', 'Gnosis Chain'],
  [122, 'evm--1101', 'Polygon zkEVM'],
  [72, 'ada--0', 'Cardano'],
  [73, 'algo--4160', 'Algorand'],
  [74, 'alph--mainnet', 'Alephium Mainnet'],
  [75, 'aptos--1', 'Aptos'],
  [76, 'bch--0', 'Bitcoin Cash'],
  [77, 'bfc--mainnet', 'BFC'],
  [78, 'btc--0', 'Bitcoin'],
  [79, 'cfx--1029', 'Conflux'],
  [80, 'cosmos--akashnet-2', 'Akash'],
  [81, 'cosmos--bbn-1', 'Babylon Genesis'],
  [82, 'cosmos--celestia', 'Celestia'],
  [83, 'cosmos--cosmoshub-4', 'Cosmos'],
  [84, 'cosmos--crypto-org-chain-mainnet-1', 'Cronos POS Chain'],
  [85, 'cosmos--fetchhub-4', 'Fetch.ai'],
  [86, 'cosmos--juno-1', 'Juno'],
  [87, 'cosmos--noble-1', 'NOBLE'],
  [88, 'cosmos--osmosis-1', 'Osmosis'],
  [89, 'cosmos--secret-4', 'Secret Network'],
  [90, 'doge--0', 'Dogecoin'],
  [91, 'dot--asset-hub', 'PolkadotAssetHub'],
  [92, 'dot--astar', 'Astar'],
  [93, 'dot--bifrost', 'Bifrost'],
  [95, 'dot--hydration', 'Hydration'],
  [96, 'dot--kusama', 'Kusama'],
  [97, 'dot--kusama-assethub', 'KusamaAssetHub'],
  [98, 'dot--polkadot', 'Polkadot'],
  [100, 'fil--314', 'Filecoin'],
  [101, 'kaspa--kaspa', 'Kaspa'],
  [102, 'lightning--0', 'Lightning Network'],
  [104, 'ltc--0', 'Litecoin'],
  [105, 'near--0', 'Near'],
  [106, 'neo--3', 'Neo N3'],
  [107, 'nervos--mainnet', 'Nervos'],
  [108, 'neurai--0', 'Neurai'],
  [109, 'nexa--0', 'Nexa'],
  [110, 'nostr--0', 'Nostr'],
  [111, 'scdo--net1', 'SCDO'],
  [112, 'sol--101', 'Solana'],
  [113, 'starknet--mainnet', 'Starknet'],
  [114, 'stellar--mainnet', 'Stellar'],
  [115, 'sui--mainnet', 'SUI'],
  [116, 'ton--mainnet', 'The Open Network'],
  [117, 'tron--0x2b6653dc', 'Tron'],
  [118, 'xmr--0', 'Monero'],
  [119, 'xrp--0', 'XRP Ledger'],
  [120, 'zec--0', 'Zcash'],
].map(([slot, networkId, name, serverEvm = false]) =>
  Object.freeze({slot, networkId, name, serverEvm})));

export const nftNetworks = Object.freeze([
  'evm--1','evm--8453','evm--10','evm--56','evm--137','evm--42161','evm--43114','sol--101','evm--999',
]); // networkUtils.getEnabledNFTNetworkIds, app-monorepo 69a579bad8
