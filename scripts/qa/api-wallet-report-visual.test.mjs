import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { renderOverview } from '../../src/tests/api/report-visual.mjs';

export const displayName = 'Wallet 超时和健康检查报告';
const statuses={passed:'通过',skipped:'跳过',failed:'失败',blocked:'阻塞'};
const totals=rows=>({total:rows.length,...Object.fromEntries(Object.keys(statuses)
  .map(key=>[key,rows.filter(r=>r.status===key).length]))});
const helpers={statuses,totals,local:()=> '2026-12-15 10:00:00',modules:{wallet:'Wallet',swap:'Swap',perps:'Perps',defi:'DeFi',market:'Market',borrow:'Borrow'},
  names:new Map([['API-WALLET-306','Ethereum Classic 账户详情']]),envLabel:()=> '测试环境',channelName:key=>key};
const timeout={id:'API-WALLET-306',walletGroup:'账户详情',scope:'wallet',status:'blocked',
  attempts:1,http:'TIMEOUT',reason:'请求超时'};
const first={method:'GET',path:'/wallet/v1/account/get-account',status:'TIMEOUT',ms:30004,note:'未收到完整响应'};
const diagnostic={method:'GET',path:'/wallet/v1/health',status:200,ms:20};
const next={id:'API-WALLET-308',walletGroup:'账户详情',scope:'wallet',status:'passed',attempts:1,http:200,reason:'成功'};

test('业务码与用例结论分开统计，不把 HTTP 成功、超时探测或缺证据计作业务成功',async()=>{
  const failed={...next,status:'failed',reason:'字段异常'};
  const rows=[next,{...next,status:'skipped'},{...failed,failureTraces:[{body:'{"code":0,"data":{}}'}]},
    {...failed,failureTraces:[{body:'{"code":40001}'}]},failed,
    {...timeout,failureTraces:[first,{...diagnostic,body:'{"code":0,"data":"ok"}'}]}];
  const doc=await report(rows,{requests:6,http200:5,walletProbes:1,walletHealthy:1});
  assert.match(doc.querySelector('article').textContent,/已确认业务码 0 共 3 次/);
  assert.equal(doc.querySelector('.ring b').textContent,'6');
});

async function report(rows,stats) {
  const groups=[{key:'test-wallet',...stats}];
  const html=await renderOverview({groups,rows,counts:totals(rows),start:0,end:0,missing:[],notes:[]},helpers);
  return new JSDOM(html).window.document;
}

test('合并报告标清 Wallet 失败和阻塞来源，独立报告保留精简文案',async()=>{
  const groups=[{key:'production-borrow',requests:1,http200:1},{key:'production-wallet',requests:2,http200:1}];
  const failed={...next,status:'failed',reason:'余额格式异常'};
  const rows=[{id:'BORROW-01',scope:'borrow',attempts:1,status:'passed',reason:'成功'},failed,timeout];
  const html=await renderOverview({groups,rows,counts:totals(rows),start:0,end:0,missing:[],notes:[]},helpers);
  const doc=new JSDOM(html).window.document;
  const failure=doc.querySelector('.notice.failed').textContent;
  assert.match(failure,/Endurance/);
  assert.match(failure,/Wallet · 账户详情/);
  assert.match(failure,/余额格式异常/);
  assert.match(doc.querySelector('.notice.blocked').textContent,/Ethereum Classic[\s\S]*Wallet · 账户详情[\s\S]*已发出后超时/);
  assert.match(doc.querySelector('main > details:last-child').textContent,/Wallet · 余额格式异常/);
  const standalone=await report([failed,timeout],groups[1]);
  assert.doesNotMatch(standalone.querySelector('.notice.failed').textContent,/Wallet/);
  assert.doesNotMatch(standalone.querySelector('.notice.blocked').textContent,/Wallet/);
});

test('健康检查正常，超时用例仍阻塞，检查不计入业务请求和环图总数',async()=>{
  const failureTraces=[first,{...diagnostic,body:'{"code":0,"data":"ok"}'}];
  const doc=await report([{...timeout,failureTraces},next],{requests:2,http200:1,walletProbes:1,walletHealthy:1});
  const visible=doc.querySelector('article').textContent;
  assert.match(visible,/业务请求 2 次.*HTTP 200.*1/);
  assert.match(visible,/额外健康检查 1 次.*通过 1/);
  assert.match(visible,/已发出后超时/);
  assert.match(visible,/GET \/wallet\/v1\/account\/get-account/);
  assert.doesNotMatch(visible,/未发送|同一服务已暂停|\/wallet\/v1\/health|API-WALLET-/);
  assert.equal(doc.querySelector('.ring b').textContent,'2');
  assert.equal(doc.querySelectorAll('.failure-case').length,1);
  const titles=doc.querySelectorAll('.failure-trace h3');
  assert.match(titles[0].textContent,/原业务请求.*TIMEOUT.*30004 ms/);
  assert.match(titles[1].textContent,/额外健康检查.*HTTP 200.*20 ms/);
});

test('健康检查业务码异常时，即使 HTTP 200 也不计检查通过，未发送后续用例与超时分开显示',async()=>{
  const failureTraces=[first,{...diagnostic,body:'{"code":20344}'}];
  const unrun={...next,status:'blocked',attempts:0,http:undefined,reason:'同一服务已暂停，健康检查限频'};
  const doc=await report([{...timeout,failureTraces},unrun,{...unrun,id:'API-WALLET-309'}],
    {requests:1,http200:0,walletProbes:1,walletHealthy:0});
  const visible=doc.querySelector('article').textContent;
  assert.match(visible,/业务请求 1 次.*HTTP 200.*0/);
  assert.match(visible,/额外健康检查 1 次.*通过 0/);
  assert.match(visible,/已发出后超时/);
  assert.match(visible,/未发送/);
  assert.match(visible,/同一服务已暂停，健康检查限频/);
  assert.equal(doc.querySelectorAll('.failure-case').length,1);
  assert.match(doc.querySelector('.failure-trace:last-child').textContent,/20344/);
  assert.match(doc.querySelector('main > details:last-child').textContent,/未发送 · 同一服务已暂停，健康检查限频/);
});

test('旧报告可区分已发出的超时及暂停后的未发送',async()=>{
  const unrun={...next,status:'blocked',attempts:0,http:undefined,reason:'同一服务已暂停，请求超时'};
  const doc=await report([timeout,unrun],{requests:1,http200:0});
  const visible=doc.querySelector('article').textContent;
  assert.match(visible,/已发出后超时/);
  assert.match(visible,/未发送/);
  assert.match(visible,/同一服务已暂停，请求超时/);
  assert.doesNotMatch(doc.body.textContent,/额外健康检查|undefined|NaN/);
});

test('常规健康用例访问受限时保留原因，不误作额外检查',async()=>{
  const regular={...timeout,id:'API-WALLET-001',http:403,reason:'访问受限 HTTP 403',
    failureTraces:[{...diagnostic,status:403}]};
  const doc=await report([regular],{requests:1,http200:0,walletProbes:0,walletHealthy:0});
  assert.match(doc.querySelector('article').textContent,/访问受限 HTTP 403/);
  assert.doesNotMatch(doc.body.textContent,/额外健康检查|已发出后超时/);
  assert.match(doc.querySelector('.failure-trace h3').textContent,/请求.*HTTP 403/);
});

test('截图保留 Hydration 的业务接口、网络和原因，合并同类异常时不会吞掉其他网络或第三组',async()=>{
  const history={...next,id:'API-WALLET-645',walletGroup:'单链历史',status:'failed',
    reason:'接口业务码异常，code=40001',failureTraces:[{method:'POST',path:'/wallet/v1/account/history/list',
      body:'private-response',query:{accountAddress:'private-account'}}]};
  const rows=[history,{...history,id:'API-WALLET-606'},
    {...next,status:'failed',reason:'余额不合法'},
    {...next,id:'API-WALLET-011',status:'failed',reason:'目录为空'}];
  const doc=await report(rows,{requests:4,http200:4});
  const notice=doc.querySelector('article .notice.failed');
  const text=notice.textContent;
  assert.match(text,/失败 4 项/);
  assert.match(text,/Hydration/);
  assert.match(text,/Ethereum Classic/);
  assert.match(text,/交易历史/);
  assert.match(text,/HTTP 200/);
  assert.match(text,/40001/);
  assert.equal(text.match(/POST \/wallet\/v1\/account\/history\/list/g)?.length,1);
  assert.match(text,/GET \/wallet\/v1\/account\/get-account/);
  assert.match(text,/GET \/wallet\/v1\/network\/list\/all/);
  assert.match(text,/目录为空/);
  assert.doesNotMatch(text,/private-|API-WALLET-|另有|undefined/);
});

test('报告为失败和未发送的跨模块请求标明范围和方法，未知值不拼接原始请求',async()=>{
  const rows=[
    {scope:'swap',id:'lifi-ethereum-arbitrum-x-native-native',channel:'lifi',attempts:1,lastRoute:'build-tx',sent:true},
    {scope:'perps',id:'API-PERPS-021',attempts:0},
    {scope:'market',id:'API-MARKET-001',attempts:0},
    {scope:'borrow',id:'BORROW-03-0123456789ab',attempts:0},
    {scope:'defi',id:'API-DEFI-055',attempts:1,portfolioNetworks:['evm--1','evm--10']},
    {scope:'perps',id:'API-PERPS-024',sourceId:'API-PERPS-018',attempts:0},
    {scope:'swap',id:'unregistered',attempts:0,channel:'private-channel',lastRoute:'private-url'},
  ].map(r=>({...r,status:'blocked',reason:'服务暂停'}));
  const doc=await report(rows,{requests:2,http200:0});
  const text=doc.querySelector('.notice.blocked').textContent;
  for (const value of ['Ethereum → Arbitrum','POST /swap/v1/build-tx','Ethereum → HyperCore',
    'POST /swap/v1/perp-deposit-quote','未发送','GET /utility/v2/market/token/list','Solana',
    'GET /earn/v1/borrow/reserves','Ethereum、Optimism','POST /wallet/v1/portfolio/positions',
    '复用本轮账本','POST /info','服务暂停','网络待核实']) assert.ok(text.includes(value),value);
  assert.doesNotMatch(text,/private-|unregistered|API-|Aurora|0123456789ab/);
});
