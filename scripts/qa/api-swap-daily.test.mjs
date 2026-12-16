import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CHANNELS, pairCases } from '../../src/tests/api/swap/data/channels.mjs';
import { runDaily, parseScope } from '../../src/tests/api/daily.mjs';

export const displayName = '每日 Swap 面板完整流程';
const suite = Object.keys(CHANNELS).sort((a,b)=>a.localeCompare(b)).flatMap(k => pairCases(k, {suite:'full'}));
const folder = async t => {
  const dir = await mkdtemp(join(tmpdir(), 'swap-panel-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  return dir;
};
const denied = () => new Response('private', {status:403});
const ok = data => Response.json({code:0, data});
const fixture = tc => ({
  info: {provider: CHANNELS[tc.channel].provider}, quoteResultCtx: {quoteId:'private'},
  fromAmount: tc.params.fromTokenAmount, toAmount:'2', fromFiatValue:'10', toFiatValue:'9',
});
function response(tc, url) {
  const data = [fixture(tc)];
  if (url.pathname.endsWith('/events')) {
    const frames = [{totalQuoteCount:1,eventId:'round'}, {data:[{...data[0],eventId:'round'}]}];
    return new Response(frames.map(value=>'data: '+JSON.stringify(value)+'\n\n').join(''));
  }
  return ok(data);
}

test('daily panel sends every registered query and only its eligible build, with isolated headers', async t => {
  assert.equal(parseScope(['--production','swap-panel']), 'swap-panel');
  assert.equal(parseScope(['--test','swap-panel']), 'swap-panel');
  assert.throws(()=>parseScope(['--production','swap-panel','--force']));
  const dir = await folder(t);
  const calls = [];
  let i = -1, pending = 0, peak = 0;
  const fetchImpl = async (url, opts) => {
    peak = Math.max(peak, ++pending);
    await Promise.resolve();
    pending--;
    if (opts.method === 'GET') i++;
    calls.push({url,opts,tc:suite[i]});
    return opts.method === 'GET' ? response(suite[i],url) : ok({tx:'private'});
  };
  const report = await runDaily('swap-panel', {dir,environment:'production',fetchImpl});
  const failed = report.rows.filter(r=>r.status !== 'passed');
  assert.equal(report.exitCode,0,JSON.stringify(failed.slice(0,3)));
  assert.equal(peak,1);
  assert.deepEqual(report.rows.map(r=>r.id),suite.map(tc=>tc.id));
  const builds=suite.filter(tc=>!CHANNELS[tc.channel].skipBuild).length;
  const streams=suite.filter(tc=>(CHANNELS[tc.channel].quoteModeByNetwork?.[tc.network] ??
    CHANNELS[tc.channel].quoteMode)==='sse').length;
  assert.equal(report.rows.filter(r=>r.build==='passed').length,builds);
  assert.equal(report.rows.filter(r=>r.build==='not-applicable').length,suite.length-builds);
  assert.ok(report.rows.every(r=>r.quote==='passed'));
  assert.equal(calls.length,suite.length+builds);
  assert.equal(report.requests.length,calls.length);
  assert.equal(calls.filter(c=>c.url.pathname.endsWith('/events')).length,streams);
  for (const {url,opts,tc} of calls) {
    assert.equal(url.origin,'https://swap.onekeycn.com');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'omit');
    assert.doesNotMatch(JSON.stringify(opts.headers), /cookie|authorization|bearer/i);
    const c=CHANNELS[tc.channel];
    if (opts.method==='GET') {
      const sse=(c.quoteModeByNetwork?.[tc.network] ?? c.quoteMode)==='sse';
      assert.equal(url.pathname,sse?'/swap/v1/quote/events':'/swap/v1/quote');
      assert.equal(opts.headers.accept.includes('event-stream'),sse);
      assert.ok(Object.entries(tc.params).every(([k,v])=>url.searchParams.get(k)===v));
    } else {
      assert.equal(opts.method,'POST');
      assert.equal(url.pathname,'/swap/v1/build-tx');
      const body=JSON.parse(opts.body);
      assert.ok(!c.skipBuild);
      assert.equal(body.provider,c.provider);
      assert.equal(body.toTokenAmount,'2');
      assert.equal(body.fromTokenAmount,tc.params.fromTokenAmount);
      assert.equal(body.fromNetworkId,tc.params.fromNetworkId);
      assert.equal(body.toNetworkId,tc.params.toNetworkId);
      assert.ok(body.userAddress===tc.params.userAddress && body.receivingAddress===tc.params.receivingAddress);
      if (c.needsQuoteResultCtx) assert.ok(body.quoteResultCtx);
    }
  }
  const saved = await readFile(join(dir,'latest-production-swap-panel.json'),'utf8');
  assert.deepEqual(JSON.parse(saved),report);
  assert.doesNotMatch(saved,/private|[a-f0-9]{40}|receivingAddress|quoteResultCtx.*private/i);
});

test('a transport failure after dispatch cannot cause a second production order on restart', async t => {
  const dir=await folder(t);
  let builds=0, quotes=0;
  const fetchImpl=async (url,opts)=>{
    if(opts.method==='POST'){builds++; throw new Error('private order response');}
    quotes++;
    return quotes===1?ok([fixture(suite[0])]):denied();
  };
  const run=()=>runDaily('swap-panel',{dir,environment:'production',fetchImpl});
  const first=await run();
  assert.equal(first.rows.length,suite.length);
  assert.equal(first.rows[0].quote,'passed');
  assert.equal(first.rows[0].build,'failed');
  assert.equal(first.rows[0].orderUnknown,true);
  assert.equal(first.exitCode,1);
  assert.equal(builds,1);
  const next=await run();
  assert.equal(next.rows[0].build,'history-held');
  assert.equal(next.rows[0].sent,false);
  assert.equal(next.rows[0].status,'failed');
  assert.match(next.rows[0].reason,/403/);
  assert.equal(builds,1);
  assert.equal(next.rows[1].status,'blocked');
  assert.equal(next.exitCode,1);
  assert.equal(next.requests.length,1);
  assert.equal(next.requests[0].id,suite[0].id);
  assert.equal(next.requests[0].route,'quote');
  assert.doesNotMatch(JSON.stringify([first,next]),/private/);
});

test('legacy OKX holds allow both quote transports without suppressing other pairs or settling prior builds',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-17T02:00:00Z')});
  const dir=await folder(t);
  const okx=suite.filter(tc=>tc.channel==='okx');
  const targets=okx.filter(tc=>['native-usdc','usdc-native'].includes(tc.pair));
  const ids=new Set(targets.map(tc=>tc.id));
  assert.equal(ids.size,16);
  for (const day of [14,15,16]) {
    const startedAt='2026-12-'+day+'T02:00:00Z';
    const records=targets.flatMap(({id})=>{
      const base={id,time:startedAt,startedAt};
      if (day===16) return [{...base,event:'result',status:'blocked',attempts:0,
        quote:'not-run',build:'not-run',sent:false,orderUnknown:true}];
      const build=day===14?'failed':'passed';
      return [{...base,event:'claim'},{...base,event:'result',status:build,quote:'passed',
        build,attempts:1,reason:day===14?'构建返回的交易对、方向或输入金额不一致':'询价和构建通过'}];
    });
    await writeFile(join(dir,'swap-panel-production-2026-12-'+day+'.jsonl'),records.map(r=>JSON.stringify(r)+'\n').join(''));
  }
  let index=0;
  const posted=[],quotes=[];
  const report=await runDaily('swap-panel',{dir,environment:'production',fetchImpl:async (url,opts)=>{
    if (opts.method==='POST') {
      posted.push(suite[index-1].id);
      return ok({tx:'fixture'});
    }
    const tc=suite[index++];
    if (tc.channel!=='okx') return ok([]);
    if (ids.has(tc.id)) quotes.push({url,opts,tc});
    return response(tc,url);
  }});
  assert.equal(report.summary.blocked,0);
  assert.equal(report.stages.build['history-held'],ids.size);
  assert.equal(quotes.length,ids.size);
  assert.equal(quotes.filter(q=>q.url.pathname.endsWith('/events')).length,2);
  for (const {url,opts,tc} of quotes) {
    assert.equal(opts.method,'GET');
    assert.equal(opts.body,undefined);
    assert.equal(url.pathname,tc.network==='solana'?'/swap/v1/quote/events':'/swap/v1/quote');
    assert.ok(Object.entries(tc.params).every(([k,v])=>url.searchParams.get(k)===v));
  }
  assert.deepEqual(posted,okx.filter(tc=>!ids.has(tc.id)).map(tc=>tc.id));
  assert.equal(report.stages.buildsSent,posted.length);
  const rows=report.rows.filter(r=>ids.has(r.id));
  assert.equal(rows.length,ids.size);
  assert.ok(rows.every(r=>r.status==='passed' && r.quote==='passed' && r.attempts===1 &&
    r.build==='history-held' && r.orderUnknown && r.sent===false));
  const journal=await readFile(join(dir,'swap-panel-production-2026-12-17.jsonl'),'utf8');
  const claims=journal.trim().split('\n').map(JSON.parse).filter(r=>r.event==='claim');
  assert.deepEqual(claims.map(r=>r.id),posted);
});

test('a quote with a null code but usable entries follows the panel, then preserves the HTTP 403 failure', async t => {
  const dir=await folder(t);
  const calls=[];
  const fetchImpl=async (url,opts)=>{
    calls.push([url.pathname,opts.method]);
    if (calls.length===1) return ok([]);
    if (calls.length===2) return Response.json({code:null,data:[fixture(suite[1])]});
    if (calls.length===3) return ok({tx:'fixture'});
    if (calls.length===4) return ok([{...fixture(suite[2]),toFiatValue:'11'}]);
    return denied();
  };
  const report=await runDaily('swap-panel',{dir,fetchImpl});
  assert.equal(report.exitCode,1);
  assert.deepEqual(calls.map(c=>c[1]),['GET','GET','POST','GET','GET']);
  assert.deepEqual(report.rows.slice(0,4).map(r=>r.status),['skipped','passed','skipped','failed']);
  assert.match(report.rows[3].reason,/403/);
  assert.equal(report.rows[2].quote,'passed');
  assert.equal(report.rows[2].build,'skipped');
  assert.match(report.rows[2].reason,/卖出.*低于.*买入/);
  assert.ok(report.rows.slice(4).every(r=>r.attempts===0 && r.status==='blocked'));
});

test('daily report distinguishes skipped quote, price and order reasons without raw provider content', async t => {
  const dir = await folder(t);
  const replies = [
    ok([]), ok([{provider:'SwapOther'}]), ok([{provider:'Swap0x', toAmount:'0'}]),
    ok([{provider:'Swap0x', errorMessage:'private'}]), new Response('',{status:503}),
    Response.json({code:987, message:'private'}), ok([fixture(suite[6])]),
    Response.json({code:20033, message:'不支持该交易对 private'}), denied(),
  ];
  const r = await runDaily('swap-panel', {dir, fetchImpl:async () => replies.shift()});
  for (const [index, pattern] of [/列表为空/, /未命中/, /输出金额为零/, /渠道返回错误/,
    /HTTP 503/, /列表为空/, /不支持该交易对/].entries()) assert.match(r.rows[index].reason, pattern);
  assert.equal(r.rows[6].build, 'skipped');
  assert.equal(r.rows[0].panelReason, 'Swap0x 没有支持的报价结果');
  assert.equal(r.rows[6].panelReason, 'Swap0x 没有支持的报价结果');
  assert.equal(r.stages.buildsSent, 1);
  assert.doesNotMatch(JSON.stringify(r), /private/);
});

test('fallback token-price requests also route through the same access gate', async t => {
  const dir=await folder(t);
  const calls=[];
  const fetchImpl=async (url,opts)=>{
    calls.push([url.pathname,opts.method]);
    if (calls.length===1) return ok([{provider:'Swap0x',toAmount:'12'}]);
    return new Response('private',{status:429});
  };
  const report=await runDaily('swap-panel',{dir,fetchImpl});
  assert.deepEqual(calls,[['/swap/v1/quote','GET'],['/swap/v1/tokens','GET']]);
  assert.equal(report.summary.blocked,suite.length);
  assert.match(report.rows[0].reason,/429/);
});

test('business throttling is reported once without retrying the order or flooding the service', async t => {
  const dir=await folder(t);
  const calls=[];
  const fetchImpl=async (url,opts)=>{
    calls.push(opts.method);
    if (calls.length===1) return ok([fixture(suite[0])]);
    if (opts.method==='POST') return Response.json({code:20344, message:'private'});
    return denied();
  };
  const report=await runDaily('swap-panel',{dir,fetchImpl});
  assert.deepEqual(calls,['GET','POST']);
  assert.equal(report.stages.build.failed,1);
  assert.equal(report.stages.buildsSent,1);
  assert.equal(report.exitCode,1);
  assert.equal(report.summary.blocked,suite.length-1);
  assert.match(report.rows[0].reason,/20344/);
  assert.doesNotMatch(JSON.stringify(report),/private/);
});

test('HTTP 502 preserves the panel skip while recording that the order state is unknown', async t => {
  const dir=await folder(t);
  let n=0;
  const report=await runDaily('swap-panel',{dir,fetchImpl:async (url,opts)=>{
    if (++n===1) return ok([fixture(suite[0])]);
    if (opts.method==='POST') return new Response('private',{status:502});
    return denied();
  }});
  assert.equal(report.rows[0].status,'skipped');
  assert.equal(report.rows[0].build,'skipped');
  assert.equal(report.rows[0].orderUnknown,true);
  assert.equal(report.stages.buildsSent,1);
  assert.equal(report.stages.build.skipped,1);
  assert.equal(report.stages.quote.passed,1);
});

test('a missing tx stays failed when the response also carries an expiry flag', async t => {
  const dir = await folder(t);
  let calls = 0;
  const report = await runDaily('swap-panel', {dir, fetchImpl: async (url, opts) => {
    if (++calls === 1) return ok([fixture(suite[0])]);
    if (opts.method === 'POST') return ok({reviewQuoteExpiredBeforeSubmit:true});
    return denied();
  }});
  assert.equal(report.rows[0].quote, 'passed');
  assert.equal(report.rows[0].build, 'failed');
  assert.equal(report.rows[0].panelReason, 'Swap0x build missing data.tx');
  assert.equal(report.stages.buildsSent, 1);
  assert.match(report.rows[0].reason, /data.tx/);
});

test('a quote timeout preserves the panel skip and halts later scheduled requests', async t => {
  const dir=await folder(t);
  const result=await runDaily('swap-panel',{dir,fetchImpl:async ()=>{
    throw new DOMException('private','AbortError');
  }});
  assert.equal(result.requests.length,1);
  assert.equal(result.rows[0].status,'skipped');
  assert.match(result.rows[0].reason,/超时/);
  assert.equal(result.summary.blocked,suite.length-1);
});

test('manual same-day refresh reads only the quotes of IDs held back by the order journal', async t => {
  const dir = await folder(t);
  assert.equal(parseScope(['--production','swap-requote']), 'swap-requote');
  assert.throws(()=>parseScope(['--test','swap-requote']));
  const calls=[];
  const run=(scope,fetchImpl)=>runDaily(scope,{dir,environment:'production',fetchImpl});
  const original=await run('swap-panel',async (url,opts)=>{
    const index=calls.length;
    calls.push(opts.method);
    if(index===0) return ok([fixture(suite[0])]);
    if(index===1) return ok({tx:'private'});
    return ok([]);
  });
  assert.equal(original.stages.buildsSent,1);
  const again=await run('swap-panel',async ()=>ok([]));
  assert.equal(again.rows[0].attempts,0);
  const sent=[];
  const refresh=await run('swap-requote',async (url,opts)=>{
    sent.push([url.origin,url.pathname,opts.method,opts.body]);
    return ok([{info:{provider:CHANNELS[suite[0].channel].provider},toAmount:'1'}]);
  });
  assert.deepEqual(sent,[['https://swap.onekeycn.com','/swap/v1/quote','GET',undefined]]);
  assert.equal(refresh.sourceStartedAt,again.startedAt);
  assert.equal(refresh.rows.length,1);
  assert.equal(refresh.rows[0].id,suite[0].id);
  assert.equal(refresh.rows[0].quote,'passed');
  assert.equal(refresh.rows[0].build,'deduplicated');
  assert.equal(refresh.stages.buildsSent,0);
  assert.equal((await readFile(join(dir,'latest-production-swap-panel.json'),'utf8')).includes(again.startedAt),true);
});

test('manual quote-only refresh preserves all JSON and SSE requests, required context and order records', async t => {
  const dir=await folder(t);
  const calls=[];
  let i=-1;
  const run=(scope,fetchImpl)=>runDaily(scope,{dir,environment:'production',fetchImpl});
  await run('swap-panel',async (url,opts)=>{
    if (opts.method==='POST') return ok({tx:'private'});
    const tc=suite[++i];
    if (!CHANNELS[tc.channel].skipBuild) calls.push({tc,url:String(url)});
    return response(tc,url);
  });
  await run('swap-panel',async ()=>ok([]));
  const seen=[];
  const read=await run('swap-requote',async (url,opts)=>{
    const {tc}=calls[seen.length];
    seen.push({url:String(url),method:opts.method,body:opts.body});
    if (tc.id==='jupiter-solana-native-usdc') {
      return new Response('data: '+JSON.stringify({data:[{...fixture(tc),quoteResultCtx:null}]})+'\n\n');
    }
    return response(tc,url);
  });
  assert.equal(read.requests.length,calls.length);
  assert.equal(read.stages.buildsSent,0);
  assert.ok(seen.every((c,j)=>c.url===calls[j].url && c.method==='GET' && c.body===undefined));
  assert.equal(read.rows.find(r=>r.id==='jupiter-solana-native-usdc')?.status,'failed');
  assert.equal(read.summary.passed,calls.length-1);
  assert.ok(read.rows.every(r=>r.build==='deduplicated'));
  const log=(await readdir(dir)).find(n=>n.endsWith('.jsonl'));
  const claims=(await readFile(join(dir,log),'utf8')).trim().split('\n').map(JSON.parse).filter(r=>r.event==='claim');
  assert.equal(claims.length,calls.length);
  assert.equal(new Set(claims.map(r=>r.id)).size,calls.length);
});

test('SSE throttling stops later calls even after a successful round header', async t => {
  const dir = await folder(t);
  const calls = [];
  const report = await runDaily('swap-panel', {dir, fetchImpl: async url => {
    calls.push(url.pathname);
    if (url.pathname.endsWith('/events')) {
      return new Response('data: {"totalQuoteCount":1,"eventId":"round"}\n\ndata: {"code":20344}\n\n');
    }
    return ok([]);
  }});
  const index = calls.indexOf('/swap/v1/quote/events');
  assert.ok(index >= 0);
  assert.match(report.rows[index].reason, /20344/);
  assert.equal(calls.length, index + 1);
  assert.ok(report.rows.slice(index + 1).every(r => r.status === 'blocked' && !r.attempts));
});

test('losing the journal after dispatch retains the attempted row and stops subsequent requests', async t => {
  const dir = await folder(t);
  let calls = 0;
  const report = await runDaily('swap-panel', {dir, environment:'production', fetchImpl: async (url, opts) => {
    if (++calls === 1) return ok([fixture(suite[0])]);
    if (opts.method !== 'POST') return denied();
    const file = join(dir, (await readdir(dir)).find(name => name.endsWith('.jsonl')));
    await rename(file, file + '.backup');
    await mkdir(file);
    return ok({tx:'private'});
  }});
  assert.equal(report.rows.length, suite.length);
  assert.equal(report.rows[0].build, 'passed');
  assert.equal(report.rows[0].status, 'blocked');
  assert.match(report.rows[0].reason, /记录/);
  assert.equal(report.stages.buildsSent, 1);
  assert.equal(calls, 2);
  assert.equal(report.exitCode, 2);
});
