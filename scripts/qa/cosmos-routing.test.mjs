import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { runInContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { generationOptions } from '../../src/tests/desktop/transfer/cosmos/preview-generative.mjs';
import { runChapter } from '../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs';
import { fixture as simulatedForm } from './cosmos-generation-fixture.mjs';
import { formFixture } from './cosmos-form-fixture.mjs';
import { feeFixture } from './cosmos-fee-fixture.mjs';
import { assetFixture } from './cosmos-asset-fixture.mjs';

const ids = ['COSMOS-PBT-001', 'COSMOS-MBT-001'];
const chapters = Array.from({length:5},(_,i) => 'COSMOS-PREVIEW-00'+(i+1));
const chapterRows = Object.fromEntries([[27,37],[45,48],[56,58],[66,71],[77,78]].map(([a,b],i) =>
  [chapters[i], Array.from({length:b-a+1},(_,j)=>({
    ids:['L'+(a+j)],status:'passed',complete:true,detail:'checked',missing:'',
  }))]));
const traces = {
  L27:[2,'open type(0.000003) fiat preview fee fee back type(0.000004) fiat preview fee cancel'],
  L28:[1,'open type(0.000001) preview cancel'],
  L29:[2,'open Max preview fee fee back type(Max-1) preview back Max preview cancel'],
  L30:[2,'open type(0.000003) preview back paste(0.000004) preview back type(0.000003) preview cancel'],
  L31:[1,'open Max preview back paste(Max-1) preview back Max preview cancel'],
  L32:[1,'open type(0.01) preview cancel'],
  L33:[1,'open(OSMO,onekey123456) type(0.000001) preview cancel open(ATOM,123457) paste(0.000002) preview cancel open(OSMO,onekey123458) type(0.000003) preview cancel'],
  L35:[1,'open type(0.000002) preview back paste(0.000044) preview back type(0.0002) preview back paste(0.000202) preview back type(0.0002) preview back paste(0.000198) preview cancel'],
  L37:[1,'open type(0.000001) preview back paste(0.009999) preview back type(0.01) preview back paste(0.010001) preview back type(0.000002) preview cancel'],
  L45:[4,'open type(0.000003) preview back paste(0.000003) preview cancel'],
  L46:[3,'open Max preview fee fee fee cancel'],
  L47:[3,'open Max preview fee back paste(0.000003) preview back type(0.000004) preview cancel'],
  L48:[2,'open type(0.000003) preview cancel open type(0.000004) preview cancel'],
  L56:[2,'open type(0.000003) preview back type(0.000004) preview cancel'],
  L57:[2,'open(R+0) Max preview cancel open(R+2) Max preview cancel'],
  L58:[2,'open(R-2) type(0.001) preview cancel open(R+0) type(0.001) preview cancel'],
  L66:[1,'open type(0.000001) preview cancel'],
  L67:[1,'open type(0.000001) preview cancel'],
  L68:[1,'open reject(zero) reject(minus) type(0.000003) preview cancel'],
  L69:[1,'open reject(zero) reject(B+2) type(0.000003) preview cancel'],
  L70:[1,'open reject(B+2) type(0.000003) preview cancel'],
  L71:[1,'open type(0.000001) preview cancel'],
};
const note = bytes => 'write('+bytes+'B,é中🚀a×'+(bytes-9)+')';
const memoPaths = {
  L28:[note(512)],L66:[note(511)],L67:[note(513),'shorten',note(513),'clear',note(512)],
  L32:[note(511),'clear',note(512)],L71:[note(512),note(511),note(513),'shorten'],
};
function evidenceFor(id) {
  const generation = {};
  for (const {ids:[key]} of chapterRows[id] || []) {
    if (!traces[key]) continue;
    const [fixedPreviews,trace] = traces[key];
    const path = trace.split(' ');
    generation[key] = {
      ...generationOptions(Number(key.slice(1)),{randomSeed:123,runs:1}),fixedPreviews,completed:1,
      commands:path.length,previews:path.filter(op=>op==='preview'||op==='fee').length,
      samples:[{path,executed:path.length,state:'home'}],
    };
    if (['L28','L30','L31','L32','L33','L35','L37'].includes(key)) generation[key].multiFee=false;
    if (key==='L27' || key==='L29') generation[key].multiFee=true;
    if (key==='L29' || key==='L31') generation[key].nearMax=true;
    if (key==='L30') generation[key].decimals=6;
    if (key==='L35') Object.assign(generation[key],{decimals:6,minimum:'2',step:'2'});
    if (key==='L37') Object.assign(generation[key],{decimals:6,threshold:'10000'});
    if (memoPaths[key]) {
      const path=memoPaths[key].slice();
      generation[key].memoCommands=path.length;
      generation[key].samples[0].memo={path,executed:path.length,state:'valid'};
    }
  }
  return Object.keys(generation).length ? {generation} : {};
}
const previewFile = 'desktop/transfer/cosmos/preview.mjs';
const src = file => readFileSync(new URL('../../src/' + file, import.meta.url), 'utf8');

// Compile the actual dispatch chain into an empty tree. There is no CDP
// transport, account, Wallet or submit implementation and no listening server.
async function fixture(t, {missingStopHook = false} = {}) {
  const previousBin = process.env.ONEKEY_BIN;
  process.env.ONEKEY_BIN = '/synthetic/OneKey';
  t.after(() => {
    if (previousBin == null) delete process.env.ONEKEY_BIN;
    else process.env.ONEKEY_BIN = previousBin;
  });
  const dir = mkdtempSync(join(tmpdir(), 'cosmos-routing-'));
  const root = join(dir,'src');
  mkdirSync(join(root,'tests/api'), {recursive:true});
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (file, source) => {
    const dest = join(root, file);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, source);
  };
  write('package.json', '{"type":"module"}');
  symlinkSync(new URL('../../node_modules', import.meta.url), join(root, 'node_modules'), 'dir');
  for (const file of ['cli/run-handler', 'dashboard/test-registry', 'dashboard/test-executor', 'dashboard/server', 'dashboard/android', 'dashboard/android-reports', 'dashboard/android-sandbox', 'dashboard/mobile-scope']) {
    write(file + '.js', ts.transpileModule(src(file + '.ts'), {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  write('dashboard/api-source.js', 'export function apiSource(){ throw Error("API catalog imported") } export function apiRevision(){}');
  write('dashboard/api-plan.js', 'export function createApiPlanner(){ throw Error("unexpected API call") }');
  write('tests/helpers/execution-policy.mjs', src('tests/helpers/execution-policy.mjs'));
  write('tests/state.mjs', 'export const calls = []; export const config = {};');
  write('tests/desktop/transfer/cosmos/transfer.test.mjs', `
    import {calls,config} from '../../../state.mjs';
    calls.push('ordinary module imported');
    export const displayName='Fixture';
    export const testCases = [{ id:'COSMOS-001', name:'Ordinary', fn(){
      config.started.resolve();
      return config.ordinary.promise;
    } }];
  `);
  write('tests/helpers/platform-session.mjs', `
    import {calls, config} from '../state.mjs';
    export const platformFromFile = () => 'desktop';
    export function assertTargetPage(){}
    export function assertStrictTargetPage(page){ if(!page.strict) throw Error('wrong target'); }
    export function connectPlatform(platform, options) {
      calls.push('connect:' + platform);
      if(config.offline) throw Error('offline token');
      return {page:{strict:options?.strictTarget}};
    }
  `);
  write('tests/helpers/index.mjs', `
    import {calls} from '../state.mjs';
    export function unlockWalletIfNeeded(){ calls.push('ordinary unlock'); }
  `);
  write('tests/' + previewFile, `
    import {calls, config} from '../../../state.mjs';
    import {stopRun} from '../../../../dashboard/test-executor.js';
    let stopped;
    ${missingStopHook ? '' : 'export function setStopCheck(check){ stopped = check; }'}
    export function setup(page){
      if(!page.strict) throw Error('not strict');
      calls.push('setup');
      if(config.locked) throw Object.assign(Error('locked password=hidden'),{blocked:true});
    }
    export function run(){ calls.push('unsafe fallback'); }
    export const testCases = ${JSON.stringify([...ids,...chapters])}.map(id=>({id,fn:async page=>{
      calls.push(id);
      if(config.stop){
        stopRun();
        if(stopped()) throw Error('__STOP_REQUESTED__');
      }
      const rowResults = (${JSON.stringify(chapterRows)})[id];
      const extra=(${JSON.stringify(Object.fromEntries(chapters.map(id=>[id,evidenceFor(id)])))})[id];
      return {status:'passed',context:{runId:'fixture-1',...extra},steps:[{name:'quote',status:'passed',detail:'checked'}],rowResults,...config.result};
    }}));
  `);
  const load = path => import(pathToFileURL(join(root, path)).href);
  const {server} = await load('dashboard/server.js');
  const post = async (data, origin='http://localhost:5050', action='run') => {
    const req = Object.assign(Readable.from([JSON.stringify(data)]), {
      url:'/api/' + action, method:'POST', socket:{remoteAddress:'127.0.0.1'},
      headers:{origin, host:'localhost:5050', 'content-type':'application/json'},
    });
    let status;
    await server.listeners('request')[0](req, {writeHead(code){status=code;}, end(){}});
    return status;
  };
  return { dir, post, ...await load('tests/state.mjs'), ...await load('cli/run-handler.js'),
    ...await load('dashboard/test-registry.js'), ...await load('dashboard/test-executor.js') };
}

test('preview requires an explicit Desktop binary before connecting, including CLI project configuration', async t => {
  const f = await fixture(t);
  delete process.env.ONEKEY_BIN;
  for (const invalid of [undefined, 'relative/OneKey']) {
    if (invalid) process.env.ONEKEY_BIN = invalid;
    const output = await f.runCases(ids,true);
    assert.equal(output.ok,false);
    assert.ok(output.cases.every(c => c.status === 'skipped' && c.blocked && /ONEKEY_BIN/.test(c.error)));
    assert.deepEqual(f.calls,[]);
  }
  delete process.env.ONEKEY_BIN;
  writeFileSync(join(f.dir,'.env'), 'ONEKEY_BIN=/synthetic/project/OneKey\n');
  assert.equal((await f.runCases([ids[0]],true)).ok,true);
  assert.equal(process.env.ONEKEY_BIN,'/synthetic/project/OneKey');
});

test('dedicated CLI preview routes only exact IDs without unlock or other catalog imports', async t => {
  const f = await fixture(t);
  const output = await f.runCases(ids,true);
  assert.equal(output.ok,true);
  // Recheck the current screen before each case even in the same module.
  assert.deepEqual(f.calls,['connect:desktop','setup',ids[0],'setup',ids[1]]);
  assert.equal(output.cases[0].context.runId,'fixture-1');
  assert.equal(output.cases[0].steps[0].detail,'checked');
  assert.throws(() => f.restartRun(), /预览/);
  assert.throws(() => f.resumeRun(), /预览/);
  const groups = await f.getTestRegistry();
  assert.deepEqual(await f.resolveIds('desktop/transfer',groups),['COSMOS-001']);
});

test('mixed and untrusted selections are rejected before initializing Desktop', async t => {
  const f = await fixture(t);
  const pilot = await f.getTestRegistry('cosmos-preview');
  for (const selected of [[ids[0],'COSMOS-001'], ['COSMOS-001,'+ids[1]], [ids[1],ids[1]], ['COSMOS-PBT-999'], ['COSMOS-MBT'],
    [chapters[0],'COSMOS-001'], ['COSMOS-001,'+chapters[3]], ['COSMOS-PREVIEW-000'], ['COSMOS-PREVIEW-006'],
    [chapters[4],chapters[4]], ['COSMOS-PREVIEW'], ['cosmos-preview-003']]) {
    const output = await f.runCases(selected,true);
    assert.equal(output.ok,false);
  }
  await assert.rejects(f.startRun(ids,[{...pilot[0],file:'desktop/transfer/cosmos/transfer.test.mjs'}]));
  await assert.rejects(f.startRun(chapters,[{...pilot[0],platform:'extension'}]));
  await assert.rejects(f.startRun(['COSMOS-PREVIEW-006'],[{...pilot[0],cases:[{id:'COSMOS-PREVIEW-006'}]}]));
  assert.deepEqual(f.calls,[]);
});

test('all five chapter IDs have a dedicated registry and no folder or restart path', async t => {
  const f=await fixture(t);
  const [pilot]=await f.getTestRegistry('cosmos-preview');
  assert.equal(pilot.file,previewFile);
  assert.deepEqual(pilot.cases.map(c=>c.id),[...ids,...chapters]);
  assert.deepEqual(await f.resolveIds(chapters.join(',')),chapters);
  for (const id of chapters) {
    assert.notEqual(await f.post({cases:[id]}),200);
    assert.notEqual(await f.post({cases:[id,'COSMOS-001'],cosmosPreview:true}),200);
    assert.deepEqual(f.calls,[]);
    const output=await f.runCases([id],true);
    assert.equal(output.ok,true);
    assert.equal(output.cases[0].id,id);
    assert.equal(output.cases[0].steps[0].detail,'checked');
    assert.deepEqual(output.cases[0].rowResults,chapterRows[id]);
    assert.deepEqual(output.cases[0].context.generation,evidenceFor(id).generation);
    assert.deepEqual(f.calls,['connect:desktop','setup',id]);
    assert.throws(()=>f.restartRun(),/预览/);
    assert.throws(()=>f.resumeRun(),/预览/);
    f.calls.length=0;
  }
  const ordinary=await f.getTestRegistry();
  assert.deepEqual(await f.resolveIds('desktop/transfer/cosmos',ordinary),['COSMOS-001']);
});

test('executor accepts all 22 generated records from the offline forms, including fee and asset switches',async t=>{
  const f=await fixture(t);
  const keys=[];
  t.mock.method(console,'log',()=>{});
  const form=spec=>{
    if ([27,29,31].includes(spec.line)) return feeFixture(spec);
    if (spec.line===33 || spec.line===37) return assetFixture(spec,{multiFee:true});
    if (![28,30,32,35,66,67,68,69,71].includes(spec.line)) return simulatedForm(spec);
    const driver=formFixture(spec,{decimals:spec.line===30?18:6});
    if (spec.line<=30) driver.config.multiFee=true;
    return driver;
  };
  for (const id of chapters.slice(0,4)) {
    const selected=Object.keys(evidenceFor(id).generation);
    const result=await runChapter(id,form,()=>{},selected,{randomSeed:-2147483648,runs:4});
    assert.equal(result.status,selected.length<chapterRows[id].length?'skipped':'passed',result.reason);
    const {generation}=result.context;
    keys.push(...Object.keys(generation));
    // Non-generated siblings keep the routing fixture's original passing rows.
    const rowResults=chapterRows[id].map((row,index)=>{
      if (!selected.includes(row.ids[0])) return row;
      const checked=result.rowResults[index];
      assert.equal(checked.status,'passed',checked.missing);
      return checked;
    });
    f.config.result={context:result.context,rowResults};
    const output=await f.runCases([id],true);
    assert.equal(output.ok,true,output.cases[0].error);
    assert.deepEqual(output.cases[0].context.generation,generation);
  }
  assert.deepEqual(keys,Object.keys(traces));
});

test('Osmosis and Noble evidence accepts the opposite order, upper bounds and exact BigInt units',async t=>{
  const f=await fixture(t);
  const context=evidenceFor(chapters[0]);
  const {L33,L37}=context.generation;
  L33.samples[0].path=[
    'open(ATOM,999997)','paste(0.000998)','preview','cancel',
    'open(OSMO,onekey999998)','type(0.000999)','preview','cancel',
    'open(ATOM,999999)','paste(0.001)','preview','cancel',
  ];
  L37.threshold='9007199254740993';
  L37.samples[0].path=[
    'open','paste(9007199254.740994)','preview','back','type(9007199254.740993)','preview',
    'back','paste(0.000002)','preview','back','type(9007199254.740992)','preview',
    'back','paste(0.000001)','preview','cancel',
  ];
  f.config.result={context};
  const output=await f.runCases([chapters[0]],true);
  assert.equal(output.ok,true,output.cases[0].error);
});

test('CRO gate accepts single-tier receipts and omits below-Max edits only at one spendable unit',async t=>{
  const f=await fixture(t);
  t.mock.method(console,'log',()=>{});
  const id=chapters[0];
  // 11 and 14 fee units at 1.2 require 14 and 17 reserve units.
  for (const [multiFee,balance,nearMax] of [[false,15n,false],[false,16n,true],[true,18n,false]]) {
    const result=await runChapter(id,spec=>feeFixture(spec,{multiFee,balance}),()=>{},['L29'],
      {randomSeed:20261221,runs:2});
    const row=result.rowResults.find(r=>r.ids[0]==='L29');
    assert.equal(row.status,'passed',row.missing);
    const actual=result.context.generation.L29;
    assert.equal(actual.multiFee,multiFee);
    assert.equal(actual.nearMax,nearMax);
    assert.equal(actual.fixedPreviews,multiFee?2:1);
    const context=evidenceFor(id);
    context.generation.L29=actual;
    f.config.result={context};
    const output=await f.runCases([id],true);
    assert.equal(output.ok,true,output.cases[0].error);
  }
});

test('amount and snapshot evidence accepts alternate orders, restarts and upper bounds',async t=>{
  const f=await fixture(t);
  const alternate={
    L45:'open paste(0.009999) preview cancel open type(0.009999) preview cancel',
    L46:'open Max preview fee fee fee fee fee fee cancel',
    L47:'open Max preview fee fee fee back type(0.01) preview back type(0.009999) preview cancel',
    L48:Array(3).fill('open type(0.009999) preview back type(0.01) preview cancel').join(' '),
    L56:'open type(0.00000000000000001) preview cancel open type(0.000000000000000009) preview cancel',
    L57:'open(R+16) Max preview cancel open(R+1) Max preview cancel',
    L58:'open(R-16) type(0.001) preview cancel open(R+8) type(0.001) preview cancel',
    L70:'open reject(B+16) type(0.009999) preview back reject(B+2) type(0.01) preview cancel',
  };
  for (const id of chapters.slice(1,4)) {
    const context=evidenceFor(id);
    for (const [key,record] of Object.entries(context.generation)) {
      if (alternate[key]) replaceTrace(record,alternate[key]);
    }
    f.config.result={context};
    const output=await f.runCases([id],true);
    assert.equal(output.ok,true,output.cases[0].error);
  }
});

// Keep counters consistent so the gate must check the actual commands.
function replaceTrace(record,trace) {
  const sample=record.samples[0];
  sample.path=trace.split(' ');
  record.commands=sample.executed=sample.path.length;
  record.previews=sample.path.filter(op=>op==='preview'||op==='fee').length;
}

test('generated preview chapters reject missing, incomplete or inconsistent model evidence before another case',async t=>{
  const f=await fixture(t);
  const reject=async(id,key,context)=>{
    f.config.result={context};
    const output=await f.runCases([id,ids[0]],true);
    assert.equal(output.ok,false,key+' accepted incomplete evidence');
    assert.deepEqual(output.cases.map(c=>c.status),['failed','skipped']);
    assert.match(output.cases[0].error,/生成/);
    const row=output.cases[0].rowResults.find(r=>r.ids[0]===key);
    assert.equal(row.status,'failed');
    assert.equal(row.complete,false);
    assert.equal(f.calls.includes(ids[0]),false);
  };
  for(const id of chapters.slice(0,4)) {
    for(const key of Object.keys(evidenceFor(id).generation)){
      const context=evidenceFor(id);
      delete context.generation[key];
      await reject(id,key,context);
    }
  }
  const altered=(from,to)=>g=>{
    const trace=g.samples[0].path.join(' ');
    assert.ok(trace.includes(from));
    replaceTrace(g,trace.replace(from,to));
  };
  const pair=(a,b)=>altered('type(0.000003) fiat preview fee fee back type(0.000004)',
    'type('+a+') fiat preview fee fee back type('+b+')');
  for (const [key,change] of [
    ['L27',g=>{g.multiFee=false;g.fixedPreviews=1;}],
    ['L27',g=>g.fixedPreviews=1],
    ['L27',altered('type(0.000003)','paste(0.000003)')],
    ['L27',altered('0.000004','0.000003')],
    ['L27',altered('0.000004','0.000005')],
    ['L27',altered('0.000004','0.0000004')],
    ['L27',pair('0.000002','0.000003')],
    ['L27',pair('0.01','0.010001')],
    ['L27',altered('fiat preview','preview')],
    ['L27',altered('fee fee','fee')],
    ['L27',altered('fee fee','fee fee fee fee fee')],
    ['L27',altered('fee cancel','cancel')],
    ['L27',altered('back','confirm')],
    ['L29',g=>delete g.nearMax],
    ['L29',g=>g.nearMax=false],
    ['L29',g=>{g.multiFee=false;g.fixedPreviews=1;}],
    ['L29',altered('fee fee','fee')],
    ['L29',altered('Max-1','Max-0')],
    ['L29',altered('Max-1','Max-17')],
    ['L29',altered('Max-1','0.1')],
    ['L29',altered('back type(Max-1) preview back','back')],
    ['L29',altered('back Max preview cancel','cancel')],
    ['L29',altered('back Max preview cancel','back Max preview back Max preview back Max preview cancel')],
    ['L45',altered('back','fiat')],
    ['L45',altered('0.000003','Max-1')],
    ['L28',g=>delete g.multiFee],
    ['L28',g=>delete g.samples[0].memo],
    ['L28',g=>g.samples[0].memo.path[0]=note(511)],
    ['L30',g=>g.multiFee=true],
    ['L30',g=>g.decimals=18],
    ['L30',g=>delete g.decimals],
    ['L30',g=>g.samples[0].path[4]='paste(0.000003)'],
    ['L30',g=>g.samples[0].path[4]='paste(0.000005)'],
    ['L30',g=>g.samples[0].path[4]='type(0.000004)'],
    ['L30',g=>g.samples[0].path[7]='type(0.000004)'],
    ['L31',g=>g.nearMax=false],
    ['L31',altered('back Max preview cancel','cancel')],
    ['L32',altered('0.01','0.000001')],
    ['L32',g=>g.samples[0].memo.path[1]='shorten'],
    ['L35',g=>delete g.minimum],
    ['L35',g=>g.step='1'],
    ['L35',altered('open','open(R+1)')],
    ['L35',altered('0.000044','0.000045')],
    ['L35',altered('0.000198','0.000202')],
    ['L35',altered('back type(0.0002)','back paste(0.0002)')],
    ['L33',g=>delete g.multiFee],
    ['L33',g=>g.multiFee=true],
    ['L33',altered('open(ATOM,123457)','open(OSMO,onekey123457)')],
    ['L33',altered('onekey123456','123456')],
    ['L33',altered('ATOM,123457','ATOM,onekey123457')],
    ['L33',altered('onekey123458','onekey123459')],
    ['L33',altered('onekey123456','onekey0123456')],
    ['L33',altered('paste(0.000002)','type(0.000002)')],
    ['L33',altered('0.000003','0.000002')],
    ['L33',altered('0.000001','0.0000001')],
    ['L33',altered('0.000001','0')],
    ['L33',g=>{
      const {path}=g.samples[0];
      [path[1],path[5],path[9]]=['type(0.000999)','paste(0.001)','type(0.001001)'];
    }],
    ['L33',altered('cancel open(ATOM,123457)','back')],
    ['L33',altered('preview cancel','confirm cancel')],
    ['L37',g=>delete g.multiFee],
    ['L37',g=>g.multiFee=true],
    ['L37',g=>delete g.threshold],
    ['L37',g=>g.threshold=10000],
    ['L37',g=>g.threshold='010000'],
    ['L37',g=>g.threshold='10001'],
    ['L37',g=>g.threshold='3'],
    ['L37',g=>g.decimals=5],
    ['L37',altered('0.000001','0.000003')],
    ['L37',altered('0.009999','0.009998')],
    ['L37',altered('type(0.01)','paste(0.01)')],
    ['L37',altered('type(0.01)','type(0.0100001)')],
    ['L37',altered('0.010001','0.009999')],
    ['L37',altered('0.000002','0.010002')],
    ['L37',altered('back','cancel open')],
    ['L37',altered('open','open(ATOM,123456)')],
    ['L45',altered('open','open(ATOM,123456)')],
    ...['L45','L46','L47','L48','L56','L57','L58','L70'].map(key=>
      [key,g=>replaceTrace(g,'open preview cancel')]),
    ['L45',altered('paste','type')],
    ['L45',altered('paste(0.000003)','paste(0.000004)')],
    ['L46',altered('fee fee fee','fee fee')],
    ['L46',altered('fee fee fee','fee fee fee fee fee fee fee')],
    ['L47',altered('fee back','back')],
    ['L47',altered('0.000004','0.000005')],
    ['L48',altered('cancel open','back')],
    ['L48',altered('0.000004','0.000003')],
    ['L48',altered('cancel open','cancel open type(0.000004) preview cancel open type(0.000003) preview cancel open')],
    ['L56',altered('0.000004','0.000006')],
    ['L56',altered('0.000003','0.000004')],
    ['L57',altered('R+0','R+3')],
    ['L57',altered('R+2','R+17')],
    ['L58',altered('R-2','R-1')],
    ['L58',altered('R+0','R+9')],
    ['L58',altered('type(0.001)','Max')],
    ['L70',altered('B+2','B+1')],
    ['L70',altered('0.000003','0.000002')],
    ['L70',altered('cancel','back reject(B+4) type(0.000003) preview cancel')],
    ['L66',g=>g.samples[0].memo.path[0]='write(511B,é中🚀a×503)'],
    ['L67',g=>g.memoCommands--],
    ['L67',g=>g.samples[0].memo.state='over'],
    ['L67',g=>g.samples[0].memo.executed--],
    ['L67',g=>g.samples[0].memo.path[1]='clear'],
    ['L67',g=>g.samples[0].memo.path[3]='confirm'],
    ['L67',g=>g.samples[0].memo.path[4]=note(513)],
    ['L68',g=>g.samples[0].path[1]='reject(minus)'],
    ['L68',g=>g.samples[0].path[2]='reject(B+3)'],
    ['L69',g=>g.samples[0].path[2]='reject(B+0)'],
    ['L69',g=>g.samples[0].path[3]='type(0)'],
    ['L71',g=>g.samples[0].memo.path[3]='clear'],
    ['L71',g=>g.samples[0].memo.path[0]=note(511)],
  ]) {
    const id=chapters.find(chapter=>Object.hasOwn(evidenceFor(chapter).generation??{},key));
    const context=evidenceFor(id);
    change(context.generation[key]);
    await reject(id,key,context);
  }
  const id=chapters[1];
  await reject(id,'L45',undefined);
  for(const change of [
    g=>g.version='',g=>g.randomSeed=2147483648,g=>g.rowSeed++,g=>g.planned=0,g=>g.planned=5,
    g=>g.completed=0,g=>g.commands++,g=>g.previews--,g=>g.fixedPreviews--,g=>g.samples=[],
    g=>g.samples[0].path=[],g=>g.samples[0].executed--,g=>g.samples[0].state='ready',
    g=>g.samples[0].path[3]='confirm',g=>g.samples[0].current='preview',g=>g.counterexamplePath='1',
  ]) {
    const context=evidenceFor(id);
    change(context.generation.L45);
    await reject(id,'L45',context);
  }
});

test('partial chapters verify each passed row without requiring evidence for unselected rows', async t => {
  const f = await fixture(t);
  const id = chapters[1];
  const rows = () => chapterRows[id].map((row,i) => i === 0 ? {...row} :
    {...row,status:'skipped',complete:false,detail:'',missing:'本次未选择该行'});
  const { L45 } = evidenceFor(id).generation;
  f.config.result = {status:'skipped',blocked:true,rowResults:rows(),context:{generation:{L45}}};
  const partial = (await f.runCases([id],true)).cases[0];
  assert.equal(partial.status,'skipped');
  assert.deepEqual(partial.rowResults,rows());
  for (const status of ['skipped','failed']) {
    f.config.result = {status,blocked:true,rowResults:rows(),context:{}};
    const result = (await f.runCases([id],true)).cases[0];
    assert.equal(result.rowResults[0].status,'failed');
    assert.equal(result.rowResults[0].complete,false);
    assert.deepEqual(result.rowResults.slice(1),rows().slice(1));
    assert.equal(result.status,'failed');
    assert.match(result.error,/L45.*生成/);
  }
});

test('chapter passes require unique, complete row evidence and a gap stops the requested queue', async t => {
  const f=await fixture(t);
  const [first,second]=chapterRows[chapters[4]];
  for (const rowResults of [undefined,[],[first],[first,first],[second,first],
    [first,{...second,ids:['L87']}],[first,{...second,status:'pending'}],[first,{...second,complete:undefined}],
    [first,{...second,missing:'balance'}],[first,{...second,detail:''}],[first,{...second,detail:'SKIP: no account'}]]) {
    f.config.result={rowResults};
    const output=await f.runCases([chapters[4],ids[0]],true);
    assert.equal(output.ok,false);
    assert.deepEqual(output.cases.map(c=>c.status),['failed','skipped']);
    assert.match(output.cases[0].error,/逐行/);
    assert.equal(output.cases[1].blocked,true);
    assert.equal(f.calls.includes(ids[0]),false);
  }
  const incomplete=[first,{...second,complete:false,status:'skipped',missing:'balance',detail:'blocked'}];
  f.config.result={status:'skipped',blocked:true,rowResults:incomplete,reason:'缺少余额'};
  const partial=await f.runCases([chapters[4],chapters[0]],true);
  assert.equal(partial.ok,false);
  assert.deepEqual(partial.cases[0].rowResults,incomplete);
  assert.equal(partial.cases[0].partial,true);
  assert.equal(partial.cases[0].blocked,true);
  assert.equal(f.calls.includes(chapters[0]),false);
  f.config.result={rowResults:[first,{...second,detail:'password=fixture-secret'}]};
  const sanitized=await f.runCases([chapters[4]],true);
  assert.equal(sanitized.ok,true);
  assert.doesNotMatch(JSON.stringify(sanitized),/fixture-secret/);
  f.config.result={rowResults:[first,{...second,status:'failed',detail:'negative check'}]};
  assert.equal((await f.runCases([chapters[4]],true)).cases[0].status,'failed');
  f.config.stop=true;
  assert.deepEqual((await f.runCases([chapters[1],chapters[2]],true)).cases.map(c=>c.status),['failed','skipped']);
});

test('a stopped Desktop action blocks previews even after reset until the old promise settles', async t => {
  const f = await fixture(t);
  const groups = await f.getTestRegistry();
  t.mock.timers.enable({apis:['setInterval']});
  for (const outcome of ['resolve','reject']) {
    f.config.started = Promise.withResolvers();
    f.config.ordinary = Promise.withResolvers();
    const stopped = new Promise(resolve => {
      const unsubscribe = f.onEvent(event => {
        if (event.event === 'stopped') { unsubscribe(); resolve(); }
      });
    });
    await f.startRun(['COSMOS-001'],groups);
    await f.config.started.promise;
    f.stopRun();
    t.mock.timers.tick(2000);
    await stopped;
    f.resetRun();
    f.calls.length = 0;
    const blocked = await f.runCases(ids,true);
    assert.equal(blocked.ok,false);
    assert.match(blocked.cases[0].error,/Desktop.*未结束/);
    assert.notEqual(await f.post({cases:ids,cosmosPreview:true}),200);
    assert.deepEqual(f.calls,[]);
    f.config.ordinary[outcome](outcome === 'resolve' ? {status:'passed'} : Error('late failure'));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal((await f.runCases(ids,true)).ok,true);
  }
});

test('a missing target or blocked setup is skipped with no raw diagnostics or case calls', async t => {
  const f = await fixture(t);
  for (const reason of ['offline','locked']) {
    f.config[reason] = true;
    const output = await f.runCases([ids[0]], true);
    assert.equal(output.ok,false);
    assert.equal(output.cases[0].status,'skipped');
    assert.equal(output.cases[0].blocked,true);
    assert.equal(f.getState().state,'finished');
    assert.doesNotMatch(output.cases[0].error,/offline token|hidden/);
    delete f.config[reason];
  }
  assert.deepEqual(f.calls,['connect:desktop','connect:desktop','setup']);
});

test('missing cooperative stop hook cannot fall back to the module runner', async t => {
  const f = await fixture(t, {missingStopHook:true});
  const output = await f.runCases([ids[0]],true);
  assert.equal(output.cases[0].status,'failed');
  assert.deepEqual(f.calls,['connect:desktop']);
});

test('a blocked or failed pilot halts before the next case and explicitly reports it as not run', async t => {
  const f = await fixture(t);
  for (const result of [{blocked:true,reason:'locked'},{status:'failed',error:'account mismatch'}]) {
    f.config.result = result;
    const output = await f.runCases(ids,true);
    assert.equal(output.ok,false);
    assert.equal(output.cases[1].status,'skipped');
    assert.equal(output.cases[1].blocked,true);
    assert.match(output.cases[1].error,/COSMOS-PBT-001.*未执行/);
    assert.equal(f.calls.includes(ids[1]),false);
  }
});

test('preview cannot pass on just a status flag or blocked evidence, and stop halts the queue', async t => {
  const f = await fixture(t);
  f.config.result = {blocked:true,reason:'missing quote'};
  const blocked = await f.runCases([ids[0]], true);
  assert.equal(blocked.ok,false);
  assert.equal(blocked.cases[0].status,'skipped');
  assert.equal(blocked.cases[0].partial,true);
  f.config.result = {blocked:true,status:'failed',error:'amount mismatch'};
  assert.equal((await f.runCases([ids[0]], true)).cases[0].status,'failed');
  f.config.result = {steps:undefined};
  assert.equal((await f.runCases([ids[0]], true)).ok, false);
  f.config.stop=true;
  const output = await f.runCases(ids,true);
  assert.deepEqual(output.cases.map(c=>c.status),['failed','skipped']);
  assert.equal(output.ok,false);
  assert.match(output.cases[1].error,/用户停止预览，未执行/);
  assert.equal(f.calls.includes(ids[1]),false);
});

test('Dashboard requires the dedicated local action and rejects mixed queues', async t => {
  const f = await fixture(t);
  assert.notEqual(await f.post({cases:ids}),200);
  assert.notEqual(await f.post({cases:[ids[0],'COSMOS-001'],cosmosPreview:true}),200);
  assert.notEqual(await f.post({cases:['COSMOS-001'],cosmosPreview:true}),200);
  assert.equal(await f.post({cases:ids,cosmosPreview:true},'http://example.invalid'),403);
  assert.deepEqual(f.calls,[]);
  const done = new Promise(resolve=>f.onEvent(event=>{if(event.event==='done')resolve(event);}));
  assert.equal(await f.post({cases:ids,cosmosPreview:true}),200);
  assert.equal((await done).passed,2);
  assert.deepEqual(f.calls,['connect:desktop','setup',ids[0],'setup',ids[1]]);
  assert.notEqual(await f.post({},undefined,'restart'),200);
  const chapterRun = new Promise(resolve => f.onEvent(event=>{
    if(event.event==='pass' && event.id===chapters[2])resolve(event);
  }));
  assert.equal(await f.post({cases:[chapters[2]],cosmosPreview:true}),200);
  assert.deepEqual((await chapterRun).rowResults,chapterRows[chapters[2]]);
});

test('Dashboard pilot selects a separate exact set and hides outside Desktop', async t => {
  const dom = new JSDOM(src('dashboard/index.html'), {runScripts:'outside-only',url:'http://localhost:5050/'});
  t.after(()=>dom.window.close());
  const {window}=dom;
  const run = script=>runInContext(script,dom.getInternalVMContext());
  const el = id=>window.document.getElementById(id);
  const posts=[];
  const handlers={};
  window.EventSource=class {addEventListener(type,fn){ handlers[type]=fn; } close(){}};
  window.confirm=()=>true;
  window.alert=assert.fail;
  window.fetch=async(url,options={})=>{
    if(options.method==='POST') posts.push([url,JSON.parse(options.body)]);
    return {ok:true,json:async()=>url==='/api/tests' ? [] : {state:'idle'}};
  };
  run(window.document.querySelector('script').textContent);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(el('cosmosPreview'));
  assert.match(el('cosmosPreview').textContent,/Akash/);
  // With an enabled ordinary Start button, even overlapping click coordinates
  // must not invoke its document-level fallback from the preview controls.
  run("selected.add('COSMOS-001'); renderControls()");
  assert.equal(el('startBtn').disabled,false);
  window.confirm=()=>false;
  el('cosmosStart').click();
  assert.deepEqual(posts,[]);
  window.confirm=()=>true;
  el('cosmosChoice').value=ids[0];
  el('cosmosStart').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(posts,[['/api/run',{cosmosPreview:true,cases:[ids[0]]}]]);
  handlers.queue({data:JSON.stringify({id:ids[0],name:'pilot'})});
  handlers.skip({data:JSON.stringify({id:ids[0],blocked:true,partial:true,error:'missing quote'})});
  assert.match(window.document.body.textContent,/部分执行.*受阻.*missing quote/);
  handlers.done({data:'{}'});
  const prompts=[];
  window.confirm=message=>{prompts.push(message);return true;};
  for (const id of chapters) {
    el('cosmosChoice').value=id;
    assert.equal(el('cosmosChoice').value,id);
    el('cosmosStart').click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(posts.at(-1),['/api/run',{cosmosPreview:true,cases:[id]}]);
    assert.ok(prompts.at(-1).includes(id));
    assert.match(prompts.at(-1),/当前网络/);
    assert.match(prompts.at(-1),/切换.*尝试恢复原网络/);
    assert.match(prompts.at(-1),/受阻/);
    handlers.queue({data:JSON.stringify({id,name:'chapter'})});
    const rowResults=[{...chapterRows[id][0],status:'skipped',detail:'<b>missing balance</b>',complete:false,missing:'quote'}];
    handlers.skip({data:JSON.stringify({id,blocked:true,partial:true,error:'network mismatch',rowResults})});
    handlers.done({data:'{}'});
    assert.match(window.document.body.textContent,/部分执行.*受阻.*network mismatch/);
    assert.ok(window.document.body.textContent.includes(rowResults[0].ids[0]));
    assert.match(window.document.body.textContent,/<b>missing balance<\/b>/);
    assert.equal(el('restartBtn'),null);
  }
  run("switchPlatform('web')");
  assert.equal(el('cosmosPreview').hidden,true);
});
