// Market API #155 (c418aac361), public assets only. Order matches the
// network iteration in MARKET-LIST-001 and MARKET-DETAIL-001.
export const panelTokens = Object.freeze([
  { label: 'Solana', networkId: 'sol--101', symbol: 'TRUMP', tokenAddress: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', decimals: 6 },
  { label: 'BSC', networkId: 'evm--56', symbol: 'ASTER', tokenAddress: '0x000ae314e2a2172a039b26378814c252734f556a', decimals: 18 },
  { label: 'Ethereum', networkId: 'evm--1', symbol: 'SHIB', tokenAddress: '0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce', decimals: 18 },
  { label: 'Polygon', networkId: 'evm--137', symbol: 'WMATIC', tokenAddress: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', decimals: 18 },
  { label: 'Base', networkId: 'evm--8453', symbol: 'AERO', tokenAddress: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', decimals: 18 },
  { label: 'Arbitrum', networkId: 'evm--42161', symbol: 'AAVE', tokenAddress: '0xba5DdD1f9d7F570dc94a51479a000E3BCE967196', decimals: 18 },
  // #155 used a different address for both Avalanche JOE checks.
  // JoeToken on C-Chain: https://developers.lfj.gg/amm/contracts
  { label: 'Avalanche', networkId: 'evm--43114', symbol: 'JOE', tokenAddress: '0x6e84a6216eA6dACC71eE8E6b0a5B7322EEbC0fDd', decimals: 18 },
  { label: 'Optimism', networkId: 'evm--10', symbol: 'VELO', tokenAddress: '0x9560e827aF36c94D2Ac33a39bCE1Fe78631088Db', decimals: 18 },
  { label: 'Sui', networkId: 'sui--mainnet', symbol: 'SUI', tokenAddress: '0x2::sui::SUI', decimals: 9 },
].map(Object.freeze));
