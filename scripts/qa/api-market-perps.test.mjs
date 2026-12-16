import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cases, requestFor } from '../../src/tests/api/modules/index.mjs';
import { parseScope, runDaily } from '../../src/tests/api/daily.mjs';
import { writeReport } from '../../src/tests/api/report.mjs';

export const displayName = 'Market 与 Perps 独立只读巡检';
const scope = 'market-perps';
const selected = ['market','perps'].flatMap(module=>cases.filter(c=>c.module===module));
const ids = selected.map(c=>c.id);
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'market-perps-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return {dir,environment:'production'};
}

test('the scoped queue reports the complete registered set only, excluding old results and non-GET actions', async t => {
  const {dir,environment}=await fixture(t);
  const since=new Date().toISOString();
  const urls=new Set();
  assert.equal(parseScope(['--production',scope]),scope);
  const report=await runDaily(scope,{dir,environment,fetchImpl:async (url,opts)=>{
    assert.equal(opts.method,'GET');
    assert.ok(['utility.onekeycn.com','wallet.onekeycn.com'].includes(url.host));
    assert.doesNotMatch(url.pathname,/build|sign|deposit-address|withdraw|proxy|swap/);
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');
    assert(!urls.has(url.href));
    urls.add(url.href);
    return Response.json({code:503,message:'upstream unavailable',data:{accessToken:'private-data'}});
  }});
  assert.equal(urls.size,selected.length);
  assert.equal(new Set(ids).size,ids.length);
  assert.deepEqual(report.rows.map(r=>[r.id,r.scope]),selected.map(tc=>[tc.id,tc.module]));
  assert.deepEqual(report.requests.map(r=>r.route),ids);
  const sent=[...urls].map(url=>new URL(url));
  assert.deepEqual(sent.map(url=>url.pathname),selected.map(tc=>tc.path));
  const routes=new Map(ids.map((id,i)=>[id,sent[i]]));
  const samples=(module,numbers,path)=>numbers.map(n=>{
    const id='API-'+module+'-'+String(n).padStart(3,'0');
    const url=routes.get(id);
    assert.equal(url?.pathname,path,id);
    return url;
  });
  const categoryPath='/utility/v2/market/perps/token-list';
  const categories=samples('PERPS',[2,3,4,7,8,9,10,11,12,13,16,17],categoryPath);
  assert.deepEqual(categories.map(url=>url.searchParams.get('category')),
    ['all','hot','crypto','newList','stocks','metals','indices','commodities','pre-ipo','forex','pre-launch','etfs']);
  assert.ok(sent.filter(url=>url.pathname===categoryPath).every(url=>url.searchParams.get('assetTypeVersion')==='3'));
  const recipientReads = ['API-PERPS-014','API-PERPS-015'].map(id=>routes.get(id));
  assert.deepEqual(recipientReads.map(url=>url.pathname),
    ['/wallet/v1/perp/unifold/activation-status','/wallet/v1/perp/unifold/deposit-executions']);
  assert.ok(recipientReads.every(url=>url.searchParams.has('recipientAddress') && url.searchParams.size===1));
  const listPath='/utility/v2/market/token/list';
  samples('MARKET',[1,31,...Array.from({length:15},(_,i)=>101+i)],listPath);
  assert.ok(sent.filter(url=>url.pathname===listPath).every(url=>url.searchParams.get('limit')==='20'));
  const klinePath='/utility/v2/market/token/kline';
  samples('MARKET',Array.from({length:18},(_,i)=>301+i),klinePath);
  const klines=samples('MARKET',[13,15,16,17,3,19,23,25,26],klinePath);
  assert.deepEqual(klines.map(url=>url.searchParams.get('interval')),
    ['1m','5m','15m','30m','1H','4H','1D','1W','1M']);
  for (const id of ['010','011','012','014','018','020','021','022','024']) {
    assert.equal(requestFor('API-MARKET-'+id),undefined);
  }
  assert.ok(report.rows.every(r=>r.status==='failed' && r.attempts===1));
  assert.ok(selected.every(c=>requestFor(c.id)));
  const sources=new Set(selected.filter(c=>c.module==='market').flatMap(c=>c.sourceIds));
  for (const id of [7549742,7549758,7554032,7560813,7560817,7560828,7590067]) assert.ok(sources.has(id));
  const options={dir,outputDir:dir,marketPerps:true,since};
  const out=await writeReport(options);
  assert.equal(out.counts.failed,selected.length);
  assert.deepEqual(out.missing,[]);
  const html=await readFile(out.file,'utf8');
  assert.match(html,/Market/);
  assert.match(html,/Perps/);
  assert.match(html,/upstream unavailable/);
  assert.ok(html.includes('失败详情 · '+selected.length+' 项'));
  assert.doesNotMatch(html,/private-data|0x[a-f0-9]{32}|Swap 询价|报告不完整/);
  await assert.rejects(writeReport({...options,withRequotes:true}));
  await assert.rejects(writeReport({...options,productionModules:true}));
  for (const patch of [
    {rows:report.rows.slice(1)}, {requests:report.requests.slice(1)},
    {rows:report.rows.map((r,i)=>i===0?{...r,scope:'perps'}:r)},
    {environment:'test'}, {startedAt:'2020-01-01T00:00:00Z'},
  ]) {
    await writeFile(join(dir,'latest-production-'+scope+'.json'), JSON.stringify({...report,...patch}));
    const invalid = await writeReport(options);
    assert.deepEqual(invalid.missing,['production-market-perps']);
    assert.equal(invalid.counts.total,0);
  }
});

test('a denial in Market also blocks Perps on Utility but leaves the Wallet directory independent', async t => {
  const config=await fixture(t);
  const sent=[];
  const r=await runDaily(scope,{...config,get:async id=>{
    sent.push(id);
    return {status:403};
  }});
  assert.deepEqual(sent,['API-MARKET-001','API-PERPS-005']);
  assert.equal(r.summary.blocked,selected.length);
  assert.equal(r.exitCode,2);
  assert.equal(r.rows.find(x=>x.id==='API-PERPS-001').attempts,0);
  const out=await writeReport({dir:config.dir,outputDir:config.dir,marketPerps:true,since:r.startedAt});
  assert.equal(out.counts.blocked,selected.length);
});
