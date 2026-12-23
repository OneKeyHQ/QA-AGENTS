// Single-case Desktop opt-in only. Neither the default queue nor the controlled
// test suite imports this entry. Validate the entire request before attaching.
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepare, runPlan } from '../../src/tests/desktop/transfer/preview/plan.mjs';
import { blocked } from '../../src/tests/shared/transfer/generative/amounts.mjs';

export function request(argv, env) {
  const [flag,id,option,seed]=argv;
  if (flag!=='--id' || !(argv.length===2 || (argv.length===4 && option==='--seed' && /^-?\d+$/.test(seed))))
    throw blocked('请单选 --id PREVIEW-<来源编号>，可加 --seed <整数>');
  if (!env.ONEKEY_BIN || !isAbsolute(env.ONEKEY_BIN)) throw blocked('未指定本批已确认的 Desktop 安装包');
  let input;
  try { input=JSON.parse(env.TRANSFER_PREVIEW_DATA); }
  catch { throw blocked('缺少本批独立参考或格式不正确'); }
  return prepare(id,input,seed===undefined?undefined:Number(seed));
}

async function attach(t,stop) {
  const {connectPlatform,assertStrictTargetPage}=await import('../../src/tests/helpers/platform-session.mjs');
  const {createDesktopPreviewDriver}=await import('../../src/tests/desktop/transfer/preview/driver.mjs');
  stop();
  const {page}=await connectPlatform('desktop',{strictTarget:true});
  stop();
  await assertStrictTargetPage(page,'desktop');
  return createDesktopPreviewDriver(page,t,stop);
}

export async function execute(argv,env,open=attach,stop=()=>{}) {
  let stage='preflight';
  try {
    const plan=request(argv,env);
    stage='attach';
    stop();
    const driver=await open(plan.t,stop);
    return {layer:open===attach?'desktop-preview':'controlled',...await runPlan(plan,driver,stop)};
  } catch (e) {
    // Connection details and page dumps may contain private labels or URLs.
    return {status:'blocked',stage,reason:stage==='preflight' && e.blocked
      ? e.message : '未能确认指定 Desktop 会话，已停止'};
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  let stopped=false;
  process.on('SIGINT',()=>{stopped=true;});
  process.on('SIGTERM',()=>{stopped=true;});
  const result=await execute(process.argv.slice(2),process.env,attach,()=>{
    if(stopped) throw blocked('已请求停止');
  });
  // Exit the client only. Never close or relaunch the user's browser.
  process.stdout.write(JSON.stringify(result)+'\n',()=>process.exit(result.status==='passed'?0:1));
}
