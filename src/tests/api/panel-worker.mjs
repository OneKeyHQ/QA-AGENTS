// Run the actual Dashboard cases in a process with its own dotenv scope, price
// cache and fetch. The parent owns network access and the production journal.
import { once } from 'node:events';
import { readdir } from 'node:fs/promises';
import { CHANNELS, pairCases } from './swap/data/channels.mjs';
import { runOneQuoteBuild } from './swap/cases/quote-build.mjs';
import { loadConfig } from './swap/lib/config.mjs';

if (!process.send) throw new Error('仅供每日入口调用');
process.on('disconnect', () => process.exit(0));

let active;
globalThis.fetch = async (url, {method, headers, body, signal}) => {
  if (!active || signal.aborted) throw new Error('调用已中止');
  const pending = once(process, 'message');
  process.send({kind:'request', id:active, url, method, headers, body});
  const [reply] = await pending;
  if (signal.aborted || reply.timeout) throw new DOMException('timeout','AbortError');
  if (reply.kind!=='response' || reply.error) throw new Error('请求中断');
  return {status:reply.status, text:async ()=>reply.text};
};

const root = new URL('./swap/', import.meta.url);
// Same file order as getTestRegistry() in src/dashboard/test-registry.ts.
const files = (await readdir(root)).filter(f=>f.endsWith('.test.mjs')).sort((a,b)=>a.localeCompare(b));
const groups = await Promise.all(files.map(file=>import(new URL(file,root))));
const cases = groups.flatMap(g=>g.testCases);
const registry = new Map(cases.map(tc=>[tc.id,tc]));
if (!registry.size || registry.size!==cases.length) throw new Error('面板用例编号无效');
const plan = cases.map(({id,channel,network,pair,amount})=>{
  const c = CHANNELS[channel];
  return {id,channel,network,pair,amount,provider:c.provider,skipBuild:!!c.skipBuild,
    mode:c.quoteModeByNetwork?.[network] || c.quoteMode};
});

// Stop at the same successful provider step as the Dashboard, before the
// price lookup or build. Do not set skipBuild: it would disable the panel's
// required quoteResultCtx check. The parent independently forbids any POST.
async function quoteOnly(tc) {
  const channel=CHANNELS[tc.channel];
  const item=pairCases(tc.channel,{suite:'full'}).find(c=>c.id===tc.id);
  const complete=Symbol('quote complete');
  const steps=[];
  const tracker={
    add(name,status,detail) {
      steps.push({name,status,detail});
      if (name==='命中渠道' && status==='passed') throw complete;
    },
    skip(name,detail) { this.add(name,'skipped',detail); },
  };
  try {
    const result=await runOneQuoteBuild(loadConfig([]),channel,item,tracker);
    return {...result,steps};
  } catch (err) {
    if (err!==complete) throw err;
    return {status:'passed',reason:channel.provider+' quote only',steps};
  }
}

process.send({kind:'ready',plan});
for (;;) {
  const [cmd] = await once(process,'message');
  if (cmd.kind!=='run' || !registry.has(cmd.id)) throw new Error('执行编号无效');
  active=cmd.id;
  try {
    const tc=registry.get(active);
    const {status,reason,steps}=await (cmd.quoteOnly ? quoteOnly(tc) : tc.fn());
    const hit=steps.some(s=>s.name==='命中渠道' && s.status==='passed');
    // Keep provider text and response keys out of the Dashboard steps.
    const safeSteps=steps.map(({name,status,detail})=>({
      name,status,detail:name==='询价' && /^amount=[\d.]+ HTTP \d{3} entries=\d+$/.test(detail) ? detail : '',
    }));
    process.send({kind:'result', id:active, status, reason, hit,steps:safeSteps});
  } catch {
    process.send({kind:'result', id:active, status:'failed', reason:'执行面板请求异常'});
  } finally {
    active=undefined;
  }
}
