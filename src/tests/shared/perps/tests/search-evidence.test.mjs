import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  assertPerpSearchResultSet,
  projectSelectorStringStates,
  withSearchPageErrors,
} from "../search-evidence.mjs";
import { committedFiber } from "../react-projection.mjs";

const catalog = ["BTC", "AIXBT", "ETH", "GOLD"].map((coin) => ({
  coin,
  spot: false,
}));
catalog.push({ coin: "@1", spot: true });
const config = {
  tokenSearchAliases: {
    GOLD: { aliases: ["quote'asset", "比特金"] },
    BTC: { aliases: ["比特币"] },
  },
};
test("complete search oracle rejects omitted/duplicate/foreign/type-confused results, accepts literal and empty matches", () => {
  const check = (rows, q) =>
    assertPerpSearchResultSet(catalog, rows, q, config);
  check(catalog.slice(0, 2), "bt");
  for (const bad of [
    catalog.slice(0, 1),
    [catalog[0], catalog[0]],
    [catalog[0], catalog[1], catalog[2]],
    [{ ...catalog[0], spot: true }, catalog[1]],
  ]) {
    assert.throws(() => check(bad, "bt"));
  }
  check([catalog[3]], "'");
  assert.throws(() => check([], "'"));
  check([], "<");
  assert.throws(() => check([catalog[0]], "<"));
  check(
    catalog.filter((r) => !r.spot),
    " ",
  );
  check([catalog[0], catalog[3]], "比特");
  assert.throws(
    () => assertPerpSearchResultSet([], [], "<", config),
    /catalog required/,
  );
});

test("matching-state projection reads the committed selector owner, never a stale or unrelated owner", () => {
  const state = { current: null };
  const rootA = { tag: 3, stateNode: state },
    rootB = { tag: 3, stateNode: state };
  rootA.alternate = rootB;
  rootB.alternate = rootA;
  state.current = rootB;
  const owner = (value) => ({
    type: { name: "BasePerpTokenSelectorContent" },
    memoizedState: {
      memoizedState: value,
      next: { memoizedState: "A".repeat(200) },
    },
  });
  const a = { ...owner("OLD"), return: rootA },
    b = { ...owner("A".repeat(64)), return: rootB };
  a.alternate = b;
  b.alternate = a;
  rootA.child = a;
  rootB.child = b;
  assert.deepEqual(projectSelectorStringStates(committedFiber(a)), [
    "A".repeat(64),
    "A".repeat(200),
  ]);
  assert.throws(
    () =>
      projectSelectorStringStates({
        type: { name: "OtherSelector" },
        memoizedState: { memoizedState: "A".repeat(64) },
      }),
    /owner unavailable/,
  );
});

test("search pageerror observation rejects errors during the flow and removes listeners on every exit", async () => {
  const page = new EventEmitter();
  const baseline = () => {};
  page.on("pageerror", baseline);
  assert.equal(
    await withSearchPageErrors(page, async () => "healthy"),
    "healthy",
  );
  assert.equal(page.listenerCount("pageerror"), 1);
  await assert.rejects(
    withSearchPageErrors(page, async () => {
      page.emit("pageerror", Error("crash"));
      return "still rendered";
    }),
    /uncaught page error/,
  );
  assert.equal(page.listenerCount("pageerror"), 1);
  await assert.rejects(
    withSearchPageErrors(page, async () => {
      throw Error("UI assertion failed");
    }),
    /UI assertion failed/,
  );
  assert.equal(page.listenerCount("pageerror"), 1);
});

test("category oracle has one fixed All and never fabricates Hot/New; configured order/removal are exact", async () => {
  const { expectedSearchCategories } = await import("../search-evidence.mjs");
  assert.deepEqual(expectedSearchCategories(null), [
    { tabId: "perps", name: "全部", tokens: [] },
  ]);
  const raw = [
    { tabId: " Hot ", name: " 热门资产 ", tokens: ["BTC", "BTC", "ETH"] },
    { tabId: "hot", name: "duplicate", tokens: ["GOLD"] },
    { tabId: " ALL ", name: "server all", tokens: ["GOLD"] },
    { tabId: "new", name: "新上市", tokens: null },
    { tabId: "", name: "invalid" },
    { tabId: "stocks", name: " " },
  ];
  assert.deepEqual(expectedSearchCategories(raw), [
    { tabId: "perps", name: "全部", tokens: [] },
    { tabId: "Hot", name: "热门资产", tokens: ["BTC", "ETH"] },
    { tabId: "new", name: "新上市", tokens: [] },
  ]);
  assert.deepEqual(
    expectedSearchCategories([raw[3]]).map((t) => t.name),
    ["全部", "新上市"],
  );
});

test('complete selector sets include every alias/DEX/spot match and restore the active category after clearing', async () => {
  const { assertSelectorResultSet } = await import('../search-evidence.mjs');
  assert.equal(typeof assertSelectorResultSet, 'function');
  const raw = [
    {coin:'BTC',spot:false}, {coin:'dex:BTC',spot:false}, {coin:'ETH',spot:false},
    {coin:'@1',name:'BTC/USDC',base:'UBTC',quote:'USDC',spot:true},
    {coin:'@2',name:'BTC/USDH',base:'UBTC',quote:'USDH',spot:true},
    {coin:'@3',name:'KHYPE/USDH',base:'KHYPE',quote:'USDH',spot:true},
  ];
  const config = {tokenSearchAliases:{BTC:{aliases:['比特币']},'dex:BTC':{aliases:['比特合约']}}, tokenSelectorTabs:[{tabId:'stocks',name:'股票',tokens:['ETH','MISSING']}]};
  const check = (results, primary, query, secondary='股票') => assertSelectorResultSet(raw,results,{primary,query,secondary,config});
  check(raw.slice(0,2),'永续合约','比特');
  check([raw[2]],'永续合约','');
  check(raw.slice(0,3),'永续合约','', '全部');
  check(raw.slice(3,5),'现货','btc');
  check(raw.slice(3,5),'现货','UBTC');
  check([raw[5]],'现货','hype');
  check([raw[3]],'现货','BTC/USDC');
  check([],'现货','XYZZZ999');
  for (const bad of [[raw[0]], [raw[0],raw[0]], raw.slice(0,3), raw.slice(3,5)])
    assert.throws(()=>check(bad,'永续合约','比特'));
  assert.throws(()=>check([raw[3]],'现货','btc'));
  assert.throws(()=>check([raw[0]],'永续合约',''));
  assert.throws(()=>check([],'永续合约','','未配置分类'));
});


test('search stability watches only the asserted scope and does not accept category drift',async()=>{
  const {searchConfigIdentity}=await import('../search-evidence.mjs');
  const before={hip3Dexs:['xyz'],tokenSearchAliases:{BTC:{aliases:['比特']}},tokenSelectorTabs:[{tabId:'hot',name:'热门',tokens:['BTC']}]};
  const after={...before,tokenSelectorTabs:[{tabId:'hot',name:'热门',tokens:['ETH']}]};
  for(const scope of [{primary:'永续合约',secondary:'热门',query:'BT'},{primary:'永续合约',secondary:'全部',query:''},{primary:'现货',secondary:null,query:'BTC'}])
    assert.equal(searchConfigIdentity(before,scope),searchConfigIdentity(after,scope));
  const scope={primary:'永续合约',secondary:'热门',query:''};
  assert.notEqual(searchConfigIdentity(before,scope),searchConfigIdentity(after,scope));
  assert.notEqual(searchConfigIdentity(before,{...scope,query:'比特'}),searchConfigIdentity({...before,tokenSearchAliases:{}},{...scope,query:'比特'}));
});


test('spot eligibility drift is inconclusive only for affected query results; equal windows retain whole-set rejection',async()=>{
 const {assertSpotSearchWindow,assertSelectorResultSet}=await import('../search-evidence.mjs');
 const catalog=[{coin:'@1',name:'BTC/USDC',base:'BTC',quote:'USDC',spot:true},{coin:'@2',name:'KITTEN/USDC',base:'KITTEN',quote:'USDC',spot:true}];
 const snapshot=[{coin:'@1',dayNtlVlm:'50000'},{coin:'@2',dayNtlVlm:'1100'}];
 assert.throws(()=>assertSpotSearchWindow({catalog,eligible:catalog.slice(0,1),snapshot,query:''}),e=>e.code==='PERPS_SAMPLE_UNAVAILABLE');
 assertSpotSearchWindow({catalog,eligible:catalog.slice(0,1),snapshot,query:'BTC'});
 const stable=[snapshot[0],{...snapshot[1],dayNtlVlm:'968'}];
 assertSpotSearchWindow({catalog,eligible:catalog.slice(0,1),snapshot:stable,query:''});
 assert.throws(()=>assertSelectorResultSet(catalog.slice(0,1),catalog,{primary:'现货',secondary:null,query:'',config:{}}),/Full/);
 for(const bad of [[],[{coin:'@1',dayNtlVlm:'bad'}],[...snapshot,snapshot[0]]])
   assert.throws(()=>assertSpotSearchWindow({catalog,eligible:catalog,snapshot:bad,query:''}));
});

test('spot raw snapshot projection rejects a ref, a derived list, unrelated owners and ambiguous raw maps',async()=>{
 const {projectSpotSearchSnapshot}=await import('../search-evidence.mjs');
 const raw={'@1':{markPx:'1',dayNtlVlm:'1000'}};
 const owner={type:{name:'BasePerpTokenSelectorContent'},memoizedState:{memoizedState:raw}};
 assert.deepEqual(projectSpotSearchSnapshot(owner),[{coin:'@1',dayNtlVlm:'1000'}]);
 for(const v of [{current:raw},[raw],{list:[{coin:'@1'}]}])assert.throws(()=>projectSpotSearchSnapshot({...owner,memoizedState:{memoizedState:v}}),/Unique/);
 assert.throws(()=>projectSpotSearchSnapshot({...owner,type:{name:'Other'}}),/owner/);
 assert.throws(()=>projectSpotSearchSnapshot({...owner,memoizedState:{memoizedState:raw,next:{memoizedState:raw}}}),/Unique/);
});


test('partial inactive spot contexts do not hide the unique raw snapshot or invent a positive volume',async()=>{
 const {projectSpotSearchSnapshot,assertSpotSearchWindow}=await import('../search-evidence.mjs');
 const snapshot=projectSpotSearchSnapshot({type:{name:'BasePerpTokenSelectorContent'},memoizedState:{memoizedState:{'@1':{markPx:'1',dayNtlVlm:'2000'},'@397':{markPx:'0'}}}});
 assert.deepEqual(snapshot,[{coin:'@1',dayNtlVlm:'2000'},{coin:'@397',dayNtlVlm:null}]);
 const catalog=[{coin:'@1',name:'BTC/USDC',spot:true},{coin:'@397',name:'INACTIVE/USDC',spot:true}];
 assertSpotSearchWindow({catalog,eligible:catalog.slice(0,1),snapshot,query:''});
 assert.throws(()=>assertSpotSearchWindow({catalog,eligible:catalog,snapshot,query:''}),e=>e.code==='PERPS_SAMPLE_UNAVAILABLE');
});


test('raw context maps can include other markets; only the independent spot universe controls eligibility',async()=>{
 const {projectSpotSearchSnapshot,assertSpotSearchWindow}=await import('../search-evidence.mjs');
 const snapshot=projectSpotSearchSnapshot({type:{name:'BasePerpTokenSelectorContent'},memoizedState:{memoizedState:{'@1':{markPx:'1',dayNtlVlm:'0'},'#554080':{markPx:'1',dayNtlVlm:'9000'}}}});
 const catalog=[{coin:'@1',name:'BTC/USDC',spot:true}];
 assertSpotSearchWindow({catalog,eligible:catalog,snapshot,query:''});
});


test('favorite search joins persisted per-mode identities with independent metadata and keeps aliases/type boundaries exact',async()=>{
 const {projectFavoriteSearchPreferences,assertFavoriteSearchResultSet}=await import('../search-evidence.mjs');
 const hook=(name,favorites,next)=>({memoizedState:[{favorites},{},{name}],next});
 const chain=hook('perpTokenFavoritesPersistAtom',['BTC'],hook('spotTokenFavoritesPersistAtom',['@1'],hook('perpTokenFavoritesPersistAtom',['BTC'])));
 const owner={type:{name:'BasePerpTokenSelectorContent'},memoizedState:chain};
 const preferences=projectFavoriteSearchPreferences(owner);assert.deepEqual(preferences,{perps:['BTC'],spots:['@1']});
 const raw=[{coin:'BTC',spot:false},{coin:'ETH',spot:false},{coin:'@1',name:'BTC/USDC',base:'UBTC',quote:'USDC',spot:true}];
 const config={tokenSearchAliases:{BTC:{aliases:['比特币']}}};
 assertFavoriteSearchResultSet(raw,[raw[0],raw[2]],'BTC',preferences,config);
 assertFavoriteSearchResultSet(raw,[raw[0]],'比特',preferences,config);
 for(const wrong of [[raw[0]],[raw[0],raw[2],raw[1]],[raw[0],raw[0],raw[2]]])assert.throws(()=>assertFavoriteSearchResultSet(raw,wrong,'BTC',preferences,config),/Full favorite/);
 assert.throws(()=>projectFavoriteSearchPreferences({...owner,memoizedState:hook('perpTokenFavoritesPersistAtom',[])}),/Both/);
 chain.next.next.memoizedState[0].favorites=[];assert.throws(()=>projectFavoriteSearchPreferences(owner),/disagree/);
});
