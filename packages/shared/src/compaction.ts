import { z } from 'zod';

// Compaction: for files already in the library, look for another release of the same movie or
// episode that matches the file almost exactly (same quality, codec family, HDR, audio, edition,
// languages, no lower custom-format score) but is meaningfully smaller, and replace the file with
// it through the normal grab → import → upgrade path. Video only (series and movies).

const isoDate = () => z.string().describe('ISO-8601 date or timestamp');

/**
 * The size rules. Global values live in the `compaction` settings section; a quality profile
 * may override any of them (`CompactionProfileRule`).
 */
export const CompactionRules = z.object({
  // ---- "too large": which files are compaction candidates --------------------------------
  /** A file above this many MB per hour of runtime is a candidate. 0 = this check is off. */
  largerThanMbPerHour: z.number().min(0).max(1_000_000).default(0),
  /**
   * A file above this percent of the quality definition's preferred size (for its runtime) is a
   * candidate. 0 = this check is off. With both checks off every file is a candidate.
   */
  largerThanPercentOfPreferred: z.number().min(0).max(10_000).default(150),
  // ---- minimum saving: a smaller release is only worth grabbing above these ----------------
  /** The new release must be at least this percent smaller than the file. */
  minSavingsPercent: z.number().min(0).max(95).default(20),
  /** ...and at least this many MB smaller. */
  minSavingsMb: z.number().int().min(0).max(1_000_000).default(500),
  // ---- "too small": never grab a starved encode ------------------------------------------
  /** The new release may not be smaller than this percent of the file. */
  floorPercentOfCurrent: z.number().min(1).max(100).default(40),
  /** ...nor below this many MB per hour of runtime. 0 = off. */
  floorMbPerHour: z.number().min(0).max(1_000_000).default(0),
  // ---- how close the match must be -------------------------------------------------------
  /** Same video codec family (x264/AVC, x265/HEVC, AV1, VC-1, MPEG-2). */
  matchCodec: z.boolean().default(true),
  /** Same dynamic range (SDR, HDR10, HDR10+, Dolby Vision, HLG). */
  matchHdr: z.boolean().default(true),
  /** Same audio family (lossless/lossy, Atmos) and no fewer channels. */
  matchAudio: z.boolean().default(true),
  /** Same edition (Director's Cut, Extended, IMAX ...). */
  matchEdition: z.boolean().default(true),
  /** The release must carry every audio language the file has. */
  matchLanguages: z.boolean().default(true),
});
export type CompactionRules = z.infer<typeof CompactionRules>;

/** A quality profile's own rules: `enabled` false leaves its files alone; set fields override the global rules. */
export const CompactionProfileRule = CompactionRules.partial().extend({
  qualityProfileId: z.number().int(),
  enabled: z.boolean().default(true),
});
export type CompactionProfileRule = z.infer<typeof CompactionProfileRule>;

/** Stored form of the `compaction` section; also the GET/PUT body of /settings/compaction. */
export const CompactionSettings = CompactionRules.extend({
  /** Master switch: the scheduled run does nothing while off (per-item runs still work). */
  enabled: z.boolean().default(false),
  movies: z.boolean().default(true),
  series: z.boolean().default(true),
  /** Files one scheduled run searches (one at a time, so indexer limits are respected). */
  maxItemsPerRun: z.number().int().min(1).max(500).default(10),
  /** A file is searched again only after this many days. */
  recheckDays: z.number().int().min(0).max(365).default(30),
  profiles: z.array(CompactionProfileRule).max(500).default([]),
});
export type CompactionSettings = z.infer<typeof CompactionSettings>;
export type CompactionSettingsInput = z.input<typeof CompactionSettings>;

export const CompactionMediaType = z.enum(['series', 'movie']);
export type CompactionMediaType = z.infer<typeof CompactionMediaType>;

/** Why a file is a candidate. `all`: both "too large" checks are off. */
export const CompactionReason = z.enum(['mbPerHour', 'percentOfPreferred', 'all']);
export type CompactionReason = z.infer<typeof CompactionReason>;

/** Outcome of the last compaction search of a file. */
export const CompactionResult = z.enum(['grabbed', 'noMatch', 'noReleases', 'skipped', 'error']);
export type CompactionResult = z.infer<typeof CompactionResult>;

export const CompactionCandidate = z.object({
  mediaFileId: z.number().int(),
  mediaType: CompactionMediaType,
  seriesId: z.number().int().nullable(),
  movieId: z.number().int().nullable(),
  episodeIds: z.array(z.number().int()),
  /** "Movie (2001)" or "Series S01E02". */
  title: z.string(),
  relativePath: z.string(),
  qualityName: z.string(),
  qualityProfileId: z.number().int(),
  sizeBytes: z.number().int(),
  /** 0 when unknown. */
  runtimeMinutes: z.number(),
  mbPerHour: z.number().nullable(),
  /** Preferred size of the quality definition for the runtime; null when unknown. */
  preferredBytes: z.number().int().nullable(),
  reason: CompactionReason,
  lastSearchedAt: isoDate().nullable(),
  lastResult: CompactionResult.nullable(),
  lastMessage: z.string().nullable(),
});
export type CompactionCandidate = z.infer<typeof CompactionCandidate>;

export const CompactionCandidateQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  mediaType: CompactionMediaType.optional(),
  search: z.string().max(200).optional(),
});
export type CompactionCandidateQuery = z.infer<typeof CompactionCandidateQuery>;

export const CompactionCandidatePage = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  totalRecords: z.number().int(),
  /** Bytes of every candidate (not only this page). */
  totalBytes: z.number().int(),
  records: z.array(CompactionCandidate),
});
export type CompactionCandidatePage = z.infer<typeof CompactionCandidatePage>;

export const CompactionHistoryStatus = z.enum(['grabbed', 'imported', 'failed']);
export type CompactionHistoryStatus = z.infer<typeof CompactionHistoryStatus>;

export const CompactionHistoryRecord = z.object({
  id: z.number().int(),
  mediaType: CompactionMediaType,
  seriesId: z.number().int().nullable(),
  movieId: z.number().int().nullable(),
  episodeIds: z.array(z.number().int()),
  title: z.string(),
  oldTitle: z.string(),
  oldSizeBytes: z.number().int(),
  newTitle: z.string(),
  /** The grabbed release size, replaced by the imported file's size on import. */
  newSizeBytes: z.number().int(),
  savedBytes: z.number().int(),
  qualityName: z.string(),
  indexer: z.string().nullable(),
  status: CompactionHistoryStatus,
  grabbedAt: isoDate(),
  importedAt: isoDate().nullable(),
});
export type CompactionHistoryRecord = z.infer<typeof CompactionHistoryRecord>;

export const CompactionHistoryQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});
export type CompactionHistoryQuery = z.infer<typeof CompactionHistoryQuery>;

export const CompactionHistoryPage = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  totalRecords: z.number().int(),
  records: z.array(CompactionHistoryRecord),
});
export type CompactionHistoryPage = z.infer<typeof CompactionHistoryPage>;

export const CompactionSummary = z.object({
  candidates: z.number().int(),
  candidateBytes: z.number().int(),
  grabbed: z.number().int(),
  imported: z.number().int(),
  /** Space saved by imported compactions. */
  savedBytes: z.number().int(),
  /** Space the grabbed (not yet imported) compactions should save. */
  pendingBytes: z.number().int(),
});
export type CompactionSummary = z.infer<typeof CompactionSummary>;

/** POST /compaction/search: one file, or every file of a movie / series. */
export const CompactionSearchRequest = z
  .object({
    mediaFileId: z.number().int().optional(),
    movieId: z.number().int().optional(),
    seriesId: z.number().int().optional(),
  })
  .refine((r) => r.mediaFileId !== undefined || r.movieId !== undefined || r.seriesId !== undefined, {
    message: 'mediaFileId, movieId or seriesId is required',
  });
export type CompactionSearchRequest = z.infer<typeof CompactionSearchRequest>;

export const CompactionFileOutcome = z.object({
  mediaFileId: z.number().int(),
  result: CompactionResult,
  message: z.string(),
  releases: z.number().int(),
  grabbedTitle: z.string().nullable(),
  savedBytes: z.number().int().nullable(),
});
export type CompactionFileOutcome = z.infer<typeof CompactionFileOutcome>;

export const CompactionSearchResponse = z.object({ outcomes: z.array(CompactionFileOutcome) });
export type CompactionSearchResponse = z.infer<typeof CompactionSearchResponse>;
