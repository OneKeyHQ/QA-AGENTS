import { isDeepStrictEqual } from 'node:util';
import fc from 'fast-check';
import { runGenerated, runRecord, requireSample, verify } from '../../src/tests/shared/transfer/generative/model.mjs';
import { scenarioSeed } from '../../src/tests/shared/transfer/generative/inputs.mjs';

// Each binding owns its commands, predictions and synthetic editor. The same
// seed, execution and evidence checks apply to all three offline models.
export function offlineModel({scope,profiles,plans,example,createForm,rounds=2,
  initial,canApply,advance,observe,action=cmd=>cmd}) {
  async function sequence(path,{t,editor},record,stop) {
    const sample = {executed:0,state:'home',observations:[]};
    record.samples.push(sample);
    const model = initial();
    const commands = path.map(cmd=>({
      check:m=>canApply(m,cmd),
      toString:()=>cmd.op,
      async run(m,real) {
        sample.current = cmd;
        stop();
        advance(m,cmd,t);
        const actual = real.perform(action(cmd));
        sample.observations.push({cmd,actual});
        observe(m,cmd,actual);
        stop();
        if (m.screen === 'preview') record.previews++;
        record.commands++;
        sample.executed++;
        sample.state = m.screen;
        delete sample.current;
      },
    }));
    await fc.asyncModelRun(()=>({model,real:editor}),commands);
    verify(model.screen === 'home' && !model.pending && sample.executed === path.length,
      '存在跳过的模型动作或未关闭的表单');
  }

  // Reconstruct the exact schedule and replay only evidence, never the editor.
  function audit(row,t,seed) {
    requireSample(row?.status === 'passed' && !row.firstFailure && row.id === t.id &&
      ['memory','local-dom'].includes(row.layer) && isDeepStrictEqual(row.context?.rules,t),
    '记录身份或状态不完整');
    const rowSeed = scenarioSeed(seed,t);
    const {arbitrary,select} = plans(t);
    const samples = fc.sample(arbitrary,{seed:rowSeed,numRuns:rounds}).map(select);
    const counts = {opens:0,cancels:0,previews:0,closed:true,faults:0};
    for (const [record,paths] of [[row.context.fixed,[example(t)]],[row.context.generation,samples]]) {
      requireSample(record?.version === fc.__version && record.rowSeed === rowSeed && record.randomSeed === seed &&
        record.planned === paths.length && record.completed === paths.length && !('counterexamplePath' in record) &&
        Array.isArray(record.samples) && record.samples.length === paths.length,'种子、轮次或版本不符');
      let steps = 0, previews = 0;
      for (const [i,path] of paths.entries()) {
        const s = record.samples[i], model = initial();
        requireSample(s?.state === 'home' && !('current' in s) && s.executed === path.length &&
          Array.isArray(s.observations) && s.observations.length === path.length,'动作记录不完整');
        for (const [j,cmd] of path.entries()) {
          const event = s.observations[j];
          requireSample(isDeepStrictEqual(event?.cmd,cmd),'必经操作与种子不符');
          advance(model,cmd,t);
          observe(model,cmd,event.actual);
          if (cmd.op === 'open') counts.opens++;
          if (cmd.op === 'cancel') counts.cancels++;
          if (model.screen === 'preview') previews++;
          steps++;
        }
        verify(model.screen === 'home' && !model.pending,'未关闭模拟表单');
      }
      requireSample(record.commands === steps && record.previews === previews,'操作数或预览数不符');
      counts.previews += previews;
    }
    requireSample(isDeepStrictEqual(row.cleanup,counts) && counts.opens === counts.cancels,'清理或计数不完整');
    return true;
  }

  async function exercise(t,{seed=20261221,dom=false,fault,stop=()=>{}}={}) {
    requireSample(profiles.includes(t),'未注册的离线配置');
    const rowSeed = scenarioSeed(seed,t);
    const fixed = runRecord(seed,rowSeed,1), generation = runRecord(seed,rowSeed,rounds);
    const row = {id:t.id,layer:dom?'local-dom':'memory',status:'blocked',context:{rules:t,fixed,generation}};
    const {arbitrary,select} = plans(t);
    const editor = createForm(t,{dom,fault});
    let phase = 'fixed';
    function fail(error) {
      const record = fixed.completed ? generation : fixed;
      row.firstFailure ??= {phase,command:record.samples.at(-1)?.current,reason:error.message};
      row.status = error.blocked ? 'blocked' : 'failed';
    }
    try {
      await sequence(example(t),{t,editor},fixed,stop);
      fixed.completed++;
      phase = 'generated';
      await runGenerated(arbitrary,{t,editor},generation,stop,select,sequence);
    } catch (error) {
      fail(error);
    } finally {
      phase = 'cleanup';
      row.cleanup = editor.stats;
      try { editor.close(); } catch (error) {
        row.cleanup.error = error.message;
        fail(error);
      }
    }
    if (!row.firstFailure) {
      phase = 'evidence';
      row.status = 'passed';
      try { audit(row,t,seed); } catch (error) { fail(error); }
    }
    return row;
  }

  async function controlled({id,seed=20261221,dom=true}={}) {
    const selected = profiles.filter(t=>id === undefined || id === t.id);
    requireSample(selected.length,'不支持此离线专项编号');
    const rowResults = [];
    for (const t of selected) {
      const row = await exercise(t,{seed,dom});
      rowResults.push(row);
      if (row.status !== 'passed') break;
    }
    const passed = selected.length === rowResults.length && rowResults.every(r=>r.status === 'passed');
    return {scope,seed,requested:selected.length,passed,rowResults};
  }
  return {audit,exercise,controlled};
}
