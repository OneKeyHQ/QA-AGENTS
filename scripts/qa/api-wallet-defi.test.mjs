import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACCOUNTS } from '../../src/tests/api/swap/data/fixtures.mjs';
import { cases, requestFor, runCase } from '../../src/tests/api/modules/index.mjs';
import { portfolioKey } from '../../src/tests/api/modules/wallet-defi.mjs';
import { createReader, runDaily } from '../../src/tests/api/daily.mjs';
import { loadFailures } from '../../src/tests/api/failure-evidence.mjs';
import { expectedResult } from '../../src/tests/api/report-visual.mjs';

export const displayName = '钱包 DeFi 持仓、来源与网络故障';
const ids = n => 'API-DEFI-' + String(n).padStart(3, '0');
const group = cases.filter(c=>c.module==='defi');
const tc = n => group.find(c => c.id === ids(n));
const eth = 'evm--1', base = 'evm--8453';
const single = [eth, base, 'evm--42161', 'evm--56', 'evm--10', 'evm--137'];
const ten = [...single, 'evm--43114', 'evm--324', 'evm--59144', 'evm--534352'].sort();
// Test environment GET /wallet/v1/portfolio/chains excluding delisted B², split with the client's
// buildAllNetworkRequestBatches at 69a579bad8, independent of the test planner.
const batches = [
  ['evm--1','evm--10','evm--1030','evm--1088','evm--1111','evm--1116','evm--130','evm--1313161554','evm--137','evm--14'],
  ['evm--143','evm--146','evm--167000','evm--169','evm--196','evm--200901','evm--2020','evm--204','evm--2222','evm--25'],
  ['evm--30','evm--324','evm--34443','evm--4200','evm--42161','evm--42220','evm--43114','evm--4663','evm--480','evm--50'],
  ['evm--5000','evm--5042','evm--534352','evm--56','evm--59144','evm--60808','evm--747474','evm--7560','evm--7777777','evm--8217'],
  ['evm--8453','evm--9745','evm--988','evm--999','evm--99901'],
];
const all = batches.flat();
const extra = all.filter(id => !single.includes(id));
const inputs = [...single, [eth, base], ten, eth, ...extra, ...batches];
const positionNumbers = Array.from({length:54}, (_, i) => i+6).filter(n => n !== 31);
const asset = { symbol:'ETH', address:'', amount:'0.00001', value:0.03, price:3000 };
const values = { totalValue:0.03, totalDebt:1, totalReward:0, netWorth:-0.97, positionCount:1 };
const owner = ACCOUNTS.evm.toLowerCase();
function payload(networkIds = [eth], held = true) {
  const networkId = networkIds[0];
  const position = {
    networkId, owner, protocol:'aave-v3', source:{provider:'DeBank',cached:false},
    assets:[{...asset}], rewards:[], debts:[{symbol:'USDC',address:'token',amount:'1',value:1,price:1}],
  };
  return { code:0, data:{
    success:true,
    meta:{provider:'debank', cached:false, degraded:false, warnings:[],
      requestedNetworkIds:[...networkIds], queriedNetworkIds:[...networkIds]},
    data:{
      positions: held ? {[networkId]:[position]} : {},
      totals:held ? {...values, protocolCount:1, chains:['eth']} :
        {totalValue:0,totalDebt:0,totalReward:0,netWorth:0,positionCount:0,protocolCount:0,chains:[]},
      protocolSummaries:held ? [{...values,protocol:'aave-v3',networkIds:[networkId]}] : [],
    },
  }};
}

test('Wallet DeFi retains the reviewed 54 reads and full single and batch directory coverage', () => {
  const portfolio=group.filter(c=>c.path.startsWith('/wallet/v1/portfolio/'));
  const required=[5,...positionNumbers].map(ids);
  assert.deepEqual(portfolio.map(c=>c.id).filter(id=>required.includes(id)),required);
  assert.ok(!tc(31),'下架的 B² Mainnet 编号不可复用');
  assert.ok([1,2,3,4].every(n=>tc(n)?.path.startsWith('/earn/')));
  assert.equal(portfolio[0].id,ids(5));
  assert.ok(portfolio.every(c=>c.sourceIds.length===0));
  assert.equal(new Set(group.map(c => JSON.stringify(requestFor(c.id)))).size, group.length);
  const singles = portfolio.slice(1).map(c=>requestFor(c.id).query)
    .filter(q=>!q.isForceRefresh && typeof q.networkId==='string').map(q=>q.networkId);
  assert.deepEqual(singles.sort(),all);
  assert.deepEqual([55,56,57,58,59].map(n=>requestFor(ids(n)).query.networkId),batches);
  assert.match(expectedResult({id:ids(5)}), /支持网络/);
  assert.match(expectedResult({id:ids(59)}), /DeBank/);
});

for (const environment of ['test','production']) {
  test(environment + ' uses fixed wallet JSON bodies, string vs sorted array and a single force refresh', async t => {
    const calls = [], timeouts = [], stopped = new Map();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    t.mock.method(AbortSignal, 'timeout', ms => { timeouts.push(ms); return timeout(ms); });
    const read = createReader(async (url, init) => {
      calls.push([url,init]);
      return Response.json({code:0,data:{networkIds:all}});
    }, environment, stopped);
    if (environment === 'production') await assert.rejects(read(ids(6)),{code:'PARAMS'});
    assert.equal((await runCase(tc(5),read,stopped,undefined,environment)).status,'passed');
    for (const n of positionNumbers) await read(ids(n));
    assert.equal(calls.length,54);
    assert.deepEqual(timeouts, Array(54).fill(30000));
    for (const [i, [url, init]] of calls.entries()) {
      assert.equal(url.origin, environment === 'test' ? 'https://wallet.onekeytest.com' : 'https://wallet.onekeycn.com');
      assert.equal(url.search, '');
      assert.equal(url.pathname, '/wallet/v1/portfolio/' + (i ? 'positions' : 'chains'));
      assert.equal(init.redirect,'error');
      assert.equal(init.credentials,'omit');
      assert.equal(init.headers['x-onekey-wallet-type'],'hd');
      assert.doesNotMatch(JSON.stringify(init.headers), /authorization|cookie|bearer|api-key/i);
      if (!i) {
        assert.equal(init.method,'GET');
        assert.equal(init.body,undefined);
        continue;
      }
      assert.equal(init.method,'POST');
      assert.equal(init.headers['content-type'],'application/json');
      const body = JSON.parse(init.body);
      assert.deepEqual(Object.keys(body).sort(),['accountAddress','isForceRefresh','networkId']);
      assert.ok(body.accountAddress === ACCOUNTS.evm);
      assert.deepEqual(body.networkId,inputs[i-1]);
      assert.equal(body.isForceRefresh,i === 9);
    }
  });
}

test('neither caller inputs nor mutated metadata can turn a read into a custom request', async () => {
  const read = createReader(() => assert.fail('unexpected network call'));
  const req = requestFor(ids(13));
  assert.throws(() => req.query.networkId.push('evm--2'), TypeError);
  assert.throws(() => { req.query.isForceRefresh = true; }, TypeError);
  assert.throws(() => { tc(13).path = '/other'; }, TypeError);
  for (const input of [{networkId:ten.concat('evm--2')}, {networkId:[]}, {networkId:[eth,eth]},
    {provider:'debank'}, {accountAddress:'another'}, {method:'POST'}, {isForceRefresh:true}, {headers:{}}]) {
    await assert.rejects(read(ids(13),input),{code:'PARAMS'});
  }
  for (const id of ['API-DEFI-031','API-DEFI-060', '/wallet/v1/portfolio/positions','API-DEFI-006/']) {
    await assert.rejects(read(id),{code:'PARAMS'});
  }
});

test('delisted B² cannot be requested and a stale listing does not mask other directory changes', () => {
  const b2 = 'evm--223';
  const check = networkIds => tc(5).check({code:0,data:{networkIds}});
  const stale = [...all,b2];
  assert.equal(check(stale).status,'passed');
  assert.equal(check([...stale,b2]).status,'failed');
  assert.equal(check([...stale,'evm--2230']).status,'failed');
  assert.equal(check(stale.filter(id => id !== 'evm--30')).status,'failed');
  assert.equal(requestFor(ids(31)),undefined);
  for (const n of positionNumbers) {
    assert.ok(![requestFor(ids(n)).query.networkId].flat().includes(b2),ids(n));
  }
});

test('compare the whole support directory in either order, without authorizing new networks', () => {
  const check = networkIds => tc(5).check({code:0,data:{networkIds}});
  assert.equal(check(all.toReversed()).status,'passed');
  for (const sample of [null,{},[],[...all,eth],[...all,null],[...all,'evm'],ten,
      [...all,'sol--101'],[...all,'evm--77777'],all.slice(0,-1)]) {
    assert.equal(check(sample).status,'failed');
  }
  const delta = check([...all.slice(0,-1),'evm--77777']);
  assert.match(delta.reason,/evm--99901/);
  assert.match(delta.reason,/evm--77777/);
  assert.equal(requestFor(ids(60)),undefined);
});

test('同一轮刷新持仓目录时先清除旧范围，失败后阻止查询，恢复后仅允许当前交集', async () => {
  const stopped = new Map();
  for (const [networkIds, expected] of [
    [[base,eth], [eth,base]],
    [[eth,eth], undefined],
    [[base], [base]],
  ]) {
    const read = async () => ({status:200, body:{code:0,data:{networkIds}}});
    const directory = await runCase(tc(5), read, stopped, undefined, 'production');
    assert.equal(directory.status, expected ? 'passed' : 'failed');
    assert.deepEqual(stopped.get(portfolioKey), expected);
    if (expected?.includes(eth)) continue;
    let calls = 0;
    const result = await runCase(tc(6), () => { calls++; }, stopped, undefined, 'production');
    assert.equal(calls, 0);
    assert.equal(result.status, expected ? 'skipped' : 'blocked');
  }
});

async function productionPortfolio(t) {
  const dir = await mkdtemp(join(tmpdir(),'portfolio-directory-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  return async (directory, respond = chains => payload(chains)) => {
    const sent = [];
    const report = await runDaily('defi',{dir,environment:'production',pauseEarn:true,fetchImpl:async (url,init) => {
      if (url.pathname.endsWith('/chains')) return Response.json(directory);
      const {networkId,isForceRefresh} = JSON.parse(init.body);
      sent.push({networkId,isForceRefresh});
      return Response.json(respond([networkId].flat()));
    }});
    const row = n => report.rows.find(r=>r.id===ids(n));
    assert.deepEqual(report.rows.map(r=>r.id),group.map(c=>c.id));
    assert.deepEqual(report.requests.map(q=>q.route),report.rows.filter(r=>r.attempts).map(r=>r.id));
    assert.equal(report.requests[0].route,ids(5));
    return {row,sent};
  };
}

test('生产按本轮支持目录裁剪单链和所有批次，不扩展样本，网络恢复后自动重新查询', async t => {
  const run = await productionPortfolio(t);
  const removed = ['evm--1313161554','evm--30','evm--7560'];
  const active = id => !removed.includes(id);
  const networkIds = [...all.filter(active).reverse(),'evm--100','evm--223'];
  const {row,sent} = await run({code:0,data:{networkIds}});
  assert.equal(row(5).status,'skipped');
  assert.match(row(5).reason,/evm--100/);
  for (const n of positionNumbers) {
    const r = row(n);
    const unavailable = [20,33,48].includes(n);
    assert.deepEqual([r.status,r.attempts],unavailable ? ['skipped',0] : ['passed',1],r.id);
  }
  const expected = [...single,[eth,base],ten,eth,...extra.filter(active),...batches.map(batch=>batch.filter(active))];
  assert.deepEqual(sent.map(r=>r.networkId),expected);
  assert.deepEqual(sent.filter(r=>r.isForceRefresh).map(r=>r.networkId),[eth]);
  const restored = await run({code:0,data:{networkIds:all}});
  assert.deepEqual(restored.sent.map(r=>r.networkId),inputs);
  assert.equal(restored.row(5).status,'passed');
  assert.equal(restored.row(20).status,'passed');
});

test('生产过滤后仅剩一条网络传字符串，整批空跳过，双链及十链未满足完整场景', async t => {
  const run = await productionPortfolio(t);
  const {row,sent} = await run({code:0,data:{networkIds:[base]}});
  assert.deepEqual(sent.map(r=>r.networkId),[base,base,base,base]);
  assert.ok(sent.every(r=>!r.isForceRefresh));
  for (const n of [6,14,55,56,57,58]) assert.deepEqual([row(n).status,row(n).attempts],['skipped',0]);
  for (const n of [12,13]) assert.deepEqual([row(n).status,row(n).attempts],['skipped',1]);
  assert.equal(row(59).status,'passed');
});

test('生产目录不可用时阻止持仓请求，仍在架的网络漏查继续失败', async t => {
  const run = await productionPortfolio(t);
  const listed = all.filter(id=>id!=='evm--30');
  const {row} = await run({code:0,data:{networkIds:listed}}, chains => {
    const body = payload(chains);
    if (chains.includes('evm--42161')) body.data.meta.queriedNetworkIds = chains.filter(id=>id!=='evm--42161');
    return body;
  });
  assert.equal(row(5).status,'passed');
  assert.equal(row(57).status,'failed');
  assert.match(row(57).reason,/evm--42161/);
  for (const directory of [{code:1,data:{networkIds:all}}, {code:0,data:{success:false,networkIds:all}},
    ...[[],[eth,eth],[eth,'invalid'],['evm--223','evm--100']].map(networkIds=>({code:0,data:{networkIds}}))]) {
    const invalid = await run(directory);
    assert.equal(invalid.row(5).status,'failed');
    assert.equal(invalid.sent.length,0);
    for (const n of positionNumbers) assert.deepEqual([invalid.row(n).status,invalid.row(n).attempts],['blocked',0]);
  }
});

test('all position requests validate content, distinguish cache and attribute DeBank to actual rows', () => {
  for (const [i, input] of inputs.entries()) {
    const check = tc(positionNumbers[i]).check;
    const body = payload([input].flat());
    assert.equal(check(body).status,'passed');
    body.data.data.positions[[input].flat()[0]][0].source.cached = true;
    assert.equal(check(body).status,i === 8 ? 'skipped' : 'passed');
    assert.match(check(body).reason,/缓存/);
    body.data.data.positions[[input].flat()[0]][0].source.provider = 'unverified-provider';
    assert.equal(check(body).status,'skipped');
    assert.doesNotMatch(check(body).reason,/unverified-provider/);
  }
  const mixed = payload([eth,base]);
  const data = mixed.data.data;
  data.positions[base] = [{...data.positions[eth][0], networkId:base, source:{provider:'other',cached:false}}];
  data.totals.positionCount = 2;
  data.protocolSummaries[0].networkIds.push(base);
  data.protocolSummaries[0].positionCount = 2;
  assert.match(tc(12).check(mixed).reason,/2 条持仓.*DeBank 1 条/);
});

test('Polygon and the ten-chain batch accept valued rewards without price, not malformed reward data', () => {
  const polygon = 'evm--137';
  for (const n of [11,13]) {
    const body = payload([polygon]);
    const scope = n === 11 ? [polygon] : ten;
    body.data.meta.requestedNetworkIds = body.data.meta.queriedNetworkIds = scope;
    const data = body.data.data;
    const row = data.positions[polygon][0];
    row.protocol = data.protocolSummaries[0].protocol = 'uniswap-v3';
    row.rewards = [
      {symbol:'WPOL',address:'wrapped',amount:'0.00186051167932366',value:0.00010846783090456938},
      {symbol:'USDC',address:'stable',amount:'0.00093',value:0.0009307445956765412},
    ];
    data.totals.totalReward = data.protocolSummaries[0].totalReward = 0.0010392124265811106;
    const check = () => tc(n).check(body);
    assert.equal(check().status,'passed');
    const reward = row.rewards[1];
    for (const [key, value] of [['price',null],['price','1'],['price',NaN],['value',null],
      ['value',0],['value',Infinity],['amount',''],['amount','NaN'],['symbol','']]) {
      row.rewards[1] = {...reward,[key]:value};
      const result = check();
      assert.equal(result.status,'failed');
      assert.ok(result.reason.includes('rewards[1].'+(key === 'value' && value === 0 ? 'price' : key)));
    }
    row.rewards[1] = {...reward,amount:'0',value:0};
    assert.equal(check().status,'passed');
    row.rewards[1] = {...reward,price:1};
    assert.equal(check().status,'passed');
    for (const field of ['assets','debts']) {
      const item = row[field][0];
      const {price} = item;
      delete item.price;
      assert.equal(check().status,'failed');
      item.price = price;
    }
  }
});

test('every network is individually accountable including the end of the last batch', () => {
  for (const [i, batch] of batches.entries()) {
    const check = tc(55+i).check;
    for (const missing of batch) {
      const body = payload(batch,false);
      assert.equal(check(body).status,'skipped');
      body.data.meta.queriedNetworkIds = batch.filter(id=>id!==missing);
      const result = check(body);
      assert.equal(result.status,'failed');
      assert.ok(result.reason.includes(missing));
    }
    const ambiguous = payload(batch);
    delete ambiguous.data.meta.queriedNetworkIds;
    assert.equal(check(ambiguous).status,'failed');
    for (const id of batch.slice(1)) ambiguous.data.data.positions[id] = [];
    assert.equal(check(ambiguous).status,'passed');
  }
});

test('a listed chain with no provider fails both its direct lookup and its truncated network batch', () => {
  const aurora = 'evm--1313161554';
  const direct = payload([aurora],false);
  Object.assign(direct.data.meta,{provider:'none',degraded:true,queriedNetworkIds:[],
    warnings:['All requested chains are unsupported by current providers']});
  const denied = tc(20).check(direct);
  assert.equal(denied.status,'failed');
  assert.match(denied.reason,/Aurora.*evm--1313161554.*不支持/);
  direct.data.meta.warnings = ['other cause'];
  assert.doesNotMatch(tc(20).check(direct).reason,/不支持/);
  const partial = payload(batches[0]);
  const meta = partial.data.meta;
  const remaining = batches[0].filter(id=>id!==aurora);
  meta.requestedNetworkIds = remaining;
  meta.queriedNetworkIds = remaining;
  const missing = tc(55).check(partial);
  assert.equal(missing.status,'failed');
  assert.match(missing.reason,/9\/10.*Aurora.*evm--1313161554/);
  meta.requestedNetworkIds = [...remaining,'untrusted text'];
  assert.doesNotMatch(tc(55).check(partial).reason,/untrusted text/);
});

test('normal caching is valid but a cache-only refresh does not verify live DeBank data', () => {
  for (const level of ['response','row']) {
    const body = payload();
    const source = level === 'response' ? body.data.meta : body.data.data.positions[eth][0].source;
    source.cached = true;
    assert.equal(tc(6).check(body).status,'passed');
    assert.equal(tc(14).check(body).status,'skipped');
    assert.match(tc(14).check(body).reason,/刷新.*缓存/);
    body.data.meta.degraded = true;
    assert.equal(tc(14).check(body).status,'failed');
  }
});

test('queried empty positions skip only after validation. A dropped chain cannot pass as empty', () => {
  const check = tc(12).check;
  const body = payload([eth,base],false);
  assert.equal(check(body).status,'skipped');
  body.data.meta.queriedNetworkIds = [eth];
  assert.equal(check(body).status,'failed');
  assert.match(check(body).reason,/evm--8453/);
  body.data.data.positions[base] = [];
  assert.equal(check(body).status,'skipped');
  delete body.data.meta.queriedNetworkIds;
  assert.equal(check(body).status,'skipped');
  body.data.data.totals.positionCount = 1;
  assert.equal(check(body).status,'failed');
  const partial = payload([eth,base]);
  partial.data.meta.queriedNetworkIds = [eth];
  assert.equal(check(partial).status,'failed');
  const singleEmpty = payload([eth],false);
  singleEmpty.data.meta.queriedNetworkIds = [];
  assert.equal(tc(6).check(singleEmpty).status,'failed');
});

test('HTTP 200 errors, degradation and provider timeouts take precedence over empty or cached results', () => {
  for (const held of [false,true]) {
    for (const warning of ['DeBank timed out','ECONNRESET','HTTP 503','rate_limit','上游超时',
      'DEBANK_NETWORK_ERROR','ECONNREFUSED','EAI_AGAIN','fetch failed','ENOTFOUND','upstream unavailable']) {
      const body = payload([eth],held);
      body.data.meta.cached = true;
      body.data.meta.warnings = [warning + ' secret-text'];
      const result = tc(6).check(body);
      assert.equal(result.status,'failed');
      assert.match(result.reason,/告警/);
      assert.doesNotMatch(result.reason,/secret-text/);
    }
    const body = payload([eth],held);
    body.data.meta.degraded = true;
    assert.equal(tc(6).check(body).status,'failed');
    assert.match(tc(6).check(body).reason,/降级/);
    body.data.success = false;
    assert.match(tc(6).check(body).reason,/未成功/);
  }
  for (const body of [null, [], {}, {code:'0'}, {code:0,data:{}}, {...payload(),error:'error'},
    {...payload(),success:false}, {...payload(),code:1}]) {
    assert.equal(tc(6).check(body).status,'failed');
  }
});

test('advisories about prices or cache age are not network failures', () => {
  const body = payload();
  body.data.meta.warnings = ['cache age 503 seconds','price unavailable'];
  assert.equal(tc(6).check(body).status,'passed');
  assert.match(tc(6).check(body).reason,/2 条告警/);
});

test('an empty result cannot hide a protocol claiming positions', () => {
  const body = payload([eth],false);
  body.data.data.totals.protocolCount = 1;
  body.data.data.protocolSummaries = payload().data.data.protocolSummaries;
  assert.equal(tc(6).check(body).status,'failed');
});

test('valid totals cannot mask a protocol, network or position count mismatch in a batch', () => {
  for (const patch of [{protocol:'other'}, {networkIds:[base]}, {networkIds:[]}, {positionCount:2}]) {
    const body = payload([eth,base]);
    Object.assign(body.data.data.protocolSummaries[0],patch);
    assert.equal(tc(12).check(body).status,'failed');
  }
});

const runTestCase = (n,read,stopped) => runCase(tc(n),read,stopped,undefined,'test');

test('timeouts while waiting for response headers or body are classified as TIMEOUT in traces', async () => {
  for (const code of ['UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']) {
    const read = createReader(async () => { throw new Error('transport',{cause:{code}}); });
    await assert.rejects(read(ids(12)),{code:'TIMEOUT'});
    const result = await runTestCase(12,read);
    assert.equal(result.status,'blocked');
    assert.match(result.reason,/超时/);
  }
});

test('reject cross-account and cross-chain results, bad amounts, malformed metadata and inconsistent counts', () => {
  for (const change of [
    d => { d.meta = null; }, d => { d.meta.warnings = 'x'; }, d => { d.meta.degraded = 0; },
    d => { d.meta.cached = 'false'; }, d => { d.meta.provider = ''; }, d => { d.meta.summaryOnly = true; },
    d => { d.meta.requestedNetworkIds = [base]; }, d => { d.meta.queriedNetworkIds = [eth,eth]; },
    d => { d.meta.queriedNetworkIds = [eth,base]; }, d => { d.data.positions[base] = []; },
    d => { d.data.positions = []; }, d => { d.data.positions[eth] = {}; },
    d => { d.data.totals.totalReward = Infinity; }, d => { d.data.totals.protocolCount = 0; },
    d => { d.data.protocolSummaries[0].networkIds = [base]; }, d => { d.data.protocolSummaries = null; },
    (_,r) => { r.owner = 'another'; }, (_,r) => { r.networkId = base; }, (_,r) => { r.protocol = ' '; },
    (_,r) => { delete r.source; }, (_,r) => { r.assets[0].amount = 'NaN'; },
    (_,r) => { r.assets[0].price = '0'; }, (_,r) => { r.debts[0].value = null; },
    (_,r) => { r.rewards = [null]; },
  ]) {
    const body = payload();
    change(body.data,body.data.data.positions[eth][0]);
    assert.equal(tc(6).check(body).status,'failed',String(change));
  }
});

test('batch rejections and service errors remain visible. Never silently fall back to extra calls', async () => {
  for (const [status,code,pattern] of [[200,40115,/多链组合.*40115/],[200,13004,/批量.*13004/],
    [502,0,/502/],[504,0,/504/],[200,17,/code=17/]]) {
    let sent = 0;
    const read = createReader(async () => { sent++; return Response.json({...payload(),code},{status}); });
    const result = await runTestCase(12,read);
    assert.equal(sent,1);
    assert.equal(result.status,'failed');
    assert.match(result.reason,pattern);
  }
  for (const text of ['','<html>error</html>','{"code":0,']) {
    const result = await runTestCase(12,createReader(async () => new Response(text)));
    assert.equal(result.status,'failed');
  }
});

test('DNS, socket, timeout and denials block the wallet host only until the next run', async () => {
  for (const [cause,pattern] of [['ENOTFOUND',/ENOTFOUND/],['ECONNRESET',/ECONNRESET/],
    ['ETIMEDOUT',/超时/],['untrusted detail',/网络连接异常/],[401,/401/],[403,/403/],[429,/429/],[20344,/20344/]]) {
    const stopped = new Map(), hosts = [];
    const read = createReader(async url => {
      hosts.push(url.hostname);
      if (url.hostname.startsWith('earn')) return Response.json({code:1});
      if (typeof cause === 'string') throw Object.assign(new Error('sensitive'),{cause:{code:cause}});
      return cause === 20344 ? Response.json({code:cause}) : new Response('',{status:cause});
    });
    const first = await runTestCase(6,read,stopped);
    assert.equal(first.status,'blocked');
    assert.match(first.reason,pattern);
    assert.doesNotMatch(first.reason,/sensitive|untrusted/);
    for (const n of [5,12,14]) assert.equal((await runTestCase(n,read,stopped)).attempts,0);
    await runTestCase(1,read,stopped);
    assert.deepEqual(hosts,['wallet.onekeytest.com','earn.onekeytest.com']);
    assert.equal((await runTestCase(6,createReader(async () => Response.json(payload())))).status,'passed');
  }
});

test('the real defi CLI queue retains one sanitized POST trace per failure, including a cut response', async t => {
  const dir = await mkdtemp(join(tmpdir(),'wallet-defi-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const report = await runDaily('defi',{dir, fetchImpl:async (url,init) => {
    if (url.hostname.startsWith('earn')) return Response.json({code:1});
    if (url.pathname.endsWith('/chains')) return Response.json({code:0,data:{networkIds:all}});
    const {networkId} = JSON.parse(init.body);
    if (Array.isArray(networkId) && networkId.length === 10) {
      return new Response(new ReadableStream({start(controller) {
        controller.error(Object.assign(new Error('private-text'),{code:'ECONNRESET'}));
      }}));
    }
    const body = payload([networkId].flat());
    if (Array.isArray(networkId)) body.data.meta.queriedNetworkIds = [eth];
    return Response.json(body);
  }});
  assert.deepEqual(report.rows.map(r=>r.id),group.map(c=>c.id));
  const cut=group.findIndex(c=>c.id===ids(13));
  const expected=group.filter((c,i)=>i<=cut || c.path.startsWith('/earn/'));
  assert.deepEqual(report.requests.map(q=>q.route),expected.map(c=>c.id));
  const walletRows=report.rows.filter(r=>requestFor(r.id).service==='wallet');
  const row = n => walletRows.find(r=>r.id===ids(n));
  assert.deepEqual([12,13,14].map(row).map(r=>[r.status,r.attempts]),[['failed',1],['blocked',1],['blocked',0]]);
  assert.ok(walletRows.slice(walletRows.indexOf(row(13))+1).every(r=>r.status==='blocked' && r.attempts===0));
  assert.deepEqual(report.requests.filter(q=>q.method==='POST').map(q=>q.route),
    expected.filter(c=>c.path==='/wallet/v1/portfolio/positions').map(c=>c.id));
  const failures = await loadFailures(dir,report);
  const [trace] = failures.get(ids(12));
  assert.equal(trace.method,'POST');
  assert.deepEqual(trace.query.networkId,[eth,base]);
  assert.equal(JSON.parse(trace.body).data.data.positions[eth][0].owner,'[已脱敏]');
  assert.match(failures.get(ids(13))[0].note,/ECONNRESET/);
  assert.ok(!failures.has(ids(14)));
  assert.doesNotMatch(JSON.stringify([report,...failures]), /0x[0-9a-f]{40}|private-text/i);
});
