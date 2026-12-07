import {
  CompactionCandidatePage,
  CompactionCandidateQuery,
  CompactionHistoryPage,
  CompactionHistoryQuery,
  CompactionSearchRequest,
  CompactionSettings,
  CompactionSummary,
  ErrorResponse,
  Job,
} from '@arclight/shared';
import type { FastifyPluginAsync, RawServerDefault } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { CompactionError, type CompactionErrorCode, type CompactionService } from './service.js';

const statusFor: Record<CompactionErrorCode, number> = { NOT_FOUND: 404, VALIDATION: 400 };
const errors = { 400: ErrorResponse, 404: ErrorResponse };

export interface CompactionRoutesOptions {
  /** Starts a CompactionSearch job for one file / movie / series and answers its initial row. */
  startSearch(request: CompactionSearchRequest): Job;
  /** Starts a library-wide run (also while the schedule is off). */
  startRun(): Job;
}

// Admin only (the auth hook refuses non-admins on routes without `config.access`).
export function compactionRoutes(
  service: CompactionService,
  opts: CompactionRoutesOptions,
): FastifyPluginAsync<Record<never, never>, RawServerDefault, ZodTypeProvider> {
  return async (app) => {
    app.setErrorHandler((err, req, reply) => {
      if (err instanceof CompactionError) return reply.code(statusFor[err.code]).send({ error: err.message, code: err.code });
      if (err instanceof Error && 'validation' in err && err.validation) {
        return reply.code(400).send({ error: err.message, code: 'VALIDATION' });
      }
      req.log.error({ err }, 'unhandled compaction error');
      return reply.code(500).send({ error: 'internal error' });
    });

    app.get('/settings/compaction', { schema: { response: { 200: CompactionSettings } } }, async () => service.settings());

    app.put('/settings/compaction', { schema: { body: CompactionSettings, response: { 200: CompactionSettings, ...errors } } }, async (req) =>
      service.updateSettings(req.body),
    );

    app.get('/compaction/summary', { schema: { response: { 200: CompactionSummary } } }, async () => service.summary());

    app.get(
      '/compaction/candidates',
      { schema: { querystring: CompactionCandidateQuery, response: { 200: CompactionCandidatePage, ...errors } } },
      async (req) => service.candidates(req.query),
    );

    app.get(
      '/compaction/history',
      { schema: { querystring: CompactionHistoryQuery, response: { 200: CompactionHistoryPage, ...errors } } },
      async (req) => service.history(req.query),
    );

    app.post('/compaction/search', { schema: { body: CompactionSearchRequest, response: { 202: Job, ...errors } } }, async (req, reply) =>
      reply.code(202).send(opts.startSearch(req.body)),
    );

    app.post('/compaction/run', { schema: { response: { 202: Job } } }, async (_req, reply) => reply.code(202).send(opts.startRun()));
  };
}
