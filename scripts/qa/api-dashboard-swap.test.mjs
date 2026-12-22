import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPanelPlan, withDashboardSwap } from '../../src/tests/api/daily-panel.mjs';
import { runDaily } from '../../src/tests/api/daily.mjs';
import { runDashboard } from '../../src/tests/api/dashboard-run.mjs';
import { createDashboardQueries } from '../../src/tests/api/dashboard-queries.mjs';
import { pairCases } from '../../src/tests/api/swap/data/channels.mjs';

export const displayName = '接口面板 Swap 选择与生产防重';
const [first, second, third] = pairCases('0x', {suite:'full'}).map(tc=>tc.id);
const ok = data => Response.json({code:0,data});
const quote = (extra={}) => ok([{provider:'Swap0x', toAmount:'2', fromFiatValue:10,
  toFiatValue:9, quoteResultCtx:{quoteId:'private-fixture'}, ...extra}]);
const built = () => ok({tx:'private-fixture'});
const beforeMidnight = Date.parse('2026-12-15T15:59:59Z');
async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(),'api-dashboard-swap-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

function context(dir, swapIds, fetchImpl, extra={}) {
  return {dir,environment:'production',startedAt:new Date().toISOString(),requests:[],
    snapshots:new Map(),stopped:new Map(),shouldStop:()=>false,swapIds,fetchImpl,...extra};
}

function run(ctx) {
  return withDashboardSwap(ctx,async execute=>{
    const rows=[];
    for (const id of ctx.swapIds) rows.push(await execute(id));
    return rows;
  });
}

test('only selected cases run, sharing one worker price cache and safe steps',async t=>{
  const dir=await workspace(t);
  const readOnly=pairCases('fusion',{suite:'full'})[0].id;
  const origins=new Set();
  const ctx=context(dir,[second,first,readOnly],async (url,opts)=>{
    origins.add(url.origin);
    if (opts.method==='POST') return built();
    if (url.pathname.endsWith('/tokens')) return ok([]);
    if (url.pathname.endsWith('/events')) {
      return new Response('data: {"data":[{"provider":"Swap1inchFusion","toAmount":"1"}]}\n\n');
    }
    return quote({fromFiatValue:undefined,toFiatValue:undefined});
  },{environment:'test'});
  const rows=await run(ctx);
  assert.deepEqual(rows.map(row=>row.id),[second,first,readOnly]);
  assert.deepEqual(rows.map(row=>row.build),['passed','passed','not-applicable']);
  assert.deepEqual([...origins],['https://swap.onekeytest.com']);
  assert.deepEqual(ctx.requests.map(r=>r.route),['quote','tokens','build-tx','quote','build-tx','quote-events']);
  assert.deepEqual(rows[0].steps.map(s=>s.name),['询价','命中渠道','构建']);
  assert.ok(rows.flatMap(r=>r.steps).every(s=>s.status==='passed' && typeof s.detail==='string'));
  assert.doesNotMatch(JSON.stringify(rows),/private-fixture|quoteResultCtx|userAddress/);
});

test('reject duplicate, stale, unselected or replayed IDs before dispatch',async t=>{
  const dir=await workspace(t);
  let calls=0;
  const make=ids=>context(dir,ids,async ()=>{ calls++; return ok([]); });
  for (const ids of [[first,first],[first,'missing']]) await assert.rejects(run(make(ids)));
  assert.equal(calls,0);
  await withDashboardSwap(make([first]),async execute=>{
    await assert.rejects(execute(second));
    await execute(first);
    await assert.rejects(execute(first));
  });
  assert.equal(calls,1);
});

test('same-day dashboard and CLI use one claim, quote-only refresh skips price and build',async t=>{
  const dir=await workspace(t);
  let buildCount=0;
  const fetchImpl=async (url,opts)=>{
    if (opts.method==='POST') { buildCount++; return built(); }
    return quote({fromFiatValue:undefined,toFiatValue:undefined});
  };
  const [original]=await run(context(dir,[first],fetchImpl));
  assert.equal(original.build,'passed');
  const cli=await runDaily('swap-panel',{dir,environment:'production',fetchImpl:async ()=>ok([])});
  assert.equal(cli.rows[0].attempts,0);
  const ctx=context(dir,[first],fetchImpl);
  const [refresh]=await run(ctx);
  assert.equal(buildCount,1);
  assert.deepEqual(ctx.requests.map(r=>r.route),['quote']);
  assert.equal(refresh.status,'passed');
  assert.equal(refresh.build,'deduplicated');
  assert.deepEqual(refresh.steps.map(s=>s.name),['询价','命中渠道']);
  assert.equal(JSON.parse(await readFile(join(dir,'latest-production-swap-panel.json'))).startedAt,cli.startedAt);
  const journal=(await readdir(dir)).find(file=>file.endsWith('.jsonl'));
  const content=await readFile(join(dir,journal),'utf8');
  assert.equal(content.trim().split('\n').map(JSON.parse).filter(r=>r.event==='claim').length,1);
  assert.doesNotMatch(content,/private-fixture|quoteResultCtx|userAddress/);
});

test('stop between quote and build prevents later dispatch and retains the quote evidence',async t=>{
  const dir=await workspace(t);
  let buildCount=0, stop=false;
  const ctx=context(dir,[first,second,third],async (url,opts)=>{
    if (opts.method==='POST') { buildCount++; return built(); }
    if (buildCount===1) stop=true;
    return quote();
  },{shouldStop:()=>stop});
  const rows=await run(ctx);
  assert.equal(buildCount,1);
  assert.deepEqual(rows.map(r=>r.status),['passed','blocked','blocked']);
  assert.equal(rows[1].quote,'passed');
  assert.equal(rows[1].build,'not-run');
  assert.match(rows[1].reason,/停止/);
  assert.ok(ctx.snapshots.has(ctx.requests.at(-1)));
  assert.equal(rows[2].attempts,0);
  assert.deepEqual(ctx.requests.map(r=>r.route),['quote','build-tx','quote']);
});

test('stop after claim flush leaves explicit proof of non-dispatch for a fresh approval',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  const path=join(dir,'swap-panel-production-2026-12-15.jsonl');
  let buildCount=0;
  const fetchImpl=async (url,opts)=>{
    if (opts.method==='POST') { buildCount++; return built(); }
    return quote();
  };
  const [cancelled]=await run(context(dir,[first],fetchImpl,{shouldStop:()=>existsSync(path)}));
  assert.equal(cancelled.dispatched,false);
  assert.equal(cancelled.status,'blocked');
  assert.equal(buildCount,0);
  t.mock.timers.tick(5);
  const [retry]=await run(context(dir,[first],fetchImpl));
  assert.equal(retry.build,'passed');
  assert.equal(buildCount,1);
  const events=(await readFile(path,'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.map(e=>e.event),['claim','result','claim','result']);
  assert.equal(events[1].dispatched,false);
});

test('stop during POST records the completed result without replaying or starting the next case',async t=>{
  const dir=await workspace(t);
  let buildCount=0,stop=false;
  const fetchImpl=async (url,opts)=>{
    if (opts.method==='POST') {
      buildCount++;
      stop=true;
      await Promise.resolve();
      return built();
    }
    return quote();
  };
  const ctx=context(dir,[first,second],fetchImpl,{shouldStop:()=>stop});
  const rows=await run(ctx);
  assert.deepEqual(rows.map(r=>r.status),['passed','blocked']);
  assert.equal(rows[1].attempts,0);
  assert.equal(ctx.requests.length,2);
  const [again]=await run(context(dir,[first],fetchImpl));
  assert.equal(again.build,'deduplicated');
  assert.equal(buildCount,1);
});

test('Shanghai midnight stops new production writes, next authorized day may build known outcomes',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  let buildCount=0;
  const fetchImpl=async (url,opts)=>{
    if (opts.method==='POST') { buildCount++; return built(); }
    if (buildCount===1) t.mock.timers.tick(2000);
    return quote();
  };
  const ctx=context(dir,[first,second],fetchImpl);
  const rows=await run(ctx);
  assert.equal(buildCount,1);
  assert.equal(rows[1].status,'blocked');
  assert.match(rows[1].reason,/跨日|日期|午夜/);
  assert.equal(rows[1].build,'not-run');
  assert.equal(ctx.stopped.has('swap'),false);
  assert.equal((await run(context(dir,[first],fetchImpl)))[0].build,'passed');
  assert.equal(buildCount,2);
});

test('earlier CLI batch dates do not hide an order sent on the current Shanghai day',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  const startedAt='2026-12-14T15:59:59Z';
  const base={id:first,startedAt,time:'2026-12-14T16:00:01Z'};
  const records=[{...base,event:'claim'},{...base,event:'result',quote:'passed',build:'passed',status:'passed',attempts:1}];
  await writeFile(join(dir,'swap-panel-production-2026-12-14.jsonl'),records.map(r=>JSON.stringify(r)+'\n').join(''));
  const ctx=context(dir,[first],async (url,opts)=>opts.method==='POST' ? built() : quote());
  const [refresh]=await run(ctx);
  assert.equal(refresh.build,'deduplicated');
  assert.deepEqual(ctx.requests.map(r=>r.route),['quote']);
});

test('a journal failure after dispatch retains request evidence and halts this worker',async t=>{
  const dir=await workspace(t);
  const ctx=context(dir,[first,second],async (url,opts)=>{
    if (opts.method==='GET') return quote();
    const file=join(dir,(await readdir(dir)).find(name=>name.endsWith('.jsonl')));
    await rename(file,file+'.backup');
    await mkdir(file);
    return built();
  });
  const [interrupted,next]=await run(ctx);
  assert.equal(interrupted.status,'blocked');
  assert.equal(interrupted.build,'passed');
  assert.match(interrupted.reason,/记录/);
  assert.equal(next.attempts,0);
  assert.equal(ctx.requests.length,2);
  assert.ok(ctx.requests.every(req=>ctx.snapshots.has(req)));
});

test('provider text cannot impersonate the panel verdict in redacted fields',async t=>{
  const dir=await workspace(t);
  const ctx=context(dir,[first],async ()=>quote({errorMessage:'private-fixture] SKIP Swapprivate_fixture quote only'}));
  const [row]=await run(ctx);
  assert.equal(row.status,'skipped');
  assert.equal(row.panelReason,'Swap0x 没有支持的报价结果');
  assert.doesNotMatch(JSON.stringify(row),/private/i);
});

test('an unresolved order permits a single panel quote across restarts and days, including CLI',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  let buildCount=0;
  const fetchImpl=async (url,opts)=>{
    if (opts.method==='POST') { buildCount++; throw new Error('private-fixture'); }
    return quote();
  };
  const [row]=await run(context(dir,[first],fetchImpl));
  assert.equal(row.orderUnknown,true);
  for (const delay of [5,2000]) {
    t.mock.timers.tick(delay);
    const ctx=context(dir,[first],fetchImpl);
    const [retry]=await run(ctx);
    assert.deepEqual(ctx.requests.map(r=>r.route),['quote']);
    assert.equal(retry.orderUnknown,true);
    assert.equal(retry.status,'passed');
    assert.equal(retry.quote,'passed');
    assert.equal(retry.build,'history-held');
    assert.equal(retry.sent,false);
    assert.equal(retry.attempts,1);
    assert.deepEqual(retry.steps.map(s=>s.name),['询价','命中渠道']);
    assert.match(retry.reason,/未知/);
  }
  const cli=await runDaily('swap-panel',{dir,environment:'production',fetchImpl:async (url,opts)=>{
    if (opts.method==='POST') buildCount++;
    return ok([]);
  }});
  assert.equal(cli.rows[0].orderUnknown,true);
  assert.equal(cli.rows[0].attempts,1);
  assert.equal(cli.rows[0].status,'skipped');
  assert.equal(cli.rows[0].build,'history-held');
  assert.equal(cli.rows[0].sent,false);
  assert.equal(cli.stages.buildsSent,0);
  assert.equal(buildCount,1);
  assert.doesNotMatch(JSON.stringify(row),/private-fixture/);
});

test('a later unresolved reference survives loss of the original journal without blocking unrelated IDs',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  const [original]=await run(context(dir,[first],async (url,opts)=>
    opts.method==='POST' ? new Response('',{status:502}) : quote()));
  assert.equal(original.sent,true);
  assert.equal(original.orderUnknown,true);

  t.mock.timers.tick(2000);
  const next=context(dir,[first,second],async ()=>quote());
  const held=await withDashboardSwap(next,async execute=>{
    const prior=await execute(first);
    next.stopped.set('swap','服务已暂停');
    return [prior,await execute(second)];
  });
  assert.deepEqual(next.requests.map(r=>r.route),['quote']);
  assert.equal(held[0].status,'passed');
  assert.equal(held[0].orderUnknown,true);
  assert.equal(held[1].status,'blocked');
  assert.equal(held[1].orderUnknown,undefined);
  await rm(join(dir,'swap-panel-production-2026-12-15.jsonl'));
  assert.deepEqual(await readdir(dir),['swap-panel-production-2026-12-16.jsonl']);

  t.mock.timers.tick(86_400_000);
  const retry=context(dir,[first,second],async (url,opts)=>opts.method==='POST' ? built() : quote());
  const [unresolved,untouched]=await run(retry);
  assert.deepEqual(retry.requests.map(r=>r.id),[first,second,second]);
  assert.deepEqual(retry.requests.map(r=>r.route),['quote','quote','build-tx']);
  assert.equal(unresolved.status,'passed');
  assert.equal(unresolved.build,'history-held');
  assert.equal(unresolved.orderUnknown,true);
  assert.equal(unresolved.sent,false);
  assert.equal(unresolved.attempts,1);
  assert.equal(untouched.build,'passed');
});

test('a lone claim allows only a quote, damaged journals still stop all requests',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  const path=join(dir,'swap-panel-production-2026-12-14.jsonl');
  const stamp='2026-12-14T00:00:00Z';
  const claim=JSON.stringify({event:'claim',id:first,startedAt:stamp,time:stamp})+'\n';
  let calls=0;
  await writeFile(path,claim);
  const ctx=context(dir,[first],async ()=>quote());
  const [held]=await run(ctx);
  assert.deepEqual(ctx.requests.map(r=>r.route),['quote']);
  assert.equal(held.build,'history-held');
  assert.equal(held.orderUnknown,true);
  assert.equal(await readFile(path,'utf8'),claim);
  const invalidHold=JSON.stringify({event:'result',id:first,startedAt:stamp,time:stamp,status:'passed',
    build:'history-held',orderUnknown:true,attempts:1,quote:'passed',sent:true})+'\n';
  for (const content of [claim+'{',claim+'{}\n',invalidHold]) {
    await writeFile(path,content);
    const [row]=await run(context(dir,[first],async ()=>{ calls++; return quote(); }));
    assert.equal(row.status,'blocked');
    assert.match(row.reason,/记录|未知/);
    assert.equal(await readFile(path,'utf8'),content);
  }
  assert.equal(calls,0);
});

test('an unresolved SSE case still requires quoteResultCtx and cannot authorize a build on recovery',async t=>{
  const dir=await workspace(t);
  const id='jupiter-solana-native-usdc',stamp='2026-12-14T00:00:00Z';
  const claim={event:'claim',id,startedAt:stamp,time:stamp};
  await writeFile(join(dir,'swap-panel-production-2026-12-14.jsonl'),JSON.stringify(claim)+'\n');
  for (const valid of [false,true]) {
    const entry={provider:'SwapJupiter',toAmount:'2',quoteResultCtx:valid?{quoteId:'private-fixture'}:null};
    const ctx=context(dir,[id],async ()=>new Response('data: '+JSON.stringify({data:[entry]})+'\n\n'));
    const [result]=await run(ctx);
    assert.deepEqual(ctx.requests.map(r=>r.route),['quote-events']);
    assert.equal(result.status,valid?'passed':'failed');
    assert.equal(result.quote,result.status);
    assert.equal(result.build,'history-held');
    assert.equal(result.sent,false);
    if (!valid) assert.match(result.reason,/quoteResultCtx/);
    assert.doesNotMatch(JSON.stringify(result),/private-fixture/);
  }
});

test('ambiguous build responses must not authorize a new order on the next day',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  let buildCount=0;
  const ids=[first,second,third];
  const responses=[new Response('not-json'),new Response('',{status:202}),new Response('',{status:502})];
  const fetchImpl=async (url,opts)=>{
    if (opts.method==='POST') return responses[buildCount++] ?? built();
    return quote();
  };
  const rows=await run(context(dir,ids,fetchImpl));
  t.mock.timers.tick(2000);
  const next=await run(context(dir,ids,fetchImpl));
  assert.deepEqual(rows.map(r=>r.status),['failed','failed','skipped']);
  assert.deepEqual(rows.map(r=>r.orderUnknown),[true,true,true]);
  assert.ok(next.every(r=>r.attempts===1 && r.status==='passed' && r.build==='history-held' && !r.sent));
  assert.equal(buildCount,3);
});

test('only dispatched Swap builds carry the sent flag through the dashboard and journal',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  const panel=await loadPanelPlan();
  const plan={runId:randomUUID(),environment:'production',mode:'standard',confirmedDay:'2026-12-15',
    items:[first,second,third].map(id=>({...panel.find(c=>c.id===id),apiModule:'swap',name:id}))};
  const replies=[quote({toFiatValue:11}),quote(),Response.json({code:20033,message:'不支持该交易对'}),
    quote(),new Response('',{status:502})];
  const methods=[];
  const {rows}=await runDashboard(plan,{dir,fetchImpl:async (url,opts)=>{
    methods.push(opts.method);
    return replies.shift();
  }});
  assert.deepEqual(methods,['GET','GET','POST','GET','POST']);
  assert.deepEqual(rows.map(r=>r.build),['skipped','skipped','skipped']);
  assert.deepEqual(rows.map(r=>!!r.sent),[false,true,true]);
  assert.equal(rows[2].orderUnknown,true);
  const persisted=JSON.parse(await readFile(join(dir,'dashboard',plan.runId+'.json'),'utf8'));
  assert.deepEqual(persisted.rows,rows);
  const file=(await readdir(dir)).find(f=>f.endsWith('.jsonl'));
  const records=(await readFile(join(dir,file),'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(records.filter(r=>r.event==='result').map(r=>r.sent),[false,true,true]);
});

test('a missing claim cannot authorize another POST after an upstream skip or worker interruption',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  const path=join(dir,'swap-panel-production-2026-12-15.jsonl');
  let builds=0;
  const fetchImpl=async (url,opts)=>{
    if (opts.method==='GET') return quote();
    builds++;
    return new Response('',{status:502});
  };
  await run(context(dir,[first],fetchImpl));
  const [claim,result]=(await readFile(path,'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(claim.event,'claim');
  assert.equal(result.build,'skipped');
  assert.equal(result.orderUnknown,true);
  const legacy={...result};
  delete legacy.sent;
  const interrupted={...legacy,status:'blocked',build:'unknown',reason:'面板进程或通信中断'};
  delete interrupted.orderUnknown;
  const rejected={...legacy,reason:'渠道不支持该交易对',panelReason:'Swap0x 没有支持的报价结果'};
  delete rejected.orderUnknown;
  for (const orphan of [result,legacy,interrupted,rejected]) {
    await writeFile(path,JSON.stringify(orphan)+'\n');
    const [retry]=await run(context(dir,[first],fetchImpl));
    assert.equal(retry.status,'blocked');
    assert.equal(retry.attempts,0);
    assert.match(retry.reason,/记录|未知/);
    assert.equal(builds,1);
  }
  t.mock.timers.tick(2000);
  const [next]=await run(context(dir,[first],fetchImpl));
  assert.equal(next.status,'blocked');
  assert.equal(builds,1);
});

test('legacy pre-build skips and subsequent untouched rows need no matching claim',async t=>{
  t.mock.timers.enable({apis:['Date'],now:beforeMidnight});
  const dir=await workspace(t);
  const path=join(dir,'swap-panel-production-2026-12-15.jsonl');
  const ids=[first,second,third];
  const replies=[quote({toFiatValue:11}),quote({toAmount:'0'}),quote({toAmount:'none'})];
  const initial=await run(context(dir,ids,async ()=>replies.shift()));
  assert.deepEqual(initial.map(r=>r.build),['skipped','skipped','skipped']);
  const records=(await readFile(path,'utf8')).trim().split('\n').map(JSON.parse);
  for (const record of records) delete record.sent;
  records.push({...records[0],build:'not-run',quote:'not-run',attempts:0,status:'blocked',reason:'后续未执行'});
  await writeFile(path,records.map(r=>JSON.stringify(r)+'\n').join(''));
  const ctx=context(dir,ids,async (url,opts)=>opts.method==='POST' ? built() : quote());
  const fresh=await run(ctx);
  assert.deepEqual(fresh.map(r=>r.build),['passed','passed','passed']);
  assert.equal(ctx.requests.filter(r=>r.route==='build-tx').length,3);
});

test('pause Swap for other modules, preserve the emitted step verdict without provider text',async t=>{
  const dir=await workspace(t);
  const ctx=context(dir,[first,second],async (url,opts)=>opts.method==='POST'
    ? Response.json({code:20344,message:'private-fixture'}) : quote());
  const [failed,paused]=await run(ctx);
  assert.equal(failed.status,'failed');
  assert.equal(failed.steps.at(-1).status,'failed');
  assert.match(ctx.stopped.get('swap'),/20344/);
  assert.doesNotMatch(JSON.stringify(failed),/private-fixture/);
  assert.equal(paused.status,'blocked');
  assert.equal(paused.attempts,0);
  assert.equal(ctx.requests.length,2);
  const [inherited]=await run(context(dir,[third],ctx.fetchImpl,{stopped:ctx.stopped}));
  assert.equal(inherited.attempts,0);
  assert.match(inherited.reason,/20344/);
});

test('a Swap interruption also pauses Perps 022 and 023 with otherwise valid order samples',async t=>{
  const root=await workspace(t);
  const dir=join(root,'daily');
  await mkdir(dir);
  await writeFile(join(root,'perps-deposit-orders.local.json'),JSON.stringify([
    {networkId:'evm--42161',txId:'0x'+'1'.repeat(64),isArbUSDCToken:true},
    {networkId:'evm--56',txId:'0x'+'2'.repeat(64),isArbUSDCToken:false,orderId:'fixture'},
  ]));
  let calls=0;
  const ctx=context(dir,[first],async ()=>{ calls++; throw new Error('offline'); });
  const queries=createDashboardQueries(ctx);
  await run(ctx);
  for (const id of ['API-PERPS-022','API-PERPS-023']) {
    const row=await queries(id);
    assert.equal(row.status,'blocked');
    assert.match(row.reason,/服务已暂停/);
    assert.equal(row.attempts,0);
  }
  assert.equal(calls,1);
});
