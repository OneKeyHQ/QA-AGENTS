import { randomUUID } from 'node:crypto';
import { apiSource } from './api-source.js';
import { join } from 'node:path';
import type { TestGroup } from './test-registry.js';

type ApiMode = 'standard' | 'readonly' | 'daily' | 'manual' | 'quotes';
type Environment = 'test' | 'production';
type Action = 'run' | 'resume' | 'restart';
interface Selection {
  action: Action;
  mode: ApiMode;
  environment: Environment;
  cases: string[];
  token?: string;
  version?: string;
}
export interface ApiRun {
  mode: ApiMode;
  environment: Environment;
  runId: string;
  warning?: string;
  version?: string;
}
interface State {
  queue: {id:string; file:string}[];
  currentIndex: number;
  running: boolean;
  apiRun?: ApiRun;
}
interface Entry {
  id: string;
  name: string;
  file: string;
  apiModule: string;
  productionOnly?: boolean;
  perpsAction?: boolean;
  skipBuild?: boolean;
  readOnly?: boolean;
}
interface Catalog {
  regular: {id:string; module:string; productionOnly?:boolean; perpsAction?:boolean; channel?:string; pair?:string;
    amount?:string; network?:string; skipBuild?:boolean}[];
  options: {dailyIds:string[]; quoteIds:string[]; manual:{id:string; name:string; description:string}[]};
}
export interface ApiPlan extends ApiRun {
  cases: string[];
  items: Entry[];
  confirmedDay: string;
  approvalId?: string;
}

const same = (a:string[],b:string[]) => a.length===b.length && a.every((id,i)=>id===b[i]);
const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});
const fail = (message:string):never => { throw new Error(message); };
const modes = new Set(['standard','readonly','daily','manual','quotes']);

export async function createApiPlanner(groups:TestGroup[], source=apiSource()) {
  const api = join(import.meta.dirname,'../tests/api');
  const [catalog,{walletDirectoryPrecheck,runDashboard}] = await Promise.all([
    source.load(join(api,'dashboard-catalog.mjs')),
    source.load(join(api,'dashboard-run.mjs')),
    source.load(join(api,'dashboard-queries.mjs')),
  ]);
  const {regular,options}:Catalog = await catalog.loadDashboardCatalog();
  const expected = new Map(regular.map(c=>[c.id,c]));
  const registry = new Map<string,Entry>();
  for (const group of groups) {
    if (group.platform!=='api') continue;
    for (const c of group.cases) {
      const ref = expected.get(c.id);
      const swap = ref?.module==='swap';
      const viaIndex=group.file==='api/modules/index.mjs' && !swap && !ref?.productionOnly &&
        !groups.some(g=>g.file==='api/modules/'+ref?.module+'.test.mjs');
      const file = viaIndex ? group.file : swap ? 'api/swap/'+ref.channel+'.test.mjs'
        : 'api/modules/'+(ref?.productionOnly ? 'perps-history' : ref?.module)+'.test.mjs';
      if (!ref || !c.executable || registry.has(c.id) || group.file!==file || c.apiModule!==ref.module ||
          !!c.perpsAction!==!!ref.perpsAction || (!swap && c.readOnly!==!ref.perpsAction) ||
          !!c.productionOnly!==!!ref.productionOnly ||
          (swap && (c.readOnly || c.channel!==ref.channel || c.pair!==ref.pair ||
            c.amount!==ref.amount || c.network!==ref.network || c.skipBuild!==ref.skipBuild))) {
        throw new Error('接口登记重复或与脚本不符，请刷新清单');
      }
      registry.set(c.id,{...ref,...c,apiModule:ref.module,file});
    }
  }
  if (registry.size!==regular.length || options.manual.length!==2 ||
      options.quoteIds.some(id=>registry.get(id)?.apiModule!=='swap')) fail('接口用例登记不完整');
  const manual = new Map(options.manual.map(c=>[c.id,c]));
  function resolve(input:Selection,state:State) {
    const {action,mode,environment,cases:selection}=input;
    if (input.version!==undefined && input.version!==source.version) fail('接口用例已更新，请重新预览');
    if (state.running || !['run','resume','restart'].includes(action) || !modes.has(mode) ||
        !['test','production'].includes(environment) || !Array.isArray(selection) ||
        new Set(selection).size!==selection.length || selection.some(id=>typeof id!=='string')) {
      fail('请核对当前队列、环境和用例编号');
    }
    const special = mode==='manual';
    if ((special||mode==='daily') && environment!=='production') fail('此操作仅支持生产环境');
    if (special && (selection.length!==1 || action!=='run' || !manual.has(selection[0]))) {
      fail('手动专项仅允许逐项确认，不能重放');
    }
    const fixed = mode==='daily' ? options.dailyIds : mode==='quotes' ? options.quoteIds : null;
    if (fixed && selection.length && !same(selection,fixed)) fail('预设清单已变化，请重新预览');
    const cases = fixed ?? selection;
    if (!cases.length) fail('请先选择用例');
    const items = cases.map((id):Entry=>{
      if (special) return {id,name:manual.get(id)!.name,file:'api/manual/perps',apiModule:'perps'};
      const tc = registry.get(id);
      if (!tc || (mode==='readonly' && !tc.readOnly) || (tc.productionOnly && environment!=='production')) {
        return fail('用例未登记或不适用于所选环境和执行类型');
      }
      return tc;
    });
    if (action!=='run') {
      if (state.apiRun?.version && state.apiRun.version!==source.version) fail('接口用例已更新，请重新选择并预览');
      if (state.apiRun?.mode!==mode || state.apiRun.environment!==environment ||
          !same(cases,state.queue.map(q=>q.id)) || items.some((c,i)=>c.file!==state.queue[i].file) ||
          (action==='resume' && state.currentIndex>=cases.length)) fail('原队列、环境或执行类型已变更，无法重放');
    }
    const pending=action==='resume' ? items.slice(state.currentIndex) : items;
    const modules:Record<string,number>={};
    for (const tc of pending) modules[tc.apiModule]=(modules[tc.apiModule]||0)+1;
    const builds=mode==='quotes' ? 0 : pending.filter(c=>c.id==='API-PERPS-021' ||
      (c.apiModule==='swap'&&!c.skipBuild)).length;
    const notes:string[]=[];
    const actions=pending.filter(tc=>manual.has(tc.id));
    for (const tc of actions) notes.push('Perps · '+manual.get(tc.id)!.description);
    const directory=walletDirectoryPrecheck(pending,environment);
    if (directory) notes.push(directory.selected
      ? '先执行已选的生产网络目录 API-WALLET-011，后续复用结果，过滤未上架网络。'
      : '查询前额外只读核对一次生产网络目录 API-WALLET-011，过滤未上架网络，不新增用例。');
    if (mode!=='quotes' && pending.some(tc=>tc.apiModule==='swap' && !tc.skipBuild)) notes.push(environment==='production'
      ? 'Swap 条件构建可能生成真实待支付订单，同日不重复构建。'
      : '本轮仅使用测试环境。');
    if (cases.includes('BORROW-03')) notes.push('储备查询使用本轮市场目录。');
    if (cases.some(id=>['API-PERPS-024','API-PERPS-025'].includes(id))) notes.push('到账检查复用本轮账户历史。');
    if (actions.length) notes.push('Perps 两项分别按上海日期防重，已发送或结果未知时不补发，禁止重试。');
    notes.push('不签名、不支付、不广播。关闭页面不会停止已提交任务。');
    const preview={mode,environment,cases,builds,modules,description:notes.filter(Boolean).join('')};
    // A replay confirmation is tied to this exact stopped run and cursor.
    const confirmedDay=day.format(Date.now());
    const fingerprint=JSON.stringify([action,preview,state.apiRun?.runId,state.currentIndex,confirmedDay]);
    return {preview,items,fingerprint,confirmedDay,needsApproval:actions.length>0};
  }
  // One outstanding confirmation per local dashboard. Never persist this capability.
  let ticket:{token:string;fingerprint:string;expires:number}|undefined;
  return {
    options,runDashboard,
    preview(input:Selection,state:State) {
      const {preview,fingerprint}=resolve(input,state);
      const token=randomUUID();
      ticket={token,fingerprint,expires:Date.now()+120_000};
      return {...preview,token};
    },
    consume(input:Selection,state:State):ApiPlan {
      const prior=ticket;
      ticket=undefined;
      const {preview,items,fingerprint,confirmedDay,needsApproval}=resolve(input,state);
      if (!prior || input.token!==prior.token || prior.expires<=Date.now() || prior.fingerprint!==fingerprint ||
          !same(input.cases,preview.cases)) fail('本次确认已失效，请重新预览');
      const runId=input.action==='resume' ? state.apiRun!.runId : randomUUID();
      return {mode:preview.mode,environment:preview.environment,cases:preview.cases,items,runId,confirmedDay,
        version:source.version,...(needsApproval ? {approvalId:randomUUID()} : {})};
    },
  };
}
