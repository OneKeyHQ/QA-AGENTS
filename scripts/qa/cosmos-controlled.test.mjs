import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = new URL('./cosmos-controlled.mjs', import.meta.url).pathname;
test('无钱包环境运行，检查路径实际命中、四种故障及可重放的反例', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cosmos-check-'));
  const run = (...args) => spawnSync(process.execPath, [script,...args], {
    encoding: 'utf8', cwd: dir, env: { PATH: process.env.PATH }, timeout: 15000,
  });
  try {
    const first = run('--seed','20261221');
    assert.equal(first.status,0,first.stderr);
    const {file} = JSON.parse(first.stdout);
    const report = JSON.parse(readFileSync(join(dir,file),'utf8'));
    assert.equal(report.level,'controlled-fixture');
    assert.match(report.scriptHash,/^[0-9a-f]{64}$/);
    assert.equal(report.ok,true);
    assert.equal(report.properties.generated,1000);
    assert.equal(report.sequences.generated,500);
    assert.ok(report.sequences.executed > 0 && report.sequences.executed <= 500);
    assert.ok(report.sequences.draftInspections > 0 && report.sequences.draftInspections <= report.sequences.executed);
    assert.deepEqual(report.fixed,['M1','M2','M3','M4','M5']);
    assert.equal(report.sequences.empty + report.sequences.executed,500);
    assert.deepEqual(report.paths.M3,{events:['selectB','returnB','returnA','inspect'],
      page:8,precheck:8,draft:8,recipient:'first',signCalls:0,broadcastCalls:0});
    assert.equal(report.paths.M4.page,null);
    assert.equal(report.paths.M5.recipient,'second');
    assert.equal(report.paths.M5.draft,7);
    assert.deepEqual(report.boundaries,['R-1','R','R+1','Max-1','Max','Max+1']);
    assert.ok(report.faults[1].shrinks>=0);
    assert.ok(report.faults[1].firstInput);
    assert.ok(report.faults[2].firstEvents.length>=4);
    assert.deepEqual(report.faults.map(f=>f.id),['fixed','minusOne','stale','revive']);
    for (const f of report.faults) {
      assert.equal(f.detected,true);
      assert.equal(f.reproduced,true);
      assert.ok(f.input || f.events);
    }
    assert.equal(report.faults[2].actual, '10');
    assert.equal(report.faults[2].expected, '8');
    assert.deepEqual(report.faults[2].events,['selectB','returnB','returnA','inspect']);
    assert.deepEqual(report.faults[3].events,['cancel','returnA']);
    const replay=run('--replay',file);
    assert.equal(replay.status,0,replay.stderr);
    const second = JSON.parse(replay.stdout);
    assert.notEqual(second.file,file);
    assert.deepEqual(second.faults,report.faults);
    writeFileSync(join(dir,'old.json'),JSON.stringify({...report,scriptHash:'old'}));
    assert.notEqual(run('--replay','old.json').status,0);
    report.faults[2].actual='11';
    writeFileSync(join(dir,'bad.json'), JSON.stringify(report));
    assert.notEqual(run('--replay','bad.json').status,0);
    assert.notEqual(run('--seed','NaN').status,0);
    assert.notEqual(run('--submit').status,0);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});
