import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = new URL('../../src/tests/',import.meta.url);
const dir = 'desktop/transfer/cosmos/';
const recipient = 'akash1'+'x'.repeat(38);
const sender = 'akash1'+'y'.repeat(38);
const makePage = (amount, {network='Akash',token='AKT',fee='0.001',balance='1'}={}) => {
  const dom = new JSDOM(`<section data-testid="APP-Modal-Screen">
    <div><span>Available</span><div><span>${balance}</span><span>${token}</span></div><button data-testid="send-max-button">Max</button></div>
    <div data-testid="tx-confirmation-body">
      <div data-testid="transfer-tx-amount">-${amount} ${token}</div>
      <div data-testid="transfer-tx-action">
        <div><span>From</span><span>${sender}</span></div>
        <div><span>To</span><span>${recipient}</span></div>
        <div><span>Network</span><span>${network}</span></div>
      </div>
    </div>
    <div data-testid="send-fee-container">Fee ${fee} ${token}</div>
    <button data-testid="page-footer-confirm">Confirm</button>
  </section>`,{runScripts:'outside-only'});
  const {window} = dom;
  window.HTMLElement.prototype.getBoundingClientRect = () => ({width:50,height:30,right:50,bottom:30});
  return {evaluate: async fn => window.eval('('+fn+')')(),close:()=>window.close()};
};

test('传统入口读取实际转出行，手续费里出现目标金额仍必须拦截错额',async()=>{
  const {preparePreviewCheck} = await import(new URL(dir+'preview-guard.mjs',base));
  for(const amount of ['0.002','0.001']){
    const page=makePage(amount);
    try {
      const check=await preparePreviewCheck(page,{id:'COSMOS-001',amount:'0.001',token:'AKT',network:'Akash'},recipient,sender);
      if(amount==='0.002') await assert.rejects(check,{expected:'0.001',actual:'0.002'});
      else await check();
    } finally {page.close();}
  }
});

test('原有 CRO 与 JUNO Max 按不同精度核对，未给预留口径、错一单位均停止',async t=>{
  const {preparePreviewCheck}=await import(new URL(dir+'preview-guard.mjs',base));
  const saved=process.env.COSMOS_PREVIEW_TERMS;
  t.after(()=>{
    if (saved===undefined) delete process.env.COSMOS_PREVIEW_TERMS;
    else process.env.COSMOS_PREVIEW_TERMS=saved;
  });
  for(const [id,token,network,decimals] of [['COSMOS-003','CRO','Cronos POS Chain',8],['COSMOS-005','JUNO','Juno',6]]) {
    const value=n=>'0.'+String(n).padStart(decimals,'0');
    const settings={token,network,fee:value(12),balance:value(20)};
    const transfer={id,network,token,amount:'Max'};
    for(const n of [7,8,9]){
      const page=makePage(value(n),settings);
      try {
        const check=await preparePreviewCheck(page,transfer,recipient,sender);
        process.env.COSMOS_PREVIEW_TERMS='{}';
        await assert.rejects(check,{blocked:true});
        process.env.COSMOS_PREVIEW_TERMS=JSON.stringify({[token]:{source:'fixture',ratio:'1',decimals}});
        if(n===8) await check();
        else await assert.rejects(check,{expected:value(8),actual:value(n)});
      } finally { page.close(); }
    }
  }
});

test('按钱包和完整账户名核对双向地址，排除相似名称，重复或发送地址不符时阻止继续', async t=>{
  const {readAccountRows}=await import(new URL(dir+'preview-ui.mjs',base));
  const {preparePreviewCheck,selectVerifiedRecipient}=await import(new URL(dir+'preview-guard.mjs',base));
  const item=(label,address)=>'<button data-testid="send-recipient-item-'+address+'"><span>'+label+'</span></button>';
  const title=name=>'<div data-testid="send-recipient-quick-wallet-toggle">'+name+'</div>';
  const other='akash1'+'z'.repeat(38);
  const {window}=new JSDOM(title('Other')+item('Account 1',other)+title('QA')+
    item('Account 10',other)+item('Account 2',sender)+item('Account 1',recipient),{runScripts:'outside-only'});
  t.after(()=>window.close());
  window.HTMLElement.prototype.getBoundingClientRect=()=>({width:100});
  const account=n=>({walletName:'QA',accountName:'Account '+n,source:'runtime-config'});
  const clicks=[];
  const form={
    locator:selector=>({click:async()=>clicks.push(selector)}),
    evaluate:async(fn,args)=>window.eval('('+fn+')')(window.document.body,args),
  };
  assert.equal(typeof readAccountRows,'function');
  const choose=()=>selectVerifiedRecipient({locator:()=>form},{sender:'2',recipient:'1'},account);
  assert.equal((await choose()).address,recipient);
  assert.ok(clicks.at(-1).includes(recipient));
  window.document.body.insertAdjacentHTML('beforeend',item('Account 1',other));
  await assert.rejects(choose,{blocked:true});
  assert.equal(clicks.filter(s=>s.includes('send-recipient-item-')).length,1);
  const page=makePage('0.001');
  t.after(page.close);
  const check=await preparePreviewCheck(page,{amount:'0.001',network:'Akash',token:'AKT'},recipient,other);
  await assert.rejects(check,/发送账户/);
});

// Exercise the actual factory with navigational I/O replaced in a temp tree.
// No wallet helpers, CDP or submit API are available to the fixture.
test('预览失败和缺证据时，正式调用链不触发确认或自动换账户',async t=>{
  const root=mkdtempSync(join(tmpdir(),'cosmos-gate-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file='shared/transfer/cosmos/transfer.mjs';
  mkdirSync(join(root,'shared/transfer/cosmos'),{recursive:true});
  mkdirSync(join(root,'helpers'));
  writeFileSync(join(root,file),readFileSync(new URL(file,base)));
  writeFileSync(join(root,'helpers/constants.mjs'),'export const sleep=async()=>{}');
  writeFileSync(join(root,'helpers/components.mjs'),'export * from '+JSON.stringify(new URL('helpers/components.mjs',base).href));
  writeFileSync(join(root,'helpers/index.mjs'),`
    const noop=async()=>{};
    export {noop as closeAllModals,noop as dismissOverlays,noop as handlePasswordPromptIfPresent,
            noop as dismissErrorDialogs,noop as switchNetwork};
    export async function switchAccount(p) { p.switched++ }
  `);
  writeFileSync(join(root,'helpers/transfer.mjs'),`
    const noop=async()=>{};
    export {noop as openSendForm,noop as enterAmount,noop as enterMemo,noop as checkInsufficientBalance,
      noop as recoverAfterCancel,noop as ensureSingleNetworkMode,noop as verifyFiatToggle,noop as verifyHistoryRecord};
    export const hasBalance=async()=>true;
    export const selectRecipientFromContacts=async()=>({address:'fixture'});
  `);
  const {createCosmosTransferTests}=await import(pathToFileURL(join(root,file)));
  for(const kind of ['mismatch','blocked','lateError']){
    const blocked=kind==='blocked';
    const page={switched:0,advanced:0,submitted:0,
      locator(){return this},last(){return this},filter(){return this},
      async count(){return 2-this.advanced},async textContent(){return 'Next'},
      async boundingBox(){return {x:0,y:0,width:50,height:10}},
      async click(){
        this.advanced++;
        if (this.advanced===3) throw Error('insufficient after third click sentinel');
      },
      async screenshot(){},async evaluate(){return 'ready'},
      mouse:{click:async()=>{page.advanced++}}};
    const {testCases}=createCosmosTransferTests({
      prefix:'COSMOS',password:'fixture',goToWallet:async()=>{},
      selectVerifiedRecipient:async()=>({address:recipient,senderAddress:sender}),
      preparePreviewCheck:async()=>async()=>{
        if(kind==='lateError') return 'valid';
        throw Object.assign(Error('sentinel'),{blocked});
      },
    });
    assert.equal(testCases.length,12);
    const result=await testCases[0].fn(page);
    assert.equal(page.switched,1);
    assert.equal(page.advanced,kind==='lateError'?3:2);
    assert.equal(result.status,blocked?'skipped':'failed');
    assert.ok(result.steps.at(-1).detail.includes('sentinel'));
  }
});
