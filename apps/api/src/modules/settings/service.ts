import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import {
  AlertSettings,
  applyAudiobookMetadataUpdate,
  applyMusicMetadataUpdate,
  AudiobookMetadataSettings,
  AudioImportSettings,
  AudioRequestDefaults,
  BackupSettings,
  BOOKS_SECRET_FIELDS,
  BooksSettings,
  CompatSettings,
  CrossSeedSettings,
  DiscordBotSettings,
  EngineAgentSettings,
  FeatureSettings,
  type FeatureSettingsInput,
  maskMusicMetadataSettings,
  MusicMetadataSettings,
  MusicPlaylistsSettings,
  SoulseekSettings,
  CommunityCatalogueSettings,
  CompactionSettings,
  DefinitionFeedSettings,
  GuidesSettings,
  HealthScanSettings,
  ThemeSettings,
  ImportListSettings,
  IndexerGlobalSettings,
  IndexerOptionsSection,
  MediaManagementSettings,
  MediaServerSettings,
  MediaServersSettings,
  MetadataSettings,
  MetricsSettings,
  AuditSettings,
  NamingConfig,
  PlayerSettings,
  PodcastSettings,
  ProfileMigrationSettings,
  ReleasesSettings,
  RequestsSettings,
  SECRET_MASK,
  SecuritySettings,
  SignInSettings,
  IdentitySettings,
  SolverSettings,
  SubtitleSettings,
  SeedingRulesSettings,
  TorrentSettings,
  TorrentSlowModeState,
  TorrentSpeedSettings,
  TranscodeSettings,
  VpnSettings,
  WatchHistorySettings,
  WatchStatsSettings,
  CollectionsSettings,
  type MetadataSettingsResponse,
  type MetadataSettingsUpdate,
  type MusicMetadataSettingsResponse,
  type MusicMetadataSettingsUpdate,
  type AudiobookMetadataSettingsUpdate,
  UpdateSettings,
} from '@arclight/shared';
import type { Db } from '../../db/index.js';
import { settings } from '../../db/schema.js';

// Typed access to the `settings` table. Each section is one row (key = section name, value =
// JSON) validated by a Zod schema from the shared contract. Reads always go to the database so
// every module sees the latest value without a cache to invalidate.

const sections = {
  metadata: MetadataSettings,
  // Owned by the imports module (routes under /settings/mediamanagement and /settings/naming).
  mediaManagement: MediaManagementSettings,
  naming: NamingConfig,
  // Decision-engine knobs read by the releases module (routes under /settings/releases).
  releases: ReleasesSettings,
  // Owned by the vpn module (routes under /settings/vpn; secrets masked there).
  vpn: VpnSettings,
  // Owned by the auth module (auth method, API key, setup state; routes under /settings/security).
  security: SecuritySettings,
  // Owned by the auth module: how non-admins sign in (routes under /settings/signin).
  signIn: SignInSettings,
  // Owned by the auth module: identity providers (OpenID Connect), the password form, the admin
  // two-factor requirement and forward-auth (routes under /settings/identity; secrets masked there).
  identity: IdentitySettings,
  // Owned by the import-lists module (sync interval, clean library; routes under /settings/importlists).
  importLists: ImportListSettings,
  // Owned by the subtitles module (routes under /subtitle/settings; provider secrets masked there).
  subtitles: SubtitleSettings,
  // Owned by the compat module (Sonarr/Radarr-shaped /api/v3; routes under /settings/compat).
  compat: CompatSettings,
  // Owned by the backup module (folder, schedule, retention; routes under /settings/backup).
  backup: BackupSettings,
  // Owned by the torrent module (built-in engine; routes under /settings/torrent).
  torrent: TorrentSettings,
  // Owned by the torrent module: alternative limits and their weekly schedule (routes under
  // /settings/torrent/speed), the manual slow-mode switch (/torrent/slowmode) and the seeding
  // rules (/settings/torrent/seedingrules).
  torrentSpeed: TorrentSpeedSettings,
  torrentSlowMode: TorrentSlowModeState,
  seedingRules: SeedingRulesSettings,
  // Owned by the indexers module (RSS interval, subtitle/flag options; routes under
  // /settings/indexers, merged there with minimum age / retention / maximum size from `releases`).
  indexers: IndexerOptionsSection,
  // Owned by the requests module (routes under /settings/requests).
  requests: RequestsSettings,
  // Owned by the requests module: where approved music/audiobook requests land (routes under
  // /settings/audiorequests).
  audioRequests: AudioRequestDefaults,
  // Owned by the requests module (Jellyfin/Emby/Plex for sign-in, watchlists, availability;
  // routes under /settings/mediaserver, apiKey masked there).
  mediaServer: MediaServerSettings,
  // Owned by the media-servers module: the list of Jellyfin/Emby/Plex connections with per-feature
  // flags (availability, retention, refresh); routes under /mediaserver, apiKey masked there.
  mediaServers: MediaServersSettings,
  // Owned by the watch-history module: catch-up sync interval, full-read interval and how long
  // the play timeline is kept (routes under /settings/watchhistory).
  watchHistory: WatchHistorySettings,
  // Owned by the solver module (built-in Cloudflare challenge solver; routes under /settings/solver).
  solver: SolverSettings,
  // Owned by the guides module (TRaSH-style format/score sync; routes under /settings/guides).
  guides: GuidesSettings,
  // Owned by the metrics module (GET /metrics; allowAnonymous).
  metrics: MetricsSettings,
  // Owned by the audit module (enabled, retentionDays).
  audit: AuditSettings,
  // Owned by the cross-seed module (routes under /settings/crossseed).
  crossSeed: CrossSeedSettings,
  // Owned by the engine-agent module (routes under /settings/engineagent).
  engineAgent: EngineAgentSettings,
  // Owned by the discord-bot module (routes under /settings/discordbot; botToken masked there).
  discordBot: DiscordBotSettings,
  // Owned by the summary module: quiet hours and the daily summary (routes under /settings/alerts).
  alerts: AlertSettings,
  // Owned by the profile-migration module (automatic mode; routes under /profilemigration/settings).
  profileMigration: ProfileMigrationSettings,
  // Owned by the themes module: default theme, user choice and pack sync (routes under /settings/themes).
  themes: ThemeSettings,
  // Media types beyond series and movies, off by default (routes under /settings/features).
  features: FeatureSettings,
  // Owned by the music module: MusicBrainz / Fanart.tv access and release choice (routes under
  // /settings/musicmetadata; fanartApiKey masked there).
  musicMetadata: MusicMetadataSettings,
  // Owned by the audiobooks module: Audible region, Audnexus / OpenLibrary access and rate limits
  // (routes under /settings/audiobookmetadata; no secrets).
  audiobookMetadata: AudiobookMetadataSettings,
  // Owned by the audio importer (imports/audio): track matching (routes under /settings/audio).
  audio: AudioImportSettings,
  // Owned by music/soulseek: the optional slskd source, off by default (routes under
  // /settings/soulseek; apiKey masked there).
  soulseek: SoulseekSettings,
  // Owned by music/playlists: playlist sources, outputs and similar artists (routes under
  // /settings/musicplaylists; secrets masked there).
  musicPlaylists: MusicPlaylistsSettings,
  // Owned by the health-scan module: schedule, mode and throttling (routes under /settings/healthscan).
  healthScan: HealthScanSettings,
  // Owned by the transcode module: software fallback (routes under /settings/transcode).
  transcode: TranscodeSettings,
  // Owned by the watch-stats module: what the Jellyfin plugin shows, Wrapped share links and the
  // weekly newsletter (routes under /settings/watchstats).
  watchStats: WatchStatsSettings,
  // Owned by the collections module: Leaving Soon and the servers smart collections sync to
  // (routes under /settings/collections).
  collections: CollectionsSettings,
  // Owned by the podcasts module: root folder, naming, polling, defaults and Podcast Index
  // credentials (routes under /settings/podcasts; podcastIndexSecret masked there).
  podcasts: PodcastSettings,
  // Owned by the books module: catalogue sources, naming and search (routes under /books/settings;
  // BOOKS_SECRET_FIELDS masked there).
  books: BooksSettings,
  // Owned by the playback module: the built-in player switch, remote streaming and its bitrate cap,
  // and how long signed stream links last (routes under /settings/player).
  player: PlayerSettings,
  // Owned by the updates module: version checks, channel and auto-update window (routes under
  // /settings/updates). Registered here so config files and ARCLIGHT_SETTING__updates__* reach it.
  updates: UpdateSettings,
  // Owned by the compaction module: smaller copies of files already in the library (routes under
  // /settings/compaction).
  compaction: CompactionSettings,
} as const;

export type SettingsSection = keyof typeof sections;

/** Every registered section name (config export/import walks these). */
export function settingsSections(): SettingsSection[] {
  return Object.keys(sections) as SettingsSection[];
}

/** Validate a whole section value without writing it; returns the parsed value or the error message. */
export function validateSection(
  section: SettingsSection,
  value: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const parsed = sections[section].safeParse(value);
  if (parsed.success) return { ok: true, value: parsed.data as Record<string, unknown> };
  return { ok: false, error: parsed.error.message };
}
export type SectionValue<K extends SettingsSection> = z.infer<(typeof sections)[K]>;
/** What a caller may hand to setSection: fields with defaults may be left out. */
export type SectionInput<K extends SettingsSection> = z.input<(typeof sections)[K]>;

export class SettingsError extends Error {
  constructor(
    readonly code: 'VALIDATION',
    message: string,
  ) {
    super(message);
    this.name = 'SettingsError';
  }
}

/** Read a section; missing rows and missing fields fall back to the schema defaults. */
export function getSection<K extends SettingsSection>(db: Db, section: K): SectionValue<K> {
  const row = db.select().from(settings).where(eq(settings.key, section)).get();
  const parsed = sections[section].safeParse(row?.value ?? {});
  // A stored value that no longer validates (e.g. hand-edited) must not take the api down:
  // fall back to defaults rather than throwing on every read.
  if (parsed.success) return parsed.data as SectionValue<K>;
  return sections[section].parse({}) as SectionValue<K>;
}

/** Validate and persist a whole section. */
export function setSection<K extends SettingsSection>(
  db: Db,
  section: K,
  value: SectionValue<K> | SectionInput<K>,
  now: string = new Date().toISOString(),
): SectionValue<K> {
  const parsed = sections[section].safeParse(value);
  if (!parsed.success) throw new SettingsError('VALIDATION', parsed.error.message);
  db.insert(settings)
    .values({ key: section, value: parsed.data, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed.data, updatedAt: now } })
    .run();
  return parsed.data as SectionValue<K>;
}

// ---------------------------------------------------------------------------------------
// metadata section: secret masking
// ---------------------------------------------------------------------------------------

export function maskMetadataSettings(value: MetadataSettings): MetadataSettingsResponse {
  return {
    tmdbApiKey: value.tmdbApiKey ? SECRET_MASK : null,
    language: value.language,
    region: value.region,
  };
}

/** Merge a client update onto the stored section. The mask (or an omitted key) keeps the stored key. */
export function applyMetadataUpdate(current: MetadataSettings, update: MetadataSettingsUpdate): MetadataSettings {
  const next: MetadataSettings = {
    language: update.language ?? current.language,
    region: update.region ?? current.region,
  };
  const key = update.tmdbApiKey;
  if (key === undefined || key === SECRET_MASK) {
    if (current.tmdbApiKey) next.tmdbApiKey = current.tmdbApiKey;
  } else if (key !== null && key.trim() !== '') {
    next.tmdbApiKey = key.trim();
  }
  return next;
}

export function getMetadataSettings(db: Db): MetadataSettingsResponse {
  return maskMetadataSettings(getSection(db, 'metadata'));
}

export function updateMetadataSettings(db: Db, update: MetadataSettingsUpdate): MetadataSettingsResponse {
  const next = applyMetadataUpdate(getSection(db, 'metadata'), update);
  return maskMetadataSettings(setSection(db, 'metadata', next));
}

// ---------------------------------------------------------------------------------------
// musicMetadata section: secret masking (helpers live in the shared contract)
// ---------------------------------------------------------------------------------------

export function getMusicMetadataSettings(db: Db): MusicMetadataSettingsResponse {
  return maskMusicMetadataSettings(getSection(db, 'musicMetadata'));
}

export function updateMusicMetadataSettings(db: Db, update: MusicMetadataSettingsUpdate): MusicMetadataSettingsResponse {
  const next = applyMusicMetadataUpdate(getSection(db, 'musicMetadata'), update);
  return maskMusicMetadataSettings(setSection(db, 'musicMetadata', next));
}

// ---------------------------------------------------------------------------------------
// audiobookMetadata section (merge helper lives in the shared contract)
// ---------------------------------------------------------------------------------------

export function getAudiobookMetadataSettings(db: Db): AudiobookMetadataSettings {
  return getSection(db, 'audiobookMetadata');
}

export function updateAudiobookMetadataSettings(db: Db, update: AudiobookMetadataSettingsUpdate): AudiobookMetadataSettings {
  return setSection(db, 'audiobookMetadata', applyAudiobookMetadataUpdate(getSection(db, 'audiobookMetadata'), update));
}

// ---------------------------------------------------------------------------------------
// books section: secret masking
// ---------------------------------------------------------------------------------------

/** The `books` section with every stored secret (BOOKS_SECRET_FIELDS) replaced by SECRET_MASK. */
export function maskBooksSettings(value: BooksSettings): BooksSettings {
  const metadata = { ...value.metadata };
  for (const field of BOOKS_SECRET_FIELDS) if (metadata[field]) metadata[field] = SECRET_MASK;
  return { ...value, metadata };
}

export function getBooksSettings(db: Db): BooksSettings {
  return maskBooksSettings(getSection(db, 'books'));
}

/** Replace the `books` section; a secret sent back as SECRET_MASK keeps the stored value. */
export function updateBooksSettings(db: Db, update: unknown): BooksSettings {
  const parsed = BooksSettings.safeParse(update);
  if (!parsed.success) throw new SettingsError('VALIDATION', parsed.error.message);
  const current = getSection(db, 'books');
  const next = parsed.data;
  for (const field of BOOKS_SECRET_FIELDS) {
    if (next.metadata[field] === SECRET_MASK) next.metadata[field] = current.metadata[field];
    else next.metadata[field] = next.metadata[field].trim();
  }
  return maskBooksSettings(setSection(db, 'books', next));
}

// ---------------------------------------------------------------------------------------
// features / audio sections
// ---------------------------------------------------------------------------------------

export function getFeatureSettings(db: Db): FeatureSettings {
  return getSection(db, 'features');
}

export function updateFeatureSettings(db: Db, value: FeatureSettingsInput): FeatureSettings {
  // Input type: media types added later (podcasts) default to off when a caller leaves them out.
  return setSection(db, 'features', value);
}

export function getAudioImportSettings(db: Db): AudioImportSettings {
  return getSection(db, 'audio');
}

export function updateAudioImportSettings(db: Db, value: AudioImportSettings): AudioImportSettings {
  return setSection(db, 'audio', value);
}

// ---------------------------------------------------------------------------------------
// releases section
// ---------------------------------------------------------------------------------------

export function getReleasesSettings(db: Db): ReleasesSettings {
  return getSection(db, 'releases');
}

export function updateReleasesSettings(db: Db, value: ReleasesSettings): ReleasesSettings {
  return setSection(db, 'releases', value);
}

// ---------------------------------------------------------------------------------------
// indexer options (Settings -> Indexer options): a view over two sections
// ---------------------------------------------------------------------------------------

/** Minimum age / retention / maximum size from `releases`, the rest from `indexers`. */
export function getIndexerGlobalSettings(db: Db): IndexerGlobalSettings {
  const releases = getSection(db, 'releases');
  // The definition feed shares the section but has its own routes (/indexer/definition/feed).
  const { definitionFeed: _feed, communityCatalogue: _community, ...options } = getSection(db, 'indexers');
  return {
    minimumAgeMinutes: releases.minimumAgeMinutes,
    retentionDays: releases.retentionDays,
    maximumSizeMb: releases.maximumSizeMb,
    ...options,
  };
}

export function updateIndexerGlobalSettings(db: Db, value: IndexerGlobalSettings): IndexerGlobalSettings {
  const parsed = IndexerGlobalSettings.safeParse(value);
  if (!parsed.success) throw new SettingsError('VALIDATION', parsed.error.message);
  const v = parsed.data;
  const releases = getSection(db, 'releases');
  setSection(db, 'releases', {
    ...releases,
    minimumAgeMinutes: v.minimumAgeMinutes,
    retentionDays: v.retentionDays,
    maximumSizeMb: v.maximumSizeMb,
  });
  setSection(db, 'indexers', {
    definitionFeed: getSection(db, 'indexers').definitionFeed,
    communityCatalogue: getSection(db, 'indexers').communityCatalogue,
    rssSyncIntervalMinutes: v.rssSyncIntervalMinutes,
    allowHardcodedSubs: v.allowHardcodedSubs,
    whitelistedHardcodedSubs: v.whitelistedHardcodedSubs,
    preferIndexerFlags: v.preferIndexerFlags,
  });
  return getIndexerGlobalSettings(db);
}

// ---------------------------------------------------------------------------------------
// indexers.definitionFeed (owned by the indexers module's definition feed)
// ---------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------
// indexers.communityCatalogue (owned by the indexers module's community catalogue)
// ---------------------------------------------------------------------------------------

export function getCommunityCatalogueSettings(db: Db): CommunityCatalogueSettings {
  return getSection(db, 'indexers').communityCatalogue;
}

export function updateCommunityCatalogueSettings(db: Db, value: CommunityCatalogueSettings): CommunityCatalogueSettings {
  const parsed = CommunityCatalogueSettings.safeParse(value);
  if (!parsed.success) throw new SettingsError('VALIDATION', parsed.error.message);
  return setSection(db, 'indexers', { ...getSection(db, 'indexers'), communityCatalogue: parsed.data }).communityCatalogue;
}

export function getDefinitionFeedSettings(db: Db): DefinitionFeedSettings {
  return getSection(db, 'indexers').definitionFeed;
}

export function updateDefinitionFeedSettings(db: Db, value: DefinitionFeedSettings): DefinitionFeedSettings {
  const parsed = DefinitionFeedSettings.safeParse(value);
  if (!parsed.success) throw new SettingsError('VALIDATION', parsed.error.message);
  return setSection(db, 'indexers', { ...getSection(db, 'indexers'), definitionFeed: parsed.data }).definitionFeed;
}
