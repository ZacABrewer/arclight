import type { AppContext, AppModule } from '../../app.js';
import { releasesServiceFor } from '../releases/index.js';
import { COMPACTION_JOB, registerCompactionJobs, runCompaction } from './jobs.js';
import { compactionRoutes } from './routes.js';
import { CompactionService } from './service.js';

export { CompactionService, CompactionError, candidateReason, effectiveRules, type CompactionServiceOptions } from './service.js';
export { COMPACTION_JOB, COMPACTION_CRON } from './jobs.js';
export * from './schema.js';

// Compaction: smaller copies of files already in the library (docs/using/compaction.md). The
// releases module searches, decides (compaction specs) and grabs; the import replaces the file.

const services = new WeakMap<AppContext, CompactionService>();

export function compactionServiceFor(ctx: AppContext): CompactionService {
  let service = services.get(ctx);
  if (!service) {
    service = new CompactionService({
      db: ctx.db,
      releases: () => releasesServiceFor(ctx),
      log: ctx.log.child({ module: 'compaction' }),
    });
    services.set(ctx, service);
  }
  return service;
}

export const compactionModule: AppModule = (ctx) => async (app) => {
  const service = compactionServiceFor(ctx);
  await app.register(
    compactionRoutes(service, {
      // Same key as the scheduled job: one compaction search at a time, so indexers see one item at a time.
      startSearch: (request) =>
        ctx.scheduler.runTask(
          COMPACTION_JOB,
          'manual',
          async ({ signal }) => {
            const outcomes = await service.search(request, signal);
            const grabbed = outcomes.filter((o) => o.result === 'grabbed');
            if (outcomes.length === 1) return outcomes[0]!.message;
            return `${outcomes.length} file(s) searched, ${grabbed.length} grabbed`;
          },
          { key: COMPACTION_JOB },
        ).job,
      startRun: () => ctx.scheduler.runTask(COMPACTION_JOB, 'manual', runCompaction(service, { manual: true }), { key: COMPACTION_JOB }).job,
    }),
  );
  registerCompactionJobs(ctx.scheduler, service);
};
