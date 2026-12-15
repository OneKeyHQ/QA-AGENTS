import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSearchHarness} from '../universal-search-harness.mjs';
import {UniversalSearchPage} from '../universal-search-page.mjs';
import {SearchSampleUnavailable} from '../universal-search-contract.mjs';

test('真实编排不会吞掉断言失败、缺样本或恢复失败，finally均执行',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'search-harness-'));
  let restored=0,later=0,restoreFails=false;
  const page={url:()=> 'https://app.onekeytest.com/market',screenshot:async()=>{},on:()=>{},off:()=>{},locator:()=>({filter:()=>({count:async()=>0})})};
  mock.method(UniversalSearchPage.prototype,'snapshot',async()=>({wallet:null,navigation:{url:page.url()}}));
  mock.method(UniversalSearchPage.prototype,'walletContext',async()=>null);
  mock.method(UniversalSearchPage.prototype,'open',async()=>{});
  mock.method(UniversalSearchPage.prototype,'restore',async()=>{restored++;if(restoreFails)throw Error('restoration failed')});
  const run=run=>createSearchHarness({prefix:'CHECK',platform:'web',env:{},screenshotDir:dir,groups:[{code:'001',name:'test',run}]}).testCases[0].fn(page);
  try{
    let result=await run(async(ui,step)=>{await step('assertion',async()=>{assert.equal('wrong','expected')})});
    assert.equal(result.status,'failed');assert.equal(restored,1);assert.equal(result.steps.find(s=>s.name==='assertion').actual,'wrong');
    result=await run(async(ui,step)=>{await step('sample',async()=>{throw new SearchSampleUnavailable('needs a prepared account')})});
    assert.equal(result.status,'skipped');assert.equal(result.partial,true);assert.equal(restored,2);
    result=await run(async(ui,step)=>{await step('inner restoration',async()=>{throw Object.assign(Error('unsafe context'),{fatalRestore:true})});later++});
    assert.equal(result.status,'failed');assert.equal(result.fatalRestore,true);assert.equal(later,0);assert.equal(restored,3);
    restoreFails=true;result=await run(async(ui,step)=>{await step('work',async()=> 'done')});
    assert.equal(result.status,'failed');assert.equal(result.fatalRestore,true);assert.equal(restored,4);
  }finally{mock.restoreAll();rmSync(dir,{recursive:true,force:true})}
});

test('资产总集不同但被测关键词相同，不能证明切账户隔离',async()=>{
  const {createUniversalSearchTests}=await import('../universal-search.mjs');
  const saved=process.env.UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH;process.env.UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH='1';
  const page={url:()=> 'https://app.onekeytest.com/market',screenshot:async()=>{},on:()=>{},off:()=>{},locator:()=>({filter:()=>({count:async()=>0})})};
  let selected=0;
  mock.method(UniversalSearchPage.prototype,'snapshot',async()=>({wallet:{accountId:'a'},navigation:{url:page.url()}}));
  mock.method(UniversalSearchPage.prototype,'open',async()=>{});mock.method(UniversalSearchPage.prototype,'restore',async()=>{});
  mock.method(UniversalSearchPage.prototype,'selectAccount',async()=>{selected++});
  try{
    const token=(accountId,symbol,address)=>({accountId,symbol,name:symbol,address,networkId:'evm--1'});
    const suite=createUniversalSearchTests({prefix:'CHECK',platform:'web',testIds:['005'],config:{accounts:[{accountId:'a'},{accountId:'b'}],networks:[{id:'evm--1',name:'Ethereum',aggregate:false},{id:'all',name:'All',aggregate:true}],assets:[token('a','USDT','usdt'),token('a','ETH','eth'),token('b','USDT','usdt'),token('b','BTC','btc')]}});
    const result=await suite.testCases[0].fn(page);assert.equal(result.status,'skipped');assert.equal(selected,0);assert.ok(result.steps.some(s=>s.status==='skipped'&&s.detail.includes('tested keyword/network')));
  }finally{mock.restoreAll();if(saved===undefined)delete process.env.UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH;else process.env.UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH=saved;}
});

test('不依赖账户的批次优先于遗留账户开关，不允许误切账户',async()=>{
 const {searchFixtureConfig}=await import('../universal-search-harness.mjs');
 const c=searchFixtureConfig({}, {UNIVERSAL_SEARCH_ACCOUNT_INDEPENDENT_ONLY:'1',UNIVERSAL_SEARCH_ALLOW_ACCOUNT_SWITCH:'1'});
 assert.equal(c.accountIndependentOnly,true);assert.equal(c.allowAccountSwitch,false);
});
