import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {
  coherentFavoriteView, favoriteBarSelector, favoriteRowSelector,
  chooseListedFavorite, projectTopFavorite,
} from '../favorite-view.mjs';
import {marketCatalog} from '../market-identity.mjs';
import {assertFavoriteSync} from '../favorite-sync.mjs';
const ready={selected:'自选',query:'',stars:[true,true],recommended:false,topCount:24};
test('favorites requires both the selected tab and its committed favorite rows',()=>{
  assert.equal(coherentFavoriteView(ready),true);
  assert.equal(coherentFavoriteView({...ready,selected:'永续合约'}),false);
  assert.equal(coherentFavoriteView({...ready,stars:[true,false]}),false);
  assert.equal(coherentFavoriteView({...ready,query:'BTC'}),false);
  assert.equal(coherentFavoriteView({...ready,topCount:null}),true);
});
test('transient empty rows cannot erase a nonempty baseline',()=>{
  assert.equal(coherentFavoriteView({...ready,stars:[],recommended:false}),false);
  assert.equal(coherentFavoriteView({...ready,stars:[],recommended:true}),false);
  assert.equal(coherentFavoriteView({...ready,stars:[],recommended:true,topCount:0}),true);
});

test('OK-70484 reads pointer-reorder and legacy bars without counting nested controls', () => {
  const {document} = new JSDOM(`
    <div style="overflow-x: auto; scrollbar-width: none; flex-direction: row">
      <div tabindex="0" style="flex-shrink: 0"><div tabindex="0" style="flex-shrink: 0">BTC</div></div>
      <div tabindex="0" style="flex-shrink: 0">KRAK</div>
      <div tabindex="0">scroll</div>
    </div>
    <div style="overflow-x: auto; scrollbar-width: none; flex-direction: row"><div>Other</div></div>
    <div data-rbd-droppable-id="favorites-bar"><div data-rbd-draggable-id="perp:ETH">ETH</div></div>
  `).window;
  const bars = [...document.querySelectorAll(favoriteBarSelector)];
  assert.deepEqual(bars.map(bar => [...bar.querySelectorAll(favoriteRowSelector)].map(e => e.textContent)),
    [['BTC','KRAK'], ['ETH']]);
});

test('OK-70484 uses the current category and exact DEX badge, never a partial ticker match', () => {
  const catalog = marketCatalog(['ETH','io:KRAK','xyz:KRAKEN'].map(name => ({name})), [], {});
  const rows = catalog.map(r => ({...r, favorite:false}));
  const [eth, krak, kraken] = rows;
  assert.equal(chooseListedFavorite(catalog, rows, [kraken], 'ETHUSDC').coin, 'io:KRAK');
  assert.equal(chooseListedFavorite(catalog, rows, [krak], 'ETHUSDC').coin, 'xyz:KRAKEN');
  for (const available of [
    [], [eth], [kraken], [krak, krak], [{...krak,dex:'xyz'}],
    [{...krak,name:'KRAKEN'}], [{...krak,favorite:true}], [{...krak,favorite:null}],
  ]) assert.equal(chooseListedFavorite(catalog, available, [kraken], 'ETHUSDC'), null);
});

test('OK-70484 rejects stale, duplicated, misordered and wrong-DEX top entries on add and cancel', () => {
  const read = (coinName, displayName) => projectTopFavorite(
    {child:{memoizedProps:{coinName,mode:'perp',displayName}}}, {innerText:displayName+'\n+1.00%'},
  );
  const btc = read('BTC','BTC'), eth = read('ETH','ETH'), added = read('io:KRAK','KRAK');
  const before = [btc, eth], expected = [...before, 'perp:io:KRAK|KRAK'];
  assertFavoriteSync(expected, [...before,added]);
  for (const invalid of [
    before, [...before,added,added], [eth,btc,added], [...before,read('xyz:KRAK','KRAK')],
    [...before,read('xyz:KRAKEN','KRAKEN')],
  ]) assert.throws(() => assertFavoriteSync(expected,invalid));
  assert.throws(() => assertFavoriteSync(before,expected));
  assert.throws(() => assertFavoriteSync(before,[eth,btc]));
});
