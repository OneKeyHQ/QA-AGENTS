import test from 'node:test';
import assert from 'node:assert/strict';
import { auditRecipient, controlledFields, exerciseRecipient } from './transfer-recipient.mjs';
import { recipientProfiles } from './transfer-recipient-plans.mjs';
import { recipientFaults } from './transfer-recipient-form.mjs';
import { parseArgs } from './transfer-controlled.mjs';
import { blocked } from '../../src/tests/shared/transfer/generative/amounts.mjs';
import { normalizeRecipient, verifyRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';

const byId = id => recipientProfiles.find(t => t.id === id);
const atom = byId('COSMOS-L28');
const seed = 20261221;

test('recipient catalog has its own exact CLI selection and never falls back to another mode', async () => {
  for (const argv of [['--fields','--fields'],['--id',atom.id],['--fields','--id','COSMOS-L29'],
    ['--fields','--id','TRON-003,EVM-007'],['--fields','--id','EVM-002'],
    ['--fields','--submit'],['--fields','--seed','1e2'],['--fields','--id','--fields']])
    assert.throws(() => parseArgs(argv),{blocked:true});
  assert.deepEqual(parseArgs(['--id',atom.id,'--fields','--seed','0']),{fields:true,id:atom.id,seed:0});
  await assert.rejects(controlledFields({id:'*'}),{blocked:true});
  await assert.rejects(exerciseRecipient({...atom, chain:'evm'}),{blocked:true});
  assert.deepEqual(recipientProfiles.map(t=>t.id),['COSMOS-L27','COSMOS-L28','COSMOS-L33',
    'COSMOS-L66','COSMOS-L67','COSMOS-L71','EVM-001','EVM-003','EVM-004','EVM-007','TRON-002','TRON-003']);
});

test('all recipient readings and Polygon amount and target agree in DOM, memory and single-row runs', async () => {
  const local = await controlledFields();
  const memory = await controlledFields({dom:false});
  assert.ok(local.passed && memory.passed);
  assert.equal(local.rowResults.length,12);
  for (const [i,row] of local.rowResults.entries()) {
    assert.deepEqual(row,{...memory.rowResults[i], layer:'local-dom'});
    assert.ok(auditRecipient(JSON.parse(JSON.stringify(row)),byId(row.id),seed));
    const only = await controlledFields({id:row.id,dom:false});
    assert.deepEqual(only.rowResults,[memory.rowResults[i]]);
    if (row.id !== 'EVM-007') {
      assert.equal(only.advanced,undefined);
      continue;
    }
    assert.deepEqual(only.advanced,local.advanced);
    const receipt = row.context.generation.samples[0].observations.find(e=>e.cmd.op==='preview').actual.receipt;
    for (const s of only.advanced.context.generation.samples) {
      for (const {actual} of s.observations) {
        assert.equal(actual.to,receipt.to);
        assert.equal(actual.amount,receipt.amount);
      }
    }
  }
});

test('32 extra seeds require error recovery, A to B to A, late delivery and re-entry on every profile', async () => {
  let samples=0;
  for (let n=0;n<32;n++) {
    const suite = await controlledFields({dom:false,seed:n});
    assert.equal(suite.passed,true);
    for (const row of suite.rowResults) {
      const {generation,rules} = row.context;
      const [first,second] = generation.samples.map(s=>s.observations);
      samples += generation.completed;
      const [a,b,again] = first.filter(e=>e.cmd.op==='preview').map(e=>e.actual.receipt.to);
      assert.notEqual(a,b);
      assert.equal(again,a);
      if (rules.chain === 'evm') {
        assert.equal(a.slice(0,6),b.slice(0,6));
        assert.equal(a.slice(-4),b.slice(-4));
      }
      const kinds = first.filter(e=>e.cmd.op==='address').map(e=>e.cmd.kind);
      for (const kind of ['short','long','invisible','ellipsized','clear','checksum'])
        assert.ok(kinds.includes(kind));
      assert.equal(kinds.includes('self'),rules.chain==='tron');
      for (const events of [first,second]) {
        assert.ok(events.some(e=>e.cmd.op==='tryNext'));
        const pending = events.findIndex(e=>e.cmd.op==='lookup');
        const resolved = events.findIndex(e=>e.cmd.op==='resolve');
        assert.ok(pending>0 && resolved>pending);
        assert.notEqual(events[pending].actual.to,events[resolved].actual.to);
        for (const {cmd,actual} of events) {
          if (cmd.op==='tryNext') assert.ok(actual.disabled && actual.screen==='recipient');
          if (cmd.op==='address') assert.equal(actual.to,cmd.normalized);
        }
      }
      assert.match(second.map(e=>e.cmd.op).join(' '), /cancel open address resolve/);
      if (rules.chain==='cosmos') {
        const writes = second.filter(e=>e.cmd.op==='memo');
        for (const size of [0,511,512,513]) assert.ok(writes.some(e=>e.actual.bytes===size));
        assert.deepEqual(second.filter(e=>e.cmd.op==='erase').map(e=>e.actual.bytes),[511,512,509]);
        assert.match(second.map(e=>e.cmd.op).join(' '),/address tryNext memo tryNext address preview/);
        const notes = second.filter(e=>e.cmd.op==='preview').map(e=>e.actual.receipt.memo);
        assert.match(notes[0],/^\d{5}$/);
        assert.equal(Buffer.byteLength(notes[1]),512);
        assert.equal(notes[2],'');
        assert.match(notes[3],/^改\d{5}$/);
      } else {
        assert.ok(second.every(e=>e.cmd.op!=='memo' && !e.actual.memoVisible));
      }
    }
  }
  assert.equal(samples,768);
});

test('synthetic faults must fail on the reading, missing evidence blocks, and cleanup always runs',async () => {
  for (const fault of recipientFaults) {
    const t = fault==='selfEnabled' ? byId('TRON-002') : fault==='unsupportedMemo' ? byId('EVM-001') : atom;
    const r = await exerciseRecipient(t,{fault});
    assert.equal(r.status,fault.startsWith('missing')?'blocked':'failed',fault);
    assert.ok(r.firstFailure && r.firstFailure.phase!=='evidence');
    assert.equal(r.cleanup.faults,1);
    assert.equal(r.cleanup.closed,true);
    assert.deepEqual(await exerciseRecipient(t,{fault,dom:true}), {...r,layer:'local-dom'});
    if (r.firstFailure.phase==='generated') {
      assert.match(r.context.generation.counterexamplePath,/^\d+$/);
      assert.deepEqual(await exerciseRecipient(t,{fault}),r);
    }
  }
  let calls = 0;
  const stopped = await exerciseRecipient(atom,{stop(){ if (++calls === 17) throw blocked('停止'); }});
  assert.equal(calls,17);
  assert.equal(stopped.status,'blocked');
  assert.equal(stopped.context.generation.completed,0);
  assert.ok(stopped.cleanup.closed);
});

test('seed replay rejects missing or altered commands, controls, Memo, identities and cleanup', async () => {
  const row = await exerciseRecipient(atom);
  const s = r=>r.context.generation.samples[1];
  const receipt = r=>s(r).observations.find(e=>e.actual.receipt?.memo==='').actual.receipt;
  for (const change of [
    r=>{r.context.generation.completed=1;}, r=>{r.cleanup.closed=false;},
    r=>{s(r).observations[2].cmd.op='back';}, r=>{s(r).path.pop();},
    r=>{s(r).observations.splice(4,1);}, r=>{delete s(r).observations[0].actual.disabled;},
    r=>{s(r).observations[0].actual.memoVisible=false;}, r=>{r.status='failed';},
    r=>{delete receipt(r).memo;}, r=>{receipt(r).memo='上一次';}, r=>{receipt(r).to=atom.from;},
    r=>{receipt(r).amount='0';}, r=>{r.context.rules.fee='0';},
  ]) {
    const bad = structuredClone(row);
    change(bad);
    assert.throws(()=>auditRecipient(bad,atom,seed),e=>e instanceof Error && !(e instanceof TypeError));
  }
  assert.throws(()=>auditRecipient(row,atom,seed+1),{blocked:true});
});

test('only full addresses and literal Memo values can pass, aliases are normalized independently',()=>{
  const snapshot = {to:atom.to, from:atom.from, memo:''};
  assert.throws(()=>verifyRecipient({...snapshot,to:atom.to.slice(0,6)+'…'+atom.to.slice(-4)},snapshot),{blocked:true});
  assert.throws(()=>verifyRecipient({...snapshot,memo:' '},snapshot),/备注/);
  assert.throws(()=>verifyRecipient({...snapshot,memo:'é'},{...snapshot,memo:'e\u0301'}),/备注/);
  assert.equal(normalizeRecipient(atom,byId('COSMOS-L27').to),null);
  const evm = byId('EVM-001');
  const known = '0x5AEDA56215b167893e80B4fE645BA6d5Bab767DE';
  assert.equal(normalizeRecipient(evm,known),known.toLowerCase());
  assert.equal(normalizeRecipient(evm,known.replace('A','a')),null);
  for(const t of [atom,evm,byId('TRON-002')]) {
    for(const str of [' ', '0', null, '１', 'a'.repeat(2048), t.to+' ', '\n'+t.to])
      assert.equal(normalizeRecipient(t,str),null);
  }
});
