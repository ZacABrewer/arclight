import type { Scheduler } from '../../scheduler.js';
import type { CompactionService } from './service.js';

export const COMPACTION_JOB = 'CompactionSearch';
/** Nightly at 04:15, after the backups and the retention sweep; a no-op while compaction is off. */
export const COMPACTION_CRON = '15 4 * * *';

export function runCompaction(service: CompactionService, opts: { manual?: boolean } = {}) {
  return async ({ signal }: { signal: AbortSignal }) => service.run({ signal, ...(opts.manual ? { manual: true } : {}) });
}

export function registerCompactionJobs(scheduler: Scheduler, service: CompactionService): void {
  scheduler.register({ name: COMPACTION_JOB, cron: COMPACTION_CRON, handler: runCompaction(service) });
}
