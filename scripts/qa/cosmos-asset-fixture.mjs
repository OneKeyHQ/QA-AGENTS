// A single in-memory recipient / amount / preview session for the three
// conditional rows. Keep the rendered values independent of the model's proof.
import assert from 'node:assert/strict';
import {readCosmosPreview} from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';

const senderAddress='fixture1'+'x'.repeat(32);
const recipientAddress='fixture1'+'y'.repeat(32);
const iconFor=token=>'https://fixture.invalid/'+token;
const labels=()=>({from:['One'],to:['Two']});

function units(text) {
  assert.match(text,/^\d+(?:\.\d{1,6})?$/);
  const [whole,part='']=text.split('.');
  return BigInt(whole+part.padEnd(6,'0'));
}
function display(value) {
  assert.ok(value>=0n);
  const digits=String(value).padStart(7,'0');
  return (digits.slice(0,-6)+'.'+digits.slice(-6)).replace(/\.?0+$/,'');
}
function estimateUsd(value,price) {
  const [whole,part='']=price.split('.');
  const numerator=value*BigInt(whole+part);
  const scale=10n**BigInt(4+part.length);
  if(numerator<scale) return '<$0.01';
  let cents=numerator/scale;
  if(2n*(numerator%scale)>=scale) cents++;
  return '$'+String(cents/100n)+'.'+String(cents%100n).padStart(2,'0');
}

export function assetFixture(spec,{
  fault='normal',price='1',multiFee=false,balance=1000000n,gas=2000000n,fee=12n,fast=14n,
}={}) {
  const {line,network}=spec;
  assert.ok([31,33,37].includes(line));
  const charges={Normal:fee,Fast:fast};
  const balances={[spec.token]:display(balance),...(line===33?{OSMO:display(gas)}:{})};
  const feeSymbol=line===33?'OSMO':spec.token;
  const reference=token=>({
    source:'synthetic asset fixture',icon:iconFor(token),labels:labels(),decimals:6,
    feeToken:feeSymbol,feeDecimals:6,ratio:'1',available:balances[token],multiFee,
    fiat:{currency:'USD',price,decimals:2},quotes:{Normal:display(fee),Fast:display(fast)},
    referenceFee:display(fee),
  });
  const observations=[],events=[];
  const stats={opens:0,previews:0,changes:0,backs:0,cancels:0,starts:0,ends:0,
    faults:0,fiats:0,memos:0,switches:0};
  let screen='home',auditing=false,previous,form;
  const requireScreen=expected=>assert.equal(screen,expected);
  const snapshot=()=>({balances:{...balances},
    exact:Object.fromEntries(Object.keys(balances).map(token=>[token,true]))});

  async function read(onReady) {
    const {token,input,level,proof,estimate}=form;
    const cost=charges[level];
    const expected=input==='Max'?units(balances[token])-cost:units(input);
    const switched=previous && previous.token!==token;
    let amount=display(expected),memo=form.memo,icon=iconFor(token),feeToken=feeSymbol;
    if(fault==='fixed' && !observations.length) amount=display(expected-1n);
    if(line===33 && switched) {
      if(fault==='icon') icon=iconFor(previous.token);
      if(fault==='memo') memo=previous.memo;
      if(fault==='fee' && token==='ATOM') feeToken='ATOM';
    }
    if(line===37) {
      if(fault==='zero' && expected===1n) amount='0';
      if(fault==='stale' && form.priorAmount) amount=form.priorAmount;
      if(fault==='threshold' && expected===10000n) amount=display(expected-1n);
    }
    if(units(amount)!==expected || memo!==form.memo || icon!==iconFor(token) || feeToken!==feeSymbol)
      stats.faults++;
    const feeText=display(cost);
    observations.push({token,input,amount,memo,icon,feeToken,fee:feeText,level,estimate});
    const rendered={network,from:senderAddress,to:recipientAddress,labels:labels(),icons:[icon],
      memo,amount:'-'+amount+' '+token,fee:feeText+' '+feeToken,level,
      insufficient:cost+(token===feeSymbol?expected:0n)>units(balances[feeSymbol])};
    return readCosmosPreview({evaluate:async()=>rendered},
      {token,network,feeToken:feeSymbol,senderAddress,recipientAddress,proof,timeout:0,onReady});
  }

  const ui={
    async home(){requireScreen('home');},
    async open({token=spec.token,fresh=false,writeMemo,proof,onSend}={}) {
      requireScreen('home');
      assert.ok(auditing && Object.hasOwn(balances,token));
      onSend?.();
      screen='recipient';
      form={token,proof,level:'Normal',memo:'',input:undefined};
      stats.opens++;
      if(previous && previous.token!==token) stats.switches++;
      events.push('open:'+token);
      await writeMemo?.();
      screen='edit';
      if(fresh) assert.equal(form.input,undefined);
      return balances[token];
    },
    async showPreview({onPreview,onReady}={}) {
      requireScreen('edit');
      assert.ok(form.input);
      onPreview?.();
      screen='preview';
      stats.previews++;
      events.push('preview');
      return read(onReady);
    },
    async changeFee(last,target) {
      requireScreen('preview');
      assert.ok(multiFee && last.level===form.level);
      form.level=target??(form.level==='Normal'?'Fast':'Normal');
      assert.ok(Object.hasOwn(charges,form.level));
      events.push('fee:'+form.level);
      stats.changes++;
      return read();
    },
    async back() {
      requireScreen('preview');
      form.priorAmount=observations.at(-1).amount;
      screen='edit';
      stats.backs++;
      events.push('back');
    },
    async cancel() {
      assert.notEqual(screen,'home');
      previous=form;
      screen='home';
      stats.cancels++;
      events.push('cancel');
    },
    async restore(){if(screen!=='home') await ui.cancel();events.push('restore');},
  };
  const fields={
    async memo(text,{fresh=false}={}) {
      requireScreen('recipient');
      if(fresh) assert.equal(form.memo,'');
      form.memo=text;
      stats.memos++;
      events.push('memo:'+text);
      return text;
    },
    async enter(text,method='type') {
      requireScreen('edit');
      assert.ok(method==='type' || method==='paste');
      const available=units(balances[form.token]);
      const value=text==='Max'?available:units(text);
      assert.ok(value>0n && value<=available);
      form.input=text;
      form.estimate=undefined;
      events.push('enter:'+method+':'+text);
      return display(value);
    },
    async fiat(text,terms) {
      requireScreen('edit');
      assert.equal(terms.token,form.token);
      const value=form.input==='Max'?units(balances[form.token]):units(form.input);
      assert.equal(units(text),value);
      form.estimate=estimateUsd(value,terms.price);
      if(line===37 && fault==='small' && value===9999n && /^1(?:\.0+)?$/.test(price)) {
        form.estimate=form.estimate.slice(1);
        stats.faults++;
      }
      stats.fiats++;
      events.push('fiat:'+form.token+':'+text+':'+form.estimate);
      return form.estimate;
    },
    async clean(){events.push('clean');},
  };
  return {ui,fields,events,observations,stats,config:reference(spec.token),
    nativeConfig:line===33?reference('OSMO'):undefined,now:()=>events.length,
    async prepare(){requireScreen('home');events.push('prepare');},
    async restoreNetwork(){requireScreen('home');events.push('restoreNetwork');},
    audit:{
      async begin(){
        requireScreen('home');assert.ok(!auditing);
        auditing=true;stats.starts++;events.push('begin');return snapshot();
      },
      async end(){
        requireScreen('home');assert.ok(auditing);
        auditing=false;stats.ends++;events.push('end');return snapshot();
      },
      async readBalances(){requireScreen('home');return snapshot();},
      async check(){assert.ok(!auditing);},
      async close(){events.push('close');},
    },
  };
}
