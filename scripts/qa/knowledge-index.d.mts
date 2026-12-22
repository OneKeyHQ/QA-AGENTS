import type { KnowledgeEntry } from '../../src/types/knowledge.js';

interface Pattern extends Pick<KnowledgeEntry, 'id' | 'category' | 'platform' | 'pattern' | 'confidence'> {
  details: string;
  superseded_by?: string;
  scenario?: string;
}

export interface Catalog {
  patterns: Pattern[];
}

interface Index {
  current: Map<string, string>;
  entries: Map<string, Pattern>;
}

export function buildIndex(data: Catalog, check?: boolean): Index;
export function queryIndex(index: Index, filters: {
  id?: string;
  category?: string;
  platform?: string;
  keyword?: string;
  scenario?: string;
}): { result: Pattern[]; errors: string[]; redirects: Map<string, Set<string>>;
  textHits: Set<string>; topicHits: Set<string> };
