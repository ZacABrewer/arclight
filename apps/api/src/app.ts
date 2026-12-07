import { routeUnsafeRegexWarnings } from './regex-log.js';
import Fastify, { type FastifyInstance, type FastifyPluginAsync, type RawServerDefault, type RouteOptions } from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { WS_MAX_PAYLOAD } from './ws-limits.js';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Logger } from 'pino';
import type { AppConfig } from './config.js';
import type { Db } from './db/index.js';
import { EventBus } from './events.js';
import { Scheduler } from './scheduler.js';
import { registerSpa } from './spa.js';
import { installBasePath, basePathRewriter } from './base-path.js';
import { systemModule } from './modules/system/index.js';
import { jobsModule } from './modules/jobs/index.js';
import { eventsModule } from './modules/events/index.js';
import { healthModule } from './modules/health/index.js';
import { profilesModule } from './modules/profiles/index.js';
import { settingsModule } from './modules/settings/index.js';
import { metadataModule, metadata } from './modules/metadata/index.js';
import { libraryModuleWith, type MetadataLookup } from './modules/library/index.js';
import { musicModule } from './modules/music/index.js';
import { audiobooksModule } from './modules/audiobooks/index.js';
import { podcastsModule } from './modules/podcasts/index.js';
import { booksModule } from './modules/books/index.js';
import { indexersModule } from './modules/indexers/index.js';
import { solverModule } from './modules/solver/index.js';
import { downloadClientsModule } from './modules/download-clients/index.js';
import { historyModule } from './modules/history/index.js';
import { blocklistModule } from './modules/blocklist/index.js';
import { releasesModuleWith } from './modules/releases/index.js';
import { importsModuleWith } from './modules/imports/index.js';
import { notificationsModuleWith } from './modules/notifications/index.js';
import { summaryModule } from './modules/summary/index.js';
import { calendarModule } from './modules/calendar/index.js';
import { importListsModule } from './modules/import-lists/index.js';
import { logsModule } from './modules/logs/index.js';
import { debugModule } from './modules/debug/index.js';
import { bulkActionsModule } from './modules/bulk-actions/index.js';
import { backupModule } from './modules/backup/index.js';
import { compatApi, compatModule, type CompatMetadata } from './modules/compat/index.js';
import { migrateModule } from './modules/migrate/index.js';
import { vpnModule } from './modules/vpn/index.js';
import { torrentModule } from './modules/torrent/index.js';
import { subtitlesModule } from './modules/subtitles/index.js';
import { bulkModule } from './modules/bulk/index.js';
import { tagRulesModule } from './modules/tag-rules/index.js';
import { requestsModule } from './modules/requests/index.js';
import { authModule, installAuth } from './modules/auth/index.js';
import { appAuthModule } from './modules/app-auth/index.js';
import { householdsModule } from './modules/households/index.js';
import { guidesModule } from './modules/guides/index.js';
import { mediaServersModule } from './modules/media-servers/index.js';
import { retentionModule } from './modules/retention/index.js';
import { compactionModule } from './modules/compaction/index.js';
import { watchHistoryModule } from './modules/watch-history/index.js';
import { jellyfinPluginModule } from './modules/jellyfin-plugin/index.js';
import { watchStatsModule } from './modules/watch-stats/index.js';
import { collectionsModule } from './modules/collections/index.js';
import { tagSyncModule } from './modules/tag-sync/index.js';
import { mediaAnalysisModule } from './modules/media-analysis/index.js';
import { libraryHygieneModule } from './modules/library-hygiene/index.js';
import { healthScanModule } from './modules/health-scan/index.js';
import { statsModule } from './modules/stats/index.js';
import { updatesModule } from './modules/updates/index.js';
import { pushModule } from './modules/push/index.js';
import { mobileModule } from './modules/mobile/index.js';
import { configExportModule } from './modules/config-export/index.js';
import { auditModule, installAudit } from './modules/audit/index.js';
import { installMetrics, metricsModule } from './modules/metrics/index.js';
import { sceneMappingModule } from './modules/scene-mapping/index.js';
import { trackerStatsModule } from './modules/tracker-stats/index.js';
import { crossSeedModule } from './modules/cross-seed/index.js';
import { engineAgentModule } from './modules/engine-agent/index.js';
import { discordBotModule } from './modules/discord-bot/index.js';
import { transcodeModule } from './modules/transcode/index.js';
import { transferMetricsModule } from './modules/transfer-metrics/index.js';
import { profileMigrationModule } from './modules/profile-migration/index.js';
import { additionalLanguagesModule } from './modules/additional-languages/index.js';
import { themesModule } from './modules/themes/index.js';
import { searchModule } from './modules/search/index.js';
import { playbackModule } from './modules/playback/index.js';
import { wireModules } from './wiring.js';
import { parseTrustedProxies } from './trust-proxy.js';
import { OriginPolicy, parseCorsOrigins } from './origin-policy.js';
import { installSecurityHeaders } from './security-headers.js';

export interface AppContext {
  config: AppConfig;
  db: Db;
  bus: EventBus;
  scheduler: Scheduler;
  log: Logger;
  startedAt: Date;
}

// A module is a Fastify plugin that receives the shared context. It registers routes under
// /api/v1 and any jobs it owns. This is the only extension point; every feature area in
// the roadmap is a module.
export type AppModule = (
  ctx: AppContext,
) => FastifyPluginAsync<Record<never, never>, RawServerDefault, ZodTypeProvider>;

/** Test seams; production passes none. */
export interface BuildAppOptions {
  /** Replaces the metadata module's lookup for POST /series and /movie. */
  metadata?: MetadataLookup;
  /** Called with the context before any module is built (tests pre-seed per-context services). */
  onContext?: (ctx: AppContext) => void;
  /** Inject an ffprobe probe into imports when available. Default true. */
  probe?: boolean;
  /** Replaces the compat API's TMDB lookups (tests). */
  compatMetadata?: CompatMetadata;
  /** Sees every route as it is registered (the route-table access test). */
  onRoute?: (route: RouteOptions) => void;
}

export async function buildApp(config: AppConfig, db: Db, log: Logger, opts: BuildAppOptions = {}) {
  // Plugins get 5 minutes to start, not Fastify's 10 s: on a NAS with busy spinning disks, loading
  // the indexer definitions (hundreds of small files) took longer, so the boot failed with
  // AVV_ERR_PLUGIN_EXEC_TIMEOUT and the container restarted in a loop, adding to the disk load.
  // ARCLIGHT_BASE_PATH: the prefix is stripped before routing (base-path.ts), so routes keep their paths.
  const basePath = config.basePath ?? '';
  // ARCLIGHT_TRUSTED_PROXIES: which peers may set X-Forwarded-For/-Proto/-Host (trust-proxy.ts).
  // Every per-address rate limit and lockout keys on req.ip, so it must not come from the client.
  const trust = parseTrustedProxies(config.trustedProxies);
  if (trust.invalid.length > 0) log.warn({ entries: trust.invalid }, 'ARCLIGHT_TRUSTED_PROXIES: ignoring entries that are not IP addresses or CIDRs');
  const app = Fastify({
    loggerInstance: log,
    trustProxy: trust.setting,
    pluginTimeout: 300_000,
    ...(basePath ? { rewriteUrl: basePathRewriter(basePath) } : {}),
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  if (opts.onRoute) app.addHook('onRoute', opts.onRoute);
  if (basePath) installBasePath(app as unknown as FastifyInstance, basePath);

  routeUnsafeRegexWarnings(log);
  const bus = new EventBus();
  const scheduler = new Scheduler(db, bus, log.child({ component: 'scheduler' }));
  const ctx: AppContext = { config, db, bus, scheduler, log, startedAt: new Date() };
  opts.onContext?.(ctx);
  // Cross-module dependency objects for the pipeline (see wiring.ts for the flows).
  const wiring = wireModules(ctx, opts.probe === undefined ? {} : { probe: opts.probe });

  // Metrics first: its request hooks must see every route registered after it.
  // (Cast: the root instance carries the pino Logger and Zod provider types; the plugin only adds hooks and one route.)
  await installMetrics(app as unknown as FastifyInstance, ctx);
  // CORS: only the page's own origin, the Application URL, the portal hostnames and
  // ARCLIGHT_CORS_ORIGINS are answered with credentials; the Arclight player app (capacitor://localhost
  // on iOS, https://localhost / http://localhost on Android) and signed media links get CORS without
  // credentials (the app sends `Authorization: Bearer`); any other origin gets no CORS headers
  // (origin-policy.ts). The app reads the download file name and the stream headers, so those are
  // exposed. The methods are listed because @fastify/cors only allows GET/HEAD/POST by default,
  // which blocks the app's progress and queue PUTs and its DELETEs.
  const origins = new OriginPolicy(db, parseCorsOrigins(config.corsOrigins), { dev: !config.webDist });
  const corsBase = {
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    exposedHeaders: ['content-disposition', 'content-length', 'content-range', 'accept-ranges', 'retry-after', 'x-arclight-backend', 'x-arclight-transcode'],
  };
  await app.register(cors, {
    delegator: (req, cb) => {
      const origin = req.headers.origin;
      const verdict = origins.verdict(req, origin);
      if (verdict === 'refused' || !origin) return cb(null, { ...corsBase, origin: false });
      cb(null, { ...corsBase, origin, credentials: verdict === 'credentialed' });
    },
  });
  // nosniff, Referrer-Policy, frame protection on everything; a CSP on HTML pages; HSTS on the
  // Application URL's https host (security-headers.ts).
  installSecurityHeaders(app as unknown as FastifyInstance, db);
  await app.register(websocket, { options: { maxPayload: WS_MAX_PAYLOAD } });

  // Dependency-safe order: providers before the pipeline modules that consume them.
  const modules: AppModule[] = [
    systemModule,
    logsModule,
    healthModule,
    jobsModule,
    eventsModule,
    settingsModule,
    // Applies ARCLIGHT_CONFIG_FILE / ARCLIGHT_SETTING__* at registration, before any onReady.
    configExportModule,
    backupModule,
    metadataModule,
    libraryModuleWith({ metadata: opts.metadata ?? metadata, commands: wiring.library }),
    // Artists, albums, tracks and audio files (features.music); refresh jobs live in metadata.
    musicModule,
    // Authors, books, series (features.audiobooks), plus the shared audio routes (POST /command, GET /audiofile).
    audiobooksModule,
    // Podcasts (features.podcasts): feeds, episode downloads, suggestions, /settings/podcasts.
    podcastsModule,
    // Ebooks and comics (the Books section): authors, books, comic series, issues, requests.
    booksModule,
    profilesModule,
    guidesModule,
    // Theme packs: catalogue, pack files and the sync from the repository.
    themesModule,
    indexersModule,
    solverModule,
    downloadClientsModule,
    historyModule,
    blocklistModule,
    releasesModuleWith(wiring.releases),
    importListsModule,
    importsModuleWith(wiring.imports),
    // Profile fit, profile-change history and the replacement work list (searches via releases).
    profileMigrationModule,
    // Scene / absolute numbering rules (rescans go through the imports service).
    sceneMappingModule,
    // Imports dispatch their own import/upgrade notifications through the wiring.
    notificationsModuleWith({ translateImported: false }),
    // Daily summary and alert settings (quiet hours) over notifications, health and the queue.
    summaryModule,
    mediaServersModule,
    retentionModule,
    // Smaller copies of files already in the library (searches and grabs through releases).
    compactionModule,
    mediaAnalysisModule,
    // Transcode / remux rules; re-analysis after a transcode goes through media-analysis.
    transcodeModule,
    libraryHygieneModule,
    // Library health scan: broken / wrong files and their fix actions (blocklist, search via releases).
    healthScanModule,
    statsModule,
    updatesModule,
    // Requests do not send their own pushes yet, so the bus listener stays on.
    pushModule,
    // Arclight Admin (companion app) devices; adds the push relay as a second channel of the push module's notify().
    mobileModule,
    subtitlesModule,
    // Bulk search / rename / subtitle search over many selected items (library and Wanted lists).
    bulkModule,
    // Tag management and tag rules (auto-tagging on library events and a daily pass).
    tagRulesModule,
    // "Add additional…" languages, over subtitles, releases and the library.
    additionalLanguagesModule,
    requestsModule,
    // Watch history from Jellyfin/Emby (catch-up and account sync, timeline); creates linked users through requests.
    watchHistoryModule,
    // /jellyfin/*: the Arclight Jellyfin plugin's API over requests, discover and the watch history.
    jellyfinPluginModule,
    watchStatsModule,
    collectionsModule,
    tagSyncModule,
    // Slash commands and request channel posts over the requests service.
    discordBotModule,
    calendarModule,
    compatModule,
    migrateModule,
    vpnModule,
    torrentModule,
    // Transfer history: samples the queue, the engine and the VPN status.
    transferMetricsModule,
    // System → Debugging: process snapshot and read-only diagnostic console over the above.
    debugModule,
    // Private-tracker helpers and cross-seeding over torrent, indexers and download clients.
    trackerStatsModule,
    crossSeedModule,
    // Serves the built-in engine to other Arclight instances.
    engineAgentModule,
    authModule,
    // The Arclight player app: device tokens (Bearer), QR pairing, /app/devices.
    appAuthModule,
    // Household profiles: owner-profile backfill, /households and /users/:userId/profiles.
    householdsModule,
    auditModule,
    // POST /bulk: one action over many rows of a settings / activity / system list.
    bulkActionsModule,
    // GET /search/universal: the topbar search over everything above, scoped to the caller.
    searchModule,
    // The built-in player (music and audiobooks); reads the library, auth and watch history.
    playbackModule,
    metricsModule,
  ];
  await app.register(
    async (api) => {
      // Auth first: the hook must be on this scope before any module's routes are added.
      // Public routes and bypass rules: modules/auth/hook.ts.
      installAuth(api, ctx);
      // Audit right after auth so every mutating request on this scope is recorded.
      installAudit(api, ctx);
      for (const mod of modules) await api.register(mod(ctx));
    },
    { prefix: '/api/v1' },
  );
  // Sonarr/Radarr-shaped API for third-party tools; mounted at the root (/api/v3, probes).
  await app.register(compatApi(ctx, opts.compatMetadata ? { metadata: opts.compatMetadata } : {}));

  if (config.webDist) {
    // Static files + SPA fallback (anything that is not /api gets the web app's index, with
    // the request portal's paths and hostnames applied).
    // (Cast: as for installMetrics above.)
    await registerSpa(app as unknown as FastifyInstance, ctx, config.webDist, basePath);
  }

  app.addHook('onReady', async () => scheduler.start());
  app.addHook('onClose', async () => scheduler.stop());
  app.addHook('onClose', async () => wiring.dispose());

  return app;
}
