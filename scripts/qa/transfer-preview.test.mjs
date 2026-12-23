import assert from 'node:assert/strict';
import test from 'node:test';
import { execute, request } from './transfer-preview.mjs';
import { createForm } from './transfer-offline-form.mjs';
import { cases } from '../../src/tests/desktop/transfer/preview/plan.mjs';
import { toUnits } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { encodeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { verifyReceipt } from '../../src/tests/shared/transfer/generative/receipt.mjs';
import { checkHome } from '../../src/tests/shared/transfer/generative/observations.mjs';

const ids=['EVM-001','EVM-003','EVM-004','EVM-007','EVM-009','EVM-012','EVM-016','TRON-002','TRON-003'];
const args=id=>['--id','PREVIEW-'+id];
function environment(id,overrides={}) {
  const spec=cases.find(c=>c.id===id);
  const {token,feeToken,feeDecimals,networkId}=spec;
  const account=n=>encodeRecipient(spec,new Uint8Array(20).fill(n));
  const data={id,networkId,token,feeToken,source:'local reference',icon:'https://example.invalid/icon',
    decimals:token==='USDC'?6:feeDecimals,contract:token===feeToken?'':account(3),
    from:account(1),to:account(2),recipientActive:true,payer:'user',fee:'0.001',gas:'1',
    available:'1',ceiling:'0.1',minimum:'1',step:'1',fiat:{price:'2',currency:'USD',decimals:2},
    accounts:{primary:{walletName:'One',accountName:'First'},secondary:{walletName:'Two',accountName:'Second'}}};
  return {ONEKEY_BIN:'/offline/only',TRANSFER_PREVIEW_DATA:JSON.stringify({...data,...overrides})};
}

// Exercise the CLI and both command sets against an independently implemented editor.
// Never use the default session factory, even in a test that expects preflight to fail.
async function run(id,fault,seed=20261221,dom=false) {
  let form;
  const result=await execute([...args(id),'--seed',String(seed)],environment(id),spec=>{
    const t={...spec,feeBalance:spec.gas};
    form=createForm(t,{fault,dom});
    const home=()=>checkHome(form.home(),t);
    return {
      token:t.token,assetId:t.assetId,decimals:t.decimals,step:BigInt(t.step),
      open() {
        home();
        const row=form.open();
        assert.equal(row.input,'');
        return {balance:toUnits(row.balance,t.decimals)};
      },
      enter(text,mode) {
        const x=form.enter(text,mode);
        assert.equal(x.value,text);
        assert.equal(x.disabled || x.zero || x.insufficient,false);
      },
      negative:()=>form.enter('-5').value,
      reject:form.reject,
      fiat(value) { assert.equal(form.fiat().value,value); },
      observe(m) { verifyReceipt(form.preview(),{...t,amount:m.input}); return false; },
      back(value) { assert.equal(form.back().value,value); },
      cancel() { form.cancel(); home(); },
      close() { try { form.restore(); home(); } finally { form.close(); } },
    };
  });
  assert.equal(result.layer,'controlled',JSON.stringify(result));
  assert.equal(form.stats.closes,1);
  assert.equal(form.stats.opens,form.stats.cancels);
  return {result,stats:form.stats};
}

test('九项单独分流，固定和生成命令均执行，改额、返回和取消可按种子复验',async t=>{
  assert.deepEqual(cases.map(c=>c.id),ids);
  const total={fixed:0,generated:0,commands:0,previews:0,extra:0,opens:0,cancels:0};
  for (const id of ids) {
    const {result,stats}=await run(id,'normal',20261221,true);
    const {baseline:b,generation:g}=result;
    assert.equal(result.status,'passed',JSON.stringify(result));
    assert.equal(result.restored,true);
    assert.deepEqual([b.completed,g.completed],[1,2]);
    assert.deepEqual(g,(await run(id)).result.generation);
    assert.notDeepEqual(g.samples,(await run(id,'normal',7)).result.generation.samples);
    assert.ok(g.samples.every(s=>s.path.includes('preview') && s.path.at(-1)==='cancel' &&
      s.executed===s.path.length && s.state==='home'));
    assert.ok(g.samples.some(s=>s.path.includes('back')));
    if(id==='EVM-003') {
      assert.deepEqual(b.samples[0].path.slice(1,3),['type(-5)','reject(minus)']);
      assert.equal(b.samples[0].negativeReadback,'');
    }
    assert.equal(stats.previews,b.previews+g.previews);
    assert.equal(stats.fiats>0,['EVM-001','EVM-007','TRON-002'].includes(id));
    assert.doesNotMatch(JSON.stringify(result),/First|Second|0x0101|example\.invalid/);
    total.fixed+=b.completed; total.generated+=g.completed; total.commands+=g.commands;
    total.previews+=b.previews; total.extra+=g.previews; total.opens+=stats.opens; total.cancels+=stats.cancels;
  }
  t.diagnostic(JSON.stringify(total));
});

test('固定检查通过后，生成路径捕获旧本金、差一步、再次零值、错误网络、粘贴丢位及迟到报价',async()=>{
  for(const [id,fault] of [['EVM-009','stale'],['EVM-016','stale'],['EVM-003','offByOne'],
    ['TRON-003','zeroAgain'],['EVM-004','wrongNetwork'],['EVM-007','pasteLoss'],['EVM-012','lateQuote']]) {
    const {result:r,stats}=await run(id,fault);
    assert.equal(stats.faults,1,fault);
    assert.equal(r.status,'failed',fault);
    assert.equal(r.firstFailure.stage,'generated',fault);
    assert.equal(r.generation.completed,0,fault);
    assert.equal(r.generation.samples.length,1);
    assert.ok(r.generation.samples[0].current);
    assert.equal(r.generation.counterexamplePath,'0');
    assert.deepEqual(r,(await run(id,fault)).result);
  }
});
test('固定失败不执行生成路径，清理失败和中止不计通过',async()=>{
  const {result:r}=await run('TRON-002','fiatDrift');
  assert.equal(r.firstFailure.stage,'fixed');
  assert.equal(r.generation.commands,0);
  assert.equal(r.restored,true);
  const {result:bad}=await run('EVM-001','restore');
  assert.equal(bad.restored,false);
  assert.ok(bad.cleanupError && bad.status==='failed');
  let stopped=false,closed=false;
  const aborted=await execute(args('EVM-001'),environment('EVM-001'),()=>{
    stopped=true;
    return {close(){closed=true;}};
  },()=>{ if(stopped) throw Error('__STOP_REQUESTED__'); });
  assert.ok(closed && !aborted.generation.commands && !aborted.baseline.commands);
  assert.equal(aborted.status,'blocked');
});

test('不接受普通编号、混跑、非本批参考或无法核实的价格与资产，连接前即停止',async()=>{
  const id='EVM-001',env=environment(id);
  let attached=0;
  async function denied(argv,context) {
    const r=await execute(argv,context,()=>{attached++;});
    assert.equal(r.stage,'preflight',argv.join(' '));
    assert.equal(r.status,'blocked');
  }
  for(const argv of [[],['--id',id],args('TRON-001'),args('EVM-005'),args('EVM-006'),
    [...args(id),'--all'],[...args(id),...args('EVM-003')],[...args(id),'--seed','2147483648']])
    await denied(argv,env);
  await denied(args(id),{...env,ONEKEY_BIN:'relative'});
  await denied(args(id),{...env,TRANSFER_PREVIEW_DATA:'{}'});
  for(const patch of [{networkId:'evm--1'},{source:'synthetic'},{icon:'https://'},{accounts:{}},{token:'POL'},
    {to:JSON.parse(env.TRANSFER_PREVIEW_DATA).from},{to:'0x'+'0'.repeat(40)},
    {payer:'sponsor'},{fee:'0'},{step:'0'},{available:'0.1'},{ceiling:'1'},{gas:'0'},
    {fiat:null},{fiat:{price:'1.1234567891234567891',currency:'USD',decimals:2}}])
    await denied(args(id),environment(id,patch));
  for(const [key,patch] of [['EVM-004',{ceiling:'0.2'}],['EVM-009',{contract:''}],
    ['EVM-003',{available:'999999',gas:'999999'}],['TRON-002',{recipientActive:false}],
    ['TRON-003',{fee:'0'}],['EVM-007',{minimum:'2'}]])
    await denied(args(key),environment(key,patch));
  assert.equal(attached,0);
  request(args('TRON-003'),environment('TRON-003',{fee:'0',bandwidthCoversFee:true}));
  request(args('EVM-016'),environment('EVM-016',{minimum:'1000000'}));
});
