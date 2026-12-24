import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {runDaily} from '../../src/tests/api/daily.mjs';
import {cases} from '../../src/tests/api/modules/index.mjs';
import {writeReport} from '../../src/tests/api/report.mjs';

export const displayName='每日生产 DeFi 报告与同轮范围';
const defi=cases.filter(c=>c.module==='defi');
const portfolio=defi.filter(c=>c.path==='/wallet/v1/portfolio/positions');
const singleNetworks=portfolio.filter(c=>typeof c.query.networkId==='string' && !c.query.isForceRefresh)
  .map(c=>c.query.networkId);
const since='2026-01-02T01:00:00.000Z';
const unrelated=['production-borrow','production-swap-panel','production-market-perps-daily','production-wallet'];
async function fixture(t) {
  const root=await realpath(await mkdtemp(join(tmpdir(),'daily-defi-report-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=join(root,'shared/results/api/daily');
  await mkdir(dir,{recursive:true});
  const run=(options={})=>runDaily('defi',{dir,environment:'production',dailySince:since,
    fetchImpl:async()=>Response.json({},{status:403}),...options});
  const save=raw=>writeFile(join(dir,'latest-production-defi.json'),JSON.stringify(raw));
  const render=(options={})=>writeReport({dir,outputDir:dir,since,withMarketPerps:true,withWallet:true,withDefi:true,...options});
  return {root,dir,run,save,render};
}

test('生产 DeFi 只统计一次，保留只读 POST 脱敏失败证据，空仓按跳过汇总',async t=>{
  const {run,render}=await fixture(t);
  const report=await run({fetchImpl:async(url,init)=>{
    if (url.pathname.endsWith('/chains')) return Response.json({code:0,data:{
      networkIds:singleNetworks,
    }});
    if (init.method==='GET') return Response.json({code:0,message:'ok',data:{assets:[],protocols:[],list:[]}});
    const {networkId,isForceRefresh}=JSON.parse(init.body);
    if (isForceRefresh) return Response.json({code:40001,message:'sample-failure',apiKey:'do-not-share'});
    return Response.json({code:0,data:{
      success:true,meta:{provider:'debank',cached:false,degraded:false,warnings:[],queriedNetworkIds:[networkId].flat()},
      data:{positions:{},protocolSummaries:[],totals:{
        positionCount:0,protocolCount:0,totalValue:0,totalReward:0,totalDebt:0,netWorth:0,
      }},
    }});
  }});
  assert.deepEqual(report.requests.map(r=>r.route),defi.map(c=>c.id));
  assert.deepEqual(report.rows.filter(r=>r.status==='skipped').map(r=>r.id),
    portfolio.filter(c=>!c.query.isForceRefresh).map(c=>c.id));
  const [full,old]=await Promise.all([render({details:true}),render({withDefi:false})]);
  assert.deepEqual(full.missing,unrelated);
  assert.equal(full.counts.total,defi.length);
  for (const status of ['passed','failed','skipped','blocked']) assert.equal(full.counts[status],report.summary[status]);
  assert.equal(old.counts.total,0);
  assert.notEqual(full.file,old.file);
  const [html,details]=await Promise.all([full.file,full.detailFile].map(file=>readFile(file,'utf8')));
  assert.ok(html.includes('DeFi 通过 '+report.summary.passed+' / '+defi.length));
  assert.match(html,/生产 · DeFi/);
  assert.match(html,/API-DEFI-014/);
  assert.match(html,/POST \/wallet\/v1\/portfolio\/positions/);
  assert.match(html,/sample-failure/);
  assert.doesNotMatch(html,/do-not-share|0x[a-f0-9]{40}/i);
  assert.doesNotMatch(html.split('</article>')[0],/sample-failure|API-DEFI-014/);
  assert.match(details,/production-defi/);
  for(const invalid of [{withWallet:false},{withMarketPerps:false},{productionModules:true},{includeModules:true},
    {productionWallet:true},{wallet:true},{orderCheck:true}]) await assert.rejects(render(invalid));
});

test('缺组、独立复测覆盖、错批和倒序不混入 DeFi 日报，其余有效结果保留',async t=>{
  const {dir,run,save,render}=await fixture(t);
  const wallet=await runDaily('wallet',{dir,environment:'production',dailySince:since,pauseWallet:true,fetchImpl:async()=>assert.fail()});
  const missing=[...unrelated.slice(0,-1),'production-defi'];
  const partial=await render();
  assert.deepEqual(partial.missing,missing);
  assert.match(await readFile(partial.file,'utf8'),/报告不完整.*DeFi/);
  const base=await run({pauseWallet:true});
  const full=await render();
  assert.deepEqual(full.missing,unrelated.slice(0,-1));
  assert.equal(full.counts.total,wallet.rows.length+defi.length);
  for (const change of [{dailySince:undefined},{dailySince:wallet.startedAt},{environment:'test'},
    {project:'other'},{scope:'modules'},{startedAt:since},{exitCode:0}]) {
    await save({...base,...change});
    const out=await render();
    assert.deepEqual(out.missing,missing);
    assert.equal(out.counts.total,wallet.rows.length);
  }
});

test('生产 DeFi 仅允许本轮目录证明的跳过，校验实际批次，拒绝伪造目录或替换网络',async t=>{
  const {run,save,render}=await fixture(t);
  const active=singleNetworks.filter(n=>!['evm--1313161554','evm--30','evm--7560'].includes(n));
  const batch=await run({fetchImpl:async url=>url.pathname.endsWith('/chains')
    ? Response.json({code:0,data:{networkIds:active}})
    : Response.json({},{status:503})});
  const skipped=batch.rows.filter(r=>r.status==='skipped');
  assert.deepEqual(skipped.map(r=>r.id),['API-DEFI-020','API-DEFI-033','API-DEFI-048']);
  assert.ok(skipped.every(r=>r.attempts===0));
  assert.deepEqual((await render()).missing,unrelated);
  const directory=r=>r.rows.find(x=>x.id==='API-DEFI-005');
  const firstBatch=r=>r.requests.find(x=>x.route==='API-DEFI-055');
  for (const change of [
    r=>{delete directory(r).portfolioNetworks;},
    r=>directory(r).portfolioNetworks.push('evm--1313161554'),
    r=>directory(r).portfolioNetworks.push('evm--223'),
    r=>directory(r).portfolioNetworks.push(active[0]),
    r=>{firstBatch(r).portfolioNetworks[0]='evm--1313161554';},
    r=>firstBatch(r).portfolioNetworks.pop(),
    r=>{delete firstBatch(r).portfolioNetworks;},
    r=>{const row=r.rows.find(x=>x.id==='API-DEFI-006');row.status='skipped';row.attempts=0;
      r.requests=r.requests.filter(q=>q.route!==row.id);r.summary.failed--;r.summary.skipped++;},
  ]) {
    const altered=structuredClone(batch);
    change(altered);
    await save(altered);
    assert.deepEqual((await render()).missing,[...unrelated,'production-defi']);
  }
  const invalid=await run({fetchImpl:async()=>Response.json({},{status:503})});
  assert.equal(invalid.summary.blocked,portfolio.length);
  assert.deepEqual((await render()).missing,unrelated);
});

test('Earn 和 Wallet 的暂停各自生效，拒绝漏项、错序、重复请求、错误方法与伪造未执行',async t=>{
  const {run,save,render}=await fixture(t);
  for(const [pauseEarn,pauseWallet] of [[false,true],[true,false],[true,true],[false,false]]) {
    const batch=await run({pauseEarn,pauseWallet});
    assert.equal(batch.requests.length,Number(!pauseWallet)+Number(!pauseEarn));
    const out=await render();
    assert.deepEqual(out.missing,unrelated);
    assert.equal(out.counts.blocked,defi.length);
  }
  const batch=await run({fetchImpl:async url=>url.pathname.endsWith('/chains')
    ? Response.json({code:0,data:{networkIds:singleNetworks}}) : Response.json({},{status:503})});
  assert.equal(batch.requests.length,defi.length);
  assert.equal((await render()).counts.failed,defi.length-1);
  for(const change of [
    r=>{r.rows.pop();r.requests.pop();r.summary.failed--;},
    r=>{r.rows[0].id=r.rows[1].id;},
    r=>{r.rows[0].scope='wallet';},
    r=>{r.rows[0].attempts=2;},
    r=>{r.rows[0].attempts=0;r.requests.shift();},
    r=>{r.requests[0].route='API-DEFI-031';},
    r=>{r.requests[0].id=r.rows[0].id;},
    r=>{r.requests[0].method='POST';},
    r=>{delete r.requests.at(-1).method;},
    r=>{r.requests.push(r.requests[0]);},
    r=>{r.rows.reverse();r.requests.reverse();},
    r=>{r.requests[0].status=429;r.rows[0].status='blocked';r.summary.failed--;r.summary.blocked++;},
    r=>{r.rows[0].status='passed';r.summary.failed--;r.summary.passed++;},
  ]) {
    const altered=structuredClone(batch);
    change(altered);
    await save(altered);
    assert.deepEqual((await render()).missing,[...unrelated,'production-defi']);
  }
});

test('报告 CLI 接受第五组并在缺少其他模块时准确列出，拒绝重复开关',async t=>{
  const {root,run}=await fixture(t);
  await run({pauseEarn:true,pauseWallet:true});
  const api=join(root,'src/tests/api');
  await cp(new URL('../../src/tests/api/',import.meta.url),api,{recursive:true});
  const args=[join(api,'report.mjs'),'--since',since,'--with-market-perps','--with-wallet','--with-defi'];
  const invoke=extra=>spawnSync(process.execPath,[...args,...extra],{cwd:root,encoding:'utf8'});
  const result=invoke([]);
  assert.equal(result.status,2);
  const output=JSON.parse(result.stdout);
  assert.deepEqual(output.missing,unrelated);
  assert.equal(output.counts.blocked,defi.length);
  const invalid=invoke(['--with-defi']);
  assert.equal(invalid.status,2);
  assert.equal(invalid.stdout,'');
  assert.match(invalid.stderr,/--with-defi/);
});
