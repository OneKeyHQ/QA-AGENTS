import { resolve } from 'node:path';
import { readJSON, writeJSON } from '../utils/file-utils.js';
import { buildIndex, queryIndex, type Catalog } from '../../scripts/qa/knowledge-index.mjs';
import type { KnowledgeEntry, KnowledgeFile } from '../types/knowledge.js';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

export interface SearchOptions {
  category?: KnowledgeEntry['category'];
  platform?: string;
  keyword?: string;
}

export class KnowledgeBase {
  constructor(private readonly filePath = resolve(PROJECT_ROOT, 'shared', 'knowledge.json')) {}

  private loadFromDisk(): KnowledgeFile | Catalog {
    try {
      return readJSON<KnowledgeFile | Catalog>(this.filePath);
    } catch (error) {
      // A malformed catalog must never be replaced by an empty legacy file.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return { version: '1.0.0', lastUpdated: '', entries: [] };
    }
  }

  // Mutators only support the old entries format. The shared patterns catalog is curated separately.
  private writable(): KnowledgeFile {
    const data = this.loadFromDisk();
    if ('patterns' in data || !Array.isArray(data.entries) ||
        resolve(this.filePath) === resolve(PROJECT_ROOT, 'shared', 'knowledge.json')) {
      throw new Error('Use Knowledge Builder to maintain shared/knowledge.json');
    }
    return data;
  }

  private save(data: KnowledgeFile): void {
    data.lastUpdated = new Date().toISOString();
    writeJSON(this.filePath, data);
  }

  private nextId(data: KnowledgeFile): string {
    const maxNum = data.entries.reduce((max, entry) => {
      const match = entry.id.match(/^K-(\d+)$/);
      return match ? Math.max(max, parseInt(match[1], 10)) : max;
    }, 0);
    return `K-${String(maxNum + 1).padStart(3, '0')}`;
  }

  addEntry(entry: Omit<KnowledgeEntry, 'id'>): KnowledgeEntry {
    const data = this.writable();
    const newEntry: KnowledgeEntry = {
      id: this.nextId(data),
      ...entry,
    };
    data.entries.push(newEntry);
    this.save(data);
    return newEntry;
  }

  search(options: SearchOptions): KnowledgeEntry[] {
    const data = this.loadFromDisk();
    if ('patterns' in data) {
      const { result, errors } = queryIndex(buildIndex(data), options);
      if (errors.length) throw new Error(errors.join(', '));
      return result.map(p => ({ ...p, description: p.details }));
    }
    return data.entries.filter((entry) => {
      if (options.category && entry.category !== options.category) return false;
      if (options.platform && entry.platform !== options.platform && entry.platform !== 'all') {
        return false;
      }
      if (options.keyword) {
        const kw = options.keyword.toLowerCase();
        const inPattern = entry.pattern.toLowerCase().includes(kw);
        const inDescription = entry.description.toLowerCase().includes(kw);
        if (!inPattern && !inDescription) return false;
      }
      return true;
    });
  }

  getEntry(id: string): KnowledgeEntry | undefined {
    const data = this.loadFromDisk();
    if ('patterns' in data) {
      const { current, entries } = buildIndex(data);
      const p = entries.get(current.get(id) ?? id);
      return p && { ...p, description: p.details };
    }
    return data.entries.find((e) => e.id === id);
  }

  updateConfidence(id: string, delta: number): KnowledgeEntry | undefined {
    const data = this.writable();
    const entry = data.entries.find((e) => e.id === id);
    if (!entry) return undefined;
    entry.confidence = Math.max(0, Math.min(1, entry.confidence + delta));
    this.save(data);
    return entry;
  }

  incrementUsage(id: string): KnowledgeEntry | undefined {
    const data = this.writable();
    const entry = data.entries.find((e) => e.id === id);
    if (!entry) return undefined;
    entry.usageCount = (entry.usageCount ?? 0) + 1;
    entry.lastUsed = new Date().toISOString();
    this.save(data);
    return entry;
  }

  getTopPatterns(category: KnowledgeEntry['category'], limit: number = 10): KnowledgeEntry[] {
    const data = this.loadFromDisk();
    // The maintained catalog records no usage counts. Hits are not evidence of adoption.
    if ('patterns' in data) return [];
    return data.entries
      .filter((e) => e.category === category)
      .sort((a, b) => b.confidence * (b.usageCount ?? 0) - a.confidence * (a.usageCount ?? 0))
      .slice(0, limit);
  }
}
