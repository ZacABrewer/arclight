import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CompactionSettings, type CompactionCandidate, type CompactionHistoryRecord } from '@arclight/shared';
import { renderAt, stubApi } from '../../../test/route-harness.js';
import { reasonLabel, resultLabel } from './compaction-page.js';

afterEach(() => vi.unstubAllGlobals());

const GIB = 1024 ** 3;

const candidate = (over: Partial<CompactionCandidate> = {}): CompactionCandidate => ({
  mediaFileId: 5,
  mediaType: 'movie',
  seriesId: null,
  movieId: 7,
  episodeIds: [],
  title: 'Heat (1995)',
  relativePath: 'Heat (1995).mkv',
  qualityName: 'Bluray-1080p',
  qualityProfileId: 1,
  sizeBytes: 30 * GIB,
  runtimeMinutes: 170,
  mbPerHour: 10_843,
  preferredBytes: 12 * GIB,
  reason: 'percentOfPreferred',
  lastSearchedAt: '2026-12-01T00:00:00.000Z',
  lastResult: 'noMatch',
  lastMessage: '4 release(s) of this item, none matched closely enough. Most common: Codec HEVC differs',
  ...over,
});

const history = (over: Partial<CompactionHistoryRecord> = {}): CompactionHistoryRecord => ({
  id: 1,
  mediaType: 'movie',
  seriesId: null,
  movieId: 8,
  episodeIds: [],
  title: 'Alien (1979)',
  oldTitle: 'Alien.1979.1080p.BluRay.x264-BIG',
  oldSizeBytes: 20 * GIB,
  newTitle: 'Alien.1979.1080p.BluRay.x264-SMALL',
  newSizeBytes: 12 * GIB,
  savedBytes: 8 * GIB,
  qualityName: 'Bluray-1080p',
  indexer: 'Example',
  status: 'imported',
  grabbedAt: '2026-12-01T00:00:00.000Z',
  importedAt: '2026-12-01T02:00:00.000Z',
  ...over,
});

const JOB = { id: 1, name: 'CompactionSearch', trigger: 'manual', status: 'running', queuedAt: '2026-12-01T00:00:00.000Z', startedAt: null, endedAt: null, message: null };

function routes(extra: Record<string, unknown> = {}) {
  return stubApi({
    '/api/v1/settings/compaction': CompactionSettings.parse({}),
    '/api/v1/compaction/summary': { candidates: 1, candidateBytes: 30 * GIB, grabbed: 0, imported: 1, savedBytes: 8 * GIB, pendingBytes: 0 },
    '/api/v1/compaction/candidates': { page: 1, pageSize: 50, totalRecords: 1, totalBytes: 30 * GIB, records: [candidate()] },
    '/api/v1/compaction/history': { page: 1, pageSize: 50, totalRecords: 1, records: [history()] },
    '/api/v1/qualityprofile': [
      {
        id: 1,
        name: 'HD-1080p',
        upgradeAllowed: true,
        cutoff: 7,
        items: [{ kind: 'quality', qualityId: 7, allowed: true }],
        minFormatScore: 0,
        cutoffFormatScore: 0,
        minUpgradeFormatScore: 1,
        formatItems: [],
        languages: [],
        mediaDomain: 'video',
      },
    ],
    'POST /api/v1/compaction/search': JOB,
    'POST /api/v1/compaction/run': JOB,
    'PUT /api/v1/settings/compaction': (init: RequestInit | undefined) => CompactionSettings.parse(JSON.parse(String(init?.body))),
    ...extra,
  });
}

describe('compaction labels', () => {
  it('names reasons and results in plain words', () => {
    expect(reasonLabel('percentOfPreferred')).toBe('Over preferred size');
    expect(resultLabel('noMatch')).toBe('No match');
  });
});

describe('Library → Compaction', () => {
  it('shows the summary and candidates, and searches one file', async () => {
    const api = routes();
    renderAt('/library/compaction');
    const cards = await screen.findByRole('list', { name: 'Compaction summary' });
    expect(within(cards).getByRole('listitem', { name: 'Space saved' }).textContent).toContain('8');
    expect(await screen.findByText('Heat (1995)')).toBeTruthy();
    expect(screen.getByText(/Codec HEVC differs/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Search for a smaller copy of Heat (1995)' }));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.path === '/api/v1/compaction/search')?.body).toEqual({ mediaFileId: 5 }));
  });

  it('runs for the whole library', async () => {
    const api = routes();
    renderAt('/library/compaction');
    fireEvent.click(await screen.findByRole('button', { name: 'Run for the library' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path === '/api/v1/compaction/run')).toBe(true));
  });

  it('lists the history with the space saved', async () => {
    routes();
    renderAt('/library/compaction');
    fireEvent.click(await screen.findByRole('tab', { name: /History/ }));
    expect(await screen.findByText('Alien (1979)')).toBeTruthy();
    expect(screen.getByText('Replaced')).toBeTruthy();
  });

  it('saves the global rules and a per-profile override', async () => {
    const api = routes();
    renderAt('/library/compaction');
    fireEvent.click(await screen.findByRole('tab', { name: /Settings/ }));
    fireEvent.click(await screen.findByLabelText('Run compaction on a schedule'));
    fireEvent.change(screen.getByLabelText('At least % smaller'), { target: { value: '30' } });
    const profile = await screen.findByTestId('compaction-profile-1');
    fireEvent.click(within(profile).getByLabelText('Own size rules'));
    fireEvent.change(within(profile).getByLabelText('Never below % of the file'), { target: { value: '55' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(api.calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      enabled: true,
      minSavingsPercent: 30,
      profiles: [{ qualityProfileId: 1, enabled: true, minSavingsPercent: 30, floorPercentOfCurrent: 55 }],
    });
  });
});
