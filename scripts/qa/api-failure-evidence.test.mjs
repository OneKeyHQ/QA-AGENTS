import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { JSDOM } from 'jsdom';
import { runDaily } from '../../src/tests/api/daily.mjs';
import { loadFailures, saveFailures } from '../../src/tests/api/failure-evidence.mjs';
import { writeReport } from '../../src/tests/api/report.mjs';

export const displayName = '接口失败响应与批次隔离';
async function folder(t) {
  const dir=await mkdtemp(join(tmpdir(),'api-evidence-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('actual responses are bound to failed case IDs only, safely escaped and available without another request',async t=>{
  const dir=await folder(t);
  const address='0x'+'ac'.repeat(20);
  let sent=0;
  const run=await runDaily('modules',{dir,environment:'production',fetchImpl:async url=>{
    sent++;
    if (url.pathname==='/wallet/v1/health') return Response.json({code:0,message:'successful-marker',data:'ok'});
    if (url.pathname==='/utility/v2/market/account/portfolio') {
      return new Response('{"code":4004,"message":"invalid asset <img src=x>","data":{"amount":12345678901234567890.001,"address":"'+address+'","authorization":"auth-value","nested":[{"apiKey":"sensitive-key","orderId":"private-order","signature":"private-sign"}]}}');
    }
    if (url.pathname==='/utility/v2/market/token/kline') return new Response('upstream unavailable',{status:502});
    return new Response('',{status:500});
  }});
  const original=sent;
  const records=await loadFailures(dir,run);
  assert.ok(!records.has('API-WALLET-001'));
  const [item]=records.get('API-MARKET-007');
  assert.equal(item.query.networkId,'sol--101');
  assert.equal(item.query.accountAddress,'[已脱敏]');
  assert.match(item.body,/12345678901234567890\.001/);
  assert.match(item.body,/invalid asset/);
  assert.equal(records.get('API-MARKET-003')[0].body,'upstream unavailable');
  const file=join(dir,'failure-evidence',run.failureEvidence.id+'.json');
  assert.equal((await stat(file)).mode&0o777,0o600);
  const contents=await readFile(file,'utf8');
  assert.doesNotMatch(contents,/private-sign|auth-value|sensitive-key|private-order|successful-marker|0x[a-f0-9]{40}/i);
  assert.doesNotMatch(JSON.stringify(run),/invalid asset|upstream unavailable/);
  const generate=()=>writeReport({since:run.startedAt,dir,outputDir:dir,productionModules:true});
  const out=await generate();
  const html=await readFile(out.file,'utf8');
  const doc=new JSDOM(html).window.document;
  assert.equal(doc.querySelectorAll('.failure-case').length,run.summary.failed);
  assert.equal(doc.querySelectorAll('.failure-case img, .failure-case script').length,0);
  assert.equal(doc.querySelector('.failures').open,false);
  assert.match(doc.querySelector('.failures').textContent,/invalid asset <img src=x>/);
  assert.doesNotMatch(doc.querySelector('article').textContent,/invalid asset/);
  assert.equal((await loadFailures(dir,{...run,environment:'test'})).size,0);
  assert.equal((await loadFailures(dir,{...run,startedAt:'wrong-batch'})).size,0);
  await writeFile(file,contents.replace('invalid asset','edited response'));
  const restored=await readFile((await generate()).file,'utf8');
  assert.doesNotMatch(restored,/edited response|invalid asset/);
  assert.match(restored,/未保存响应原文/);
  assert.equal(sent,original);
});

test('Unifold failures preserve status evidence without leaking short identifiers in JSON or text',async t=>{
  const dir=await folder(t);
  const run=await runDaily('perps',{dir,fetchImpl:async url=>{
    if(url.pathname.endsWith('/deposit-executions')) return Response.json({code:0,data:[{
      status:'delayed',terminal:true,executionId:'hide-exec',depositWalletId:'hide-wallet',
      transactionHash:'hide-source',destinationTransactionHashes:['hide-target'],
      recipientAddress:'hide-recipient',message:'executionId=hide-message',
    }]});
    return new Response('depositWalletId: hide-plaintext',{status:500});
  }});
  const evidence=await loadFailures(dir,run);
  const [item]=evidence.get('API-PERPS-015');
  assert.equal(item.query.recipientAddress,'[已脱敏]');
  assert.match(item.body,/delayed/);
  assert.doesNotMatch(JSON.stringify([...evidence]),/hide-|0x[a-f0-9]{40}/i);
});

test('successful runs do not write evidence and no response is invented on a transport error',async t=>{
  const dir=await folder(t);
  const ok=await runDaily('rebate',{dir,fetchImpl:async()=>Response.json({code:0,message:'successful-marker'})});
  assert.equal(ok.exitCode,0);
  assert.equal(ok.failureEvidence,undefined);
  assert.ok(!(await readdir(dir)).includes('failure-evidence'));
  const bad=await runDaily('rebate',{dir,fetchImpl:async()=>new Response('x'.repeat(530000))});
  assert.match((await loadFailures(dir,bad)).get('API-REBATE-001')[0].note,/超过/);
  const timeout=await runDaily('rebate',{dir,fetchImpl:async()=>{
    throw new TypeError('not for reports',{cause:{code:'ETIMEDOUT'}});
  }});
  assert.equal(timeout.rows[0].status,'blocked');
  const [trace]=(await loadFailures(dir,timeout)).get('API-REBATE-001');
  assert.equal(trace.status,'TIMEOUT');
  assert.equal(trace.body,undefined);
  assert.match(trace.note,/ETIMEDOUT/);
});

test('Borrow retry and panel response sequences stay distinct, including SSE and a failed final build',async t=>{
  const dir=await folder(t);
  const requests=[{route:'markets',status:200,ms:0},{route:'markets',status:200,ms:2},
    {route:'reserves',status:200,ms:4}];
  const report={environment:'production',scope:'borrow',startedAt:new Date().toISOString(),requests,
    rows:[{scope:'borrow',id:'m',attempts:2,status:'passed'},{scope:'borrow',id:'r',attempts:1,status:'failed'}]};
  await saveFailures(dir,report,new Map(requests.map((q,i)=>[q,{raw:JSON.stringify({attempt:i})}])));
  assert.deepEqual(JSON.parse((await loadFailures(dir,report)).get('r')[0].body),{attempt:2});
  const panel={...report,scope:'swap-panel',rows:[{scope:'swap',id:'x',attempts:1,status:'failed'}],
    requests:[{id:'x',status:200,ms:1,route:'quote-events'},{id:'x',status:'NETWORK',ms:10,route:'build-tx'}]};
  await saveFailures(dir,panel,new Map([
    [panel.requests[0],{raw:'data: {"code":0,"quoteResultCtx":"opaque-secret"}\n\ndata: {"message":"original event"}\n'}],
    [panel.requests[1],{note:'未收到完整响应'}],
  ]));
  const traces=(await loadFailures(dir,panel)).get('x');
  assert.equal(traces.length,2);
  assert.match(traces[0].body,/original event/);
  assert.doesNotMatch(traces[0].body,/opaque-secret/);
  assert.equal(traces[1].body,undefined);
  assert.equal(traces[1].note,'未收到完整响应');
});
