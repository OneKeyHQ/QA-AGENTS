// Run the same chapter code as Desktop, using only the in-memory transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chapters,runChapter} from '../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs';
import {generationOptions,snapshotSchedule} from '../../src/tests/desktop/transfer/cosmos/preview-generative.mjs';
import {redactExecutionValue} from '../../src/tests/helpers/execution-policy.mjs';
import {blocked} from '../../src/tests/shared/transfer/cosmos/checks.mjs';
import {fixture} from './cosmos-generation-fixture.mjs';

const lines=[45,46,47,48,56,57,58,70];
const fixed=[4,3,3,2,2,2,2,1];
const defaults={randomSeed:20261221,runs:2};
async function one(line, init={},options=defaults,amend=()=>{},stop=()=>{}) {
  const chapter=chapters.find(c=>c.rows.some(r=>r.line===line));
  const key='L'+line;
  let driver;
  const result=await runChapter(chapter.id,spec=>{
    assert.equal(spec.line,line);
    driver=fixture(spec,init);
    amend(driver);
    return driver;
  },stop,[key],options);
  const row=result.rowResults.find(r=>r.ids[0]===key);
  // A selected row is not proof that the other rows in its chapter passed.
  assert.notEqual(result.status,'passed');
  return {driver,row,result,record:result.context.generation?.[key]};
}

test('eight fixed examples run first, followed by actual model commands with independent observations',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const [index,line] of lines.entries()) {
    const {driver,row,record}=await one(line);
    assert.equal(row.status,'passed',row.missing);
    assert.equal(record.fixedPreviews,fixed[index]);
    assert.equal(record.completed,2);
    assert.equal(record.samples.length,2);
    assert.equal(record.commands,record.samples.reduce((n,s)=>n+s.path.length,0));
    assert.equal(record.previews+record.fixedPreviews,driver.stats.previews+driver.stats.changes);
    assert.ok(record.samples.every(s=>s.executed===s.path.length && s.state==='home' &&
      s.path.includes('preview') && s.path.at(-1)==='cancel'));
    assert.equal(driver.stats.starts,driver.stats.ends);
    assert.equal(driver.stats.opens,driver.stats.cancels);
    assert.deepEqual(JSON.parse(JSON.stringify(redactExecutionValue(record))),record);
    assert.ok(row.detail.includes('随机种子 20261221'));
  }
});

test('generated-only faults fail on the first divergent command without UI retries, then clean up',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of lines) {
    const {driver,row,record,result}=await one(line,{fault:'extra'});
    assert.equal(row.status,'failed','L'+line+' '+row.missing);
    assert.equal(record.completed,0);
    assert.equal(record.samples.length,1);
    assert.ok(record.samples[0].current);
    assert.equal(record.counterexamplePath,'0');
    assert.equal(driver.stats.faults,1);
    assert.equal(result.reason,row.missing);
    assert.equal(result.fatalRestore,false);
    assert.equal(driver.stats.starts,driver.stats.ends);
    assert.equal(driver.stats.opens,driver.stats.cancels);
    assert.deepEqual(driver.events.slice(-3),['clean','restoreNetwork','close']);
  }
});

test('fixed failures and invalid budgets stop before generating or touching another row',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of lines) {
    const {row,record}=await one(line,{fault:'fixed'});
    assert.equal(row.status,'failed');
    assert.equal(record.samples.length,0);
  }
  for(const opt of [{runs:0},{runs:5},{runs:'1.5'},{randomSeed:'NaN'},{randomSeed:2147483648}]) {
    const {row,driver}=await one(48,{},{...defaults,...opt});
    assert.equal(row.status,'skipped');
    assert.equal(driver,undefined);
  }
});

test('same seed reproduces a failure and distinct seeds exercise new values and action order',async t=>{
  t.mock.method(console,'log',()=>{});
  const a=await one(47,{fault:'extra'}),b=await one(47,{fault:'extra'});
  assert.deepEqual(a.record,b.record);
  assert.deepEqual(a.driver.events,b.driver.events);
  const combinations=new Set(),orders=new Set();
  for(const randomSeed of [-2147483648,0,1,7,42,20261221,2147483647]){
    const {record,row}=await one(45,{},{randomSeed,runs:3});
    assert.equal(row.status,'passed',row.missing);
    for(const {path} of record.samples) {
      combinations.add(path.join(' '));
      orders.add(path.map(s=>s.split('(')[0]).join(' '));
    }
  }
  assert.ok(combinations.size>10);
  assert.ok(orders.size>=3);
});

test('model rejects a wrong second-edit tier quote even with correct displayed principal',async()=>{
  const {row,record}=await one(47,{},defaults,d=>{
    const show=d.ui.showPreview;
    d.ui.showPreview=async opt=>{
      const q=await show(opt);
      return d.stats.backs===3?{...q,fee:'0.000009'}:q;
    };
  });
  assert.equal(row.status,'failed');
  assert.match(row.missing,/模型预期与当前档位费用不符/);
  assert.equal(record.samples[0].current,'preview');
});

test('external snapshot schedule matches executed commands, including fractional reserves and 18 digit IBC precision',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of [57,58]) for(const randomSeed of [7,20261221]){
    const opt={randomSeed,runs:4};
    // 11 * 1.2 rounded up is 14.
    const {row,driver}=await one(line,{fee:11n,ratio:'1.2',decimals:18,balance:10n**20n+1n},opt);
    assert.equal(row.status,'passed',row.missing);
    const offsets=snapshotSchedule(line,14n,opt);
    assert.deepEqual(driver.events.filter(s=>s.startsWith('snapshot:')),offsets.map(n=>'snapshot:'+(14+n)));
    assert.ok(offsets.every(n=>14+n>0));
  }
  assert.throws(()=>snapshotSchedule(58,2n,defaults),{blocked:true});
  const result=await one(58,{fee:2n});
  assert.equal(result.row.status,'skipped');
  assert.equal(result.record.completed,0);
  assert.equal(result.driver.stats.snapshots,2);
});

test('missing generated snapshots, principal drift and a too-small input domain are blocked, never counted',async t=>{
  t.mock.method(console,'log',()=>{});
  const missing=await one(57,{},defaults,d=>{
    const wait=d.waitSnapshot;
    d.waitSnapshot=units=>{
      if(d.stats.snapshots>=2) throw blocked('缺少下一份预置快照');
      return wait(units);
    };
  });
  assert.equal(missing.row.status,'skipped');
  assert.equal(missing.record.completed,0);
  assert.match(missing.row.missing,/缺少下一份/);
  const changed=await one(58,{},defaults,d=>{
    const open=d.ui.open;
    d.ui.open=async opt=>{
      const v=await open(opt);
      return d.stats.opens>=3?'0.999999':v;
    };
  });
  assert.equal(changed.row.status,'skipped');
  assert.equal(changed.record.completed,0);
  const small=await one(45,{balance:15n});
  assert.equal(small.row.status,'skipped');
  assert.equal(small.record.fixedPreviews,4);
  assert.equal(small.record.samples.length,0);
});

test('stop during an extended preview releases listeners without another click, failure or shrink',async()=>{
  let stopped=false,session;
  await assert.rejects(one(46,{},defaults,d=>{
    session=d;
    const toggle=d.ui.changeFee;
    d.ui.changeFee=async(...args)=>{
      const q=await toggle(...args);
      if(d.stats.changes===3) stopped=true;
      return q;
    };
  },()=>{if(stopped) throw Error('__STOP_REQUESTED__');}),/__STOP_REQUESTED__/);
  assert.equal(session.stats.changes,3);
  assert.deepEqual(session.events.slice(-3),['fee:Fast','clean','close']);
});

test('a failed recovery after a generated fault halts the chapter with both causes',async()=>{
  let created=0;
  const result=await runChapter('COSMOS-PREVIEW-002',spec=>{
    created++;
    const driver=fixture(spec,{fault:'extra'});
    driver.restoreNetwork=async()=>{throw Error('原网络恢复失败');};
    return driver;
  },()=>{},undefined,defaults);
  assert.equal(created,1);
  assert.equal(result.fatalRestore,true);
  assert.equal(result.status,'failed');
  assert.match(result.rowResults[0].missing,/金额不一致.*原网络恢复失败/);
  assert.ok(result.rowResults.slice(1).every(r=>r.status==='skipped'));
});

test('approved budget and explicit seed are separated from credentials in reports',()=>{
  const config=generationOptions(45,{randomSeed:'0',runs:'1'});
  assert.equal(config.randomSeed,0);
  assert.equal(config.planned,1);
  assert.notEqual(config.rowSeed,generationOptions(46,{randomSeed:0,runs:1}).rowSeed);
  assert.equal(redactExecutionValue(config).randomSeed,0);
});
