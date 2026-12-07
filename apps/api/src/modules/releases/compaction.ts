import { compareRevision } from '@arclight/profiles-engine';
import type { CompactionRules, MediaInfo } from '@arclight/shared';
import { missingLanguages, releaseAudioLanguages } from '../additional-languages/audio.js';
import { filesFor, isSeriesPack, specifications, type Candidate, type DecisionContext, type Specification, type SpecResult } from './engine.js';

// Compaction (docs/using/compaction.md): a release of the same movie / episode that matches the
// library file almost exactly but is meaningfully smaller. The search runs through the normal
// decision engine with the upgrade specs swapped for the `compaction` spec below; what passes is
// grabbed and imported like an upgrade, replacing the file.

const MB = 1024 * 1024;

export type CodecFamily = 'avc' | 'hevc' | 'av1' | 'vc1' | 'mpeg2' | 'mpeg4' | 'vp9';
export type DynamicRange = 'sdr' | 'hdr10' | 'hdr10plus' | 'dv' | 'hlg';

/** What compaction compares between a release name and a library file; null = unknown. */
export interface MediaFeatures {
  codec: CodecFamily | null;
  /** Release names: absent HDR tags mean SDR. Files: null until analysed and nothing in the name. */
  dynamicRange: DynamicRange | null;
  /** Lossless audio (TrueHD, DTS-HD MA, DTS:X, FLAC, PCM); null = unknown. */
  losslessAudio: boolean | null;
  atmos: boolean | null;
  /** Channel count (5.1 → 6, 7.1 → 8); null = unknown. */
  audioChannels: number | null;
}

/** The library file a compaction search runs for (DecisionContext.compaction). */
export interface CompactionTarget {
  fileId: number;
  sizeBytes: number;
  /** Runtime of the file in minutes; 0 = unknown (MB-per-hour checks are skipped). */
  runtimeMinutes: number;
  episodeIds: number[];
  features: MediaFeatures;
  edition: string | null;
  /** Audio languages (base tags) of the file; null = unknown. */
  audioLanguages: string[] | null;
  rules: CompactionRules;
}

// ---- reading release / file names ------------------------------------------------------

const B = (s: string) => new RegExp(`(?<![a-z0-9])(?:${s})(?![a-z0-9])`, 'i');

const CODECS: Array<[RegExp, CodecFamily]> = [
  [B('x\\.?265|h\\.?265|hevc'), 'hevc'],
  [B('x\\.?264|h\\.?264|avc'), 'avc'],
  [B('av1'), 'av1'],
  [B('vc-?1'), 'vc1'],
  [B('mpeg-?2'), 'mpeg2'],
  [B('xvid|divx'), 'mpeg4'],
  [B('vp9'), 'vp9'],
];

function codecOf(text: string): CodecFamily | null {
  for (const [re, family] of CODECS) if (re.test(text)) return family;
  return null;
}

function dynamicRangeOf(text: string): DynamicRange | null {
  if (B('dv|dovi|dolby[ ._-]?vision').test(text)) return 'dv';
  if (B('hdr10(?:\\+|plus|p)|hdr10[ ._-]plus').test(text) || /hdr10\+/i.test(text)) return 'hdr10plus';
  if (B('hdr10|hdr|pq').test(text)) return 'hdr10';
  if (B('hlg').test(text)) return 'hlg';
  if (B('sdr').test(text)) return 'sdr';
  return null;
}

// Audio tags are often glued to their channel layout ("DDP5.1", "AAC2.0"): only letters may not follow.
const A = (s: string) => new RegExp(`(?<![a-z0-9])(?:${s})(?![a-z])`, 'i');
const LOSSLESS = A('truehd|true[ ._-]hd|dts[ ._-]?hd[ ._-]?ma|dts[ ._-]?ma|dts[ ._:-]?x|flac|l?pcm');
const LOSSY = A('ddp|dd\\+|dd[ ._-]?plus|dd|e-?ac-?3|ac-?3|dts(?:[ ._-]?hd(?:[ ._-]?hra)?|[ ._-]?es)?|aac|opus|mp3|vorbis');
// "DDP5.1", "DD+ 7.1", "AAC2.0", "TrueHD.7.1": the channel layout next to the audio tag.
const CHANNELS = /(?<![0-9])([1-9])[ ._]([0-2])(?![0-9])/;

function channelsOf(text: string): number | null {
  const m = CHANNELS.exec(text.replace(/\b(?:19|20)\d{2}\b/g, ' '));
  if (!m) return null;
  return Number(m[1]) + Number(m[2]);
}

/** Codec, HDR and audio from a release or file name. Absent HDR tags read as SDR. */
export function releaseFeatures(title: string): MediaFeatures {
  const lossless = LOSSLESS.test(title) ? true : LOSSY.test(title) ? false : null;
  return {
    codec: codecOf(title),
    dynamicRange: dynamicRangeOf(title) ?? 'sdr',
    losslessAudio: lossless,
    atmos: /atmos/i.test(title) ? true : lossless === null ? null : false,
    audioChannels: channelsOf(title),
  };
}

const PROBE_CODECS: Record<string, CodecFamily> = {
  h264: 'avc',
  avc: 'avc',
  x264: 'avc',
  hevc: 'hevc',
  h265: 'hevc',
  x265: 'hevc',
  av1: 'av1',
  vc1: 'vc1',
  mpeg2video: 'mpeg2',
  mpeg2: 'mpeg2',
  mpeg4: 'mpeg4',
  xvid: 'mpeg4',
  divx: 'mpeg4',
  vp9: 'vp9',
};

/**
 * Features of a library file: media analysis (ffprobe) first, then its scene name / file name.
 * Unlike release names, a file with no HDR information stays unknown until analysed.
 */
export function fileFeatures(file: { mediaInfo?: MediaInfo | null | undefined; sceneName?: string | null | undefined; relativePath: string }): MediaFeatures {
  const info = file.mediaInfo ?? null;
  const name = `${file.sceneName ?? ''} ${file.relativePath}`;
  const fromName = releaseFeatures(name);
  const nameHdr = dynamicRangeOf(name);

  const probeCodec = info ? (PROBE_CODECS[(info.videoFormat ?? '').toLowerCase()] ?? codecOf(info.videoCodec ?? '')) : null;
  const rangeText = info ? `${info.videoDynamicRangeType ?? ''} ${info.videoDynamicRange ?? ''}`.trim() : '';
  const probeRange = rangeText ? (dynamicRangeOf(rangeText) ?? 'sdr') : null;
  const audioText = info ? `${info.audioCodec ?? ''} ${info.audioProfile ?? ''} ${info.audioFormat ?? ''}`.trim() : '';
  const probeLossless = audioText ? (LOSSLESS.test(audioText) ? true : LOSSY.test(audioText) ? false : null) : null;
  return {
    codec: probeCodec ?? fromName.codec,
    dynamicRange: probeRange ?? nameHdr,
    losslessAudio: probeLossless ?? fromName.losslessAudio,
    atmos: audioText ? /atmos/i.test(audioText) : fromName.atmos,
    audioChannels: info?.audioChannels ? Math.round(info.audioChannels) : fromName.audioChannels,
  };
}

function normalizeEdition(e: string | null | undefined): string {
  return (e ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// ---- sizes --------------------------------------------------------------------------------

/** MB per hour of runtime; null when the runtime is unknown. */
export function mbPerHour(sizeBytes: number, runtimeMinutes: number): number | null {
  if (runtimeMinutes <= 0) return null;
  return sizeBytes / MB / (runtimeMinutes / 60);
}

/** Why a release of `newBytes` is outside the size window for a file of `oldBytes`; null = inside. */
export function sizeWindowRejection(rules: CompactionRules, oldBytes: number, newBytes: number, runtimeMinutes: number): SpecResult | null {
  const saved = oldBytes - newBytes;
  const savedPercent = oldBytes > 0 ? (saved / oldBytes) * 100 : 0;
  const fmt = (b: number) => `${(b / MB).toFixed(0)} MB`;
  if (saved <= 0) return { reason: 'compactionNotSmaller', message: `Not smaller than the file (${fmt(newBytes)} vs ${fmt(oldBytes)})` };
  if (savedPercent < rules.minSavingsPercent) {
    return {
      reason: 'compactionSavingTooSmall',
      message: `Saves ${savedPercent.toFixed(0)}%; at least ${rules.minSavingsPercent}% is required`,
    };
  }
  if (saved < rules.minSavingsMb * MB) {
    return { reason: 'compactionSavingTooSmall', message: `Saves ${fmt(saved)}; at least ${rules.minSavingsMb} MB is required` };
  }
  if (newBytes < (oldBytes * rules.floorPercentOfCurrent) / 100) {
    return {
      reason: 'compactionTooSmall',
      message: `Too small: ${((newBytes / oldBytes) * 100).toFixed(0)}% of the file; the floor is ${rules.floorPercentOfCurrent}%`,
    };
  }
  const rate = mbPerHour(newBytes, runtimeMinutes);
  if (rules.floorMbPerHour > 0 && rate !== null && rate < rules.floorMbPerHour) {
    return { reason: 'compactionTooSmall', message: `Too small: ${rate.toFixed(0)} MB per hour; the floor is ${rules.floorMbPerHour}` };
  }
  return null;
}

// ---- matching -------------------------------------------------------------------------------

const RANGE_NAME: Record<DynamicRange, string> = { sdr: 'SDR', hdr10: 'HDR10', hdr10plus: 'HDR10+', dv: 'Dolby Vision', hlg: 'HLG' };

/** Every way the candidate differs from the file it would replace (empty = a match). */
export function compactionMismatches(ctx: DecisionContext, c: Candidate, target: CompactionTarget): SpecResult[] {
  const out: SpecResult[] = [];
  const rules = target.rules;
  if (c.match.mediaType !== 'movie' && c.match.mediaType !== 'series') {
    return [{ reason: 'compactionUnsupported', message: 'Compaction covers movies and episodes only' }];
  }
  if (isSeriesPack(c)) return [{ reason: 'compactionPack', message: 'Packs are never compaction candidates' }];
  if (c.match.mediaType === 'series') {
    const want = new Set(target.episodeIds);
    const got = c.match.episodes.map((e) => e.id);
    if (got.length !== want.size || got.some((id) => !want.has(id))) {
      return [{ reason: 'compactionDifferentEpisodes', message: 'Covers different episodes than the file' }];
    }
  }
  const file = filesFor(ctx, c).find((f) => f.id === target.fileId);
  if (!file) return [{ reason: 'compactionFileGone', message: 'The file is no longer in the library' }];
  if (filesFor(ctx, c).length > 1) return [{ reason: 'compactionSeveralFiles', message: 'More than one file covers this item' }];

  if (c.quality.quality.id !== file.quality.quality.id) {
    out.push({ reason: 'compactionQuality', message: `Quality ${c.quality.quality.name} differs from the file's ${file.quality.quality.name}` });
  } else if (compareRevision(c.quality.revision, file.quality.revision) < 0) {
    out.push({ reason: 'compactionRevision', message: 'Lower revision than the file (the file is a proper/repack)' });
  }
  if (c.formatScore < file.formatScore) {
    out.push({ reason: 'compactionFormatScore', message: `Custom format score ${c.formatScore} is below the file's ${file.formatScore}` });
  }

  const rel = releaseFeatures(c.release.title);
  const have = target.features;
  if (rules.matchCodec && have.codec) {
    if (!rel.codec) out.push({ reason: 'compactionCodec', message: `Release names no video codec; the file is ${have.codec.toUpperCase()}` });
    else if (rel.codec !== have.codec) out.push({ reason: 'compactionCodec', message: `Codec ${rel.codec.toUpperCase()} differs from the file's ${have.codec.toUpperCase()}` });
  }
  if (rules.matchHdr && have.dynamicRange && rel.dynamicRange && rel.dynamicRange !== have.dynamicRange) {
    out.push({ reason: 'compactionHdr', message: `${RANGE_NAME[rel.dynamicRange]} differs from the file's ${RANGE_NAME[have.dynamicRange]}` });
  }
  if (rules.matchAudio) {
    if (have.losslessAudio === true && rel.losslessAudio !== true) {
      out.push({ reason: 'compactionAudio', message: 'The file has lossless audio; the release does not name any' });
    } else if (have.losslessAudio === false && rel.losslessAudio === true) {
      out.push({ reason: 'compactionAudio', message: 'Lossless audio where the file has lossy audio' });
    }
    if (have.atmos === true && rel.atmos !== true) out.push({ reason: 'compactionAudio', message: 'The file has Atmos; the release does not' });
    if (have.audioChannels && rel.audioChannels && rel.audioChannels < have.audioChannels) {
      out.push({ reason: 'compactionAudio', message: `Fewer audio channels (${rel.audioChannels}) than the file (${have.audioChannels})` });
    }
  }
  if (rules.matchEdition && c.match.mediaType === 'movie') {
    const edition = c.parsed.movie?.edition ?? null;
    if (normalizeEdition(edition) !== normalizeEdition(target.edition)) {
      out.push({ reason: 'compactionEdition', message: `Edition "${edition ?? 'none'}" differs from the file's "${target.edition ?? 'none'}"` });
    }
  }
  if (rules.matchLanguages && target.audioLanguages && target.audioLanguages.length > 0) {
    const original = c.match.mediaType === 'movie' ? c.match.movie.originalLanguage : c.match.series.originalLanguage;
    const relLangs = releaseAudioLanguages(c.release.title, c.languages, original);
    const missing = missingLanguages(target.audioLanguages, relLangs);
    if (missing.length > 0) out.push({ reason: 'compactionLanguage', message: `Missing audio language(s) of the file: ${missing.join(', ')}` });
  }
  const size = sizeWindowRejection(rules, target.sizeBytes, c.release.size, target.runtimeMinutes);
  if (size) out.push(size);
  return out;
}

/** The compaction spec: the candidate must match the target file and fall inside the size window. */
export const compactionSpec: Specification = {
  id: 'compaction',
  tier: 0,
  type: 'permanent',
  appliesTo: 'video',
  evaluate: (ctx, c) => (ctx.compaction ? compactionMismatches(ctx, c, ctx.compaction) : null),
};

/** Any download already queued for the item blocks a compaction grab. */
export const compactionQueueSpec: Specification = {
  id: 'compactionQueue',
  tier: 0,
  type: 'permanent',
  appliesTo: 'video',
  evaluate: (ctx) =>
    ctx.queue.some((q) => q.state !== 'failedPending') ? { reason: 'compactionQueued', message: 'A download for this item is already queued' } : null,
};

/**
 * Specs a compaction search skips: the upgrade rules (a compaction is the same quality, never an
 * upgrade), history / queue upgrade checks, propers in RSS and the delay (searches grab now or
 * not at all; nothing is parked as pending).
 */
export const COMPACTION_SKIPPED_SPECS: ReadonlySet<string> = new Set([
  'upgradeDisk',
  'upgradeAllowed',
  'alreadyImported',
  'recentGrabHistory',
  'queue',
  'properInRss',
  'repackSameGroup',
  'delay',
  'pendingPushed',
]);

export const compactionSpecifications: readonly Specification[] = [
  ...specifications.filter((s) => !COMPACTION_SKIPPED_SPECS.has(s.id)),
  compactionQueueSpec,
  compactionSpec,
];
