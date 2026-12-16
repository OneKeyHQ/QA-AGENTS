import type { AgentRole } from './task.js';

export interface KnowledgeEntry {
  id: string;
  category: 'locator' | 'recording' | 'quirk' | 'timing' | 'assertion' | 'process'
    | 'flaky' | 'bug-pattern' | 'best-practice' | 'platform-quirk';
  platform: string;
  pattern: string;
  description: string;
  confidence: number;
  usageCount?: number;
  lastUsed?: string;
  createdBy?: AgentRole;
}

export interface KnowledgeFile {
  version: string;
  lastUpdated: string;
  entries: KnowledgeEntry[];
}
