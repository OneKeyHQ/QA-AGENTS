// Offline contracts only. Replay a failure with QA_PRACTICE_PATH=<path> and --test-name-pattern=<module>.
import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { applyWalletDirectory, seedWalletTestSubset, walletBatchQuery } from '../../src/tests/api/modules/wallet-queries.mjs';
import { cases as accounts, checkAccount } from '../../src/tests/api/modules/account.mjs';
import { cases as earn } from '../../src/tests/api/modules/earn.mjs';
import { tokenList } from '../../src/tests/api/modules/market.mjs';
import { cases as utility } from '../../src/tests/api/modules/utility.mjs';
import { hasUsableToAmount } from '../../src/tests/api/swap/lib/quote.mjs';
import { assertMinimumToastDisplay, minimumToastAmount } from '../../src/tests/shared/perps/minimum-toast.mjs';
import { assertPreview, SearchSampleUnavailable, searchLanguageTargets } from '../../src/tests/shared/utility/universal-search-contract.mjs';

function property(name, inputs, example, verify) {
  test(name, () => fc.assert(fc.property(inputs, verify), {
    seed: 20261221, numRuns: 48, examples: [[example]], path: process.env.QA_PRACTICE_PATH ?? '',
  }));
}

const networks = ['evm--1', 'evm--10', 'evm--137', 'evm--100', 'evm--1101'];
const directory = fc.subarray(networks);
property('wallet MBT · 目录刷新保留服务暂停标记，续跑、全下架与恢复', fc.array(fc.oneof(directory, fc.constant(null)), {
  minLength: 1, maxLength: 8,
}), [['evm--100'], null], actions => {
  const stopped = new Map([['wallet', 'paused']]);
  const accountsFor = ids => ids.map(networkId => ({ networkId, tag: 'row-' + networkId }));
  // The model tracks visible IDs. The scheduler stores exclusions and seeds defaults on resume.
  let visible;
  for (const [step, event] of [null, ...actions, [], null, networks, null].entries()) {
    if (event === null) {
      visible ??= ['evm--1', 'evm--10', 'evm--137'];
      seedWalletTestSubset(stopped);
    } else {
      visible = event;
      const hidden = networks.filter(id => !event.includes(id));
      applyWalletDirectory(stopped, { delisted: hidden.slice(0, 1), missingInTest: hidden.slice(1) }, 'test');
    }
    const label = 'step ' + step + ' ' + (event === null ? 'resume' : 'refresh');
    assert.deepEqual(walletBatchQuery({ networkIdList: [...networks] }, stopped),
      visible.length ? { networkIdList: visible } : null, label);
    assert.deepEqual(walletBatchQuery({ allNetworkAccounts: accountsFor(networks) }, stopped),
      visible.length ? { allNetworkAccounts: accountsFor(visible) } : null, label);
    assert.equal(stopped.get('wallet'), 'paused', label);
  }
});

property('account · 余额为零时只允许 Cardano 使用数字 0', fc.nat(1_000_000), 0, value => {
  const balance = (networkId, balanceParsed) => checkAccount({ balanceParsed }, { networkId, withNetWorth: true }).status;
  assert.equal(balance('evm--1', String(value)), 'passed');
  assert.equal(balance('evm--1', value), 'failed');
  assert.equal(balance('ada--0', value), value === 0 ? 'passed' : 'failed');
});

property('swap · 到账量必须为正，支付量和旧值不能兜底', fc.integer({ min: 1, max: 18 }), 18, digits => {
  const amount = '0.' + '1'.padStart(digits, '0');
  assert.equal(hasUsableToAmount({ toAmount: amount }), true);
  assert.equal(hasUsableToAmount({ info: { toAmount: amount } }), true);
  assert.equal(hasUsableToAmount({ fromAmount: amount }), false);
  for (const toAmount of ['0', '-' + amount, '', 'Infinity']) {
    assert.equal(hasUsableToAmount({ toAmount, info: { toAmount: amount } }), false);
  }
});

property('market · 同链地址大小写去重，跨链保留，总数不能偏小', fc.integer({ min: 1, max: 30 }), 1, size => {
  const list = Array.from({ length: size }, (_, i) => ({
    networkId: 'evm--1', address: '0xab' + i.toString(16).padStart(38, '0'),
    name: 'Test', symbol: 'T', price: '1', decimals: 6,
  }));
  const variant = { ...list[0], address: list[0].address.replace('ab', 'AB') };
  const status = (extra, total = size + 1) => tokenList({ list: [...list, extra], total }, { networkId: '' }).status;
  assert.equal(status(variant), 'failed');
  const other = { ...variant, networkId: 'evm--10' };
  assert.equal(status(other), 'passed');
  assert.equal(status(other, size), 'failed');
});

property('perps · 最低金额精确到分，错误单位或第二行不能掩盖错价', fc.integer({ min: 1, max: 999999 }), 1020, cents => {
  const usd = value => '$' + Math.floor(value / 100) + '.' + String(value % 100).padStart(2, '0');
  const label = usd(cents);
  const text = '最小 ' + label;
  assertMinimumToastDisplay(text, label);
  assert.equal(minimumToastAmount(text, 'usd'), String(cents / 100));
  assert.throws(() => minimumToastAmount(text, 'token'), assert.AssertionError);
  assert.throws(() => assertMinimumToastDisplay('最小 ' + usd(cents + 1) + '\n' + text, label), assert.AssertionError);
});

property('defi · 收益率可为负，历史样本不能混入其他市场', fc.integer({ min: -10000, max: 10000 }), -25, units => {
  const history = earn.find(c => c.id === 'API-DEFI-003');
  const row = { networkId: 'evm--1', provider: 'pendle', symbol: 'sUSDe', apy: String(units / 100), timestamp: 1700000000000 };
  const status = patch => history.check({ code: 0, message: 'OK', data: [row, { ...row, timestamp: row.timestamp + 1, ...patch }] }).status;
  assert.equal(status({}), 'passed');
  assert.equal(status({ apy: Number(row.apy) }), 'failed');
  assert.equal(status({ networkId: 'evm--10' }), 'failed');
  assert.equal(status({ symbol: 'USDC' }), 'failed');
});

property('utility · 搜索预览保序，Google 不占前五个名额', fc.nat(15), 5, count => {
  const rows = Array.from({ length: count }, (_, i) => ({ type: 'Dapp', id: String(i) }));
  const fallback = { type: 'Dapp', id: 'google', google: true };
  const full = [fallback, ...rows];
  const preview = [fallback, ...rows.slice(0, 5)];
  assertPreview(preview, full, count > 5);
  assert.throws(() => assertPreview(preview, full, count <= 5), assert.AssertionError);
  if (count > 1) assert.throws(() => assertPreview(preview.toReversed(), full, count > 5), assert.AssertionError);
});

const locales = ['zh-CN', 'en', 'ja-JP', 'pt-BR'];
property('settings · 搜索语言选项顺序无关，无法恢复原语言时阻断', fc.shuffledSubarray(locales, {
  minLength: locales.length,
}), locales, values => {
  const items = values.map(value => ({ value }));
  assert.deepEqual(searchLanguageTargets({ items, rawLocale: 'ja-JP' }), [['zh-CN', '助记词'], ['en', 'backup']]);
  assert.throws(() => searchLanguageTargets({ items, rawLocale: 'de' }), SearchSampleUnavailable);
});

property('browser · 发现页搜索检查所有链接，空结果不计通过', fc.integer({ min: 1, max: 20 }), 2, count => {
  const search = utility.find(c => c.id === 'API-BROWSER-001');
  const rows = Array.from({ length: count }, (_, i) => ({
    name: i ? 'Other' : 'Uniswap', dappId: String(i), url: 'https://example.invalid/' + i,
  }));
  const status = data => search.check({ code: 0, data }).status;
  assert.equal(status(rows), 'passed');
  assert.equal(status([...rows.slice(0, -1), { ...rows.at(-1), url: 'file:///example' }]), 'failed');
  assert.equal(status([]), 'skipped');
});

test('referral · 仅核对公开健康接口，显式错误不能算成功', () => {
  const health = accounts.find(c => c.id === 'API-REBATE-001');
  assert.equal(health.check({ code: 0 }).status, 'passed');
  for (const body of [{ code: 1 }, { code: 0, success: false }, { code: 0, error: 'unavailable' }]) {
    assert.equal(health.check(body).status, 'failed');
  }
});
