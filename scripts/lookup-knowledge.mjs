#!/usr/bin/env node
// 只读查询。每个选项内逗号分隔的值取并集，不同选项取交集。
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { buildIndex, queryIndex } from './qa/knowledge-index.mjs';

const usage = `node scripts/lookup-knowledge.mjs --list | --check
  --list --keyword Unifold --platform api  按业务、功能和平台找场景
  --list --id K-590                       从旧编号回查使用现行结论的场景
  --scenario modal-flow,row-with-button   按场景查
  --id K-071,K-159                        查询当前结论，显示旧编号去向
  --category locator --platform desktop   可与其他条件组合
  --keyword "金额,转账"                     --search 同义，匹配标题、正文、编号和场景
  --brief                                 只列标题，采用前用 --id 读全文`;

function run() {
  const { values: opts, tokens } = parseArgs({ tokens: true, options: {
    list: { type: 'boolean' }, check: { type: 'boolean' }, brief: { type: 'boolean' },
    scenario: { type: 'string' }, id: { type: 'string' }, category: { type: 'string' },
    platform: { type: 'string' }, keyword: { type: 'string' }, search: { type: 'string' },
  } });
  const keys = Object.keys(opts);
  if (tokens.length !== keys.length) throw new Error('请勿重复传入同一选项，多个值用逗号分隔');
  if (opts.check && keys.length !== 1) throw new Error('--check 需单独使用');
  const kb = JSON.parse(readFileSync(new URL('../shared/knowledge.json', import.meta.url), 'utf8'));
  const index = buildIndex(kb, opts.check);
  const { entries, current, scenes } = index;
  if (opts.check) {
    const count = new Set(current.values()).size;
    console.log(`PASS · ${entries.size} 个编号，${count} 条现行经验，${entries.size - count} 个重定向，${scenes.size} 个场景`);
    return;
  }
  if (!keys.length) console.log(usage);
  if ((opts.brief && (opts.list || keys.length === 1)) || (opts.search !== undefined && opts.keyword !== undefined)) throw new Error(usage);
  const { result, redirects, errors, textHits, topicHits } = queryIndex(index, opts);
  if (errors.length) {
    for (const message of errors) console.error(message);
    process.exitCode = 2;
  }
  if (!result.length) {
    console.error('未命中经验，请核对平台、--list 或用 --keyword 补查。');
    process.exitCode ??= 1;
    return;
  }
  if (opts.list || !keys.length) {
    const selected = new Set(result.map(p => p.id));
    const requested = opts.scenario?.split(',').map(s => s.trim());
    // A passing mention in a historical example should not bury a topic match.
    const topics = [];
    for (const [name, s] of scenes) {
      if (requested && !requested.includes(name)) continue;
      // A shared ID matched via a topic label does not make its other topics relevant.
      const direct = topicHits.has(name);
      const ids = [...s.ids].filter(id => selected.has(id) &&
        (direct || !topicHits.size || textHits.has(id)));
      if (!ids.length) continue;
      topics.push({ name, description:s.description, ids, rank:direct ? 0 : 1 });
    }
    topics.sort((a,b) => a.rank - b.rank || a.name.localeCompare(b.name));
    for (const t of topics) console.log(`- **${t.name}** ${t.description}（${t.ids.join(', ')}）`);
    return;
  }
  console.log(`# 经验候选 · ${result.length} 条`);
  for (const p of result) {
    for (const old of redirects.get(p.id) ?? []) console.log(`> ${old} → ${p.id}`);
    console.log(`## ${p.id}  [${p.category} / ${p.platform}]  ${p.pattern}`);
    if (!opts.brief) console.log(`confidence=${p.confidence}\n\n${p.details}\n`);
  }
}

try {
  run();
} catch (err) {
  console.error(err.code?.startsWith('ERR_PARSE_ARGS') ? usage :
    err instanceof SyntaxError ? 'knowledge.json 不是有效的 JSON' : err.message);
  process.exitCode = 2;
}
