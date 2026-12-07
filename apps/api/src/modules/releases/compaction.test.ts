import { describe, expect, it } from 'vitest';
import { CompactionRules } from '@arclight/shared';
import { compactionSpecifications, fileFeatures, releaseFeatures, sizeWindowRejection, type CompactionTarget } from './compaction.js';
import { evaluate, type ExistingFile } from './engine.js';
import { GB, HD_ALLOWED, makeCandidate, makeContext, makeMovie, makeProfile, makeRelease, makeSeries, makeEpisode, quality, snapshot } from './test-support.js';

const RULES = CompactionRules.parse({});
const movie = makeMovie({ title: 'Some Movie', year: 2020, runtimeMinutes: 120 });
const movieLib = snapshot([], [], [movie]);
const profile = makeProfile(HD_ALLOWED);

const existing = (overrides: Partial<ExistingFile> = {}): ExistingFile => ({
  id: 7,
  quality: quality('Bluray-1080p'),
  formatScore: 0,
  releaseGroup: 'BIG',
  dateAdded: '2026-01-01T00:00:00.000Z',
  episodeIds: [],
  sizeBytes: 20 * GB,
  ...overrides,
});

const target = (overrides: Partial<CompactionTarget> = {}): CompactionTarget => ({
  fileId: 7,
  sizeBytes: 20 * GB,
  runtimeMinutes: 120,
  episodeIds: [],
  features: releaseFeatures('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-BIG'),
  edition: null,
  audioLanguages: ['en'],
  rules: RULES,
  ...overrides,
});

function judge(title: string, size: number, t: CompactionTarget = target(), file: ExistingFile = existing()) {
  const c = makeCandidate(makeRelease(title, { size }), movieLib, profile);
  const ctx = makeContext({ profile, existingFiles: [file], compaction: t, criteria: { mediaType: 'movie', movieId: movie.id, userInvoked: true } });
  return evaluate(ctx, c, compactionSpecifications).rejections.map((r) => r.reason);
}

describe('release and file features', () => {
  it('reads codec, HDR and audio from release names', () => {
    expect(releaseFeatures('Movie.2020.2160p.UHD.BluRay.TrueHD.Atmos.7.1.DV.HDR10.x265-GRP')).toEqual({
      codec: 'hevc',
      dynamicRange: 'dv',
      losslessAudio: true,
      atmos: true,
      audioChannels: 8,
    });
    expect(releaseFeatures('Movie.2020.1080p.WEB-DL.DDP5.1.H.264-GRP')).toEqual({
      codec: 'avc',
      dynamicRange: 'sdr',
      losslessAudio: false,
      atmos: false,
      audioChannels: 6,
    });
    expect(releaseFeatures('Movie 2020 1080p BluRay HDR10+ AAC2.0 AV1-GRP')).toMatchObject({ codec: 'av1', dynamicRange: 'hdr10plus', audioChannels: 2 });
    expect(releaseFeatures('Movie.2020.1080p.BluRay-GRP')).toMatchObject({ codec: null, losslessAudio: null, atmos: null, audioChannels: null });
  });

  it('prefers media analysis over the file name for library files', () => {
    const f = fileFeatures({
      relativePath: 'Movie (2020) x264.mkv',
      sceneName: null,
      mediaInfo: { videoFormat: 'hevc', videoDynamicRangeType: 'HDR10', audioCodec: 'TrueHD Atmos', audioChannels: 8 },
    });
    expect(f).toEqual({ codec: 'hevc', dynamicRange: 'hdr10', losslessAudio: true, atmos: true, audioChannels: 8 });
    // Not analysed and no HDR tag in the name: HDR stays unknown rather than SDR.
    expect(fileFeatures({ relativePath: 'Movie (2020).mkv', sceneName: null, mediaInfo: null }).dynamicRange).toBeNull();
  });
});

describe('size window', () => {
  it('needs the minimum saving in percent and MB', () => {
    expect(sizeWindowRejection(RULES, 20 * GB, 21 * GB, 120)?.reason).toBe('compactionNotSmaller');
    expect(sizeWindowRejection(RULES, 20 * GB, 18 * GB, 120)?.reason).toBe('compactionSavingTooSmall');
    expect(sizeWindowRejection({ ...RULES, minSavingsPercent: 1, minSavingsMb: 5000 }, 20 * GB, 18 * GB, 120)?.reason).toBe('compactionSavingTooSmall');
    expect(sizeWindowRejection(RULES, 20 * GB, 12 * GB, 120)).toBeNull();
  });

  it('never goes below the floor', () => {
    expect(sizeWindowRejection(RULES, 20 * GB, 6 * GB, 120)?.reason).toBe('compactionTooSmall');
    // 10 GB over 2 hours is ~5100 MB/h, under a 6000 MB/h floor.
    expect(sizeWindowRejection({ ...RULES, floorMbPerHour: 6000 }, 20 * GB, 10 * GB, 120)?.reason).toBe('compactionTooSmall');
    // Unknown runtime: the per-hour floor cannot apply.
    expect(sizeWindowRejection({ ...RULES, floorMbPerHour: 6000 }, 20 * GB, 10 * GB, 0)).toBeNull();
  });
});

describe('compaction spec', () => {
  it('approves a smaller release that matches the file', () => {
    expect(judge('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-OTHER', 11 * GB)).toEqual([]);
  });

  it('rejects a different quality, codec, HDR or weaker audio', () => {
    expect(judge('Some.Movie.2020.1080p.WEB-DL.DTS-HD.MA.5.1.x264-OTHER', 11 * GB)).toContain('compactionQuality');
    expect(judge('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x265-OTHER', 11 * GB)).toContain('compactionCodec');
    expect(judge('Some.Movie.2020.1080p.BluRay.HDR.DTS-HD.MA.5.1.x264-OTHER', 11 * GB)).toContain('compactionHdr');
    expect(judge('Some.Movie.2020.1080p.BluRay.DD5.1.x264-OTHER', 11 * GB)).toContain('compactionAudio');
    expect(judge('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.2.0.x264-OTHER', 11 * GB)).toContain('compactionAudio');
  });

  it('honours the match switches', () => {
    const loose = target({ rules: { ...RULES, matchCodec: false, matchAudio: false } });
    expect(judge('Some.Movie.2020.1080p.BluRay.DD5.1.x265-OTHER', 11 * GB, loose)).toEqual([]);
  });

  it('keeps the edition and the custom format score', () => {
    const extended = target({ edition: 'Extended' });
    expect(judge('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-OTHER', 11 * GB, extended)).toContain('compactionEdition');
    expect(judge('Some.Movie.2020.Extended.1080p.BluRay.DTS-HD.MA.5.1.x264-OTHER', 11 * GB, extended)).toEqual([]);
    expect(judge('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-OTHER', 11 * GB, target(), existing({ formatScore: 50 }))).toContain('compactionFormatScore');
  });

  it('never downgrades a proper', () => {
    expect(judge('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-OTHER', 11 * GB, target(), existing({ quality: quality('Bluray-1080p', 2) }))).toContain(
      'compactionRevision',
    );
  });

  it('skips the upgrade rules: an equal quality is not "already met"', () => {
    const reasons = judge('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-OTHER', 11 * GB);
    expect(reasons).not.toContain('diskCutoffMet');
    expect(reasons).not.toContain('diskCustomFormatScore');
  });

  it('refuses packs and releases of other episodes', () => {
    const show = makeSeries({ title: 'Show Name', runtimeMinutes: 45 });
    const eps = [1, 2].map((n) => makeEpisode(show.id, 1, n));
    const lib = snapshot([show], eps);
    const t = target({ episodeIds: [eps[0]!.id], runtimeMinutes: 45, sizeBytes: 4 * GB, features: releaseFeatures('Show.Name.S01E01.1080p.BluRay.x264') });
    const file = existing({ episodeIds: [eps[0]!.id], sizeBytes: 4 * GB });
    const run = (title: string) => {
      const c = makeCandidate(makeRelease(title, { size: 2 * GB }), lib, profile);
      return evaluate(makeContext({ profile, existingFiles: [file], compaction: t }), c, compactionSpecifications).rejections.map((r) => r.reason);
    };
    expect(run('Show.Name.S01E01.1080p.BluRay.x264-OTHER')).toEqual([]);
    expect(run('Show.Name.S01E02.1080p.BluRay.x264-OTHER')).toContain('compactionDifferentEpisodes');
    expect(run('Show.Name.S01.1080p.BluRay.x264-OTHER')).toContain('compactionPack');
  });
});
