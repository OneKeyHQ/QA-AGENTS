// Explicit offline allowlist. Only the fixed examples and their roles mirror
// the Desktop registry. Accounts, prices, limits and fee rules are fixtures.
const bnb = { network: 'BNB Chain', networkId: 'fixture:56', token: 'BNB',
  decimals: 18, fee: '0.000001', price: '600' };
const polygon = { network: 'Polygon', networkId: 'fixture:137', token: 'POL',
  decimals: 18, fee: '0.003', price: '0.5' };
const tron = { network: 'Tron', networkId: 'fixture:tron', token: 'TRX',
  decimals: 6, fee: '1', price: '0.25' };

function profile(id, chain, scenario, amount, token = chain.token) {
  const foreign = token !== chain.token;
  const asset = chain.networkId + '/native';
  const verifyFiat = scenario === 'pair' || scenario === 'unit';
  return Object.freeze({
    ...chain, id, token, scenario, amount, verifyFiat,
    type: verifyFiat ? 'preview' : scenario === 'repair' ? 'invalid-amounts' : 'invalid-amount',
    source: 'synthetic', scenarioVersion: 1, ruleVersion: 'fixture-usd-v1',
    assetId: foreign ? chain.networkId + '/contract/' + token : asset,
    feeAssetId: asset, feeToken: chain.token, feeDecimals: chain.decimals,
    feeMode: foreign ? 'separate' : 'native', feeBalance: foreign ? '1' : '10',
    from: 'fixture-sender', to: 'fixture-recipient', available: '10',
    step: '1', ceiling: '0.1', price: foreign ? '1' : chain.price,
  });
}

export const profiles = Object.freeze([
  profile('EVM-001', bnb, 'pair', '0.000001'),
  profile('EVM-003', bnb, 'repair', null),
  profile('EVM-004', bnb, 'zero', '0', 'USDT'),
  profile('EVM-007', polygon, 'unit', '0.000000000000000001'),
  profile('TRON-002', tron, 'pair', '0.001'),
  profile('TRON-003', tron, 'zero', '0'),
]);
