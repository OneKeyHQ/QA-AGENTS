import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { committedFiber } from '../../perps/react-projection.mjs';
import { projectSearchRows } from '../universal-search-rows.mjs';

function surface(html) {
  const window = new JSDOM(html).window;
  const root = window.document.body;
  window.HTMLElement.prototype.checkVisibility = function () { return !this.closest('[hidden]'); };
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 150, height: 40 });
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const host = { tag: 3 };
  host.stateNode = { current: host };
  function mount(el, props, parent = host, name = 'Row') {
    const f = { memoizedProps: props, return: parent, type: { displayName: name } };
    if (el) el.__reactFiber$test = f;
    return f;
  }
  const read = () => projectSearchRows(root, { rowSelector: '[data-row]', resolve: committedFiber });
  return { root, mount, read };
}

test('同名表格行通过各自的 token.id 读回原始搜索项和对应行号', () => {
  const { root, mount, read } = surface('<div data-row data-testid="market-token-row-USD">USD</div>'.repeat(2));
  const items = ['evm--1', 'bsc--56'].map(network => ({
    type: 'V2MarketToken', payload: { network, address: '0x1', symbol: 'USD', name: 'Dollar', privateField: 'omitted' },
  }));
  const itemByTokenId = new Map(items.map(i => [i.payload.network + '_0x1', i]));
  // The All view keeps the map in the top-level selector memo; the typed tab passes it as props.
  for (const [index, el] of [...root.children].entries()) {
    const owner = mount(null, index === 1 ? { itemByTokenId } : {});
    if (!index) owner.memoizedState = { memoizedState: [{ itemByTokenId }, []] };
    mount(el, { item: { id: items[index].payload.network + '_0x1', symbol: 'USD' } }, owner);
  }
  const rows = read();
  assert.deepEqual(rows.map(r => [r.item.payload.network, r.domOccurrence]), [['evm--1', 0], ['bsc--56', 1]]);
  assert.ok(rows.every(r => !Object.hasOwn(r.item.payload, 'privateField')));
  itemByTokenId.delete('bsc--56_0x1');
  assert.throws(read, /lookup|map|search item/i);
});

test('无报价只取报价栏，排除流动性、涨跌与隐藏的替代组件', () => {
  const { root, mount, read } = surface('<div data-row data-testid="market-token-row-BTC"><span>$555</span><div data-sentry-component="SelectorPriceChangeCell" hidden><span>$999</span></div><div data-sentry-component="SelectorPriceChangeCell"><span>--</span><span>+3%</span></div></div>');
  const raw = { type: 'V2MarketToken', payload: { assetId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', address: '', network: '', price: null } };
  const id = 'market_asset_bitcoin';
  mount(root.firstChild, { item: { id, symbol: 'BTC' } }, mount(null, { itemByTokenId: new Map([[id, raw]]) }));
  assert.equal(read()[0].item.payload.assetId, 'bitcoin');
  assert.equal(read()[0].priceText, '--');
  root.querySelector('[data-sentry-component]:not([hidden]) > span').textContent = '$1.2M';
  assert.equal(read()[0].priceText, '$1.2M');
});

test('股票读取真实表格的报价列，我的资产区分余额和法币价值', () => {
  const { root, mount, read } = surface('<div data-row data-testid="market-stock-selector-row-us1"><span>$400M</span><span data-sentry-component="Column">--</span></div><div data-row><span data-sentry-component="NumberSizeableTextWrapper">2 ETH</span><span data-sentry-component="Currency">$4000</span></div>');
  mount(root.children[0], { item: { stockId: 'us1', name: 'Test', symbol: 'AA' } });
  mount(root.querySelector('[data-sentry-component="Column"]'), { name: 'price' }, undefined, 'Column');
  const token = { networkId: 'evm--1', accountId: 'a', address: '', symbol: 'ETH', name: 'Ether' };
  mount(root.children[1], { item: { type: 'AccountAssets', payload: { token } } });
  mount(root.querySelector('[data-sentry-component="Currency"]'), { formatter: 'value' });
  mount(root.querySelector('[data-sentry-component="NumberSizeableTextWrapper"]'), { formatter: 'balance' });
  const [stock, asset] = read();
  assert.equal(stock.item.payload.stockId, 'us1');
  assert.equal(stock.priceText, '--');
  assert.equal(asset.priceText, undefined);
  assert.equal(asset.balanceText, '2 ETH');
  assert.equal(asset.valueText, '$4000');
  assert.equal(asset.item.payload.token.accountId, 'a');
});

test('嵌套行元素仅投影一次，相同身份的两条同级结果仍可被断言识别', () => {
  const { root, mount, read } = surface('<div data-row><span data-row>Help</span></div><div data-row>Help</div>');
  const item = { type: 'HelpCenter', payload: { id: 'article-1', title: 'Help', url: 'https://help.onekey.so/article' } };
  for (const el of root.querySelectorAll('[data-row]')) mount(el, { item });
  const rows = read();
  assert.deepEqual(rows.map(r => r.index), [0, 2]);
  assert.deepEqual(rows.map(r => r.item.payload.id), ['article-1', 'article-1']);
});

test('无testid网站与Google结果保留原始DOM索引及独立绑定，隐藏候选不能改变点击目标',()=>{
 const {root,mount,read}=surface('<div data-row hidden>old</div><div data-row>Visit</div><div data-row>Search Google</div>');
 mount(root.children[1],{item:{type:'Dapp',payload:{dappId:'SITE_ITEM_ID',url:'https://baidu.com/',name:'Visit'}}});
 mount(root.children[2],{item:{type:'Dapp',payload:{dappId:'SEARCH_ITEM_ID',url:'https://www.google.com/search?q=baidu.com',name:'Google'}}});
 const rows=read();assert.equal(rows[1].domIndex,2);assert.notEqual(rows[0].bindingKey,rows[1].bindingKey);
});

test('React Native Web以背景图呈现的dApp图标也必须实际可见',()=>{
 const {root,mount,read}=surface('<div data-row><div role="img" style="background-image:url(https://example/icon.png)"></div></div>');
 mount(root.firstChild,{item:{type:'Dapp',payload:{dappId:'app',url:'https://example/',name:'Example'}}});assert.equal(read()[0].hasImage,true);
});

test('微小价格保留下标零位数，不能把0.0₅6474当作0.056474',()=>{
 const {root,mount,read}=surface('<div data-row><div data-sentry-component="SelectorPriceChangeCell"><span data-sentry-component="NumberSizeableText"><span style="font-size:14px">$</span><span style="font-size:14px">0.0</span><span style="font-size:9px">5</span><span style="font-size:14px">6474</span></span><span>0.00%</span></div></div>');
 mount(root.firstChild,{item:{type:'V2MarketToken',payload:{network:'sol--101',address:'tiny',symbol:'TINY',name:'Tiny',price:'0.0000064741905870944'}}});
 const row=read()[0];assert.equal(row.priceText,'$0.056474');assert.equal(row.priceNumericText,'$0.000006474');
});

test('收藏星标SVG不能冒充资产图标',()=>{
 const {root,mount,read}=surface('<div data-row><svg role="img" data-sentry-component="StarOutline"></svg><span>Token</span></div>');
 mount(root.firstChild,{item:{type:'V2MarketToken',payload:{network:'evm--1',address:'0x1',symbol:'T',name:'Token',price:'1'}}});assert.equal(read()[0].hasImage,false);
});
