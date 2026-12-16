import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { extract, reviewed } from './perps-client-fixture.mjs';

export const displayName = '合约反手 · 确认与订单参数离线回归';

const app = process.env.APP_MONOREPO_PATH || resolve(import.meta.dirname, '../../../app-monorepo');
const panel = 'kit/src/views/Perp/components/OrderInfoPanel/';
const source = async path => (await readFile(resolve(app, path), 'utf8')).replaceAll('\r\n', '\n');

// Inspect only the reviewed local declarations in ReversePositionContent.
// Keep the real async guards, without mounting a screen or loading its imports.
async function confirmation() {
  const file = panel + 'ReversePositionModal.tsx';
  const ast = ts.createSourceFile(file, await source('packages/' + file), ts.ScriptTarget.Latest, true);
  const component = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'ReversePositionContent');
  const names = new Set(['fetchTarget', 'isBuy', 'handleSubmit']);
  return component?.body?.statements.filter(n => ts.isVariableStatement(n) &&
    n.declarationList.declarations.some(d => names.has(d.name.getText(ast))))
    .map(n => n.getText(ast)).join('\n') ?? '';
}

// OK-63863, perps-rules §12. Hash the 69a579bad8 selections together with
// bignumber.js 9.1.2 before evaluating anything. No exchange client or SDK.
const parts = [
  source('node_modules/bignumber.js/bignumber.js'),
  extract('shared/src/consts/perp.ts', { constants: ['DEFAULT_PERPS_SLIPPAGE'] }),
  extract('shared/src/utils/perpsUtils.ts', {
    constants: ['computeEffectivePrice', 'computeMaxTradeSize'],
    functions: ['_stripDecimalString', '_truncateToDecimals', 'formatHlSize',
      'normalizePerpsAccountAddress', 'getValidPerpsPrice'],
  }),
  extract(panel + 'utils/addPosition.ts', {
    constants: ['ADD_POSITION_MIN_ORDER_NOTIONAL'],
    functions: ['isAddPositionAssetDataScoped', 'computeAddPositionMaxSize', 'validateAddPositionOrder'],
  }),
  extract(panel + 'utils/reversePosition.ts', {
    functions: ['isReversePositionScopeValid', 'buildReversePositionOrder'],
  }),
  confirmation(),
  'class Subject { submit = handleSubmit; }',
];
const fixture = await reviewed(parts, '695886cb0405a8f186d7e119a2984e9dd49c7bf89ec110a94faca27c42ef9ae1');
const reverseTest = (name, fn) => test('Perps 反手 · ' + name, { skip: fixture.skip }, fn);

const coin = 'xyz:NVDA', accountAddress = 'fixture-A';
function dialog(positionSize = '0.5') {
  const snapshot = { accountAddress, coin, positionSize };
  const live = { accountAddress: accountAddress.toLowerCase(), position: { coin, szi: positionSize } };
  const target = {
    asset: { coin, user: live.accountAddress, markPx: '100', maxTradeSzs: ['2', '2'], leverage: { value: 3 } },
    meta: { coin, isSpot: false, universe: { szDecimals: 4 } },
    price: '100',
  };
  const calls = [], orders = [], messages = [], submitting = [], lockChanges = [];
  const mounted = { current: true };
  const events = {};
  const client = fixture.create({
    snapshot, liveScopeRef: { current: live }, mountedRef: mounted, submittingRef: { current: false },
    useCallback: fn => fn,
    onClose: () => calls.push('close'),
    onSubmittingChange: value => lockChanges.push(value),
    setIsSubmitting: value => submitting.push(value),
    ensureTradingEnabled: async () => { calls.push('enable'); await events.enable?.(); },
    backgroundApiProxy: { serviceHyperliquid: {
      getActiveAssetDataByCoin: async query => { calls.push(structuredClone(query)); return target.asset; },
      getSymbolMeta: async query => { calls.push(structuredClone(query)); return target.meta; },
      getMarketOrderReferencePrice: async symbol => {
        calls.push(symbol);
        await events.price?.();
        return target.price;
      },
    } },
    actions: { current: { placeOrderByCoin: async order => {
      orders.push(structuredClone(order));
      await events.order?.();
    } } },
    Error, OneKeyLocalError: Error,
    intl: { formatMessage: ({ id }) => id },
    ETranslations: {
      position_or_account_changed__msg: 'stale', target_market_data_changed__msg: 'market',
      perp_size_least: 'minimum', perp_insufficient_margin__title: 'margin',
    },
    Toast: { error: ({ title }) => messages.push(title) },
  });
  return { submit: client.submit, live, target, mounted, events, calls, orders, messages, submitting, lockChanges };
}

reverseTest('多仓转卖、空仓转买，单笔市价单为精确两倍，保留账户和完整标的，不附加止盈止损', async () => {
  for (const [size, isBuy] of [['0.1234', false], ['-0.1234', true]]) {
    const d = dialog(size);
    d.live.position.szi = size + '00';
    d.target.price = '101.01';
    await d.submit();
    assert.deepEqual(d.calls, ['enable', { coin, user: accountAddress }, { coin }, coin, 'close']);
    assert.deepEqual(d.orders, [{
      expectedAccountAddress: accountAddress, coin, size: '0.2468', isBuy,
      orderType: 'market', price: '101.01', slippage: 0.08,
    }]);
  }
});

reverseTest('最低 10 美元按两倍数量判断，核对持仓相邻步长和等号', async () => {
  for (const [size, expected] of [['0.0499', null], ['0.0500', '0.1'], ['0.0501', '0.1002']]) {
    const d = dialog(size);
    await d.submit();
    assert.deepEqual(d.messages, expected ? [] : ['minimum']);
    assert.deepEqual(d.orders.map(o => o.size), expected ? [expected] : []);
  }
});

reverseTest('反向可交易上限按买卖方向选择，差一步时拒绝，恰好相等时允许', async () => {
  for (const [size, side] of [['0.5', 1], ['-0.5', 0]]) {
    for (const max of ['0.9999', '1', '1.0001']) {
      const d = dialog(size);
      d.target.asset.maxTradeSzs[side] = max;
      await d.submit();
      assert.deepEqual(d.messages, max === '0.9999' ? ['margin'] : []);
      assert.deepEqual(d.orders.map(o => o.size), max === '0.9999' ? [] : ['1']);
    }
  }
});

reverseTest('两倍数量超出允许精度或截断至零均不下单', async () => {
  for (const size of ['0.12341', '-0.12349', '0.00001']) {
    const d = dialog(size);
    await d.submit();
    assert.deepEqual(d.messages, ['market']);
    assert.deepEqual(d.orders, []);
  }
});

reverseTest('确认前仓位关闭、方向反转、换币或无效快照，均不启用交易', async () => {
  for (const [size, position] of [
    ['0.5', undefined], ['0.5', { coin, szi: '0' }], ['0.5', { coin, szi: '-0.5' }],
    ['0.5', { coin: 'NVDA', szi: '0.5' }], ['0', { coin, szi: '0' }], ['NaN', { coin, szi: 'NaN' }],
  ]) {
    const d = dialog(size);
    d.live.position = position;
    await d.submit();
    assert.deepEqual(d.messages, ['stale']);
    assert.deepEqual(d.calls, []);
    assert.deepEqual(d.orders, []);
  }
});

reverseTest('启用期间切账户或行情返回时仓位变动，旧确认被拦截并解除提交锁', async () => {
  for (const phase of ['enable', 'price']) {
    const d = dialog();
    d.events[phase] = () => {
      if (phase === 'enable') d.live.accountAddress = 'fixture-B';
      else d.live.position.szi = '0.5001';
    };
    await d.submit();
    assert.deepEqual(d.messages, ['stale']);
    assert.deepEqual(d.submitting, [true, false]);
    assert.equal(d.calls.length, phase === 'enable' ? 1 : 4);
    assert.deepEqual(d.orders, []);
  }
});

reverseTest('拒绝其他账户或市场的数据、现货、缺失精度及无效参考价', async () => {
  for (const patch of [
    t => { t.asset.user = 'fixture-B'; }, t => { t.asset.coin = 'NVDA'; },
    t => { t.meta.isSpot = true; }, t => { t.meta.coin = 'BTC'; },
    t => { delete t.meta.universe.szDecimals; }, t => { t.price = '0'; }, t => { t.price = 'NaN'; },
  ]) {
    const d = dialog();
    patch(d.target);
    await d.submit();
    assert.deepEqual(d.messages, ['market']);
    assert.deepEqual(d.orders, []);
  }
});

reverseTest('重复确认只处理一次，成功关闭后保持锁定，准备时退出则不提交', async () => {
  const d = dialog();
  await Promise.all([d.submit(), d.submit()]);
  await d.submit();
  assert.equal(d.orders.length, 1);
  assert.deepEqual(d.submitting, [true]);
  assert.deepEqual(d.lockChanges, [true, false]);
  assert.equal(d.calls.filter(c => c === 'close').length, 1);
  const closing = dialog();
  closing.events.price = () => { closing.mounted.current = false; };
  await closing.submit();
  assert.deepEqual(closing.orders, []);
  assert.deepEqual(closing.submitting, [true]);
});

reverseTest('模拟委托失败不自动重发或关闭，仅手动重新确认后恢复', async () => {
  const d = dialog();
  d.events.order = async () => { throw new Error('rejected'); };
  await d.submit();
  assert.equal(d.orders.length, 1);
  assert.deepEqual(d.submitting, [true, false]);
  assert.deepEqual(d.lockChanges, [true, false]);
  assert(!d.calls.includes('close'));
  delete d.events.order;
  await d.submit();
  assert.equal(d.orders.length, 2);
  assert.equal(d.calls.at(-1), 'close');
});
