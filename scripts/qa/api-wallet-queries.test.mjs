import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {cases,requestFor} from '../../src/tests/api/modules/index.mjs';
import {networks,nftNetworks} from '../../src/tests/api/modules/wallet-networks.mjs';
import {walletSamples} from '../../src/tests/api/modules/wallet-samples.mjs';
import {createReader,runDaily} from '../../src/tests/api/daily.mjs';
import {writeReport} from '../../src/tests/api/report.mjs';
import {project} from '../../src/tests/api/failure-evidence.mjs';

export const displayName = 'Wallet 多链账户请求和报告';
const wallet=cases.filter(c=>c.module==='wallet');
const delisted=[
  'evm--1284','evm--53456','evm--223','dynex--0','dot--bifrost-ksm','evm--61900',
  'evm--1100','evm--1111','evm--1116','evm--1666600000','evm--34443','evm--48900','evm--6001','evm--810180',
];
const reserved=new Set([5,6,7,8,16,28,31,34,40,45,50,54,57,59,64,94,99,103]);
const byId=n=>wallet.find(c=>c.id==='API-WALLET-'+String(n).padStart(3,'0'));
const group=(path,filter=()=>true)=>wallet.filter(c=>c.path==='/wallet/v1/account/'+path && filter(c.query));
const ok=data=>({code:0,message:'Success',data});
const check=(tc,data,expected='failed')=>assert.equal(tc.check(ok(data)).status,expected,tc.id);

test('原编号无重复，五类账户查询逐链使用同一公开地址，排除需要专用账户的闪电网络',()=>{
  assert.equal(new Set(wallet.map(c=>c.id)).size,wallet.length);
  assert.ok(wallet.every(c=>requestFor(c.id)?.path===c.path));
  assert.equal(new Set(wallet.map(c=>JSON.stringify([c.path,Object.entries(c.query).sort()]))).size,wallet.length);
  const common=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,20,21,22,23,24,25];
  for (const n of common) assert.ok(byId(n),'Wallet '+n);
  assert.equal(new Set([...common,30,400].map(n=>byId(n).path)).size,19);
  const required=networks.filter(n=>n.networkId!=='lightning--0');
  const registered=new Set(required.map(n=>n.networkId));
  // Keep the original production slots covered, while allowing new slots and extra queries.
  const slots=new Set(networks.map(n=>n.slot));
  for (let i=0;i<=122;i++) assert.equal(slots.has(i),!reserved.has(i),'Wallet network slot '+i);
  for (const {slot,networkId} of required) {
    const validate=networkId==='evm--1'?2:networkId==='sol--101'?3:100+slot;
    const detail=networkId==='evm--1'?4:250+slot;
    for (const n of [validate,detail,400+slot,550+slot,700+slot]) {
      assert.equal(byId(n)?.query.networkId,networkId,'Wallet '+n);
    }
  }
  // Run address checks for all chains before entering the extended RPC queries.
  const firstExtended=wallet.findIndex(c=>c.id>='API-WALLET-250' && c.id<'API-WALLET-400' && c.path.endsWith('/get-account'));
  assert.ok(firstExtended>0);
  const early=wallet.slice(0,firstExtended).filter(c=>c.path.endsWith('/validate-address'));
  assert.deepEqual(new Set(early.map(c=>c.query.networkId)),registered);
  assert.equal(new Set(networks.map(n=>n.networkId)).size,networks.length);
  assert.equal(slots.size,networks.length);
  const address=new Map(group('validate-address').map(c=>[c.query.networkId,c.query.accountAddress]));
  assert.deepEqual(new Set(address.keys()),registered);
  assert.deepEqual(new Set(Object.keys(walletSamples)),new Set([...registered].filter(k=>!k.startsWith('evm--'))));
  assert.deepEqual(networks.map(n=>n.networkId).filter(k=>!address.has(k)),['lightning--0']);
  for(const entries of [group('validate-address'),group('get-account'),group('token/list',p=>!p.isAllNetwork),
    group('token/list',p=>p.isAllNetwork),group('history/list',p=>!p.isAllNetwork&&p.onlySafe)]) {
    assert.deepEqual(new Set(entries.map(c=>c.query.networkId)),registered);
    for (const {id,query:q} of entries) {
      assert.ok(q.accountAddress && q.accountAddress===address.get(q.networkId),id);
      assert.ok(q.accountAddress===(q.networkId.startsWith('evm--')?byId(2).query.accountAddress:walletSamples[q.networkId]),id);
    }
  }
  const list=byId(15).query.allNetworkAccounts;
  const active=new Set([...registered].filter(id=>!['xmr--0','nostr--0'].includes(id)));
  assert.equal(list.length,active.size);
  assert.deepEqual(new Set(list.map(a=>a.networkId)),active);
  assert.ok(list.every(a=>a.accountAddress===address.get(a.networkId)));
  for (const [i,key] of nftNetworks.entries()) {
    assert.equal(byId(30+i).path,'/wallet/v1/account/nft/list');
    assert.equal(byId(30+i).query.networkId,key);
  }
});

test('生产目录决定请求范围，旧编号停用，批量及聚合也不带排除网络',()=>{
  for(const key of [...delisted,'evm--30','evm--4326','evm--7233','lightningspark--0']) {
    assert.ok(!networks.some(n=>n.networkId===key));
    assert.ok(!Object.hasOwn(walletSamples,key));
    assert.ok(!wallet.some(c=>c.query.networkId===key));
    assert.ok(!byId(13).query.networkIdList.includes(key));
    assert.ok(!byId(15).query.allNetworkAccounts.some(a=>a.networkId===key));
  }
  for (const base of [100,250,400,550,700]) {
    for (const slot of reserved) assert.equal(requestFor('API-WALLET-'+(base+slot)),undefined);
    assert.equal(byId(base+27).query.networkId,'evm--2222');
    assert.equal(byId(base+29).query.networkId,'evm--25');
    assert.equal(byId(base+121).query.networkId,'evm--100');
    assert.equal(byId(base+122).query.networkId,'evm--1101');
    assert.equal(byId(base+56).query.networkId,'evm--61');
    assert.equal(byId(base+58).query.networkId,'evm--648');
    assert.equal(byId(base+93).query.networkId,'dot--bifrost');
    assert.equal(byId(base+95).query.networkId,'dot--hydration');
    assert.equal(byId(base+96).query.networkId,'dot--kusama');
  }
  const list=networks.map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}));
  const stale=delisted.map(id=>({...list[0],id}));
  check(byId(11),[...list,...stale],'passed');
  check(byId(11),[...list,...stale.map(n=>({...n,status:'TRASH'}))],'passed');
});

test('测试环境缺链只在本轮跳过，批量和聚合按实际发出的子集校验，生产不继承过滤',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wallet-scope-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const samples=networks.map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}));
  samples.push(...delisted.map(id=>({...samples[0],id})));
  const testList=samples.filter(n=>n.id!=='evm--100')
    .map(n=>n.id==='evm--1101'?{...n,status:'TRASH'}:n)
    .concat({...samples[0],id:'evm--4326'});
  for (const environment of ['test','production']) {
    const seen=new Set(),groups=[];
    const r=await runDaily('wallet',{dir,environment,fetchImpl:async(url,init)=>{
      if (url.pathname.endsWith('/network/list/all')) return Response.json(ok(environment==='test'?testList:samples));
      const params=init.body?JSON.parse(init.body):Object.fromEntries(url.searchParams);
      if (params.networkId) seen.add(params.networkId);
      if (params.networkIdList?.length>5) {
        groups.push(params.networkIdList);
        return Response.json(ok(Object.fromEntries(params.networkIdList.map(id=>[id,{isValid:true}]))));
      }
      if (params.allNetworkAccounts) groups.push(params.allNetworkAccounts.map(a=>a.networkId));
      return Response.json(ok({balance:'0'}));
    }});
    const absent=environment==='test';
    const row=n=>r.rows.find(x=>x.id===byId(n).id);
    assert.equal(row(13).status,'passed');
    assert.equal(row(11).status,absent?'skipped':'passed');
    if (absent) {
      assert.deepEqual(row(11).missingInTest,['evm--100']);
      assert.deepEqual(row(11).delisted,['evm--1101']);
    }
    assert.deepEqual(r.rows.map(c=>c.id),wallet.map(c=>c.id));
    const excluded=absent?['xmr--0','nostr--0','evm--100','evm--1101']:['xmr--0','nostr--0'];
    assert.deepEqual(r.rows.filter(c=>!c.attempts).map(c=>c.id),
      wallet.filter(c=>excluded.includes(c.query.networkId)).map(c=>c.id));
    assert.deepEqual(groups[0],byId(13).query.networkIdList.filter(k=>!excluded.includes(k)));
    assert.deepEqual(groups[1],byId(15).query.allNetworkAccounts.map(a=>a.networkId).filter(k=>!excluded.includes(k)));
    for(const id of ['xmr--0','nostr--0']) {
      assert.ok(!seen.has(id) && !groups[1].includes(id));
      const skipped=wallet.filter(c=>c.query.networkId===id).map(c=>r.rows.find(x=>x.id===c.id));
      assert.ok(skipped.length>=5);
      assert.ok(skipped.every(x=>x.status==='skipped' && x.attempts===0 && /Monero|Nostr/.test(x.reason)));
    }
    for (const id of ['evm--100','evm--1101']){
      assert.equal(seen.has(id),!absent);
      for(const g of groups) assert.equal(g.includes(id),!absent);
    }
    for(const id of [...delisted,'evm--4326']){
      assert.ok(!seen.has(id) && groups.every(g=>!g.includes(id)));
    }
    const result=await writeReport({dir,outputDir:dir,since:r.startedAt,wallet:absent,productionWallet:!absent});
    assert.deepEqual(result.missing,[]);
  }
});

test('测试环境只选部分网络时也不会请求已确认下架的链，其他链继续',async t=>{
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const dir=await mkdtemp(join(tmpdir(),'wallet-subset-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const items=[221,222,13,15,306].map(n=>({id:byId(n).id,name:byId(n).name,readOnly:true,apiModule:'wallet'}));
  const sent=[];
  const {rows}=await runDashboard({items,runId:crypto.randomUUID(),mode:'readonly',environment:'test'},{
    dir,fetchImpl:async(url,init)=>{
      sent.push(init.body??url.search);
      return Response.json(ok({balance:'0'}));
    }});
  assert.deepEqual(rows.slice(0,2).map(r=>[r.status,r.requestCount]),[['skipped',0],['skipped',0]]);
  assert.equal(sent.length,3);
  assert.ok(sent.every(s=>!s.includes('"evm--100"')&&!s.includes('"evm--1101"')));
  assert.equal(rows.at(-1).status,'passed');
});

test('手选顺序中目录之前使用已核实的测试范围，目录确认重新上架后只影响后续请求',async t=>{
  const {runDashboard}=await import('../../src/tests/api/dashboard-run.mjs');
  const dir=await mkdtemp(join(tmpdir(),'wallet-relisted-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const items=[221,11,371].map(n=>({id:byId(n).id,name:byId(n).name,readOnly:true,apiModule:'wallet'}));
  const list=networks.map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}));
  const {rows}=await runDashboard({items,runId:crypto.randomUUID(),mode:'readonly',environment:'test'},{
    dir,fetchImpl:async url=>Response.json(ok(url.pathname.endsWith('/all')?list:{balance:'0'}))
  });
  assert.deepEqual(rows.map(r=>[r.status,r.requestCount]),[['skipped',0],['passed',1],['passed',1]]);
});

test('完整目录缺项时跳过，新增、重复、非法标志和错误 EVM 范围均失败',()=>{
  const list=networks.map(n=>({id:n.networkId,name:n.name,status:'LISTED',isTestnet:false}));
  const more={...list[0],id:'evm--9999999'};
  check(byId(11),[...list].reverse(),'passed');
  for (const row of [{...more,isTestnet:true},{...more,status:'TRASH'}]) check(byId(11),[...list,row],'passed');
  check(byId(11),list.slice(1),'skipped');
  for (const bad of [[],[...list,more],[...list,list[0]],[...list,{...more,isTestnet:'false'}],
    [...list,{...more,status:'UNKNOWN'}]]) check(byId(11),bad);
  const evm=list.filter((_,i)=>networks[i].serverEvm);
  assert.equal(networks.filter(n=>n.slot<=122 && n.serverEvm).length,53);
  check(byId(12),evm,'passed');
  check(byId(12),[...evm,...delisted.filter(id=>id.startsWith('evm--')).map(id=>({...evm[0],id}))],'passed');
  check(byId(12),[...evm,list.at(-1)]);
  assert.equal(requestFor('API-WALLET-NOT-REGISTERED'),undefined);
});

test('批量地址校验拒绝漏项、范围外网络、错误链和非布尔值',()=>{
  const full=byId(13),mixed=byId(14);
  assert.deepEqual(full.query.networkIdList,networks.map(n=>n.networkId).filter(k=>k.startsWith('evm--')));
  for(const tc of [full,mixed]) {
    const data=Object.fromEntries(tc.query.networkIdList.map(k=>[k,{isValid:k.startsWith('evm--')}]));
    check(tc,data,'passed');
    check(tc,{...data,extra:{isValid:true}});
    check(tc,{...data,'evm--1':{isValid:false}});
    check(tc,{...data,'evm--1':{isValid:'true'}});
    if(tc===mixed)check(tc,{...data,'sol--101':{isValid:true}});
    delete data[tc.query.networkIdList.at(-1)];
    check(tc,data);
  }
});

test('详情地址可选，EVM 忽略大小写，Solana 严格匹配，业务错误保留数字码',()=>{
  const eth=byId(4),sol=byId(362);
  check(eth,{address:eth.query.accountAddress.toLowerCase()},'passed');
  check(sol,{balance:'0'},'passed');
  check(sol,{address:sol.query.accountAddress},'passed');
  check(sol,{address:sol.query.accountAddress.toLowerCase()});
  check(sol,{balance:'0',networkId:'evm--1'});
  check(sol,{});
  assert.match(sol.check({code:40001,message:'sensitive'}).reason,/40001/);
  assert.doesNotMatch(sol.check({code:40001,message:'sensitive'}).reason,/sensitive/);
});

test('Cardano 账户详情仅对 balance、balanceParsed 接受数字零，仍逐项核验',()=>{
  const ada=byId(322);
  assert.equal(ada.query.networkId,'ada--0');
  check(ada,{balance:0,balanceParsed:0},'passed');
  for (const key of ['balance','balanceParsed']) {
    check(ada,{[key]:0},'passed');
    check(ada,{balance:'1',balanceParsed:'0.1',[key]:0},'passed');
    for (const value of [1,-1,0.01,null,false,'','--',[],{}]) {
      check(ada,{balance:0,balanceParsed:0,[key]:value});
    }
    check(byId(4),{[key]:0});
    check(byId(362),{[key]:0});
  }
  check(ada,{balance:0,networkId:'evm--1'});
  check(ada,{balanceParsed:0,isContract:0});
  check(ada,{balance:0,txCount:-1});
  check(ada,{});
});

test('交易和 NFT 详情检查指定目标及实际网络，缺省的风险标记不会被当成零风险',()=>{
  const detail=byId(24),nft=byId(25);
  const row={tx:detail.query.txid,timestamp:10,status:'1',sends:[],receives:[]};
  check(detail,{data:row},'passed');
  for(const bad of [{tx:'wrong'},{riskLevel:-1},{riskLevel:null},{networkId:'evm--10'},{sends:[null]},{status:'9'}]) {
    check(detail,{data:{...row,...bad}});
  }
  const [collectionAddress,itemId]=nft.query.nftIds[0].split(':');
  const token={collectionAddress,itemId,metadata:{},amount:'1'};
  check(nft,[token],'passed');
  for(const bad of [{itemId:'other'},{collectionAddress:'wrong'},{networkId:'evm--10'},{amount:'-1'}])check(nft,[{...token,...bad}]);
  check(nft,[]);
  check(nft,[token,token]);
});

test('32 条账户详情按客户端请求净值且不改变地址、代币或历史请求',async()=>{
  const ids=new Set([323,324,325,327,330,331,332,333,334,335,336,337,338,339,
    341,342,343,345,346,347,348,350,351,355,356,358,359,363,365,366,369,370]
    .map(n=>byId(n).id));
  const targets=wallet.filter(tc=>Object.hasOwn(tc.query,'withNetWorth'));
  assert.deepEqual(new Set(targets.map(tc=>tc.id)),ids);
  const requests=[];
  const read=createReader(async (url,opts)=>{
    requests.push({url,opts});
    return Response.json(ok({balance:'0',balanceParsed:'0',netWorth:'0'}));
  },'production');
  for (const tc of targets) {
    const req=requestFor(tc.id);
    assert.equal(req.path,'/wallet/v1/account/get-account');
    assert.equal(req.method,'GET');
    assert.ok(Object.isFrozen(req.query));
    assert.equal(req.query.withNetWorth,true);
    const {networkId}=tc.query;
    assert.ok(req.query.accountAddress===walletSamples[networkId]);
    await assert.rejects(read(tc.id,{withNetWorth:false}),{code:'PARAMS'});
    const res=await read(tc.id);
    const {url,opts}=requests.at(-1);
    assert.equal(opts.method,'GET');
    assert.equal(opts.body,undefined);
    assert.equal(url.origin,'https://wallet.onekeycn.com');
    assert.deepEqual([...url.searchParams.keys()],['networkId','accountAddress','withNetWorth']);
    assert.equal(url.searchParams.get('withNetWorth'),'true');
    assert.ok(url.searchParams.get('accountAddress')===walletSamples[networkId]);
    assert.equal(url.searchParams.get('networkId'),networkId);
    assert.equal(tc.check(res.body,res.query).status,'passed');
  }
  assert.equal(requests.length,32);
  for(const item of group('get-account').filter(x=>!ids.has(x.id))) {
    assert.deepEqual(Object.keys(item.query).sort(),['accountAddress','networkId']);
  }
  const all=byId(15).query.allNetworkAccounts;
  assert.ok(all.every(a=>!Object.hasOwn(a,'withNetWorth')));
});

test('净值查询校验实际返回的金额，空对象、错址、错链和无效字段不能通过',()=>{
  const tc=byId(323);
  for(const data of [{netWorth:'0'},{netWorth:'12.50',balanceParsed:'0.02'},{balance:'0'}]) check(tc,data,'passed');
  for(const data of [{},{address:tc.query.accountAddress},{isContract:false},{txCount:0},
    {address:'another',netWorth:'0'},{networkId:'evm--1',netWorth:'1'},
    {netWorth:'1',balance:0},{netWorth:'2',balanceParsed:'-1'},{netWorth:'3',isContract:'false'}]) check(tc,data);
  for(const netWorth of [null,0,'','-0.1','NaN','1.2.3',true,[]]) check(tc,{netWorth,balance:'1'});
  check(byId(4),{netWorth:'0'});
  assert.equal(tc.check({code:40001,data:{balance:'0'}}).status,'failed');
});

test('只发送固定的查询样本，禁止提交自定义参数，代币标志仅出现在列表 URL',async()=>{
  let sent=0;
  const read=createReader(async (url,init)=>{
    sent++;
    assert.equal(url.origin,'https://wallet.onekeytest.com');
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.equal(init.method,'POST');
    assert.equal(url.search,url.pathname.endsWith('/token/list')?'?flag=home-token-list':'');
    assert.ok(!Object.hasOwn(JSON.parse(init.body),'flag'));
    return new Response(JSON.stringify(ok({})));
  },'test');
  for(const n of [13,15,22,23,24,25,400,700]) {
    const {id}=byId(n);
    const frozen=value=>!value||typeof value!=='object'||(Object.isFrozen(value)&&Object.values(value).every(frozen));
    assert.ok(frozen(requestFor(id)));
    await assert.rejects(read(id,{accountAddress:'override'}),{code:'PARAMS'});
    await read(id);
  }
  assert.equal(sent,8);
  assert.throws(()=>{requestFor(byId(15).id).query.allNetworkAccounts[0].networkId='evm--0';},TypeError);
});

test('代币失败响应匿名化后仍能按行找到对应余额和价格，保留重复项与缺失项',()=>{
  const keys=['A','B','C','D'].map(k=>'evm--1_' + k.repeat(42));
  const group={data:[0,1,0,2].map(i=>({$key:keys[i]})),keys:keys.join(','),
    map:{[keys[1]]:{price:'--'},[keys[0]]:{price:'1'},[keys[3]]:{price:'2'}}};
  const {body}=project({method:'POST',path:'/wallet/v1/account/token/list?flag=home-token-list',
    query:{},raw:JSON.stringify({code:0,data:{riskTokens:group}})});
  assert.ok(keys.every(key=>!body.includes(key)));
  const {data,map}=JSON.parse(body).data.riskTokens;
  assert.equal(Object.keys(map).length,3);
  assert.equal(map[data[0].$key].price,'1');
  assert.equal(map[data[1].$key].price,'--');
  assert.equal(data[0].$key,data[2].$key);
  assert.ok(!Object.hasOwn(map,data[3].$key));
});

test('Wallet 专项报告只读取本轮测试环境，严格校验请求方法、队列完整性、脱敏及阻塞原因',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wallet-report-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const raw=await runDaily('wallet',{dir,environment:'test',fetchImpl:async url=>{
    if(url.pathname.endsWith('/history/list'))return new Response('blocked',{status:403});
    return new Response(JSON.stringify({code:40001,accountAddress:'personal-address'}));
  }});
  const options={since:raw.startedAt,wallet:true,dir,outputDir:dir};
  const result=await writeReport(options);
  assert.deepEqual(result.missing,[]);
  assert.equal(result.counts.total,wallet.length);
  const skipped=wallet.filter(c=>['xmr--0','nostr--0'].includes(c.query.networkId));
  assert.equal(result.counts.blocked,wallet.length-skipped.length-raw.requests.length+1);
  const html=await readFile(result.file,'utf8');
  assert.match(html,/Wallet 多网络接口报告/);
  assert.match(html,/class="ring"/);
  assert.match(html,/服务端响应原文（脱敏）/);
  assert.match(html,/访问受限 HTTP 403/);
  assert.ok(!html.includes('personal-address')&&!html.includes(byId(2).query.accountAddress));
  await assert.rejects(writeReport({...options,market:true}),/专项报告/);
  const file=join(dir,'latest-test-wallet.json');
  for(const change of [r=>{r.rows.pop();r.summary.blocked--;},r=>{r.requests.at(-1).method='GET';},
    r=>{r.requests[0].route='API-WALLET-999';},r=>{r.requests[0].id='API-WALLET-002';},
    r=>{r.environment='production';}]) {
    const copy=structuredClone(raw);
    change(copy);
    await writeFile(file,JSON.stringify(copy));
    assert.deepEqual((await writeReport(options)).missing,['test-wallet']);
  }
});
