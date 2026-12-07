import { describe, expect, it } from 'vitest';
import { libraryService } from '../library/index.js';
import { GB, harness, makeRelease, quality } from '../releases/test-support.js';
import { setSection } from '../settings/service.js';
import { candidateReason, effectiveRules } from './service.js';
import { CompactionRules, CompactionSettings } from '@arclight/shared';
import { CompactionService } from './service.js';

const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const h = await harness();
  const service = new CompactionService({ db: h.db, releases: () => h.service, now: h.now });
  // Bluray-1080p: preferred size so a 20 GB, 2 h movie is well above 150% of it.
  const def = h.profiles.listQualityDefinitions('video').find((d) => d.title === 'Bluray-1080p')!;
  h.profiles.updateQualityDefinition(def.qualityId, { minSize: 0, maxSize: null, preferredSize: 50 });
  const movie = h.addMovie({ title: 'Some Movie', year: 2020, runtimeMinutes: 120, hasFile: true });
  const { file } = libraryService.addMediaFile(h.db, {
    mediaType: 'movie',
    movieId: movie.id,
    relativePath: 'Some Movie (2020).mkv',
    path: '/movies/Some Movie (2020)/Some Movie (2020).mkv',
    sizeBytes: 20 * GB,
    quality: quality('Bluray-1080p'),
    languages: ['en'],
    sceneName: 'Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-BIG',
  });
  return { ...h, service: h.service, compaction: service, movie, file };
}

describe('compaction rules', () => {
  it('merges a profile override onto the global rules', () => {
    const settings = CompactionSettings.parse({ minSavingsPercent: 20, profiles: [{ qualityProfileId: 3, minSavingsPercent: 35, enabled: true }] });
    expect(effectiveRules(settings, 3).rules.minSavingsPercent).toBe(35);
    expect(effectiveRules(settings, 3).rules.minSavingsMb).toBe(500);
    expect(effectiveRules(settings, 4).rules.minSavingsPercent).toBe(20);
    const off = CompactionSettings.parse({ profiles: [{ qualityProfileId: 3, enabled: false }] });
    expect(effectiveRules(off, 3).enabled).toBe(false);
  });

  it('decides which files are too large', () => {
    const rules = CompactionRules.parse({ largerThanMbPerHour: 8000, largerThanPercentOfPreferred: 0 });
    expect(candidateReason(rules, 20 * GB, 120, null)).toBe('mbPerHour');
    expect(candidateReason(rules, 10 * GB, 120, null)).toBeNull();
    const byPreferred = CompactionRules.parse({ largerThanMbPerHour: 0, largerThanPercentOfPreferred: 150 });
    expect(candidateReason(byPreferred, 20 * GB, 120, 6 * GB)).toBe('percentOfPreferred');
    expect(candidateReason(byPreferred, 8 * GB, 120, 6 * GB)).toBeNull();
    expect(candidateReason(CompactionRules.parse({ largerThanMbPerHour: 0, largerThanPercentOfPreferred: 0 }), 1, 0, null)).toBe('all');
  });
});

describe('CompactionService', () => {
  it('lists files above the cutoff as candidates', async () => {
    const h = await setup();
    const page = h.compaction.candidates({ page: 1, pageSize: 50 });
    expect(page.totalRecords).toBe(1);
    expect(page.records[0]).toMatchObject({ mediaFileId: h.file.id, title: 'Some Movie (2020)', qualityName: 'Bluray-1080p', reason: 'percentOfPreferred', runtimeMinutes: 120 });
    // A cutoff the file is under leaves it alone.
    setSection(h.db, 'compaction', { largerThanPercentOfPreferred: 500 });
    expect(h.compaction.candidates({ page: 1, pageSize: 50 }).totalRecords).toBe(0);
    // A profile with compaction off too.
    setSection(h.db, 'compaction', { profiles: [{ qualityProfileId: h.profile.id, enabled: false }] });
    expect(h.compaction.candidates({ page: 1, pageSize: 50 }).totalRecords).toBe(0);
  });

  it('grabs the matching smaller release, marks the grab, and records the saving on import', async () => {
    const h = await setup();
    h.indexers.results = [
      makeRelease('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x265-HEVC', { guid: 'codec', size: 9 * GB }),
      makeRelease('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-TINY', { guid: 'tiny', size: 3 * GB }),
      makeRelease('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-SAME', { guid: 'same', size: 19 * GB }),
      makeRelease('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-GOOD', { guid: 'good', size: 12 * GB }),
    ];
    const outcome = await h.compaction.searchFile(h.file.id);
    expect(outcome).toMatchObject({ result: 'grabbed', grabbedTitle: 'Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x264-GOOD', savedBytes: 8 * GB });
    expect(h.downloads.grabs).toHaveLength(1);
    expect((h.downloads.grabs[0]!.tracking.grabbedRelease as Record<string, unknown>)['compaction']).toEqual({ mediaFileId: h.file.id, oldSizeBytes: 20 * GB });

    const history = h.compaction.history({ page: 1, pageSize: 10 });
    expect(history.records[0]).toMatchObject({ status: 'grabbed', oldSizeBytes: 20 * GB, newSizeBytes: 12 * GB, savedBytes: 8 * GB });
    expect(h.compaction.summary()).toMatchObject({ grabbed: 1, imported: 0, pendingBytes: 8 * GB, savedBytes: 0 });

    // The import replaced the file with an 11.5 GB one.
    const newFile = { ...h.file, id: h.file.id + 1, sizeBytes: 11.5 * GB };
    h.compaction.onImported({ downloadId: 'hash1', file: newFile, replacedFiles: [h.file] });
    expect(h.compaction.history({ page: 1, pageSize: 10 }).records[0]).toMatchObject({ status: 'imported', newSizeBytes: 11.5 * GB, savedBytes: 8.5 * GB });
    expect(h.compaction.summary()).toMatchObject({ imported: 1, savedBytes: 8.5 * GB, pendingBytes: 0 });
  });

  it('records why nothing matched', async () => {
    const h = await setup();
    h.indexers.results = [makeRelease('Some.Movie.2020.1080p.BluRay.DTS-HD.MA.5.1.x265-HEVC', { guid: 'codec', size: 9 * GB })];
    const outcome = await h.compaction.searchFile(h.file.id);
    expect(outcome.result).toBe('noMatch');
    expect(outcome.message).toMatch(/Codec HEVC differs/);
    expect(h.downloads.grabs).toHaveLength(0);
    expect(h.compaction.candidates({ page: 1, pageSize: 50 }).records[0]).toMatchObject({ lastResult: 'noMatch' });
  });

  it('runs on schedule only when enabled, and respects the recheck interval', async () => {
    const h = await setup();
    h.indexers.results = [];
    expect(await h.compaction.run()).toBe('Compaction is off');
    expect(h.indexers.searches).toHaveLength(0);

    setSection(h.db, 'compaction', { enabled: true, recheckDays: 7 });
    expect(await h.compaction.run()).toMatch(/^1 file\(s\) searched/);
    expect(h.indexers.searches.length).toBeGreaterThan(0);
    const searched = h.indexers.searches.length;
    // Searched just now: not due again yet.
    expect(await h.compaction.run()).toMatch(/^0 file\(s\) searched/);
    h.advance(8 * DAY);
    await h.compaction.run();
    expect(h.indexers.searches.length).toBeGreaterThan(searched);
  });

  it('leaves files kept by choice alone', async () => {
    const h = await setup();
    const kept = libraryService.addMediaFile(h.db, {
      mediaType: 'movie',
      movieId: h.addMovie({ title: 'Kept Movie' }).id,
      relativePath: 'Kept Movie (2020).mkv',
      path: '/movies/Kept Movie (2020)/Kept Movie (2020).mkv',
      sizeBytes: 30 * GB,
      quality: quality('Bluray-1080p'),
      languages: ['en'],
      grabOverride: { rejections: ['x'], grabbedAt: h.now().toISOString(), sourceTitle: 'Kept' },
    }).file;
    expect(h.compaction.candidates({ page: 1, pageSize: 50 }).records.map((r) => r.mediaFileId)).not.toContain(kept.id);
    expect((await h.compaction.searchFile(kept.id)).result).toBe('skipped');
  });
});
