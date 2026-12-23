// Same runChapter as the Desktop runner with a local in-memory transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chapters,runChapter} from '../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs';
import {redactExecutionValue} from '../../src/tests/helpers/execution-policy.mjs';
import {formFixture} from './cosmos-form-fixture.mjs';

const lines=[28,30,32,35,66,67,68,69,71];
async function one(line,{randomSeed=20261221,runs=2,change=()=>{},...options}={}) {
  const key='L'+line;
  const chapter=chapters.find(c=>c.rows.some(r=>r.line===line));
  let driver;
  const result=await runChapter(chapter.id,spec=>{
    driver=formFixture(spec,options);
    change(driver);
    return driver;
  },()=>{},[key],{randomSeed,runs});
  const row=result.rowResults.find(r=>r.ids[0]===key);
  assert.notEqual(result.status,'passed');
  assert.equal(result.fatalRestore,false);
  const {stats,events}=driver;
  assert.equal(stats.starts,stats.ends);
  assert.equal(stats.opens,stats.cancels);
  assert.deepEqual(events.slice(-3),['clean','restoreNetwork','close']);
  return {driver,row,record:result.context.generation[key]};
}

test('form rows retain fixed examples, then execute all generated steps and restore home',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of lines){
    const {row,driver,record}=await one(line);
    assert.equal(row.status,'passed',row.missing);
    assert.equal(record.fixedPreviews,line===30?2:1);
    assert.equal(record.completed,2);
    assert.equal(record.samples.length,2);
    assert.equal(record.commands,record.samples.reduce((n,s)=>n+s.path.length,0));
    assert.equal(record.previews+record.fixedPreviews,driver.stats.previews);
    assert.equal(driver.stats.opens,3);
    for(const sample of record.samples){
      assert.equal(sample.state,'home');
      assert.equal(sample.executed,sample.path.length);
      assert.equal(sample.path.at(-1),'cancel');
      if([28,32,66,67,71].includes(line)){
        assert.equal(sample.memo.state,'valid');
        assert.equal(sample.memo.executed,sample.memo.path.length);
      }
    }
    if(record.memoCommands) {
      assert.equal(record.memoCommands,record.samples.reduce((n,s)=>n+s.memo.executed,0));
      assert.match(row.detail,/备注命令/);
    }
    assert.deepEqual(redactExecutionValue(record),record);
    assert.doesNotMatch(JSON.stringify(record),/fixture1|test-account/);
  }
});

test('multi-fee chapters keep the extra fixed quote checks, fiat conversion and accurate evidence',async()=>{
  for(const line of [28,30,32,35]){
    const {row,driver,record}=await one(line,{change:d=>{d.config.multiFee=true;}});
    assert.equal(row.status,'passed',row.missing);
    assert.equal(record.multiFee,true);
    assert.equal(record.fixedPreviews,line===30?3:2);
    assert.equal(driver.stats.changes,1);
    assert.equal(driver.events.filter(s=>s.startsWith('fiat:')).length,driver.stats.previews);
  }
});

test('every fixed failure stops before any generation',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const line of lines){
    const {row,record,driver}=await one(line,{fault:'fixed'});
    assert.equal(row.status,'failed');
    assert.match(row.missing,/金额不一致/);
    assert.equal(record.samples.length,0);
    assert.equal(driver.stats.faults,1);
  }
});

test('generation-only faults stop at first divergence and replay by seed',async t=>{
  t.mock.method(console,'log',()=>{});
  const cases=[
    [28,'extra',/预览备注/],[30,'extra',/金额不一致/],[66,'extra',/预览备注/],
    [67,'extra',/上限提示/],[68,'extra',/zero → minus/],[69,'extra',/zero → excess/],
    [67,'shorten',/上限提示/],[67,'clear',/收款人已改变/],
    [32,'clear',/收款人已改变/],[35,'extra',/金额不一致/],[71,'shorten',/上限提示/],
  ];
  for(const [line,fault,pattern] of cases) {
    const {driver,row,record}=await one(line,{fault});
    assert.equal(row.status,'failed');
    assert.match(row.missing,pattern);
    assert.equal(record.counterexamplePath,'0');
    assert.ok(record.samples[0].current);
    assert.equal(record.completed,0);
    assert.equal(record.samples.length,1);
    assert.equal(driver.stats.faults,1);
    const replay=await one(line,{fault,randomSeed:record.randomSeed});
    assert.deepEqual(replay.record,record);
    assert.deepEqual(replay.driver.events,driver.events);
  }
});

test('TIA samples use the verified step, minimum, both neighbors and a return to the original amount',async t=>{
  t.mock.method(console,'log',()=>{});
  for(const step of ['1','5','20']){
    const {row,record}=await one(35,{runs:4,change:d=>Object.assign(d.config,{minimum:step,step})});
    assert.equal(row.status,'passed',row.missing);
    for(const {path} of record.samples){
      const inputs=path.filter(op=>op.includes('('));
      const [min,extra,a,b,again,other]=inputs.map(s=>BigInt(s.split('.')[1].split(')')[0].padEnd(6,'0')));
      assert.equal(min,BigInt(step));
      assert.ok(extra>=min && extra<=200n && extra%min===0n);
      assert.deepEqual([a,again],[200n,200n]);
      assert.deepEqual(new Set([b,other]),new Set([200n-min,200n+min]));
      assert.ok(inputs.slice(1).every((op,i)=>op[0]!==inputs[i][0]));
    }
  }
  for(const bad of [{step:undefined},{minimum:'0'},{step:'3'},{step:1}]){
    const {row,record,driver}=await one(35,{change:d=>Object.assign(d.config,bad)});
    assert.equal(row.status,'skipped');
    assert.equal(driver.stats.previews,1);
    assert.equal(record.completed,0);
  }
});

test('vary seeds: exact UTF-8 sizes, placement, independent recovery order, FET adjacent units and mixed errors',async t=>{
  t.mock.method(console,'log',()=>{});
  const notes=new Set(),orders=new Set(),inputs=new Set();
  for(const randomSeed of [-2147483648,0,1,2,7,42,20261221,2147483647]){
    for(const line of lines) {
      const decimals=line===30 && randomSeed%2?18:6;
      const {row,driver,record}=await one(line,{randomSeed,decimals});
      assert.equal(row.status,'passed',row.missing);
      if(line===28 || line===66){
        const size=line===28?512:511;
        assert.equal(driver.memos[0],'a'.repeat(size-4)+'🚀');
        for(const value of driver.memos.slice(1)){
          assert.equal(Buffer.byteLength(value),size);
          assert.ok(['🚀','é','中'].every(s=>value.includes(s)));
          notes.add(value);
        }
      }
      for(const {memo,path} of record.samples) {
        if(line===32 || line===71){
          assert.equal(driver.memos[0],line===32?'onekey':'<script>alert(1)</script>&<>');
          assert.equal(driver.events.includes('reselect'),false);
          const ops=memo.path.map(s=>s.match(/^write\((\d+)B/)?.[1]??s);
          if(line===32) assert.ok(['511 clear 512','512 clear 511'].includes(ops.join(' ')));
          else assert.ok(['511 512 513 shorten','512 511 513 shorten'].includes(ops.join(' ')));
        }
        if(line===67){
          const ops=memo.path.map(s=>s.split('(')[0]);
          assert.equal(ops.filter(x=>x==='shorten').length,1);
          assert.equal(ops.filter(x=>x==='clear').length,1);
          assert.equal(memo.path.filter(x=>x.startsWith('write(513B')).length,2);
          orders.add(ops.indexOf('shorten')<ops.indexOf('clear'));
        }
        if(line===30){
          const entries=path.filter(x=>/^(type|paste)/.test(x));
          const asUnits=x=>{
            const [int,part='']=x.slice(x.indexOf('(')+1,-1).split('.');
            return BigInt(int+part.padEnd(decimals,'0'));
          };
          const difference=asUnits(entries[0])-asUnits(entries[1]);
          assert.ok(difference===1n || difference===-1n);
          assert.notEqual(entries[0].split('(')[0],entries[1].split('(')[0]);
          assert.equal(entries.at(-1),entries[0]);
          inputs.add(entries[0].split('(')[0]);
        }
        if(line===68) assert.match(path.join(' '),/reject\(zero\) reject\(minus\)/);
        if(line===69) assert.match(path.join(' '),/reject\(zero\) reject\(B\+\d+\)/);
      }
    }
  }
  assert.ok(notes.size>20);
  assert.equal(orders.size,2);
  assert.equal(inputs.size,2);
});

test('exact balance needed only for generated excess, and missing memo callbacks never pass',async()=>{
  const change=d=>{delete d.config.available;};
  const simple=await one(68,{change,randomSeed:2,runs:1});
  assert.equal(simple.row.status,'passed',simple.row.missing);
  assert.ok(!simple.driver.events.some(x=>x.startsWith('reject:excess')));
  const missing=await one(69,{change});
  assert.equal(missing.row.status,'skipped');
  assert.match(missing.row.missing,/完整余额/);
  assert.ok(!missing.driver.events.some(x=>x.startsWith('reject:excess')));
  const skipped=await one(28,{change:d=>{
    const open=d.ui.open;
    d.ui.open=params=>open(d.stats.opens?{...params,writeMemo:undefined}:params);
  }});
  assert.equal(skipped.row.status,'failed');
  assert.match(skipped.row.missing,/未执行生成的备注检查/);
});

test('stop during memo submodel skips all subsequent UI interaction and releases listeners',async()=>{
  let driver,stopped=false;
  await assert.rejects(runChapter('COSMOS-PREVIEW-004',spec=>{
    driver=formFixture(spec);
    const make=driver.fields.memoEditor;
    driver.fields.memoEditor=async select=>{
      const editor=await make(select);
      return {...editor,write:async value=>{
        const result=await editor.write(value);
        stopped=true;
        return result;
      }};
    };
    return driver;
  },()=>{if(stopped) throw Error('__STOP_REQUESTED__');},['L67'],{randomSeed:4,runs:1}),/__STOP_REQUESTED__/);
  assert.equal(driver.stats.previews,1);
  assert.ok(driver.events.at(-3).startsWith('memo:write:'));
  assert.deepEqual(driver.events.slice(-2),['clean','close']);
});
