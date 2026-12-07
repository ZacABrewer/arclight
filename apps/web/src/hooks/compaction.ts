import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { CompactionCandidateQuery, CompactionHistoryQuery, CompactionSearchRequest, CompactionSettingsInput } from '@arclight/shared';
import { compactionApi } from '../api/compaction.js';
import { t } from '../i18n/index.js';
import { useInvalidatingMutation } from './settings-keys.js';

export const compactionKeys = {
  all: ['compaction'] as const,
  settings: ['compaction', 'settings'] as const,
  summary: ['compaction', 'summary'] as const,
  candidates: (q: Partial<CompactionCandidateQuery>) => ['compaction', 'candidates', q] as const,
  history: (q: Partial<CompactionHistoryQuery>) => ['compaction', 'history', q] as const,
};

/** Job name of compaction searches; a finished one refreshes every compaction query (live.ts). */
export const COMPACTION_JOB = 'CompactionSearch';

export function useCompactionSettings() {
  return useQuery({ queryKey: compactionKeys.settings, queryFn: compactionApi.settings, retry: false });
}

export function useSaveCompactionSettings() {
  return useInvalidatingMutation((body: CompactionSettingsInput) => compactionApi.saveSettings(body), [compactionKeys.all], {
    errorTitle: t('hooks.compaction.couldNotSaveTheSettings'),
  });
}

export function useCompactionSummary() {
  return useQuery({ queryKey: compactionKeys.summary, queryFn: compactionApi.summary, retry: false });
}

export function useCompactionCandidates(query: Partial<CompactionCandidateQuery>) {
  return useQuery({ queryKey: compactionKeys.candidates(query), queryFn: () => compactionApi.candidates(query), retry: false, placeholderData: keepPreviousData });
}

export function useCompactionHistory(query: Partial<CompactionHistoryQuery>) {
  return useQuery({ queryKey: compactionKeys.history(query), queryFn: () => compactionApi.history(query), retry: false, placeholderData: keepPreviousData });
}

export function useCompactionSearch() {
  return useInvalidatingMutation((body: CompactionSearchRequest) => compactionApi.search(body), [], { errorTitle: t('hooks.compaction.couldNotStartTheSearch') });
}

export function useCompactionRun() {
  return useInvalidatingMutation(() => compactionApi.run(), [], { errorTitle: t('hooks.compaction.couldNotStartTheRun') });
}
