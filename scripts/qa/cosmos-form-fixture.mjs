// In-memory recipient and amount fields for Desktop form rows. Reuse
// the navigation fixture, but derive the displayed memo from the simulated
// editor alone. Only the real, passive preview reader receives the proof.
import assert from 'node:assert/strict';
import {readCosmosPreview} from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';
import {fixture} from './cosmos-generation-fixture.mjs';

const encoder = new TextEncoder();
const bytes = text => encoder.encode(text).length;
const senderAddress = 'fixture1'+'x'.repeat(32);
const recipientAddress = 'fixture1'+'y'.repeat(32);

export function formFixture(spec, {
  fault='normal', decimals=6, balance=10n**BigInt(decimals), ...options
}={}) {
  const {line,token,network}=spec;
  assert.ok([28,30,32,35,66,67,68,69,71].includes(line));
  const base=fixture(spec,{...options,decimals,balance,fault:fault==='fixed'?'fixed':undefined});
  const {events,stats,config}=base;
  Object.assign(config,{multiFee:false,labels:{from:['One'],to:['Two']},
    fiat:{price:'1',currency:'USD',decimals:2}});
  if(line===35) Object.assign(config,{minimum:'1',step:'1'});
  Object.assign(stats,{memoWrites:0,shortens:0,clears:0});
  const memos=[];
  let proof, note, sameRecipient, screen, previous, lastInvalid;

  function observeMemo(action) {
    assert.equal(screen,'recipient');
    const length=bytes(note);
    events.push('memo:'+action+':'+length);
    let over=length>512;
    if (fault==='extra' && line===67) {
      // Miscount non-ASCII BMP characters, while still counting emoji correctly.
      const badSize=Array.from(note).reduce((n,ch)=>n+(ch.length===2?4:1),0);
      if (over && badSize<=512) { over=false; stats.faults++; }
    }
    if (fault==='shorten' && action==='shorten' && !over) {
      over=true;
      stats.faults++;
    }
    return {text:note,over,disabled:over,sameRecipient};
  }

  async function memoEditor(reselect) {
    assert.equal(screen,'recipient');
    return {
      async write(text) {
        stats.memoWrites++;
        memos.push(text);
        note=text;
        return observeMemo('write');
      },
      async shorten() {
        assert.ok(note.endsWith('a'));
        stats.shortens++;
        note=note.slice(0,-1);
        return observeMemo('shorten');
      },
      async clear() {
        const mixed=note.includes('中') || note.includes('é');
        stats.clears++;
        note='';
        if(line!==32){
          sameRecipient=false;
          await reselect();
        }
        if (fault==='clear' && mixed) {
          sameRecipient=false;
          stats.faults++;
        }
        return observeMemo('clear');
      },
    };
  }

  const fields={
    ...base.fields, memoEditor,
    async memo(text,{overflow,reselect}) {
      const editor=await memoEditor(reselect);
      assert.equal((await editor.write(text)).disabled,overflow);
      if (overflow) {
        assert.ok((await editor.clear()).sameRecipient);
        assert.ok(!(await editor.write('a'.repeat(508)+'🚀')).disabled);
      }
      return note;
    },
    async reject(kind,text) {
      assert.equal(screen,'edit');
      const value=text==='-'?'':text;
      const insufficient=value!=='' && value!=='0';
      if (insufficient) {
        const [whole,part='']=value.split('.');
        assert.ok(part.length<=decimals && BigInt(whole+part.padEnd(decimals,'0'))>balance);
      }
      let zero=value==='0';
      if (fault==='extra' && lastInvalid==='zero' &&
          ((line===68 && value==='') || (line===69 && insufficient))) {
        zero=true;
        stats.faults++;
      }
      lastInvalid=kind;
      events.push('reject:'+kind+':'+text);
      stats.rejects++;
      return {value,zero,disabled:true,insufficient};
    },
    async enter(text,mode) {
      assert.equal(screen,'edit');
      lastInvalid=undefined;
      return base.fields.enter(text,mode);
    },
    async fiat(text,terms) {
      assert.equal(terms.token,token);
      events.push('fiat:'+text);
    },
  };
  const ui={
    ...base.ui,
    async open(params) {
      const available=await base.ui.open(params);
      note='';
      sameRecipient=true;
      previous=lastInvalid=undefined;
      screen='recipient';
      await params.writeMemo?.(async()=>{sameRecipient=true;events.push('reselect');});
      proof=params.proof;
      if (spec.memo) assert.ok(proof.memo,'Missing memo proof');
      screen='edit';
      return available;
    },
    async back() {
      await base.ui.back();
      screen='edit';
    },
    async showPreview(params) {
      assert.equal(lastInvalid,undefined,'Invalid amount reached preview');
      const q=await base.ui.showPreview(params);
      screen='preview';
      let {amount}=q;
      let rendered=note;
      if (fault==='extra' && (line===30 || line===35) && previous!==undefined && previous!==amount) {
        amount=previous;
        stats.faults++;
      }
      previous=q.amount;
      if (fault==='extra' && ((line===28 && bytes(note)===512 && note.includes('é')) ||
          (line===66 && bytes(note)===511 && note.includes('中')))) {
        rendered=Array.from(note).slice(0,-1).join('');
        stats.faults++;
      }
      const snapshot={network,from:senderAddress,to:sameRecipient?recipientAddress:senderAddress,
        labels:config.labels,icons:[config.icon],memo:rendered,amount:'-'+amount+' '+token,
        fee:q.fee+' '+token,level:q.level,insufficient:q.insufficient};
      return readCosmosPreview({evaluate:async()=>snapshot},
        {network,token,senderAddress,recipientAddress,proof,timeout:0});
    },
  };
  return {...base,fields,ui,memos};
}
