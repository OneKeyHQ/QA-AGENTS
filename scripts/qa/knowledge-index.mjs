// 只在内存中构建，共用于 CLI 和 KnowledgeBase 读取。
const idPattern = /^K-\d{3,}$/;
const scenarioPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const platformNames = new Set(['desktop', 'web', 'ext', 'android', 'ios', 'api', 'firmware', 'all']);

function platforms(value) {
  return value.toLowerCase().split('/').flatMap(part => {
    if (part === 'mobile') return ['android', 'ios'];
    return [part === 'extension' || part === 'chrome-extension' ? 'ext' : part];
  });
}

function requireValid(condition, message) {
  if (!condition) throw new Error(message);
}

function values(value) {
  if (value === undefined) return [];
  const parts = value.split(',').map(s => s.trim());
  requireValid(parts.every(Boolean), '查询条件不能为空');
  return [...new Set(parts)];
}

export function buildIndex(kb, check = false) {
  requireValid(Array.isArray(kb.patterns), '缺少 patterns，请核对知识库版本');
  const entries = new Map();
  for (const p of kb.patterns) {
    requireValid(idPattern.test(p.id) && !entries.has(p.id), `编号格式错误或重复：${p.id}`);
    entries.set(p.id, p);
  }
  const current = new Map();
  for (const id of entries.keys()) {
    const seen = new Set();
    let target = id;
    while (entries.get(target).superseded_by !== undefined) {
      requireValid(!seen.has(target), `替代关系成环：${id}`);
      seen.add(target);
      target = entries.get(target).superseded_by;
      requireValid(entries.has(target), `${id} 的替代编号无效`);
    }
    current.set(id, target);
  }

  // 单场景直接读取条目上的 scenario，多条经验共享的场景由顶层索引维护。
  const scenes = new Map();
  function addScene(name, ids, description) {
    requireValid(scenarioPattern.test(name) && ids.length, `场景无效或为空：${name}`);
    const scene = scenes.get(name) ?? { description, ids: new Set() };
    for (const id of ids) {
      requireValid(current.has(id), `${name} 引用了未知编号 ${id}`);
      requireValid(!check || current.get(id) === id, `${name} 应改用 ${current.get(id)} 替代 ${id}`);
      requireValid(!check || !scene.ids.has(id), `${name} 重复引用了 ${id}`);
      scene.ids.add(current.get(id));
    }
    scenes.set(name, scene);
  }
  for (const [name, s] of Object.entries(kb.scenarios ?? {})) {
    requireValid(!check || s.description?.trim(), `场景缺少说明：${name}`);
    requireValid(Array.isArray(s.required_knowledge) && Array.isArray(s.common_pitfalls ?? []), `场景格式错误：${name}`);
    addScene(name, [...s.required_knowledge, ...(s.common_pitfalls ?? [])], s.description);
  }
  for (const p of entries.values()) {
    if (p.scenario !== undefined) addScene(p.scenario, [p.id], p.pattern);
  }

  if (check) {
    requireValid(/^\d+\.\d+\.\d+$/.test(kb.version), '版本号无效');
    const date = new Date(kb.lastUpdated);
    requireValid(Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === kb.lastUpdated, '更新日期无效');
    requireValid(Object.keys(kb.scenarios ?? {}).length, '缺少共享场景索引 scenarios');
    const reachable = new Set([...scenes.values()].flatMap(scene => [...scene.ids]));
    const titles = new Set();
    const indexed = new Set();
    for (const [category, csv] of Object.entries(kb.categoryIndex)) {
      if (category === '_description') continue;
      const ids = values(csv);
      for (const id of ids) {
        requireValid(entries.get(id)?.category === category, `分类错位：${category} / ${id}`);
        indexed.add(id);
      }
      requireValid(ids.length === csv.split(',').length, `分类中有重复编号：${category}`);
    }
    for (const p of entries.values()) {
      requireValid(indexed.has(p.id), `未登记分类：${p.id}`);
      if (!p.superseded_by) {
        requireValid(reachable.has(p.id), `未登记适用场景：${p.id}`);
        const key = JSON.stringify([p.platform, p.category, p.pattern?.trim()]);
        requireValid(!titles.has(key), `同平台、同分类的现行标题重复：${p.id}`);
        titles.add(key);
      }
      requireValid(Number.isFinite(p.confidence) && p.confidence >= 0 && p.confidence <= 1, `置信度无效：${p.id}`);
      requireValid(p.pattern?.trim() && p.details?.trim() && platforms(p.platform).every(v => platformNames.has(v)), `内容或平台无效：${p.id}`);
      for (const [ref] of `${p.pattern} ${p.details}`.matchAll(/(?<![\w-])K-\d{3,}(?![a-zA-Z0-9])/g)) {
        requireValid(entries.has(ref), `${p.id} 引用了未知编号 ${ref}`);
      }
    }
  }
  return { entries, current, scenes };
}

export function queryIndex({ entries, current, scenes }, opts) {
  const errors = [];
  const ids = values(opts.id);
  const names = values(opts.scenario);
  const categories = values(opts.category);
  const requested = values(opts.platform).flatMap(platforms);
  requireValid(requested.every(p => platformNames.has(p)), '未知平台，请检查 --platform');
  const keywords = values(opts.keyword ?? opts.search).map(s => s.toLowerCase());
  const selected = new Set();
  const related = new Set();
  const redirects = new Map();
  function select(id, set) {
    const target = current.get(id);
    set.add(target);
    if (id !== target) {
      if (!redirects.has(target)) redirects.set(target, new Set());
      redirects.get(target).add(id);
    }
  }
  function missing(kind, key) {
    errors.push(`未知${kind}：${key}，请检查输入或改用 --keyword`);
  }
  for (const category of categories) {
    if (![...entries.values()].some(p => p.category === category)) missing('分类', scenarioPattern.test(category) ? category : '格式错误');
  }
  for (const id of ids) {
    if (entries.has(id)) select(id, selected);
    else missing('编号', idPattern.test(id) ? id : '格式错误');
  }
  for (const name of names) {
    if (!scenes.has(name)) missing('场景', scenarioPattern.test(name) ? name : '格式错误');
    else for (const id of scenes.get(name).ids) related.add(id);
  }

  const textHits = new Set();
  const topicHits = new Set();
  const topicIds = new Set();
  if (keywords.length) {
    const contains = text => keywords.some(kw => text.toLowerCase().includes(kw));
    for (const p of entries.values()) {
      if (contains(`${p.id} ${p.pattern} ${p.details}`)) select(p.id, textHits);
    }
    for (const [name, s] of scenes) {
      if (names.length && !names.includes(name)) continue;
      if (contains(name) || contains(s.description ?? '')) {
        topicHits.add(name);
        for (const id of s.ids) topicIds.add(id);
      }
    }
  }
  const result = [...entries.values()].filter(p =>
    !p.superseded_by && (!ids.length || selected.has(p.id)) &&
    (!names.length || related.has(p.id)) && (!keywords.length || textHits.has(p.id) || topicIds.has(p.id)) &&
    (!categories.length || categories.includes(p.category)) &&
    (!requested.length || requested.includes('all') || platforms(p.platform).some(v => v === 'all' || requested.includes(v))));
  return { result, redirects, errors, textHits, topicHits };
}
