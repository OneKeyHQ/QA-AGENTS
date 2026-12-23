// Offline transport for the fee rows. Keep the reference configuration
// separate from the rendered receipt and introduce faults only in the latter.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {readCosmosPreview} from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';
import {fixture} from './cosmos-generation-fixture.mjs';

const senderAddress='fixture1'+'x'.repeat(32);
const recipientAddress='fixture1'+'y'.repeat(32);

// Offline only. Generate a positive amount left after the highest fee,
// including one unit and balances beyond Number.MAX_SAFE_INTEGER.
export const croTerms=fc.record({
  fee:fc.bigInt({min:1n,max:10000n}),gap:fc.bigInt({min:1n,max:200n}),
  percent:fc.bigInt({min:100n,max:200n}),multiFee:fc.boolean(),
  left:fc.oneof(fc.constantFrom(1n,2n,16n,17n),fc.bigInt({min:3n,max:100000000n}),
    fc.bigInt({min:9007199254740993n,max:9007199255740993n})),
  randomSeed:fc.integer(),
}).map(({fee,gap,percent,multiFee,left,randomSeed})=>{
  const fast=fee+gap;
  const ratio=String(percent/100n)+'.'+String(percent%100n).padStart(2,'0');
  const balance=left+((multiFee?fast:fee)*percent+99n)/100n;
  return {balance,fee,fast,ratio,multiFee,randomSeed};
});

function display(units,decimals) {
  const scale=10n**BigInt(decimals);
  const fraction=String(units%scale).padStart(decimals,'0').replace(/0+$/,'');
  return String(units/scale)+(fraction?'.'+fraction:'');
}

export function feeFixture(spec,{
  fault='normal',multiFee=true,decimals=spec.line===29?8:6,
  balance=spec.line===29?100000003n:1000000n,
  fee=spec.line===29?11n:12n,fast=14n,ratio=spec.line===29?'1.2':'1',
}={}) {
  const {line,network,token}=spec;
  assert.ok([27,29,31].includes(line));
  const base=fixture(spec,{balance,fee,fast,ratio,decimals,fault:fault==='fixed'?'fixed':undefined});
  const {config,stats,events}=base;
  Object.assign(config,{multiFee,labels:{from:['One'],to:['Two']},
    fiat:{currency:'USD',price:'1',decimals:2}});
  stats.fiats=0;
  const observations=[];
  let proof,memo,input,entered,previous,edits,switches;

  // Both fee changes and new previews go through the real passive reader.
  // No page, account, network or transaction transport is available here.
  async function read(q,changingFee) {
    let {amount,fee:shownFee}=q;
    let rendered=memo;
    if(line===27) {
      if(fault==='feeOnly' && input==='0.001') {
        shownFee=input;
        amount='0.001001';
      }
      if(fault==='principal' && changingFee && switches===2) {
        const [whole,part='']=amount.split('.');
        amount=display(BigInt(whole+part.padEnd(decimals,'0'))+1n,decimals);
      }
      if(fault==='stale' && !changingFee && edits && previous.input!==input) amount=previous.amount;
    } else if(input==='Max') {
      if(fault==='staleMax' && changingFee && switches===2 && previous.input==='Max')
        amount=previous.amount;
      if(fault==='memo' && !changingFee && edits && previous.input!=='Max')
        rendered=memo.replace('😂','');
      if(fault==='floor') {
        const [whole,part='']=ratio.split('.');
        const charge=q.level==='Fast'?fast:fee;
        amount=display(balance-charge*BigInt(whole+part)/(10n**BigInt(part.length)),decimals);
      }
    } else if(fault==='precision') {
      // Forget the last two CRO decimal places only for manually edited amounts.
      const [whole,part='']=amount.split('.');
      amount=display(BigInt(whole+part.padEnd(decimals,'0'))/100n*100n,decimals);
    }
    if(amount!==q.amount || rendered!==memo || shownFee!==q.fee) stats.faults++;
    previous={input,amount,fee:shownFee,level:q.level,memo:rendered,switches,edits};
    observations.push(previous);
    const snapshot={network,from:senderAddress,to:recipientAddress,labels:{from:['One'],to:['Two']},
      icons:['https://fixture.invalid/'+token],memo:rendered,amount:'-'+amount+' '+token,
      fee:shownFee+' '+token,level:q.level,insufficient:q.insufficient};
    return readCosmosPreview({evaluate:async()=>snapshot},
      {network,token,senderAddress,recipientAddress,proof,timeout:0});
  }
  const fields={
    ...base.fields,
    async memo(text) {
      memo=text;
      events.push('memo:'+text);
      return text;
    },
    async enter(text,mode) {
      entered=await base.fields.enter(text,mode);
      if(fault==='editableMax' && text==='Max' && stats.opens>1) {
        entered=display(balance-1n,decimals);
        stats.faults++;
      }
      input=text;
      return entered;
    },
    async fiat(text,terms) {
      assert.equal(terms.token,token);
      assert.ok(entered);
      assert.equal(text,entered);
      stats.fiats++;
      events.push('fiat:'+text);
    },
  };
  const ui={
    ...base.ui,
    async open(params) {
      const available=await base.ui.open(params);
      switches=edits=0;
      previous=entered=input=undefined;
      memo='';
      await params.writeMemo?.();
      proof=params.proof;
      if(line===29) assert.equal(proof.memo,'😂yes');
      return available;
    },
    async showPreview(params) {
      return read(await base.ui.showPreview(params),false);
    },
    async changeFee(last,target) {
      assert.ok(multiFee);
      const q=await base.ui.changeFee(last,target);
      switches++;
      return read(q,true);
    },
    async back() {
      await base.ui.back();
      entered=undefined;
      edits++;
    },
  };
  return {...base,fields,ui,observations};
}
