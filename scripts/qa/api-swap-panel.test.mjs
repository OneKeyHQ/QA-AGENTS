import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { CHANNELS } from '../../src/tests/api/swap/data/channels.mjs';
import { runDaily } from '../../src/tests/api/daily.mjs';

export const displayName = '每日兑换与执行面板逐条对照';

// Run the actual registered fn() in a fresh module graph. No local wallet
// settings, dotenv overrides or shared token-price cache enter the reference run.
async function recordPanel(dir, visit) {
  const root = new URL('../../', import.meta.url);
  const swap = join(dir, 'src/tests/api/swap');
  const scripts = { recursive:true, filter: file => !extname(file) || file.endsWith('.mjs') };
  await Promise.all([
    cp(new URL('src/tests/api/swap',root), swap, scripts),
    cp(new URL('src/tests/helpers',root), join(dir,'src/tests/helpers'), scripts),
    symlink(new URL('node_modules',root), join(dir,'node_modules'), 'junction'),
  ]);
  const cwd = process.cwd();
  const env = process.env;
  try {
    process.chdir(dir);
    // clientHeaders reads SWAP_API_COOKIE on every request, including build.
    process.env = { SWAP_API_BASE:'https://swap.onekeycn.com', SWAP_API_COOKIE:'', DOTENV_CONFIG_QUIET:'true' };
    const files = (await readdir(swap)).filter(name=>name.endsWith('.test.mjs')).sort((a,b)=>a.localeCompare(b));
    const groups = await Promise.all(files.map(name=>import(pathToFileURL(join(swap,name)).href)));
    const registered = new Map(groups.map(g=>[g.testCases[0].channel,g.testCases]));
    assert.equal(registered.size,groups.length);
    assert.deepEqual([...registered.keys()].sort(),Object.keys(CHANNELS).sort());
    for (const group of groups) {
      for (const tc of group.testCases) await visit(tc);
    }
  } finally {
    process.env = env;
    process.chdir(cwd);
  }
}

const json = data => JSON.stringify({code:0,data});
const frame = payload => 'data: '+JSON.stringify(payload)+'\n\n';
function reply(tc, url, edge) {
  const id = edge ? tc.id : '';
  if (url.pathname.endsWith('/build-tx')) {
    if (id==='okx-ethereum-native-usdc') return json({orderId:'fixture',result:{fromAmount:'12345'}});
    if (id==='1inch-ethereum-usdc-native') return json({});
    return json({tx:'unsigned-fixture'});
  }
  if (url.pathname.endsWith('/tokens')) return json([]);
  const entry = {
    info:{provider:CHANNELS[tc.channel].provider}, quoteResultCtx:{quoteId:'fixture'},
    fromAmount:url.searchParams.get('fromTokenAmount'), toAmount:'2',
    fromFiatValue:'10', toFiatValue:'9',
  };
  let entries = [entry];
  // These are input variations, never independent expectations about the outcome.
  switch (id) {
    case '0x-ethereum-native-usdc': entry.toAmount='0'; break;
    case '0x-ethereum-usdc-native': entries=[]; break;
    case 'jupiter-solana-native-usdc': delete entry.quoteResultCtx; break;
    case '0x-ethereum-usdc-usdt': entry.toFiatValue='10.004'; break;
    case '1inch-ethereum-native-usdc': delete entry.fromFiatValue; break;
    case 'changelly-tron-native-usdc':
      entries.push({...entry,toAmount:'3',quoteResultCtx:{quoteId:'second'}});
      break;
    case 'lifi-ethereum-native-usdc':
      return frame({data:[entry]})+'data: {broken\n\n'+frame({data:[{...entry,toAmount:'4'}]});
  }
  if (!url.pathname.endsWith('/events')) return json(entries);
  return frame({eventId:'batch',totalQuoteCount:entries.length})+
    frame({data:entries.map(item=>({...item,eventId:'batch'}))});
}

// Compare the exact URL (including query encoding), method, body and headers.
// Keep values out of failed assertions. Only the random request ID varies.
function capture(input, options) {
  const headers = new Headers(options.headers);
  assert.ok(headers.get('x-onekey-request-id'));
  headers.set('x-onekey-request-id','<dynamic>');
  return {url:String(input),method:options.method,headers:Object.fromEntries(headers),body:options.body};
}

for (const edge of [false,true]) {
  test('daily requests and verdicts match every registered Dashboard case · '+(edge?'edge responses':'full suite'), async t=>{
    const dir = await mkdtemp(join(tmpdir(),'panel-comparison-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const tape = [];
    const expected = [];
    let active;
    t.mock.method(console,'log',()=>{});
    t.mock.method(globalThis,'fetch',async (url,options)=>{
      const body = reply(active,new URL(url),edge);
      tape.push({id:active.id,request:capture(url,options),body});
      return new Response(body);
    });
    await recordPanel(dir, async tc=>{
      active=tc;
      const {status}=await tc.fn();
      expected.push({id:tc.id,status});
    });
    active=undefined;
    const actual=[];
    const fetchImpl=async (url,options)=>{
      const next=tape[actual.length];
      actual.push(capture(url,options));
      return new Response(next?.body ?? json([]));
    };
    const report=await runDaily('swap-panel',{dir,environment:'production',fetchImpl});
    assert.deepEqual(report.rows.map(r=>r.id),expected.map(r=>r.id));
    for (const [i,{id,request}] of tape.entries()) {
      for (const key of Object.keys(request)) {
        assert.ok(isDeepStrictEqual(actual[i]?.[key],request[key]),id+' request '+i+' '+key);
      }
    }
    assert.equal(actual.length,tape.length);
    assert.deepEqual(report.requests.map(r=>r.id),tape.map(r=>r.id));
    for (const [i,{id,status}] of expected.entries()) assert.equal(report.rows[i].status,status,id);
  });
}
