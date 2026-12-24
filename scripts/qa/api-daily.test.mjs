import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pairCases } from '../../src/tests/api/swap/data/channels.mjs';
import { createReader, runDaily, parseScope } from '../../src/tests/api/daily.mjs';
import { cases } from '../../src/tests/api/modules/index.mjs';

const quote = pairCases('0x')[0].params;
const directory = async t => {
  const dir = await mkdtemp(join(tmpdir(), 'api-daily-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

test('online opt-in cannot be inferred from defaults, empty input, or typos', () => {
  for (const args of [[], ['all'], ['--test', ''], ['--test', 'swpa'], ['--test', 'swap', '--prod']]) {
    assert.throws(() => parseScope(args));
  }
  assert.equal(parseScope(['--test', 'swap']), 'swap');
  const p = spawnSync(process.execPath, ['src/tests/api/daily.mjs'], { encoding: 'utf8' });
  assert.equal(p.status, 2);
  assert.match(p.stderr, /--test/);
});

test('only the three read routes are allowed. No cookies, production overrides or redirect following', async () => {
  const requests = [];
  const get = createReader(async (url, options) => {
    requests.push({ url: new URL(url), options });
    return Response.json({ code: 0 });
  });
  await get('quote', quote);
  await get('markets');
  await get('reserves', { provider: 'kamino', networkId: 'sol--101', marketAddress: 'A'.repeat(44) });
  for (const key of ['build', 'toString', 'https://api.onekey.so', 'quote?redirect=1']) {
    await assert.rejects(get(key, {}));
  }
  await assert.rejects(get('markets', { token: 'test' }));
  await assert.rejects(get('reserves', { provider: 'kamino', networkId: 'sol--101', marketAddress: '{{marketAddress}}' }));
  await assert.rejects(get('quote', { ...quote, userAddress: '' }));
  assert.deepEqual(requests.map(({url}) => url.origin + url.pathname), [
    'https://swap.onekeytest.com/swap/v1/quote',
    'https://earn.onekeytest.com/earn/v1/borrow/markets',
    'https://earn.onekeytest.com/earn/v1/borrow/reserves',
  ]);
  for (const {options} of requests) {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    assert.doesNotMatch(JSON.stringify(options.headers), /cookie|authorization|bearer/i);
  }
});

test('transport separates non-JSON, timeouts and connectivity errors without echoing request values', async () => {
  const get = createReader(async () => new Response('private text', {status: 502}));
  assert.deepEqual(await get('markets'), { status: 502, body: null });
  for (const [name, code] of [['TypeError','NETWORK'], ['TimeoutError','TIMEOUT']]) {
    await assert.rejects(createReader(async () => {
      throw Object.assign(new Error('private text'), {name});
    })('markets'), e => e.code === code && !e.message.includes('private'));
  }
});

const passed = {id: 'sample-1', status: 'passed', attempts: 1, reason: '已核对'};
test('skip, blocked, failed, invalid, missing or duplicate rows cannot yield a clean run', async t => {
  const dir = await directory(t);
  for (const rows of [[], [passed,passed], [undefined], [{...passed, status:'unknown'}],
    [{...passed, status:'skipped'}], [passed, {...passed, id:'two', status:'blocked'}],
    [passed, {...passed, id:'two', status:'failed'}]]) {
    const report = await runDaily('swap', {dir, swap: async () => rows});
    assert.notEqual(report.exitCode, 0);
  }
  await assert.rejects(runDaily('everything', {dir}));
});

test('an adapter exception does not suppress the independent suite or leak raw errors', async t => {
  const dir = await directory(t);
  const report = await runDaily('all', {
    dir, swap: async () => { throw new Error('private body'); },
    borrow: async () => [{...passed, extra:'private body'}],
  });
  assert.equal(report.summary.failed, 1);
  assert.equal(report.summary.passed, 1);
  assert.equal(report.exitCode, 1);
  const file = await readFile(join(dir,'latest-test-all.json'),'utf8');
  assert.doesNotMatch(file, /private body/);
  assert.deepEqual(JSON.parse(file), report);
});

test('locks prevent overlapping runs, reports retain the first failure after refresh', async t => {
  const dir = await directory(t);
  const swap = async () => {
    await assert.rejects(runDaily('borrow', {dir, borrow: async () => [passed]}), /占用/);
    return [{...passed, firstReason: '旧数据', attempts: 2}];
  };
  const report = await runDaily('swap', {dir,swap});
  assert.equal(report.exitCode, 0);
  assert.equal(report.rows[0].firstReason,'旧数据');
  assert.equal(report.summary.recovered, 1);
  await runDaily('swap', {dir, swap: async () => [passed]});
  assert.equal((await readdir(dir)).filter(p => p.endsWith('.json')).length,3);
});

test('an isolated run reads one shared quote, fresh markets and anonymous reserves; no live I/O', async t => {
  const dir = await directory(t);
  const marketAddress = 'A'.repeat(44);
  const other = 'B'.repeat(44);
  const urls = [];
  const get = createReader(async url => {
    urls.push(url);
    let data;
    if (url.pathname.endsWith('/markets')) {
      data = {markets:[other,marketAddress].map(address => ({
        marketAddress:address, provider:'kamino', networkId:'sol--101', name:'Test market',
      }))};
    } else if (url.pathname.endsWith('/reserves')) {
      data = {overview:{}, supply:{assets:[{reserveAddress:'C'.repeat(44)}]}, borrow:{assets:[]}};
    } else {
      data = ['Swap0x', 'Swap1inch', 'SwapOKX'].map(provider => ({info:{provider},toAmount:'5.3'}));
    }
    return Response.json({code:0, data});
  });
  const result = await runDaily('all', {dir, get, pins:{marketAddress}});
  assert.equal(result.exitCode, 0, JSON.stringify(result));
  assert.equal(result.summary.passed, 5);
  assert.deepEqual(urls.map(url => url.pathname), ['/swap/v1/quote','/earn/v1/borrow/markets','/earn/v1/borrow/reserves']);
  assert.equal(urls[2].searchParams.get('marketAddress'), marketAddress);
  assert.equal(urls[2].searchParams.has('accountAddress'), false);
  assert.ok(!JSON.stringify(result).includes(marketAddress));
});

test('three entry points distinguish the scheduled panel from explicit read-only queries', async () => {
  const docs = await Promise.all([
    '.agents/skills/onekey-api-tester/SKILL.md',
    '.claude/skills/onekey-api-tester/SKILL.md',
    '.cursor/rules/onekey-api-tester.mdc',
  ].map(f => readFile(f, 'utf8')));
  const bodies = docs.map(doc => doc.split('---\n').slice(2).join('---\n').trim());
  assert.ok(bodies.every(body => body && body === bodies[0]));
  for (const marker of ['test:api:offline', 'test:api:daily', '--test swap', '--test borrow', '--production all', '16919759',
    '不自动', '未验证', 'build-tx', '重试', 'shared/results/api/daily', 'test:api:catalog', '--test modules',
    'api-recent-transfers', '16919760', '只读查询', '--production swap-panel', '--production borrow',
    '真实换汇订单', '不重发', 'quote/events', 'swap-panel-production-',
    '--production wallet --daily-since="$T"', '--production defi --daily-since="$T"',
    '--production market-perps-daily --with-perps-actions',
    '--with-market-perps --with-wallet --with-defi --with-perps-actions', '--pause-wallet', '--pause-earn',
    'earnPaused', 'walletPaused', 'Monero', 'Nostr']) assert.ok(bodies[0].includes(marker), marker);
  const {scripts} = JSON.parse(await readFile('package.json', 'utf8'));
  assert.equal(scripts['test:api:daily'],'node src/tests/api/daily.mjs');
  assert.match(scripts['test:api:offline'], /^node --test /);
});

test('每日 DeFi 的批次与暂停参数只允许用于相应生产只读组', async t => {
  const dir=await directory(t);
  const dailySince=new Date().toISOString();
  const tag='--daily-since='+dailySince;
  const flags=[tag,'--pause-wallet','--pause-earn'];
  assert.equal(parseScope(['--production','defi',...flags]),'defi');
  assert.equal(parseScope(['--test','defi']),'defi');
  for (const extra of [[...flags,tag],['--daily-since=bad'],['--pause-earn','--pause-earn'],
    [tag,'--pause-swap'],[tag,'--deposit-quote']]) {
    assert.throws(()=>parseScope(['--production','defi',...extra]));
  }
  for (const args of [['--test','defi'],['--production','wallet'],['--production','modules']]) {
    assert.throws(()=>parseScope([...args,'--pause-earn']));
  }
  for (const option of [{dailySince},{pauseWallet:true},{pauseEarn:true}]) {
    await assert.rejects(runDaily('defi',{dir,...option,fetchImpl:async()=>assert.fail()}),/生产/);
  }
});

test('Borrow 和 Wallet 分别向 DeFi 传递真实暂停状态，业务失败不误停另一服务', async t => {
  const dir=await directory(t);
  const dailySince=new Date().toISOString();
  const production={dir,environment:'production'};
  const defi=cases.filter(c=>c.module==='defi');
  const networkIds=defi.filter(c=>typeof c.query.networkId==='string' && c.method==='POST' && !c.query.isForceRefresh)
    .map(c=>c.query.networkId);
  for (const [earnStatus,walletStatus] of [[403,429],[200,403],[429,200],[200,200]]) {
    const borrow=await runDaily('borrow',{...production,fetchImpl:async()=>Response.json({code:1},{status:earnStatus})});
    const wallet=await runDaily('wallet',{...production,dailySince,fetchImpl:async()=>Response.json({code:1},{status:walletStatus})});
    assert.equal(borrow.earnPaused,earnStatus!==200);
    assert.equal(wallet.walletPaused,walletStatus!==200);
    const calls=[];
    const result=await runDaily('defi',{...production,dailySince,pauseWallet:wallet.walletPaused,pauseEarn:borrow.earnPaused,
      fetchImpl:async (url,init)=>{
        calls.push([url.hostname,init.method,url.pathname]);
        if (url.pathname.endsWith('/portfolio/chains')) return Response.json({code:0,data:{networkIds}});
        return Response.json({code:1});
      }});
    const expected=defi.filter(c=>c.path.startsWith('/earn/') ? !borrow.earnPaused : !wallet.walletPaused);
    assert.deepEqual(calls,expected.map(({path})=>[
      path.startsWith('/earn/') ? 'earn.onekeycn.com' : 'wallet.onekeycn.com',
      path==='/wallet/v1/portfolio/positions' ? 'POST' : 'GET',path,
    ]));
    assert.deepEqual(result.rows.map(r=>r.id),defi.map(c=>c.id));
    assert.deepEqual(result.requests.map(r=>r.route),expected.map(c=>c.id));
    assert.equal(result.summary.blocked,defi.length-calls.length);
    assert.equal(result.summary.failed,calls.length-Number(!wallet.walletPaused));
    assert.equal(result.dailySince,dailySince);
    assert.ok(result.rows.filter(r=>!r.attempts).every(r=>r.status==='blocked' && r.reason.includes('暂停')));
  }
  const limited=await runDaily('borrow',{...production,fetchImpl:async()=>Response.json({code:20344})});
  assert.equal(limited.earnPaused,true);
  const inherited=await runDaily('wallet',{...production,dailySince,pauseWallet:true,fetchImpl:async()=>assert.fail()});
  assert.equal(inherited.walletPaused,true);
  assert.equal(inherited.requests.length,0);
});

test('offline check catches changed Ethereum smoke data without disclosing addresses', async () => {
  const { validateQuoteScope } = await import('../../src/tests/api/daily.mjs');
  const baseline = await readFile('docs/qa/rules/swap-network-features.md','utf8');
  assert.ok(validateQuoteScope(baseline, quote));
  for (const patch of [
    { userAddress: quote.toTokenAddress }, { receivingAddress: quote.toTokenAddress },
    { toTokenAddress: quote.userAddress }, { fromNetworkId: 'evm--56' },
    { toNetworkId: 'evm--56' }, { fromTokenAddress: quote.toTokenAddress },
    { fromTokenAmount: 'NaN' }, { fromTokenAmount: '{{testAmount}}' }, { fromTokenAmount: '0' },
    { token: 'unexpected' }, { kind: 'buy' },
  ]) {
    assert.equal(validateQuoteScope(baseline, {...quote,...patch}), false, Object.keys(patch)[0]);
  }
  assert.equal(validateQuoteScope(baseline + '\n' + baseline, quote), false);
  assert.equal(validateQuoteScope(baseline.replaceAll('| Ethereum |', '| Other |'), quote), false);
});

test('production is explicit, read-only, cookie-free and isolated from test reports', async t => {
  const dir = await directory(t);
  const calls = [];
  assert.equal(parseScope(['--production', 'all']), 'all');
  assert.throws(() => createReader(fetch, 'prod-typo'));
  const get = createReader(async (url, opts) => {
    calls.push([url.origin+url.pathname,opts.method,opts.redirect,opts.credentials]);
    assert.ok(!('authorization' in opts.headers || 'cookie' in opts.headers));
    return Response.json({code:0});
  }, 'production');
  await get('quote', quote);
  await get('markets');
  await get('reserves',{provider:'kamino',networkId:'sol--101',marketAddress:'B'.repeat(44)});
  await assert.rejects(get('build-tx'));
  assert.deepEqual(calls,[
    ['https://swap.onekeycn.com/swap/v1/quote','GET','error','omit'],
    ['https://earn.onekeycn.com/earn/v1/borrow/markets','GET','error','omit'],
    ['https://earn.onekeycn.com/earn/v1/borrow/reserves','GET','error','omit'],
  ]);
  await runDaily('swap', {dir, environment:'production', swap:async () => [passed]});
  const report = JSON.parse(await readFile(join(dir,'latest-production-swap.json'),'utf8'));
  assert.equal(report.environment, 'production');
  assert.equal(report.project,'3790406');
  assert.ok(!(await readdir(dir)).includes('latest-test-swap.json'));
});

test('oversized or untrusted response data is never returned as valid evidence', async () => {
  const get = createReader(async () => Response.json({code:0, data: 'x'.repeat(4*1024*1024)}));
  assert.deepEqual(await get('markets'), {status:200,body:null});
  const baseline = await readFile('docs/qa/rules/swap-network-features.md','utf8');
  const {validateQuoteScope} = await import('../../src/tests/api/daily.mjs');
  assert.equal(validateQuoteScope(baseline.replaceAll('已维护','已维护（已停用）'), quote),false);
});

test('production reports give diagnostic HTTP status without saving any payload or request values', async t => {
  const dir = await directory(t);
  t.mock.method(globalThis, 'fetch', async () => new Response('private rejection detail', {status:403}));
  const report = await runDaily('all', {dir,environment:'production',
    swap: async get => {
      const {status} = await get('quote',quote);
      return [{...passed,status:status === 403 ? 'blocked':'failed'}];
    },
    borrow:async get => {
      await get('markets');
      return [{...passed,status:'blocked'}];
    },
  });
  assert.equal(report.exitCode,2);
  assert.deepEqual(report.requests.map(row=>[row.route,row.status]),[['quote',403],['markets',403]]);
  assert.ok(report.requests.every(row=>Number.isInteger(row.ms) && row.ms >= 0));
  assert.ok(!JSON.stringify(report).includes(quote.userAddress));
  assert.doesNotMatch(JSON.stringify(report),/private rejection/);
});
