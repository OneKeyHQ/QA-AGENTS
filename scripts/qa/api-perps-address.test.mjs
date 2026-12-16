import assert from 'node:assert/strict';
import test from 'node:test';
import { addressQuery, checkAddress } from '../../src/tests/api/modules/perps-address.mjs';
import { recipientAddress } from '../../src/tests/api/modules/perps-recipient.mjs';

export const displayName = 'Unifold 收款目标、地址和来源网络匹配 · 离线';

// No transport. Only address-format examples and synthetic identifiers.
const ethereum = '0x' + 'ab'.repeat(20), alternate = '0x' + 'cd'.repeat(20);
const solana = 'So11111111111111111111111111111111111111112';
const bitcoin = 'BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4';
const tron = 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj';
const wallet = (chainType, address, isPrimary = true) => ({ chainType, address, isPrimary });
const chain = (type, network, id = 'mainnet', token = '') => ({
  chain_id: id, chain_name: network, chain_type: type, token_address: token,
});
function fixture(mode = 'default') {
  const query = addressQuery(mode);
  const catalog = [
    { symbol: 'USDC', chains: [
      chain('ethereum', 'Ethereum', '1', 'token-a'),
      chain('ethereum', 'Arbitrum One', '42161', 'token-b'),
      chain('solana', 'Solana', 'mainnet', 'token-c'),
    ] },
    { symbol: 'ETH', chains: [chain('ethereum', 'Ethereum', '1')] },
    { symbol: 'BTC', chains: [chain('bitcoin', 'Bitcoin')] },
    { symbol: 'USDT0', chains: [chain('tron', 'Tron', 'mainnet', 'token-d')] },
  ];
  const data = {
    sessionId: 'fixture-session', depositWalletId: 'fixture-wallet', sourceChainType: 'ethereum',
    depositAddress: ethereum, echo: { ...query }, wallets: [
      wallet('Ethereum', alternate, false), wallet('ETHEREUM', ethereum),
      wallet('Solana', solana), wallet('bitcoin', bitcoin), wallet('tron', tron),
    ],
  };
  const body = { code: 0, data };
  return { query, catalog, data, body, run: () => checkAddress(body, query, catalog) };
}

test('已知账户模式只传收款人和目标三元组，未知模式禁止申请', () => {
  for (const mode of ['unifiedAccount', 'disabled', 'default', 'dexAbstraction', 'portfolioMargin']) {
    const f = fixture(mode);
    assert.deepEqual(f.query, {
      recipientAddress, destinationChainType: 'ethereum', destinationChainId: '1337',
      destinationTokenAddress: mode === 'unifiedAccount'
        ? '0x6d1e7cde53ba9467b783cb7c530ce054' : '0x00000000000000000000000000000000',
    });
    assert.equal(f.run().status, 'passed');
  }
  for (const mode of [undefined, null, '', 'unknown', 'UNIFIED_ACCOUNT', 'spot', 'perp', {}]) {
    assert.throws(() => addressQuery(mode), TypeError);
  }
});

test('业务错误、空数据、缺少会话字段或钱包结构错误，不以部分可用地址判通过', () => {
  const { body, data, query, catalog } = fixture();
  for (const reply of [null, [], {}, { code: 0 }, { code: 0, data: [] }, { code: 14102, data },
    { ...body, success: false }, { ...body, error: 'private' }, { code: '0', data }]) {
    assert.equal(checkAddress(reply, query, catalog).status, 'failed');
  }
  for (const field of Object.keys(data)) {
    const f = fixture();
    delete f.data[field];
    assert.equal(f.run().status, 'failed', field);
  }
  for (const invalid of [null, [], [null], [wallet('', ethereum)], [wallet('ethereum', ' ')],
    [wallet('ethereum', ethereum, 'true')], [wallet('ethereum', 'x'.repeat(1_000_000))]]) {
    const f = fixture();
    f.data.wallets = invalid;
    assert.equal(f.run().status, 'failed');
  }
});

test('回显逐字段匹配，十六进制地址忽略大小写，不能回显另一个目标或跟随被篡改的请求', () => {
  const f = fixture('unifiedAccount');
  f.data.echo.recipientAddress = recipientAddress.toLowerCase();
  f.data.echo.destinationTokenAddress = f.query.destinationTokenAddress.toUpperCase();
  assert.equal(f.run().status, 'passed');
  for (const name of Object.keys(f.query)) {
    const mismatched = fixture();
    mismatched.data.echo[name] = 'wrong';
    assert.equal(mismatched.run().status, 'failed');
    mismatched.query[name] = 'wrong';
    assert.equal(mismatched.run().status, 'failed');
  }
  f.data.echo = addressQuery('portfolioMargin');
  assert.equal(f.run().status, 'failed');
  f.data.echo = { ...f.query };
  f.query.sourceChainType = 'ethereum';
  assert.equal(f.run().status, 'failed');
});

test('同家族跨代币及网络复用主地址，三个 mainnet 按链家族隔离，输出逐来源脱敏', () => {
  const f = fixture();
  const { coverage } = f.run();
  assert.deepEqual(coverage.map(row => [row.symbol, row.chainType, row.chainId, row.network, row.status]), [
    ['USDC', 'ethereum', '1', 'Ethereum', 'passed'],
    ['USDC', 'ethereum', '42161', 'Arbitrum One', 'passed'],
    ['USDC', 'solana', 'mainnet', 'Solana', 'passed'],
    ['ETH', 'ethereum', '1', 'Ethereum', 'passed'],
    ['BTC', 'bitcoin', 'mainnet', 'Bitcoin', 'passed'],
    ['USDT0', 'tron', 'mainnet', 'Tron', 'passed'],
  ]);
  for (const row of coverage) assert.deepEqual(Object.keys(row).sort(),
    ['chainId', 'chainType', 'network', 'reason', 'status', 'symbol']);
  const report = JSON.stringify(f.run());
  for (const secret of [f.data.sessionId, f.data.depositWalletId, recipientAddress, f.query.destinationTokenAddress,
    ethereum, alternate, tron, solana, bitcoin, 'token-a']) assert(!report.includes(secret));
});

test('主地址优先，无主标记时使用同家族首个；默认地址不符或多个主钱包则拒绝', () => {
  const f = fixture();
  f.data.depositAddress = alternate;
  assert.equal(f.run().status, 'failed');
  f.data.wallets[1].isPrimary = false;
  assert.equal(f.run().status, 'passed');
  f.data.wallets[0].isPrimary = true;
  f.data.wallets[1].isPrimary = true;
  assert.match(f.run().reason, /多个主钱包/);
  f.data.wallets[1] = wallet('ethereum', '0x' + 'CD'.repeat(20), false);
  assert.match(f.run().reason, /重复/);
});

test('目录含 Tron 却缺少对应钱包时保留该条失败，不借用 Solana 的 mainnet 地址', () => {
  const f = fixture();
  f.data.wallets.pop();
  const result = f.run();
  assert.equal(result.status, 'failed');
  assert.equal(result.coverage.filter(row => row.status === 'passed').length, 5);
  assert.equal(result.coverage.at(-1).status, 'failed');
  assert.match(result.coverage.at(-1).reason, /未返回对应钱包/);
  f.data.wallets.push(wallet('tron', solana));
  assert.match(f.run().reason, /不同链家族/);
  f.data.wallets = [];
  const missing = f.run();
  assert.equal(missing.status, 'failed');
  assert.equal(missing.coverage.filter(row => row.status === 'failed').length, 6);
});

test('区分代币合约和充值地址，拒绝重复、空目录和含敏感标识的网络标签', () => {
  const f = fixture();
  f.catalog[0].chains[0].token_address = '0x' + 'AB'.repeat(20);
  assert.match(f.run().reason, /合约/);
  const duplicate = fixture();
  duplicate.catalog[0].chains.push({ ...duplicate.catalog[0].chains[0] });
  assert.equal(duplicate.run().status, 'failed');
  for (const invalid of [null, [], [null], [{ symbol: 'A', chains: [] }]]) {
    assert.equal(checkAddress(f.body, f.query, invalid).status, 'failed');
  }
  for (const secret of [recipientAddress, f.data.sessionId, f.data.depositWalletId, tron, 'name\nprivate']) {
    const sample = fixture();
    sample.catalog[0].chains[0].chain_name = secret;
    const result = sample.run();
    assert.equal(result.status, 'failed');
    assert(!JSON.stringify(result).includes(secret));
  }
});

test('四类主网地址校验，拒绝错误版本、长度、零地址、跨链地址或损坏的校验和', () => {
  for (const [type, invalid] of [
    ['ethereum', ['0x' + '0'.repeat(40), ethereum.slice(1), ethereum + 'a', '0x' + 'g'.repeat(40)]],
    ['solana', ['1'.repeat(32), '1'.repeat(33), solana + '0', solana.slice(2)]],
    ['tron', [tron.slice(0, -1) + 'k', '1BoatSLRHtKNngkdXEeobR76b53LETtpyT']],
    ['bitcoin', [bitcoin.toLowerCase().replace('bc', 'BC'), bitcoin.slice(0, -1) + 'R',
      '1BoatSLRHtKNngkdXEeobR76b53LETtpyU', 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn', 'BC1SW50QA3JX3S']],
  ]) {
    for (const address of invalid) {
      const f = fixture();
      f.data.wallets.find(w => w.isPrimary && w.chainType.toLowerCase() === type).address = address;
      if (type === 'ethereum') f.data.depositAddress = address;
      assert.equal(f.run().status, 'failed', type);
    }
  }
});

test('Bitcoin 支持主网 Base58Check、Bech32 与 Bech32m，新增家族无格式依据时不判通过', () => {
  const f = fixture();
  for (const address of ['1BoatSLRHtKNngkdXEeobR76b53LETtpyT', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy',
    bitcoin.toLowerCase(), 'BC1SW50QGDZ25J']) {
    f.data.wallets[3].address = address;
    assert.equal(f.run().status, 'passed');
  }
  f.catalog.push({ symbol: 'XYZ', chains: [chain('future', 'Future')] });
  f.data.wallets.push(wallet('future', 'fixture-future-address'));
  assert.equal(f.run().status, 'skipped');
  assert.equal(f.run().coverage.at(-1).status, 'skipped');
});
