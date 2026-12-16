import { readFileSync } from 'node:fs';
import type { BDDScenario } from '../types/testcase.js';

type Keyword = 'given' | 'when' | 'then';
type ParsedScenario = BDDScenario & { outlineName?: string };

function fail(line: number, reason: string): never {
  throw new Error(`BDD line ${line}: ${reason}`);
}

export function parseBDDFile(filePath: string): ParsedScenario[] {
  return parseBDDContent(readFileSync(filePath, 'utf-8'));
}

// Gherkin table escapes are handled before substituting values, exactly once.
function cells(text: string, line: number): string[] {
  const row: string[] = [];
  let field = '';
  for (let i = 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === '|') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\\' && ['|', '\\', 'n'].includes(text[i + 1])) {
      const next = text[++i];
      field += next === 'n' ? '\n' : next;
    } else {
      field += ch;
    }
  }
  if (field || !row.length) fail(line, 'Examples row must end with |');
  return row;
}

export function parseBDDContent(content: string): ParsedScenario[] {
  const scenarios: ParsedScenario[] = [];
  const lines = content.split('\n').map((text, index) => ({ text: text.trim(), line: index + 1 }))
    .filter(({ text }) => text && !text.startsWith('#'));
  let feature = '';
  const description: string[] = [];
  let featureTags: string[] = [];
  let tags: string[] = [];
  const background: string[] = [];
  let backgroundLine = 0;
  let current: BDDScenario | undefined;
  let scenarioLine = 0;
  let outline = false;
  let hasExamples = false;
  let previous: Keyword | undefined;

  function finish() {
    if (!current) return;
    if (!previous) fail(scenarioLine, 'Scenario has no steps');
    if (outline && !hasExamples) fail(scenarioLine, 'Scenario Outline requires Examples');
    if (!outline) scenarios.push(current);
  }

  for (let i = 0; i < lines.length; i++) {
    const { text, line } = lines[i];
    if (text.startsWith('@')) {
      const tokens = text.split(/\s+/);
      if (tokens.some(tag => !/^@[^@\s]+$/.test(tag))) fail(line, 'Invalid tag');
      tags.push(...tokens.map(tag => tag.slice(1)));
      continue;
    }
    if (text.startsWith('Feature:')) {
      if (feature || current || backgroundLine) fail(line, 'Use one Feature per file');
      feature = text.slice('Feature:'.length).trim();
      if (!feature) fail(line, 'Missing feature name');
      featureTags = tags;
      tags = [];
      continue;
    }
    if (text.startsWith('Background:')) {
      if (current || backgroundLine || tags.length) fail(line, 'Background must precede scenarios and cannot have tags');
      backgroundLine = line;
      continue;
    }
    const heading = /^(Scenario(?: Outline)?):\s*(.*)$/.exec(text);
    if (heading) {
      finish();
      if (!heading[2]) fail(line, 'Missing scenario name');
      if (backgroundLine && !background.length) fail(backgroundLine, 'Background has no steps');
      current = {
        feature, featureDescription: description.join('\n'), scenario: heading[2],
        tags: [...featureTags, ...tags], given: [...background], when: [], then: [],
      };
      tags = [];
      scenarioLine = line;
      previous = undefined;
      outline = heading[1] === 'Scenario Outline';
      hasExamples = false;
      continue;
    }
    if (text.startsWith('Examples:')) {
      if (!current || !outline || !previous) fail(line, 'Examples must follow Scenario Outline steps');
      if (!lines[i + 1]?.text.startsWith('|')) fail(line, 'Missing Examples header');
      const header = lines[++i];
      const names = cells(header.text, header.line);
      if (names.some(n => !n) || new Set(names).size !== names.length) fail(header.line, 'Invalid Examples columns');
      if (!lines[i + 1]?.text.startsWith('|')) fail(line, 'Missing Examples data rows');
      while (lines[i + 1]?.text.startsWith('|')) {
        const item = lines[++i];
        const values = cells(item.text, item.line);
        if (names.length !== values.length) fail(item.line, 'Examples column count mismatch');
        const params = new Map(names.map((name, column) => [name, values[column]]));
        const expand = (s: string) => s.replace(/<([^<>]+)>/g, (_, name: string) =>
          params.get(name) ?? fail(item.line, 'Missing Examples column for placeholder'));
        scenarios.push({
          ...current, scenario: expand(current.scenario), outlineName: current.scenario,
          tags: [...current.tags, ...tags], given: current.given.map(expand),
          when: current.when.map(expand), then: current.then.map(expand),
        });
      }
      tags = [];
      hasExamples = true;
      continue;
    }

    const step = /^(Given|When|Then|And|But)(?:\s+(.+))?$/.exec(text);
    if (!step && feature && !current && !backgroundLine && !tags.length &&
        !/^(?:Rule:|Example:|Scenario Template:|\||\*\s)/.test(text)) {
      description.push(text);
      continue;
    }
    if (!step?.[2] || tags.length || hasExamples) fail(line, 'Unsupported or misplaced BDD line');
    const kind = ['And', 'But'].includes(step[1]) ? previous : step[1].toLowerCase() as Keyword;
    if (!kind) fail(line, 'And/But needs a previous step');
    if (!current) {
      if (!backgroundLine || kind !== 'given') fail(line, 'Background supports Given/And/But preconditions only');
      background.push(step[2]);
    } else {
      // BDDScenario stores three groups. A backwards transition would reorder the test.
      if ((previous === 'then' && kind !== 'then') || (previous === 'when' && kind === 'given')) {
        fail(line, 'Cannot preserve step order in Given/When/Then groups');
      }
      current[kind].push(step[2]);
    }
    previous = kind;
  }
  finish();
  if (tags.length) fail(lines.at(-1)!.line, 'Tags have no following scenario or examples');
  if (backgroundLine && !current) fail(backgroundLine, 'Background has no scenarios');
  return scenarios;
}
