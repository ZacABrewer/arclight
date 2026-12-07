import {
  CompactionCandidatePage,
  CompactionHistoryPage,
  CompactionSettings,
  CompactionSummary,
  Job,
  type CompactionCandidateQuery,
  type CompactionHistoryQuery,
  type CompactionSearchRequest,
  type CompactionSettingsInput,
} from '@arclight/shared';
import { request } from './client.js';

// Paths mirror apps/api/src/modules/compaction/routes.ts (docs/API.md § compaction).

export const compactionApi = {
  settings: () => request('/settings/compaction', CompactionSettings),
  saveSettings: (body: CompactionSettingsInput) => request('/settings/compaction', CompactionSettings, { method: 'PUT', json: body }),
  summary: () => request('/compaction/summary', CompactionSummary),
  candidates: (query: Partial<CompactionCandidateQuery> = {}) => request('/compaction/candidates', CompactionCandidatePage, { query }),
  history: (query: Partial<CompactionHistoryQuery> = {}) => request('/compaction/history', CompactionHistoryPage, { query }),
  /** Starts a CompactionSearch job for one file, a movie or a series (202). */
  search: (body: CompactionSearchRequest) => request('/compaction/search', Job, { method: 'POST', json: body }),
  /** Starts a library-wide CompactionSearch job (202). */
  run: () => request('/compaction/run', Job, { method: 'POST' }),
};
