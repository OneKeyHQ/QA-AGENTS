import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runDaily } from '../../src/tests/api/daily.mjs';
import { writeReport } from '../../src/tests/api/report.mjs';

export const displayName = '接口巡检报告';
const since = '2024-12-13T16:00:00.000Z';
const start = '2024-12-13T16:00:01.000Z';
const quote = (id, status, build, reason) => ({
  id, scope:'swap', channel:'cow', attempts:1, status, quote:'passed', build, reason,
});
const heldQuote = (id,status,reason) => ({
  ...quote(id,status,'history-held',reason),quote:status,orderUnknown:true,sent:false,
});
const request = (id, route, status=200) => ({id,route,status,ms:25});
// Only the always-visible overview is captured in the daily preview.
const overviewText = html => html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)[1]
  .replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
async function readBoth({file,detailFile}) {
  assert.match(file,/\.html$/);
  assert.match(detailFile,/\.md$/);
  const [html,md] = await Promise.all([readFile(file,'utf8'),readFile(detailFile,'utf8')]);
  return {html,md,text:overviewText(html)};
}

function sample(scope, rows, requests, overrides={}) {
  const summary = Object.fromEntries(['passed','failed','skipped','blocked']
    .map(status => [status,rows.filter(r => r.status===status).length]));
  return {project:'3790406',environment:'production',scope,startedAt:start,
    finishedAt:'2024-12-13T16:00:16.000Z',rows,requests,summary,
    exitCode:summary.failed ? 1 : summary.blocked || summary.skipped ? 2 : 0, ...overrides};
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'api-report-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const save = (key,data) => writeFile(join(dir,'latest-'+key+'.json'), JSON.stringify(data));
  const generate = overrides => writeReport({since, dir, outputDir:dir, ...overrides});
  return {dir,save,generate};
}

for (const withPerpsActions of [true,false]) {
  test('独立复查不改写日报 · '+(withPerpsActions?'含充值操作':'只读 Market 与 Perps'), async t=>{
    const {dir,generate}=await fixture(t);
    const dailySince=new Date().toISOString();
    const render=()=>generate({since:dailySince,withMarketPerps:true,withPerpsActions,withWallet:true,withDefi:true});
    const run=(scope,status=403,options={})=>runDaily(scope,{dir,environment:'production',...options,
      fetchImpl:async()=>new Response('',{status})});
    const borrow=await run('borrow');
    await run('swap-panel');
    await run('market-perps-daily',403,withPerpsActions ? {dailySince,withPerpsActions} : {});
    await run('wallet',403,{dailySince});
    await run('defi',403,{dailySince});
    const first=await render();
    const originalHtml=await readFile(first.file,'utf8');
    assert.deepEqual(first.missing,[]);
    const rechecks=['borrow','swap-panel'];
    if (!withPerpsActions) rechecks.push('market-perps-daily');
    for (const scope of rechecks) {
      await run(scope,429);
      const report=await render();
      assert.deepEqual(report.missing,[]);
      assert.deepEqual(report.counts,first.counts);
      assert.ok(await readFile(report.file,'utf8')===originalHtml,scope);
    }
    // Ambiguous, damaged or missing originals cannot be replaced by the rechecks.
    const original=(await readdir(dir)).find(name=>name.startsWith('production-borrow-'+borrow.startedAt.replaceAll(':','-')));
    const duplicate=join(dir,original.replace(/[0-9a-f-]{36}\.json$/,'00000000-0000-4000-8000-000000000000.json'));
    await writeFile(duplicate,JSON.stringify(borrow));
    assert.deepEqual((await render()).missing,['production-borrow']);
    await rm(duplicate);
    await writeFile(join(dir,original),'{}');
    const partial=await render();
    assert.deepEqual(partial.missing,['production-borrow']);
    assert.equal(partial.counts.total,first.counts.total-borrow.rows.length);
    await rm(join(dir,original));
    assert.deepEqual((await render()).missing,['production-borrow']);
  });
}

test('后续整轮巡检覆盖 latest 时，较早的空批次不会收到较新批次的前两组', async t=>{
  const {dir,generate,save}=await fixture(t);
  const row={id:'BORROW-01',scope:'borrow',status:'passed',attempts:1,reason:'ok'};
  await save('production-borrow',sample('borrow',[row],[request(null,'markets')]));
  await save('production-swap-panel',sample('swap-panel',
    [quote('cow','passed','not-applicable','ok')],[request('cow','quote')],{stages:{buildsSent:0}}));
  await runDaily('wallet',{dir,environment:'production',dailySince:start,pauseWallet:true,fetchImpl:async()=>assert.fail()});
  const result=await generate({withMarketPerps:true,withWallet:true});
  assert.equal(result.counts.total,0);
  assert.deepEqual(result.missing,['production-borrow','production-swap-panel','production-market-perps-daily','production-wallet']);
});

test('default report groups skips into a single visual overview and escapes untrusted reasons', async t => {
  const {save,generate} = await fixture(t);
  const rows = [
    quote('quote-success','passed','not-applicable','逐条通过说明'),
    ...[1,2,3].map(i=>({...quote('quote-skip-'+i,'skipped','not-run','测试报价已过期'),quote:'skipped'})),
    {...quote('quote-fail','failed','not-run','报价失败 <img src=x> & 分析'),quote:'failed'},
  ];
  const borrow = [{id:'borrow-success',scope:'borrow',attempts:1,status:'passed',reason:'目录正常'}];
  await Promise.all([
    save('production-borrow',sample('borrow',borrow,[request(null,'markets')])),
    save('production-swap-panel',sample('swap-panel',rows,rows.map(r=>request(r.id,'quote')),
      {stages:{buildsSent:0},response:'private-payload'})),
  ]);
  const result = await generate();
  assert.deepEqual(result.counts,{total:6,passed:2,failed:1,skipped:3,blocked:0});
  assert.deepEqual(result.missing,[]);
  assert.match(result.file,/\.html$/);
  assert.equal(result.detailFile,undefined);
  const [html,files] = await Promise.all([readFile(result.file,'utf8'),readdir(dirname(result.file))]);
  assert.ok(!files.some(name=>name.endsWith('.md')));
  assert.match(html,/<svg\b[^>]*>[\s\S]*?<circle\b/);
  assert.doesNotMatch(html,/quote-success|quote-skip-|borrow-success|逐条通过说明|private-payload|<img\b|<script\b/i);
  assert.doesNotMatch(overviewText(html),/quote-fail/);
  assert.match(html,/class="failure-case"[\s\S]*quote-fail/);
  const text = overviewText(html);
  assert.match(html,/<details>/);
  assert.match(text,/33\.3\s*%/);
  assert.equal(text.match(/测试报价已过期/g)?.length,1);
  assert.match(text,/测试报价已过期\s*3\b/);
  assert.match(text,/报价失败 &lt;img src=x&gt; &amp; 分析/);
});

test('a complete pass keeps one chart without expanded rows or stale warnings', async t => {
  const {save,generate} = await fixture(t);
  const rows = Array.from({length:250},(_,i)=>quote('passing-quote-'+i,'passed','not-applicable','仅询价通过'));
  const borrow = [{id:'borrow-ok',scope:'borrow',attempts:1,status:'passed',reason:'目录正常'}];
  await Promise.all([
    save('production-borrow',sample('borrow',borrow,[request(null,'markets')])),
    save('production-swap-panel',sample('swap-panel',rows,rows.map(r=>request(r.id,'quote')),{stages:{buildsSent:0}})),
  ]);
  const result = await generate();
  assert.deepEqual(result.counts,{total:251,passed:251,failed:0,skipped:0,blocked:0});
  const html = await readFile(result.file,'utf8');
  assert.match(html,/<circle\b/);
  assert.match(overviewText(html),/100(?:\.0)?\s*%/);
  assert.doesNotMatch(html,/passing-quote-|borrow-ok|NaN|Infinity/);
  assert.doesNotMatch(overviewText(html),/无有效结果|报告不完整|订单状态未知/);
});

test('a long tail of skip causes stays collapsed and is counted in the overview', async t => {
  const {save,generate} = await fixture(t);
  const rows = Array.from({length:9},(_,i)=>({
    ...quote('many-skips-'+i,'skipped','not-run','原因编号'+i),quote:'skipped',
  }));
  await save('production-swap-panel',sample('swap-panel',rows,rows.map(r=>request(r.id,'quote')),{stages:{buildsSent:0}}));
  const result=await generate();
  const html=await readFile(result.file,'utf8');
  const text=overviewText(html);
  assert.equal(result.counts.skipped,9);
  assert.equal(text.match(/原因编号/g)?.length,5);
  assert.match(text,/其他原因\s*4\b/);
  assert.doesNotMatch(html,/many-skips-/);
  const collapsed=html.match(/<details>([\s\S]*?)<\/details>/)[1];
  for (const row of rows) assert.ok(collapsed.includes(row.reason));
});

test('counts a case only once, differentiates submitted and unsubmitted skips, and masks response fields', async t => {
  const {save,generate} = await fixture(t);
  const rows = [
    quote('cow-1','passed','not-applicable','仅询价通过'),
    quote('cow-2','skipped','skipped','未进入构建'),
    quote('cow-3','skipped','skipped','报价已过期'),
    quote('cow-4','blocked','unknown','响应中断'),
    {...quote('cow-5','blocked','not-run','同服务暂停'),attempts:0,quote:'not-run'},
    quote('cow-6','failed','failed','build code=400'),
  ];
  const req = [...rows.filter(r=>r.attempts).map(r=>request(r.id,'quote')),
    ...['cow-3','cow-4','cow-6'].map(id=>request(id,'build-tx',id==='cow-4'?'NETWORK':200))];
  const borrow = [{id:'BORROW-01',status:'passed',scope:'borrow',attempts:2,reason:'目录已恢复',firstReason:'首次缺失'},
    {id:'BORROW-COVERAGE',status:'blocked',scope:'borrow',attempts:0,reason:'另有 2 个市场未覆盖'}];
  await save('production-borrow',sample('borrow',borrow,[request(null,'markets'),request(null,'markets')]));
  await save('production-swap-panel',sample('swap-panel',rows,req,{response:'private',stages:{buildsSent:3}}));
  const result = await generate({details:true});
  const {html,md,text} = await readBoth(result);
  assert.match(text,/订单状态未知/);
  assert.match(text,/另有 2 个市场未覆盖/);
  assert.match(text,/build code=400/);
  assert.doesNotMatch(html,/private|undefined|NaN/);
  assert.deepEqual(result.counts,{total:7,passed:2,failed:1,skipped:2,blocked:2});
  assert.match(md,/2024-12-14/);
  for(const phrase of ['已发出 3','结果未知 1','首次缺失','另有 2 个市场未覆盖','28.6%','build code=400']) {
    assert.ok(md.includes(phrase),phrase);
  }
  assert.match(md,/cow-2.*未发出/);
  assert.match(md,/cow-3.*已发出/);
  assert.match(md,/cow-4.*结果未知/);
  assert.match(md,/cow-5.*未执行/);
  assert.doesNotMatch(md,/private|undefined|NaN/);
});

test('a missing, old or inconsistent group never supplies passing rows to the new report', async t => {
  const {save,generate} = await fixture(t);
  const rows=[quote('old-case','passed','not-applicable','本项来自旧报告')];
  for(const patch of [{startedAt:'2024-12-13T15:00:00Z'}, {project:'other'}, {environment:'test'},
    {exitCode:2},{summary:{passed:8}}, {rows:[...rows,...rows]}]) {
    await save('production-swap-panel',sample('swap-panel',rows,[],patch));
    const r=await generate({details:true});
    const {html,md,text}=await readBoth(r);
    assert.equal(r.counts.total,0);
    assert.equal(r.missing.length,2);
    assert.match(md,/无有效结果/);
    assert.doesNotMatch(md,/old-case|本项来自旧报告|NaN/);
    assert.match(text,/无有效结果/);
    assert.doesNotMatch(html,/old-case|本项来自旧报告|NaN|Infinity/);
    assert.doesNotMatch(text,/全部通过|100(?:\.0)?\s*%/);
  }
  await assert.rejects(generate({since:''}));
});

test('historical orders, same-day reuse and uncertain builds have disjoint scopes in the preview and details',async t=>{
  const {save,generate}=await fixture(t);
  const rows=[
    heldQuote('history-pass','passed','本轮询价通过，历史订单状态未知，未发起构建'),
    heldQuote('history-skip','skipped','渠道不支持该交易对'),
    heldQuote('history-fail','failed','询价响应错误'),
    quote('same-day','passed','deduplicated','本轮重新询价'),
    quote('planned','passed','not-applicable','原定仅询价'),
    quote('new-build','passed','passed','构建通过'),
    {...quote('uncertain','blocked','unknown','响应中断'),orderUnknown:true},
  ];
  const requests=rows.map(r=>request(r.id,r.id==='history-skip'?'quote-events':'quote'));
  requests.push(request('new-build','build-tx'),request('uncertain','build-tx','NETWORK'));
  await save('production-swap-panel',sample('swap-panel',rows,requests,{stages:{buildsSent:2}}));
  const result=await generate({details:true});
  const {text,html,md}=await readBoth(result);
  assert.deepEqual(result.counts,{total:7,passed:4,failed:1,skipped:1,blocked:1});
  for (const output of [text,md]) {
    assert.match(output,/历史订单状态未知 3 条。本轮仅询价 3 条，均未构建/);
    assert.match(output,/本轮已发出的构建中，1 条订单状态未知/);
    assert.match(output,/同日防重.*1 条/);
    assert.doesNotMatch(output,/undefined|NaN/);
  }
  assert.match(text,/Swap 询价 7 条.*构建通过 1 \/ 2/);
  assert.doesNotMatch(text,/history-pass|history-fail|history-skip/);
  assert.match(html,/按条件构建 2 条，同日防重 1 条，历史订单未决 3 条/);
  assert.match(html,/history-fail[\s\S]*询价（历史订单未决，未构建）/);
  assert.match(md,/历史订单未决，未构建 \| 3 \| 1 \| 1 \| 1 \| 0 \| 0 \|/);
  assert.match(md,/按面板询价和条件构建 \| 2 \| 1 \| 0 \| 0 \| 1 \| 2 \|/);
  assert.match(md,/构建已发出 2 次.*通过 1.*结果未知 1/);
  for (const id of ['history-pass','history-skip','history-fail']) {
    const line=md.split('\n').find(s=>s.includes(id));
    assert.match(line,/历史订单状态未知/);
    assert.doesNotMatch(line,/已发出|构建通过/);
  }
});

test('interrupted and legacy historical holds remain unexecuted, even with an old same-day marker',async t=>{
  const {save,generate}=await fixture(t);
  const stopped={...heldQuote('held','blocked','进程中断'),attempts:0,quote:'not-run'};
  const rows=[stopped,{...stopped,id:'legacy',build:'not-run'},{...stopped,id:'legacy-refresh',build:'deduplicated'}];
  await save('production-swap-panel',sample('swap-panel',rows,[],{stages:{buildsSent:0}}));
  const result=await generate({details:true});
  const {text,md}=await readBoth(result);
  assert.deepEqual(result.counts,{total:3,passed:0,failed:0,skipped:0,blocked:3});
  assert.match(text,/历史订单状态未知 3 条。本轮未执行 3 条，均未构建/);
  assert.match(text,/Swap 询价 0 条.*未发出构建/);
  assert.doesNotMatch(text,/同日防重|本轮已发出的构建中/);
  assert.match(md,/legacy-refresh.*历史订单状态未知，本轮未执行，未构建/);
  assert.doesNotMatch(md,/undefined|NaN/);
});

test('a history-held pass needs one quote trace and cannot hide a dispatched build',async t=>{
  const {save,generate}=await fixture(t);
  const row=heldQuote('held','passed','仅询价通过');
  const q=request(row.id,'quote');
  for (const [patch,requests] of [[{},[]],[{},[q,q]],[{},[request(row.id,'tokens')]],
    [{},[{...q,method:'POST'}]],[{},[{...q,id:'other'}]],
    [{},[request(row.id,'build-tx')]], [{sent:true},[q]],[{orderUnknown:false},[q]],[{quote:'failed'},[q]]]) {
    const buildsSent=requests.filter(r=>r.route==='build-tx').length;
    await save('production-swap-panel',sample('swap-panel',[{...row,...patch}],requests,{stages:{buildsSent}}));
    const result=await generate();
    assert.ok(result.missing.includes('production-swap-panel'));
    assert.equal(result.counts.total,0);
  }
});

test('an interrupted history-only batch distinguishes an attempted quote from a stop before dispatch',async t=>{
  const {save,generate}=await fixture(t);
  const sent={...heldQuote('quoted','blocked','询价中断'),quote:'not-run'};
  const stopped={...sent,id:'stopped',attempts:0};
  await save('production-swap-panel',sample('swap-panel',[sent,stopped],[request(sent.id,'quote','NETWORK')],
    {stages:{buildsSent:0}}));
  const result=await generate({details:true});
  const {text,md}=await readBoth(result);
  assert.equal(result.counts.blocked,2);
  assert.match(text,/历史订单状态未知 2 条。本轮仅询价 1 条，未执行 1 条，均未构建/);
  assert.match(text,/Swap 询价 1 条.*未发出构建/);
  assert.match(md,/询价实际执行 1 条，通过 0，失败 0，跳过 0，阻塞 1/);
  assert.match(md,/quoted.*历史订单状态未知，本轮仅询价，未构建/);
  assert.match(md,/stopped.*历史订单状态未知，本轮未执行，未构建/);
});

test('test-only groups require explicit inclusion and label their environment and failures', async t => {
  const {save,generate}=await fixture(t);
  const rows=[{scope:'wallet',id:'API-WALLET-004',attempts:1,status:'failed',reason:'缺少 address'}];
  await save('test-modules',sample('modules',rows,[request(null,'API-WALLET-004')],{environment:'test'}));
  assert.equal((await generate()).counts.total,0);
  const result=await generate({includeModules:true,details:true});
  const {md,text}=await readBoth(result);
  assert.match(text,/测试环境/);
  assert.match(text,/Wallet/);
  assert.match(text,/缺少 address/);
  assert.match(text,/报告不完整/);
  assert.equal(result.counts.failed,1);
  assert.match(md,/测试环境.*Wallet/);
  assert.match(md,/API-WALLET-004.*缺少 address/);
});

test('production-only run ignores test reports, never overwrites a previous report and counts only real rows', async t => {
  const {save,generate}=await fixture(t);
  const row={scope:'perps',id:'API-PERPS-001',attempts:1,status:'passed',reason:'生产校验通过'};
  const trace=[request(null,row.id)];
  await save('test-modules',sample('modules',[{...row,status:'failed',reason:'旧环境'}],trace,{environment:'test'}));
  const one=await generate({includeModules:true,details:true});
  const first=await readBoth(one);
  await save('production-modules',sample('modules',[row],trace));
  const two=await generate({productionModules:true,details:true});
  assert.notEqual(one.file,two.file);
  assert.notEqual(one.detailFile,two.detailFile);
  const [previous,{html,md,text}] = await Promise.all([readBoth(one),readBoth(two)]);
  assert.deepEqual(previous,first);
  assert.equal(two.counts.passed,1);
  assert.match(text,/生产/);
  assert.doesNotMatch(html,/测试环境|旧环境/);
  assert.match(md,/生产.*Perps/);
  assert.doesNotMatch(md,/测试环境|旧环境/);
  await assert.rejects(generate({productionModules:true,includeModules:true}));
});

test('same-day quote results can only fill the matching protected IDs, once and without counting builds', async t => {
  const {save,generate}=await fixture(t);
  const prior={...quote('x-1','blocked','not-run','当日已记录构建请求，防止重复提交'),attempts:0,quote:'not-run'};
  const normal=quote('x-2','passed','passed','已构建');
  const fresh=quote('x-1','passed','deduplicated','本次重新询价');
  const opts={sourceStartedAt:start,startedAt:'2024-12-13T16:01:01Z',finishedAt:'2024-12-13T16:01:02Z',stages:{buildsSent:0}};
  await save('production-swap-panel',sample('swap-panel',[prior,normal],[request('x-2','quote'),request('x-2','build-tx')],{stages:{buildsSent:1}}));
  const update=async (row=fresh,route='quote',stamp=start)=>{
    await save('production-swap-requote',sample('swap-requote',[row],[request(row.id,route)],{...opts,sourceStartedAt:stamp}));
    return generate({withRequotes:true,details:true});
  };
  const result=await update();
  assert.equal(result.counts.passed,2);
  assert.equal(result.counts.total,2);
  const {md,text}=await readBoth(result);
  assert.match(text,/同日防重\s*1\s*条/);
  assert.doesNotMatch(text,/防止重复提交|x-1|x-2/);
  assert.match(md,/已发出 1 次/);
  assert.match(md,/同日防重.*1 条/);
  assert.doesNotMatch(md,/防止重复提交/);
  const held=await update(heldQuote('x-1','passed','仅询价通过'),'quote-events');
  assert.equal(held.counts.total,2);
  const details=await readBoth(held);
  assert.match(details.text,/历史订单状态未知 1 条。本轮仅询价 1 条，均未构建/);
  assert.doesNotMatch(details.text,/同日防重/);
  assert.match(details.md,/x-1.*历史订单状态未知/);
  assert.match(details.md,/构建已发出 1 次/);
  for (const invalid of [await update({...fresh,id:'x-2'}),await update(fresh,'build-tx'),await update(fresh,'quote',since)]) {
    assert.equal(invalid.counts.blocked,1);
    assert.ok(invalid.missing.includes('production-swap-requote'));
  }
});
