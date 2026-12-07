import { basename } from 'node:path';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type {
  CompactionCandidate,
  CompactionCandidatePage,
  CompactionCandidateQuery,
  CompactionFileOutcome,
  CompactionHistoryPage,
  CompactionHistoryQuery,
  CompactionHistoryRecord,
  CompactionReason,
  CompactionResult,
  CompactionRules,
  CompactionSearchRequest,
  CompactionSettings,
  CompactionSummary,
  MediaFile,
  MediaVersion,
} from '@arclight/shared';
import type { Db } from '../../db/index.js';
import { episodes, mediaFiles, movies, series } from '../../db/schema.js';
import { fileAudioLanguages } from '../additional-languages/audio.js';
import type { ImportedEvent } from '../imports/deps.js';
import { libraryService } from '../library/index.js';
import { ProfilesService } from '../profiles/index.js';
import { fileFeatures, mbPerHour, type CompactionSearchOutcome, type CompactionTarget, type ReleasesService } from '../releases/index.js';
import { getSection, setSection } from '../settings/service.js';
import { compactionHistory, compactionSearches, type CompactionHistoryRow } from './schema.js';

// Compaction (docs/using/compaction.md): files already in the library that are larger than they
// need to be are searched again for a release that matches them almost exactly but is smaller.
// The search, decision and grab are the releases module's (`compactionSearch`, compaction specs);
// the import replaces the file like an upgrade. This service picks the files, keeps the last
// result per file and the history of grabs with the space they saved.

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

export type CompactionErrorCode = 'NOT_FOUND' | 'VALIDATION';

export class CompactionError extends Error {
  constructor(
    readonly code: CompactionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CompactionError';
  }
}

export interface CompactionServiceOptions {
  db: Db;
  /** Resolved per call: the releases module owns the search pipeline. */
  releases: () => Pick<ReleasesService, 'compactionSearch'>;
  log?: Logger;
  now?: () => Date;
}

const RULE_KEYS = [
  'largerThanMbPerHour',
  'largerThanPercentOfPreferred',
  'minSavingsPercent',
  'minSavingsMb',
  'floorPercentOfCurrent',
  'floorMbPerHour',
  'matchCodec',
  'matchHdr',
  'matchAudio',
  'matchEdition',
  'matchLanguages',
] as const satisfies ReadonlyArray<keyof CompactionRules>;

/** The rules a quality profile's files follow: the global rules with the profile's own values on top. */
export function effectiveRules(settings: CompactionSettings, qualityProfileId: number): { enabled: boolean; rules: CompactionRules } {
  const own = settings.profiles.find((p) => p.qualityProfileId === qualityProfileId);
  const rules = {} as Record<string, unknown>;
  for (const key of RULE_KEYS) rules[key] = own?.[key] ?? settings[key];
  return { enabled: own?.enabled ?? true, rules: rules as CompactionRules };
}

/** Why a file of this size is a compaction candidate under `rules`; null = it is small enough. */
export function candidateReason(
  rules: CompactionRules,
  sizeBytes: number,
  runtimeMinutes: number,
  preferredBytes: number | null,
): CompactionReason | null {
  const byRate = rules.largerThanMbPerHour > 0;
  const byPreferred = rules.largerThanPercentOfPreferred > 0;
  if (!byRate && !byPreferred) return 'all';
  const rate = mbPerHour(sizeBytes, runtimeMinutes);
  if (byRate && rate !== null && rate > rules.largerThanMbPerHour) return 'mbPerHour';
  if (byPreferred && preferredBytes !== null && preferredBytes > 0 && sizeBytes > (preferredBytes * rules.largerThanPercentOfPreferred) / 100) {
    return 'percentOfPreferred';
  }
  return null;
}

interface ItemInfo {
  title: string;
  year: number;
  qualityProfileId: number;
  runtimeMinutes: number;
  versions: MediaVersion[] | null;
}

interface EpisodeInfo {
  seasonNumber: number;
  episodeNumber: number;
  runtimeMinutes: number | null;
}

interface Snapshot {
  settings: CompactionSettings;
  movies: Map<number, ItemInfo>;
  series: Map<number, ItemInfo>;
  episodes: Map<number, EpisodeInfo>;
  /** Preferred size (MB per minute) by quality id. */
  preferred: Map<number, number>;
  searches: Map<number, { searchedAt: string; result: CompactionResult; message: string }>;
}

/** A file as compaction sees it (one row of `media_files` plus what is needed to judge it). */
interface FileFacts {
  id: number;
  mediaType: 'series' | 'movie';
  seriesId: number | null;
  movieId: number | null;
  episodeIds: number[];
  relativePath: string;
  sizeBytes: number;
  quality: MediaFile['quality'];
  sceneName: string | null;
  mediaInfo: MediaFile['mediaInfo'];
  versionTag: string | null;
  kept: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

export class CompactionService {
  readonly db: Db;
  private readonly releases: CompactionServiceOptions['releases'];
  private readonly log: Logger | undefined;
  private readonly now: () => Date;
  private readonly profiles: ProfilesService;

  constructor(opts: CompactionServiceOptions) {
    this.db = opts.db;
    this.releases = opts.releases;
    this.log = opts.log;
    this.now = opts.now ?? (() => new Date());
    this.profiles = new ProfilesService({ db: opts.db });
  }

  // ---- settings ---------------------------------------------------------------------------

  settings(): CompactionSettings {
    return getSection(this.db, 'compaction');
  }

  updateSettings(input: CompactionSettings): CompactionSettings {
    return setSection(this.db, 'compaction', input, this.now().toISOString());
  }

  // ---- candidates -------------------------------------------------------------------------

  private snapshot(): Snapshot {
    const settings = this.settings();
    const movieMap = new Map<number, ItemInfo>();
    for (const m of this.db
      .select({ id: movies.id, title: movies.title, year: movies.year, qualityProfileId: movies.qualityProfileId, runtimeMinutes: movies.runtimeMinutes, versions: movies.versions })
      .from(movies)
      .all()) {
      movieMap.set(m.id, { title: m.title, year: m.year, qualityProfileId: m.qualityProfileId, runtimeMinutes: m.runtimeMinutes ?? 0, versions: m.versions ?? null });
    }
    const seriesMap = new Map<number, ItemInfo>();
    for (const s of this.db
      .select({ id: series.id, title: series.title, year: series.year, qualityProfileId: series.qualityProfileId, runtimeMinutes: series.runtimeMinutes, versions: series.versions })
      .from(series)
      .all()) {
      seriesMap.set(s.id, { title: s.title, year: s.year, qualityProfileId: s.qualityProfileId, runtimeMinutes: s.runtimeMinutes ?? 0, versions: s.versions ?? null });
    }
    const episodeMap = new Map<number, EpisodeInfo>();
    for (const e of this.db
      .select({ id: episodes.id, seasonNumber: episodes.seasonNumber, episodeNumber: episodes.episodeNumber, runtimeMinutes: episodes.runtimeMinutes })
      .from(episodes)
      .where(eq(episodes.hasFile, true))
      .all()) {
      episodeMap.set(e.id, { seasonNumber: e.seasonNumber, episodeNumber: e.episodeNumber, runtimeMinutes: e.runtimeMinutes });
    }
    const preferred = new Map<number, number>();
    for (const d of this.profiles.listQualityDefinitions('video')) if (d.preferredSize) preferred.set(d.qualityId, d.preferredSize);
    const searches = new Map<number, { searchedAt: string; result: CompactionResult; message: string }>();
    for (const r of this.db.select().from(compactionSearches).all()) searches.set(r.mediaFileId, { searchedAt: r.searchedAt, result: r.result, message: r.message });
    return { settings, movies: movieMap, series: seriesMap, episodes: episodeMap, preferred, searches };
  }

  private files(where?: { ids?: number[]; movieId?: number; seriesId?: number }): FileFacts[] {
    const conds = [];
    if (where?.ids) conds.push(inArray(mediaFiles.id, where.ids.length > 0 ? where.ids : [-1]));
    if (where?.movieId !== undefined) conds.push(eq(mediaFiles.movieId, where.movieId));
    if (where?.seriesId !== undefined) conds.push(eq(mediaFiles.seriesId, where.seriesId));
    const rows = this.db
      .select()
      .from(mediaFiles)
      .where(conds.length > 0 ? and(...conds) : undefined)
      .all();
    const links = new Map<number, number[]>();
    // Chunked: SQLite caps the number of bound parameters.
    for (let i = 0; i < rows.length; i += 500) {
      const ids = rows.slice(i, i + 500).filter((r) => r.mediaType === 'series').map((r) => r.id);
      if (ids.length === 0) continue;
      for (const [id, eps] of libraryService.episodeIdsForFiles(this.db, ids)) links.set(id, eps);
    }
    return rows.map((r) => ({
      id: r.id,
      mediaType: r.mediaType,
      seriesId: r.seriesId,
      movieId: r.movieId,
      episodeIds: links.get(r.id) ?? [],
      relativePath: r.relativePath,
      sizeBytes: r.sizeBytes,
      quality: r.quality,
      sceneName: r.sceneName,
      mediaInfo: r.mediaInfo,
      versionTag: r.versionTag,
      kept: r.grabOverride != null,
    }));
  }

  private itemOf(snap: Snapshot, f: FileFacts): ItemInfo | undefined {
    return f.mediaType === 'movie' ? snap.movies.get(f.movieId ?? -1) : snap.series.get(f.seriesId ?? -1);
  }

  private profileIdOf(item: ItemInfo, f: FileFacts): number {
    if (f.versionTag && item.versions) {
      const slot = item.versions.find((v) => v.tag.toLowerCase() === f.versionTag!.toLowerCase());
      if (slot) return slot.qualityProfileId;
    }
    return item.qualityProfileId;
  }

  private runtimeOf(snap: Snapshot, item: ItemInfo, f: FileFacts): number {
    const info = f.mediaInfo;
    if (info?.runtimeSeconds && info.runtimeSeconds > 0) return info.runtimeSeconds / 60;
    if (info?.durationMs && info.durationMs > 0) return info.durationMs / 60_000;
    if (f.mediaType === 'movie') return item.runtimeMinutes;
    let total = 0;
    for (const id of f.episodeIds) total += snap.episodes.get(id)?.runtimeMinutes || item.runtimeMinutes;
    return total;
  }

  private titleOf(snap: Snapshot, item: ItemInfo, f: FileFacts): string {
    if (f.mediaType === 'movie') return `${item.title} (${item.year})`;
    const eps = f.episodeIds
      .map((id) => snap.episodes.get(id))
      .filter((e): e is EpisodeInfo => e !== undefined)
      .map((e) => `S${pad(e.seasonNumber)}E${pad(e.episodeNumber)}`);
    return eps.length > 0 ? `${item.title} ${eps.join('')}` : item.title;
  }

  /** The candidate view of a file, or null when its profile has compaction off. `force` ignores the "too large" cutoff. */
  private judge(snap: Snapshot, f: FileFacts, force = false): { candidate: CompactionCandidate; rules: CompactionRules; runtime: number } | null {
    const item = this.itemOf(snap, f);
    if (!item) return null;
    const profileId = this.profileIdOf(item, f);
    const { enabled, rules } = effectiveRules(snap.settings, profileId);
    if (!enabled) return null;
    const runtime = this.runtimeOf(snap, item, f);
    const pref = snap.preferred.get(f.quality.quality.id);
    const preferredBytes = pref && runtime > 0 ? Math.round(pref * runtime * MB) : null;
    const reason = candidateReason(rules, f.sizeBytes, runtime, preferredBytes);
    if (!reason && !force) return null;
    const rate = mbPerHour(f.sizeBytes, runtime);
    const last = snap.searches.get(f.id);
    return {
      rules,
      runtime,
      candidate: {
        mediaFileId: f.id,
        mediaType: f.mediaType,
        seriesId: f.seriesId,
        movieId: f.movieId,
        episodeIds: f.episodeIds,
        title: this.titleOf(snap, item, f),
        relativePath: f.relativePath,
        qualityName: f.quality.quality.name,
        qualityProfileId: profileId,
        sizeBytes: f.sizeBytes,
        runtimeMinutes: Math.round(runtime),
        mbPerHour: rate === null ? null : Math.round(rate),
        preferredBytes,
        reason: reason ?? 'all',
        lastSearchedAt: last?.searchedAt ?? null,
        lastResult: last?.result ?? null,
        lastMessage: last?.message ?? null,
      },
    };
  }

  /** Every candidate, the largest per hour of runtime first. Files kept by choice ("Grab anyway") are left out. */
  allCandidates(): CompactionCandidate[] {
    const snap = this.snapshot();
    const out: CompactionCandidate[] = [];
    for (const f of this.files()) {
      if (f.kept) continue;
      if (f.mediaType === 'movie' ? !snap.settings.movies : !snap.settings.series) continue;
      const judged = this.judge(snap, f);
      if (judged) out.push(judged.candidate);
    }
    return out.sort((a, b) => (b.mbPerHour ?? -1) - (a.mbPerHour ?? -1) || b.sizeBytes - a.sizeBytes);
  }

  candidates(query: CompactionCandidateQuery): CompactionCandidatePage {
    let all = this.allCandidates();
    if (query.mediaType) all = all.filter((c) => c.mediaType === query.mediaType);
    const words = (query.search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length > 0) all = all.filter((c) => words.every((w) => `${c.title} ${c.relativePath}`.toLowerCase().includes(w)));
    const start = (query.page - 1) * query.pageSize;
    return {
      page: query.page,
      pageSize: query.pageSize,
      totalRecords: all.length,
      totalBytes: all.reduce((sum, c) => sum + c.sizeBytes, 0),
      records: all.slice(start, start + query.pageSize),
    };
  }

  // ---- searching --------------------------------------------------------------------------

  /** Search one file: the per-item action (the "too large" cutoff does not apply; every other rule does). */
  async searchFile(mediaFileId: number, opts: { userInvoked?: boolean; signal?: AbortSignal; force?: boolean } = {}): Promise<CompactionFileOutcome> {
    const [f] = this.files({ ids: [mediaFileId] });
    if (!f) throw new CompactionError('NOT_FOUND', `media file ${mediaFileId} not found`);
    return this.searchFacts(this.snapshot(), f, { force: opts.force ?? true, userInvoked: opts.userInvoked ?? true, ...(opts.signal ? { signal: opts.signal } : {}) });
  }

  private async searchFacts(snap: Snapshot, f: FileFacts, opts: { force: boolean; userInvoked: boolean; signal?: AbortSignal }): Promise<CompactionFileOutcome> {
    const outcome = (result: CompactionResult, message: string, releases = 0, grabbed: { title: string; saved: number } | null = null): CompactionFileOutcome => {
      this.recordSearch(f.id, result, message, releases);
      return { mediaFileId: f.id, result, message, releases, grabbedTitle: grabbed?.title ?? null, savedBytes: grabbed?.saved ?? null };
    };
    if (f.kept) return outcome('skipped', 'Kept by your choice (grabbed anyway); compaction leaves it alone');
    const judged = this.judge(snap, f, opts.force);
    if (!judged) {
      const item = this.itemOf(snap, f);
      return outcome('skipped', item ? 'Compaction is off for this quality profile, or the file is not above the "too large" cutoff' : 'The item is not in the library');
    }
    if (f.mediaType === 'series' && f.episodeIds.length === 0) return outcome('skipped', 'The file is not linked to any episode');
    const target: CompactionTarget = {
      fileId: f.id,
      sizeBytes: f.sizeBytes,
      runtimeMinutes: judged.runtime,
      episodeIds: f.episodeIds,
      features: fileFeatures(f),
      edition: this.db.select({ edition: mediaFiles.edition }).from(mediaFiles).where(eq(mediaFiles.id, f.id)).get()?.edition ?? null,
      audioLanguages: fileAudioLanguages({ mediaInfo: f.mediaInfo }, {}),
      rules: judged.rules,
    };
    const searchTarget = f.mediaType === 'movie' ? { movieId: f.movieId! } : { seriesId: f.seriesId!, episodeIds: f.episodeIds };
    let result: CompactionSearchOutcome;
    try {
      result = await this.releases().compactionSearch(searchTarget, target, { userInvoked: opts.userInvoked, ...(opts.signal ? { signal: opts.signal } : {}) });
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      this.log?.warn({ err, mediaFileId: f.id }, 'compaction search failed');
      return outcome('error', err instanceof Error ? err.message : String(err));
    }
    if (result.grabbed) {
      const d = result.grabbed.evaluated.decision;
      const saved = f.sizeBytes - d.size;
      this.db
        .insert(compactionHistory)
        .values({
          mediaType: f.mediaType,
          seriesId: f.seriesId,
          movieId: f.movieId,
          episodeIds: f.episodeIds,
          mediaFileId: f.id,
          title: judged.candidate.title,
          oldTitle: f.sceneName ?? basename(f.relativePath),
          oldSizeBytes: f.sizeBytes,
          newTitle: d.title,
          newSizeBytes: d.size,
          qualityName: d.quality.quality.name,
          indexer: d.indexerName ?? null,
          downloadId: result.grabbed.tracked.downloadId,
          status: 'grabbed',
          grabbedAt: this.now().toISOString(),
        })
        .run();
      return outcome('grabbed', `Grabbed ${d.title} (saves ${Math.round(saved / MB)} MB)`, result.releases, { title: d.title, saved });
    }
    if (result.releases === 0) return outcome('noReleases', 'The indexers found no releases', 0);
    return outcome('noMatch', noMatchMessage(result), result.releases);
  }

  /** Every file of a movie or series, or one file; one at a time. */
  async search(request: CompactionSearchRequest, signal?: AbortSignal): Promise<CompactionFileOutcome[]> {
    const snap = this.snapshot();
    const files =
      request.mediaFileId !== undefined
        ? this.files({ ids: [request.mediaFileId] })
        : request.movieId !== undefined
          ? this.files({ movieId: request.movieId })
          : this.files({ seriesId: request.seriesId! });
    if (request.mediaFileId !== undefined && files.length === 0) throw new CompactionError('NOT_FOUND', `media file ${request.mediaFileId} not found`);
    const out: CompactionFileOutcome[] = [];
    for (const f of files) {
      if (signal?.aborted) break;
      // One file: the user's explicit choice. A whole movie / series: only its candidates.
      out.push(await this.searchFacts(snap, f, { force: request.mediaFileId !== undefined, userInvoked: true, ...(signal ? { signal } : {}) }));
    }
    return out;
  }

  /**
   * The scheduled run (and "Run for the library"): the largest candidates not searched within
   * `recheckDays`, up to `maxItemsPerRun`, one at a time. Nothing happens while compaction is off,
   * unless `manual` (the user asked for a library run).
   */
  async run(opts: { signal?: AbortSignal; manual?: boolean } = {}): Promise<string> {
    const settings = this.settings();
    if (!settings.enabled && !opts.manual) return 'Compaction is off';
    const now = this.now().getTime();
    const due = this.allCandidates().filter((c) => !c.lastSearchedAt || now - Date.parse(c.lastSearchedAt) >= settings.recheckDays * DAY_MS);
    const pick = due.slice(0, settings.maxItemsPerRun);
    const snap = this.snapshot();
    const counts = { grabbed: 0, noMatch: 0, error: 0 };
    let saved = 0;
    for (const c of pick) {
      if (opts.signal?.aborted) break;
      const [f] = this.files({ ids: [c.mediaFileId] });
      if (!f) continue;
      const o = await this.searchFacts(snap, f, { force: false, userInvoked: false, ...(opts.signal ? { signal: opts.signal } : {}) });
      if (o.result === 'grabbed') {
        counts.grabbed++;
        saved += o.savedBytes ?? 0;
      } else if (o.result === 'error') counts.error++;
      else counts.noMatch++;
    }
    const rest = due.length - pick.length;
    return `${pick.length} file(s) searched: ${counts.grabbed} grabbed (saves ${Math.round(saved / MB)} MB), ${counts.noMatch} without a match, ${counts.error} failed${rest > 0 ? `; ${rest} left for later runs` : ''}`;
  }

  private recordSearch(mediaFileId: number, result: CompactionResult, message: string, releases: number): void {
    const searchedAt = this.now().toISOString();
    this.db
      .insert(compactionSearches)
      .values({ mediaFileId, searchedAt, result, message, releases })
      .onConflictDoUpdate({ target: compactionSearches.mediaFileId, set: { searchedAt, result, message, releases } })
      .run();
  }

  // ---- history ------------------------------------------------------------------------------

  history(query: CompactionHistoryQuery): CompactionHistoryPage {
    const total = this.db.select({ n: count() }).from(compactionHistory).get()?.n ?? 0;
    const rows = this.db
      .select()
      .from(compactionHistory)
      .orderBy(desc(compactionHistory.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize)
      .all();
    return { page: query.page, pageSize: query.pageSize, totalRecords: total, records: rows.map(toRecord) };
  }

  summary(): CompactionSummary {
    const candidates = this.allCandidates();
    const rows = this.db
      .select({
        status: compactionHistory.status,
        n: count(),
        saved: sql<number>`coalesce(sum(${compactionHistory.oldSizeBytes} - ${compactionHistory.newSizeBytes}), 0)`,
      })
      .from(compactionHistory)
      .groupBy(compactionHistory.status)
      .all();
    const of = (s: string) => rows.find((r) => r.status === s);
    return {
      candidates: candidates.length,
      candidateBytes: candidates.reduce((sum, c) => sum + c.sizeBytes, 0),
      grabbed: of('grabbed')?.n ?? 0,
      imported: of('imported')?.n ?? 0,
      savedBytes: Math.max(0, Number(of('imported')?.saved ?? 0)),
      pendingBytes: Math.max(0, Number(of('grabbed')?.saved ?? 0)),
    };
  }

  /** Import hook: a compaction download was imported; record the real sizes. */
  onImported(event: Pick<ImportedEvent, 'downloadId' | 'file' | 'replacedFiles'>): void {
    if (!event.downloadId) return;
    const row = this.db
      .select()
      .from(compactionHistory)
      .where(and(eq(compactionHistory.downloadId, event.downloadId), eq(compactionHistory.status, 'grabbed')))
      .get();
    if (!row) return;
    const replaced = event.replacedFiles.find((f) => f.id === row.mediaFileId);
    this.db
      .update(compactionHistory)
      .set({
        status: 'imported',
        importedAt: this.now().toISOString(),
        newSizeBytes: event.file.sizeBytes,
        ...(replaced ? { oldSizeBytes: replaced.sizeBytes } : {}),
      })
      .where(eq(compactionHistory.id, row.id))
      .run();
    this.db.delete(compactionSearches).where(eq(compactionSearches.mediaFileId, row.mediaFileId)).run();
  }
}

/** "12 releases, none matched closely enough. Most common: Codec x264 differs ...". */
function noMatchMessage(result: CompactionSearchOutcome): string {
  const mapped = result.evaluated.filter((e) => e.candidate);
  if (mapped.length === 0) return `${result.releases} release(s) found; none is this item`;
  const byReason = new Map<string, { n: number; message: string }>();
  for (const e of mapped) {
    for (const r of e.decision.rejections) {
      const hit = byReason.get(r.reason);
      if (hit) hit.n++;
      else byReason.set(r.reason, { n: 1, message: r.message });
    }
  }
  const top = [...byReason.values()].sort((a, b) => b.n - a.n)[0];
  return `${mapped.length} release(s) of this item, none matched closely enough${top ? `. Most common: ${top.message}` : ''}`;
}

function toRecord(r: CompactionHistoryRow): CompactionHistoryRecord {
  return {
    id: r.id,
    mediaType: r.mediaType,
    seriesId: r.seriesId,
    movieId: r.movieId,
    episodeIds: r.episodeIds,
    title: r.title,
    oldTitle: r.oldTitle,
    oldSizeBytes: r.oldSizeBytes,
    newTitle: r.newTitle,
    newSizeBytes: r.newSizeBytes,
    savedBytes: Math.max(0, r.oldSizeBytes - r.newSizeBytes),
    qualityName: r.qualityName,
    indexer: r.indexer,
    status: r.status,
    grabbedAt: r.grabbedAt,
    importedAt: r.importedAt,
  };
}

