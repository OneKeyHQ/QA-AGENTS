import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cases} from '../../src/tests/api/modules/index.mjs';
import {walletChain} from '../../src/tests/api/modules/wallet-queries.mjs';
import {networks} from '../../src/tests/api/modules/wallet-networks.mjs';
import {writeReport} from '../../src/tests/api/report.mjs';

export const displayName='Wallet 生产与测试报告隔离';
const wallet=cases.filter(tc=>tc.module==='wallet');
const startedAt='2026-01-02T01:00:00.000Z', finishedAt='2026-01-02T01:01:00.000Z';
const directory='API-WALLET-011', health='API-WALLET-001';
const target='evm--137';

function sample(environment,changes={}) {
  const unavailable=new Set([...(changes.delisted??[]),...(changes.missingInTest??[]),...(changes.missingInProduction??[])]);
  const rows=[],requests=[],summary={passed:0,skipped:0,failed:0,blocked:0};
  for (const tc of wallet) {
    const targets=tc.query.networkIdList??tc.query.allNetworkAccounts?.map(a=>a.networkId)??[walletChain(tc)];
    const policy=['xmr--0','nostr--0'].includes(walletChain(tc));
    const skip=policy || targets.every(k=>unavailable.has(k));
    const changed=tc.id===directory && unavailable.size>0;
    const timeout=tc.id==='API-WALLET-004' && !skip;
    const status=skip || changed ? 'skipped' : timeout ? 'blocked' : 'passed';
    summary[status]++;
    rows.push({scope:'wallet',id:tc.id,status,attempts:skip?0:1,
      reason:timeout?'单链超时，健康检查通过':policy?'按业务范围跳过':skip?'网络未提供':changed?'目录差异':'成功',
      ...(changed?changes:{}),...(timeout?{walletHealth:'passed'}:{})});
    if (!skip) requests.push({route:tc.id,method:tc.method??'GET',status:timeout?'TIMEOUT':200,ms:5});
    if (timeout) requests.push({route:health,id:tc.id,walletProbe:true,status:200,ms:2});
  }
  return {project:'3790406',environment,scope:'wallet',startedAt,finishedAt,rows,requests,summary,exitCode:2};
}

async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'wallet-production-report-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const save=(raw,environment=raw.environment)=>writeFile(join(dir,'latest-'+environment+'-wallet.json'),JSON.stringify(raw));
  const render=options=>writeReport({dir,outputDir:dir,since:startedAt,...options});
  return {save,render};
}

test('两种 Wallet 专项报告独立取数，生产图表仍保留额外健康检查和未执行计数',async t=>{
  const {save,render}=await fixture(t);
  const prod=sample('production',{delisted:[target]});
  const testRun=sample('test');
  await Promise.all([save(prod),save(testRun)]);
  const [a,b]=await Promise.all([render({productionWallet:true,details:true}),render({wallet:true})]);
  assert.deepEqual(a.missing,[]);
  assert.deepEqual(b.missing,[]);
  assert.deepEqual(a.counts,{total:wallet.length,...prod.summary});
  assert.deepEqual(b.counts,{total:wallet.length,...testRun.summary});
  assert.match(a.file,/-wallet-production\.html$/);
  assert.match(b.file,/-wallet-test\.html$/);
  const [productionHtml,testHtml,details]=await Promise.all([a.file,b.file,a.detailFile].map(f=>readFile(f,'utf8')));
  assert.match(productionHtml,/Wallet 多网络接口报告.*生产环境/);
  assert.match(productionHtml,/额外健康检查 1 次.*通过 1 次/);
  assert.ok(productionHtml.includes('业务请求 '+(prod.requests.length-1)+' 次'));
  assert.match(productionHtml,/1 条闪电网络仅核对目录/);
  assert.ok(details.includes('本轮有 '+prod.rows.filter(r=>!r.attempts).length+' 条未执行'));
  assert.match(details,/额外健康检查 1 次.*通过 1 次/);
  assert.match(testHtml,/Wallet 多网络接口报告.*测试环境/);
  assert.doesNotMatch(testHtml,/网络未提供|生产环境/);
  for (const mix of [{wallet:true},{market:true},{productionModules:true},{withRequotes:true},{withMarketPerps:true}]) {
    await assert.rejects(render({productionWallet:true,...mix}),/专项报告/);
  }
});

test('批量目标全被本轮目录排除才能跳过，仍有任一可用网络时不得省略请求',async t=>{
  const {save,render}=await fixture(t);
  for (const id of ['API-WALLET-013','API-WALLET-014','API-WALLET-015']) {
    const {query}=wallet.find(tc=>tc.id===id);
    const targets=query.networkIdList??query.allNetworkAccounts.map(a=>a.networkId);
    for (const environment of ['production','test']) {
      const options=environment==='test'?{wallet:true}:{productionWallet:true};
      const field=environment==='test'?'missingInTest':'delisted';
      const full=sample(environment,{[field]:targets});
      await save(full);
      assert.deepEqual((await render(options)).missing,[],id);
      const partial=sample(environment,{[field]:targets.slice(1)});
      await save(partial);
      assert.deepEqual((await render(options)).missing,[],id);
      Object.assign(partial.rows.find(r=>r.id===id),{status:'skipped',attempts:0,reason:'本轮无可用目标'});
      partial.summary.passed--;
      partial.summary.skipped++;
      partial.requests=partial.requests.filter(q=>q.route!==id);
      await save(partial);
      assert.deepEqual((await render(options)).missing,[environment+'-wallet'],id);
    }
  }
});

test('未找到匹配批次、时间过早或环境错标时不借用测试或生产结果',async t=>{
  const {save,render}=await fixture(t);
  const prod=sample('production');
  await save(prod);
  assert.deepEqual((await render({wallet:true})).missing,['test-wallet']);
  await save(prod,'test');
  assert.deepEqual((await render({wallet:true})).missing,['test-wallet']);
  const stale=await render({productionWallet:true,since:finishedAt});
  assert.deepEqual(stale.missing,['production-wallet']);
  assert.equal(stale.counts.total,0);
  await save(sample('test'),'production');
  assert.deepEqual((await render({productionWallet:true})).missing,['production-wallet']);
});

test('仅测试环境允许按本批次 011 的缺项跳过，拒绝错链、伪造、冲突或错序的目录依据',async t=>{
  const {save,render}=await fixture(t);
  const details={missingInTest:[target],delisted:['evm--10']};
  const run=sample('test',details);
  await save(run);
  const report=await render({wallet:true});
  assert.deepEqual(report.missing,[]);
  assert.equal(report.counts.skipped,run.summary.skipped);
  await save(sample('production',details));
  assert.deepEqual((await render({productionWallet:true})).missing,['production-wallet']);
  await save(sample('test',{missingInTest:networks.map(n=>n.networkId)}));
  assert.deepEqual((await render({wallet:true})).missing,['test-wallet']);
  for (const edit of [
    (_,d)=>{delete d.missingInTest;},
    (_,d)=>{d.missingInTest=['evm--99999999'];},
    (_,d)=>{d.missingInTest=[target,target];},
    (_,d)=>{d.missingInTest=[target,...d.delisted];},
    (r,d)=>{d.status='passed';r.summary.passed++;r.summary.skipped--;},
    (r,d)=>{r.rows[0].missingInTest=d.missingInTest;delete d.missingInTest;},
    r=>{r.requests.find(q=>q.route===directory).status=403;},
    r=>{r.requests.find(q=>q.route===directory).status=503;},
    r=>{r.rows.unshift(r.rows.splice(1,1)[0]);r.requests.unshift(r.requests.splice(1,1)[0]);},
  ]) {
    const copy=structuredClone(run);
    edit(copy,copy.rows.find(row=>row.id===directory));
    await save(copy);
    assert.deepEqual((await render({wallet:true})).missing,['test-wallet']);
  }
});

test('生产目录缺项须与本轮单链、聚合和环境一致，不能伪造跳过其他网络的依据',async t=>{
  const {save,render}=await fixture(t);
  const run=sample('production',{missingInProduction:[target],delisted:['evm--10']});
  await save(run);
  const valid=await render({productionWallet:true});
  assert.deepEqual(valid.missing,[]);
  assert.equal(valid.counts.skipped,run.summary.skipped);
  await save(sample('test',{missingInProduction:[target]}));
  assert.deepEqual((await render({wallet:true})).missing,['test-wallet']);
  for(const change of [
    d=>{delete d.missingInProduction;},
    d=>{d.missingInProduction=['evm--10'];},
    d=>{d.missingInProduction=['evm--61900'];},
    d=>{d.missingInProduction=[target,target];},
    d=>{d.missingInProduction=[target,'evm--1'];},
    d=>{d.missingInTest=[target];}
  ]){
    const bad=structuredClone(run);
    change(bad.rows.find(r=>r.id===directory));
    await save(bad);
    assert.deepEqual((await render({productionWallet:true})).missing,['production-wallet']);
  }
});
