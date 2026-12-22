import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root=resolve(import.meta.dirname,'../..');
function lookup(args, status=0) {
  const result=spawnSync(process.execPath, ['scripts/lookup-rules.mjs','--practice', ...args],
    {cwd:root, encoding:'utf8', timeout:5000});
  assert.equal(result.status,status,args.join(' ')+' '+result.stderr);
  if (status) assert.equal(result.stdout,'');
  return result.stdout;
}
const keys=text=>[...text.matchAll(/^\| ([a-z][a-z0-9_-]*) \|(?: [^|\n]+ \|){3}$/gm)].map(m=>m[1]);
test('共用规范覆盖用例目录及 settings、api，按模块只返回对应行',()=>{
  const dirs=readdirSync(resolve(root,'docs/qa/testcases/cases'),{withFileTypes:true});
  const required=dirs.filter(d=>d.isDirectory() && !d.name.startsWith('.')).map(d=>d.name);
  const all=keys(lookup([]));
  assert.equal(new Set(all).size,all.length);
  for(const key of [...required,'settings','api']) assert.ok(all.includes(key),key);
  for(const key of all) {
    const guide=lookup(['--module',key]);
    assert.deepEqual(keys(guide),[key]);
    assert.match(guide,/PBT.*MBT/);
    if (['wallet','swap','perps','defi'].includes(key)) {
      const row = guide.split('\n').find(line => line.startsWith('| ' + key + ' |'));
      assert.match(row, /\| PBT \+ MBT · /);
      assert.match(guide, /pnpm test:states/);
    }
  }
});
test('别名指向同一行，非法或混合请求不回退全量',()=>{
  for (const [alias,key] of Object.entries({hw:'hardware',rebate:'referral',Earn:'defi',
    Borrow:'defi','address-book':'utility',onboarding:'account'}))
    assert.deepEqual(keys(lookup(['--module',alias])),[key]);
  for (const args of [['--module','typo'],['--module','swap','--module','wallet'],
    ['--module',''],['--list'],['--topic','wallet']]) lookup(args,2);
});
test('设计、转换、执行和评审入口及现有镜像均指向同一规则',()=>{
  const check=file=>{
    const content=readFileSync(resolve(root,file),'utf8');
    assert.match(content,/lookup-rules\.mjs --practice .*docs\/qa\/rules\/testing-practices\.md/,file);
    if (content.includes('转账专项分流') && !file.endsWith('CLAUDE.md'))
      assert.ok(content.indexOf('--practice') < content.indexOf('转账专项分流'),file);
  };
  for(const name of ['qa-director','runner','test-designer','qa-review','api-tester','pr-preview-qa',
    'ui-regression','code-case-review','record-from-file','record-to-test']) {
    check('.agents/skills/onekey-'+name+'/SKILL.md');
    if (name!=='record-to-test') check('.claude/skills/onekey-'+name+'/SKILL.md');
    const cursor='.cursor/rules/onekey-'+name+'.mdc';
    if (existsSync(resolve(root,cursor))) check(cursor);
  }
  for(const path of ['.claude/CLAUDE.md','docs/qa/qa-rules.md','docs/skills/playwright-generator/SKILL.md',
    'docs/skills/apifox-testcase-generator/SKILL.md']) check(path);
});

test('手工稿直接执行 · 模块查询可查补缺规则，入口在启动前分流，现有镜像同文', () => {
  const guide = lookup(['--module','swap']);
  for (const phrase of ['AI 直接执行手工用例','L1 原稿','L2 逐行补缺','L3 现场探索','收尾复核'])
    assert.ok(guide.includes(phrase),phrase);
  const read = file => readFileSync(resolve(root,file),'utf8');
  const entry = read('.claude/CLAUDE.md');
  const quick = entry.slice(entry.indexOf('## Quick Commands'));
  assert.ok(quick.indexOf('**AI 直接执行手工用例**') >= 0 &&
    quick.indexOf('**AI 直接执行手工用例**') < quick.indexOf('### 0.'));
  for (const name of ['qa-director','qa-manager','test-designer','runner','ui-regression',
    'qa-review','reporter','knowledge-builder','qatest']) {
    const paths = ['.agents/skills/onekey-'+name+'/SKILL.md','.claude/skills/onekey-'+name+'/SKILL.md',
      '.cursor/rules/onekey-'+name+'.mdc'];
    const lines = paths.filter(file => existsSync(resolve(root,file)))
      .map(file => read(file).split('\n').find(line => line.startsWith('**AI 直接执行手工用例**')));
    assert.ok(lines.length >= 2 && lines.every(line => line?.includes('code-review-and-ui-regression.md')), name);
    assert.equal(new Set(lines).size, 1, name);
  }
  const spec = read('docs/qa/rules/code-review-and-ui-regression.md');
  for (const cmd of ['init','reuse','check','finish']) assert.ok(spec.includes('scripts/qa/direct.mjs '+cmd));
});
