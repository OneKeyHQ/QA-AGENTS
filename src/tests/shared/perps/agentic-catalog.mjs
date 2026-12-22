import {runPreconditions} from '../../helpers/preconditions.mjs';
// Runtime skills, not a second copy of manual cases. Every skill calls an
// existing continuous UI check with its original assertions and restoration.
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {createDesktopRowSuite} from './desktop-row-suite.mjs';
const publicModules='bbo-boundaries,chart,chart-boundaries,chart-isolation-boundaries,chart-order-boundaries,drawing-boundaries,favorites,favorites-boundaries,favorites-stress,footer-boundaries,form-boundaries,input-validation,interval-boundaries,keyboard-boundaries,layout-boundaries,limit-preview-boundaries,native-boundaries,search-boundaries,spot-boundaries,token-search'.split(',');
const accountModules='add-position-boundaries,chase-boundaries,funding-boundaries,funds-boundaries,history-boundaries,holdings-boundaries,portfolio,portfolio-boundaries,position-boundaries,share-boundaries,sizing-boundaries,tpsl-preview-boundaries,twap-list-boundaries,twap-locale,unifold-boundaries,dust-settings'.split(',');
const submissionModules=['minimum-boundaries','chart-validation-boundaries'];
const submitRows=new Set('D08-33,D08-34,D08-38,D08-39,D11-47,D11-48,D11-61,D11-113,D11-117,D11-114,D11-131,D13-47'.split(','));
export function scenarioPermission(module,sourceId,manualIds=[]) {
  if(submissionModules.includes(module)||manualIds.some(id=>submitRows.has(id)))return 'submission';
  if(manualIds.some(id=>['D01-45','D12-45'].includes(id)))return 'account';
  if(module==='dust-settings')return sourceId==='PERPS-SETTINGS-002'?'remote-setting':'account';
  if(module==='input-validation'&&/-(013|014)$/u.test(sourceId))return 'account';
  if(module==='chart'&&sourceId==='PERPS-CHART-005')return 'account';
  if(module==='chart-order-boundaries'&&sourceId.endsWith('-002'))return 'account';
  if(accountModules.includes(module))return 'account';
  if(publicModules.includes(module))return 'public';
  throw Error(`Unreviewed Perps module ${module}`);
}
export function sourceFingerprint(root=resolve(import.meta.dirname,'../../../..')) {
  const hash=createHash('sha256');
  for(const dir of ['src/tests/shared/perps','src/tests/helpers','src/tests/desktop/perps','docs/qa/testcases/cases/perps']) {
    const walk=path=>{for(const item of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const full=resolve(path,item.name);if(item.isDirectory()){if(item.name!=='tests')walk(full);}else if(/\.(mjs|md)$/u.test(item.name)){hash.update(full.slice(root.length));hash.update(readFileSync(full));}}};walk(resolve(root,dir));
  }
  hash.update(readFileSync(resolve(root,'shared/ui-semantic-map.json')));return hash.digest('hex');
}
export async function loadAgenticCatalog(page,{scope='public',modules,skills}={}) {
  if(!['public','account'].includes(scope))throw Error('Explicit supported non-order scope required');
  const approved=[...publicModules,...accountModules,...submissionModules];
  const selected=modules??approved;
  if(selected.some(m=>!approved.includes(m)))throw Error('Unknown module selection; refusing directory-wide execution');
  const tasks=[],excluded=[];
  for(const module of selected) {
    const entry=await import(new URL(`../../desktop/perps/${module}.test.mjs`,import.meta.url));
    const sharedURL=new URL(`./desktop-${module}.mjs`,import.meta.url);
    let defs;
    if(module.includes('boundaries')||['favorites-stress','twap-locale'].includes(module)){
      const shared=await import(sharedURL);defs=Object.entries(shared).find(([k,v])=>k.endsWith('Definitions')&&Array.isArray(v))?.[1];
    }
    for(const tc of entry.testCases) {
      const def=defs?.find(d=>d.id===tc.id);
      const pieces=def?def.rows.map(row=>({row,manualIds:row.ids,name:row.name})): [{manualIds:[],name:tc.name}];
      for(const piece of pieces) {
        const permission=scenarioPermission(module,tc.id,piece.manualIds);
        const id=`${tc.id}${piece.row?'__'+piece.manualIds.join('_'):''}`;
        const meta={id,sourceId:tc.id,module,name:piece.name,manualIds:piece.manualIds,permission,complete:piece.row?.complete!==false,missing:piece.row?.missing??''};
        if(permission==='submission'||permission==='remote-setting'||(permission==='account'&&scope!=='account')){
          excluded.push({...meta,reason:permission==='account'?'本批用户选择不依赖账户数据；未执行':permission==='submission'?'包含最终提交点击，即使预期拦截也另分订单批':'远端设置写入需本批单独授权'});continue;
        }
        const executable=piece.row?createDesktopRowSuite([{...def,rows:[piece.row]}]).testCases[0]:tc;
        tasks.push({...meta,run:()=>executable.fn(page)});
      }
    }
  }
  if(skills!==undefined){
    if(!skills.length||new Set(skills).size!==skills.length||skills.some(id=>!tasks.some(t=>t.id===id)))throw Error('Unknown, repeated or unauthorized scenario selection');
    for(let i=tasks.length-1;i>=0;i--)if(!skills.includes(tasks[i].id))tasks.splice(i,1);
  }
  const preconditions=new Map();
  for(const task of tasks){
    const run=task.run;
    task.run=async()=>{
      if(!preconditions.has(task.module))preconditions.set(task.module,await runPreconditions(page,[...new Set(tasks.filter(t=>t.module===task.module).map(t=>t.sourceId))]));
      const pre=preconditions.get(task.module);
      if(pre.canRun===false||pre.shouldSkip(task.sourceId))return {status:'skipped',blocked:true,steps:[{name:'原用例前置检查',status:'skipped',detail:'模块前置未满足；未调用场景UI操作'}],preconditions:pre.report};
      return run();
    };
  }
  return {tasks,excluded};
}
