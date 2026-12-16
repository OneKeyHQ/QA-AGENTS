import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from '../../src/tests/api/modules/perps.mjs';

export const displayName = '合约公共配置、行情和支持资产离线契约';

const byId = id => cases.find(tc => tc.id === 'API-PERPS-' + id);
const [config, all, hot, crypto, perp, spot] = ['001','002','003','004','005','006'].map(byId);
const baseline = Array.from({length:17}, (_,i)=>byId(String(i+1).padStart(3,'0')));
const activation = byId('014'), history = byId('015');
const eligibility = { userExists: false, activationFee: '0.01', isSanctioned: false, sponsored: true };
const execution = { executionId: 'sample-1', status: 'delayed', terminal: false, destinationTransactionHashes: [] };
const referrerConfig = { agentTTL: 1, referrerRate: 0, configVersion: 2 };
const tab = { tabId: 'crypto', name: 'Crypto', tokens: ['BTC', 'ETH'] };
const token = {
  name: 'BTC', displayName: 'BTC', tokenImageUrl: '', maxLeverage: 40,
  markPrice: '12.5', prevDayPrice: '25', change24hPercent: -50,
  volume24h: '0', openInterest: '0', fundingRate: '-0.000012',
};
const market = { updatedAt: 1700000000000, tokens: [token] };
const chain = {
  chain_id: '42161', chain_type: 'ethereum', chain_name: 'Arbitrum One',
  token_address: '0x' + 'ab'.repeat(20), decimals: 6, icon_url: '',
  minimum_deposit_amount_usd: 3, estimated_processing_time: 60,
  max_slippage_percent: 0.25, estimated_price_impact_percent: 0,
};
const asset = {
  name: 'USD Coin', symbol: 'USDC', icon_url: '', is_newly_added: false,
  is_stablecoin: true, chains: [chain],
};

function expect(tc, data, status = 'failed') {
  const result = tc.check({ code: 0, data });
  assert.equal(result.status, status, tc.id + ' ' + result.reason);
  assert.deepEqual(Object.keys(result).sort(), ['reason', 'status']);
  assert.match(result.reason, /[\u4e00-\u9fff]/);
  assert.doesNotMatch(result.reason, /private|0x[a-f0-9]{32,}/i);
}

test('only reviewed config, category, directory and recipient queries are registered', () => {
  assert.ok(baseline.every(Boolean),'原有配置、分类、目录和账户检查必须保留');
  assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
  assert.ok(cases.every(c => c.module === 'perps'));
  assert.deepEqual(config.sourceIds, [7642500]);
  assert.ok(baseline.filter(tc=>![config,activation,history].includes(tc)).every(tc=>tc.sourceIds.length===0));
  for (const tc of [activation,history]) {
    assert.deepEqual(tc.sourceIds, [7642511]);
    assert.deepEqual(Object.keys(tc.query), ['recipientAddress']);
    assert.ok(/^0x[a-f0-9]{40}$/i.test(tc.query.recipientAddress));
    assert.ok(tc.query.recipientAddress === activation.query.recipientAddress);
  }
  assert.equal(config.path, '/utility/v1/perp-config');
  assert.deepEqual(config.query, { assetTypeVersion: '3' });
  for (const [tc, category] of [[all, 'all'], [hot, 'hot'], [crypto, 'crypto']]) {
    assert.equal(tc.path, '/utility/v2/market/perps/token-list');
    assert.deepEqual(tc.query, { category, assetTypeVersion: '3' });
  }
  for (const [tc, destinationTokenAddress] of [
    [perp, '0x' + '0'.repeat(32)], [spot, '0x6d1e7cde53ba9467b783cb7c530ce054'],
  ]) {
    assert.equal(tc.path, '/wallet/v1/perp/unifold/supported-assets');
    assert.deepEqual(tc.query, { destinationChainType: 'ethereum', destinationChainId: '1337', destinationTokenAddress });
    tc.query.destinationTokenAddress = 'private';
    assert.equal(tc.query.destinationTokenAddress, destinationTokenAddress);
  }
});

test('a valid payload cannot override a failed envelope or fabricate a pass for another endpoint', () => {
  for (const tc of cases) {
    const data = tc.path === config.path ? { referrerConfig } : tc.path === perp.path ? [asset] :
      tc.path === activation.path ? eligibility : tc.path === history.path ? [execution] :
      tc.path === all.path ? market : undefined;
    if (data) expect(tc, data, 'passed');
    for (const patch of [{code: '0'}, {code: 503}, {success: false}, {error: 'private'}, {data: null}, {data: {}}]) {
      const result = tc.check({code: 0, data, ...patch});
      assert.equal(result.status, 'failed');
      assert.doesNotMatch(result.reason, /private/);
    }
    if (data) expect(tc, tc.path === config.path ? market : { referrerConfig });
  }
});

test('config accepts text or numeric versions and still rejects malformed switches, rates and TTL', () => {
  for (const configVersion of [0, 2, '2', 'v2']) {
    expect(config, { referrerConfig: {configVersion} }, 'passed');
  }
  for (const configVersion of ['', ' ', null, false, {}, [], NaN, Infinity]) {
    expect(config, { referrerConfig: {configVersion} });
  }
  for (const ref of [null, [], {}, {agentTTL: -1}, {agentTTL: 1.5}, {referrerRate: -1}, {referrerRate: Infinity}]) {
    expect(config, { referrerConfig: ref });
  }
  for (const key of ['disablePerp', 'ipDisablePerp', 'usePerpWeb', 'disablePerpActionPerp', 'unifoldDepositEnabled']) {
    expect(config, { referrerConfig, commonConfig: { [key]: false } }, 'passed');
    expect(config, { referrerConfig, commonConfig: { [key]: 'false' } });
  }
  expect(config, { referrerConfig, commonConfig: { withdrawChannel: 'cctp' } }, 'passed');
  expect(config, { referrerConfig, commonConfig: { withdrawChannel: 'legacy' } }, 'passed');
  expect(config, { referrerConfig, commonConfig: { withdrawChannel: 'private' } });
});

test('categories use distinct IDs, accept shared coins across tabs, and inspect every alias', () => {
  const valid = { referrerConfig, tokenSelectorTabs: [tab, { ...tab, tabId: 'hot' }],
    tokenSearchAliases: { BTC: { aliases: ['bitcoin', '比特币'], subtitle: '比特币' } } };
  expect(config, valid, 'passed');
  for (const tokenSelectorTabs of [null, [tab, tab], [null], [{...tab, tokens: ['BTC', 'BTC']}],
    [{...tab, name: ' '}], [{...tab, tokens: [false]}]]) expect(config, { ...valid, tokenSelectorTabs });
  for (const tokenSearchAliases of [[], {BTC: null}, {BTC: {aliases: ['btc', ' ']}},
    {BTC: {aliases: ['btc'], subtitle: 1}}]) expect(config, { ...valid, tokenSearchAliases });
});

test('market categories validate all rows and distinguish same tickers on different DEXes', () => {
  const a = { ...token, name: 'xyz:UNITREE', displayName: 'UNITREE' };
  const b = { ...a, name: 'para:UNITREE', fundingRate: '0', change24hPercent: 0 };
  for (const tc of cases.filter(item => item.path === all.path)) {
    expect(tc, { ...market, category: tc.query.category }, 'passed');
    assert.equal(tc.check({code:0,data:market},{...tc.query,category:'unreviewed'}).status,'failed');
    expect(tc, { ...market, tokens: [a, b] }, 'passed');
    expect(tc, { ...market, tokens: [a, a] });
    expect(tc, { ...market, tokens: [] }, 'skipped');
    expect(tc, { ...market, tokens: null });
    expect(tc, { ...market, category: 'private' });
    for (const updatedAt of [null, -1, 0, '123', Infinity]) expect(tc, { ...market, updatedAt });
    for (const patch of [{name: ''}, {displayName: ' '}, {tokenImageUrl: false}, {maxLeverage: 0}, {maxLeverage: '1'},
      {markPrice: '0'}, {markPrice: 'NaN'}, {prevDayPrice: '-1'}, {change24hPercent: NaN},
      {volume24h: '-1'}, {openInterest: ' '}, {fundingRate: '--1'}, {fundingRate: null}]) {
      expect(tc, { ...market, tokens: [token, { ...a, ...patch }] });
    }
  }
});

test('network token config keeps native and EVM identities distinct and inspects late records', () => {
  const deposit = { contractAddress:'0x'+'ab'.repeat(20), symbol:'USDC', name:'USD Coin', decimals:6,
    isNative:false, logoURI:'', isDefault:true };
  const native = {...deposit, contractAddress:'', isNative:true, symbol:'ETH',decimals:18};
  const check = (tokens, status) => expect(config,{referrerConfig,depositTokensByNetwork:tokens},status);
  check({'evm--1':[native,deposit],'evm--10':[deposit]},'passed');
  check({'sol--101':[{...deposit,contractAddress:'aB'},{...deposit,contractAddress:'Ab'}]},'passed');
  for (const patch of [{decimals:-1},{decimals:1.5},{contractAddress:''},{symbol:' '},{isNative:0},{isDefault:'true'}]) {
    check({'evm--1':[native,{...deposit,...patch}]});
  }
  check({'evm--1':[deposit,{...deposit,contractAddress:deposit.contractAddress.toUpperCase()}]});
  for (const invalid of [[],{'':[]},{network:null}]) check(invalid);
});

test('activation checks typed fields and recipient without inferring eligibility from an HTTP success', () => {
  const recipientAddress = activation.query.recipientAddress.toUpperCase();
  expect(activation,{...eligibility,recipientAddress,activationFee:'0',userExists:true,sponsored:false},'passed');
  expect(activation,{...eligibility,isSanctioned:true},'passed');
  for (const patch of [{isSanctioned:'false'},{userExists:null},{sponsored:1},{activationFee:'-1'},
    {activationFee:0},{recipientAddress:'other'}]) expect(activation,{...eligibility,...patch});
  for (const key of Object.keys(eligibility)) {
    const partial = {...eligibility};
    delete partial[key];
    expect(activation,partial);
  }
});

test('deposit history validates six status/terminal pairs, nullable amounts, identity and wrapper', () => {
  const recipientAddress=history.query.recipientAddress.toUpperCase();
  for (const [status,terminal] of [['waiting',false],['pending',false],['delayed',false],
    ['succeeded',true],['failed',true],['refunded',true]]) {
    const row={...execution,status,terminal,recipientAddress,sourceTokenDecimals:0,destinationTokenDecimals:255,
      sourceAmountBaseUnit:'100000000000000000001',destinationAmountBaseUnit:null,destinationAmountUsd:'0.00000000001'};
    expect(history,[row],'passed');
    expect(history,{data:[row],recipientAddress},'passed');
    expect(history,[{...row,terminal:!terminal}]);
  }
  expect(history, [{...execution,recipientAddress:null,createdAt:1700000000}], 'passed');
  for (const data of [[],{data:[]}]) expect(history,data,'skipped');
  for (const data of [null,{data:null},{data:[],recipientAddress:'other'},[execution,execution]]) expect(history,data);
  for (const patch of [{executionId:' '},{status:'other'},{terminal:0},{recipientAddress:'other'},
    {sourceAmountBaseUnit:'1.5'},{destinationAmountBaseUnit:0},{sourceAmountUsd:'-1'},
    {sourceTokenDecimals:-1},{destinationTokenDecimals:256},{destinationTokenDecimals:1.2},
    {destinationTransactionHashes:null},{destinationTransactionHashes:['hash',null]},{createdAt:false}]) {
    expect(history, [execution,{...execution,executionId:'sample-2',...patch}]);
  }
});

test('supported assets accept both transport layouts and reject malformed or crossed destinations', () => {
  for (const tc of [perp, spot]) {
    expect(tc, [asset], 'passed');
    expect(tc, { data: [asset], ...tc.query }, 'passed');
    expect(tc, { data: [asset], ...(tc === perp ? spot : perp).query });
    expect(tc, { data: null });
    expect(tc, { data: [] }, 'skipped');
    expect(tc, [], 'skipped');
    expect(tc, [asset, asset]);
    for (const patch of [{symbol: ''}, {name: ' '}, {is_stablecoin: 1}, {is_newly_added: null},
      {chains: []}, {chains: [chain, chain]}, {chains: [chain, null]}]) expect(tc, [{...asset, ...patch}]);
  }
});

test('directory distinguishes native tokens and rejects malformed amounts even on later chains', () => {
  const native = { ...chain, chain_id: '1', chain_name: 'Ethereum', token_address: '',
    decimals: 18, estimated_processing_time: 0, max_slippage_percent: 0, minimum_deposit_amount_usd: 10 };
  expect(perp, [{ ...asset, symbol: 'ETH', name: 'Ether', is_stablecoin: false, chains: [native] }], 'passed');
  expect(spot, [{ ...asset, chains: [chain, {...native, token_address: chain.token_address}] }], 'passed');
  for (const patch of [{chain_id: ''}, {chain_type: ' '}, {chain_name: null}, {token_address: null},
    {decimals: -1}, {decimals: 1.5}, {minimum_deposit_amount_usd: -1}, {minimum_deposit_amount_usd: '3'},
    {estimated_processing_time: -1}, {max_slippage_percent: -0.1}, {estimated_price_impact_percent: NaN}]) {
    expect(spot, [{...asset, chains: [chain, {...native, ...patch}]}]);
  }
});
