import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import type {
  CompactionCandidate,
  CompactionHistoryRecord,
  CompactionHistoryStatus,
  CompactionMediaType,
  CompactionProfileRule,
  CompactionReason,
  CompactionResult,
  CompactionSettings,
} from '@arclight/shared';
import {
  Button,
  Chip,
  EmptyState,
  ErrorBlock,
  Field,
  Input,
  PageHeader,
  Pane,
  Segmented,
  Skeleton,
  Table,
  Tabs,
  Toggle,
  type ChipTone,
  type Column,
} from '../../../arclight/index.js';
import { formatBytes } from '../../../components/media/format.js';
import { useToast } from '../../../components/toast.js';
import {
  useCompactionCandidates,
  useCompactionHistory,
  useCompactionRun,
  useCompactionSearch,
  useCompactionSettings,
  useCompactionSummary,
  useSaveCompactionSettings,
} from '../../../hooks/compaction.js';
import { useQualityProfiles } from '../../../hooks/library.js';
import { relativeTime } from '../../../lib/format.js';
import { Pager } from '../../activity/activity-shared.js';
import { t } from '../../../i18n/index.js';
import './compaction.css';

type TabId = 'candidates' | 'history' | 'settings';
type MediaFilter = 'all' | CompactionMediaType;
const PAGE_SIZE = 50;

function itemLink(r: { movieId: number | null; seriesId: number | null }) {
  if (r.movieId !== null) return { to: '/library/movie/$id', params: { id: String(r.movieId) } } as const;
  if (r.seriesId !== null) return { to: '/library/series/$id', params: { id: String(r.seriesId) } } as const;
  return null;
}

function ItemTitle({ row }: { row: { movieId: number | null; seriesId: number | null; title: string } }) {
  const link = itemLink(row);
  return <span className="cmp-strong">{link ? <Link className="al-link" {...link}>{row.title}</Link> : row.title}</span>;
}

export function reasonLabel(reason: CompactionReason): string {
  if (reason === 'mbPerHour') return t('library.compaction.reasonMbPerHour');
  if (reason === 'percentOfPreferred') return t('library.compaction.reasonPercentOfPreferred');
  return t('library.compaction.reasonAll');
}

const RESULT_TONE: Record<CompactionResult, ChipTone> = { grabbed: 'accent', noMatch: 'neutral', noReleases: 'muted', skipped: 'muted', error: 'danger' };

export function resultLabel(result: CompactionResult): string {
  switch (result) {
    case 'grabbed':
      return t('library.compaction.resultGrabbed');
    case 'noMatch':
      return t('library.compaction.resultNoMatch');
    case 'noReleases':
      return t('library.compaction.resultNoReleases');
    case 'skipped':
      return t('library.compaction.resultSkipped');
    default:
      return t('library.compaction.resultError');
  }
}

const STATUS_TONE: Record<CompactionHistoryStatus, ChipTone> = { grabbed: 'neutral', imported: 'accent', failed: 'danger' };

function statusLabel(status: CompactionHistoryStatus): string {
  if (status === 'imported') return t('library.compaction.statusImported');
  if (status === 'failed') return t('library.compaction.statusFailed');
  return t('library.compaction.statusGrabbed');
}

function SummaryCards() {
  const summary = useCompactionSummary();
  const settings = useCompactionSettings();
  if (!summary.data || !settings.data) return <Skeleton lines={2} />;
  const s = summary.data;
  const cards = [
    {
      label: t('library.compaction.candidates'),
      value: String(s.candidates),
      caption: t('library.compaction.bytesInCandidates', { bytes: formatBytes(s.candidateBytes) }),
    },
    { label: t('library.compaction.spaceSaved'), value: formatBytes(s.savedBytes), caption: t('library.compaction.importedCount', { count: s.imported }) },
    {
      label: t('library.compaction.onTheWay'),
      value: formatBytes(s.pendingBytes),
      caption: t('library.compaction.grabbedCount', { count: s.grabbed }),
    },
    {
      label: t('library.compaction.schedule'),
      value: settings.data.enabled ? t('common.enabled') : t('common.disabled'),
      caption: t('library.compaction.scheduleCaption', { count: settings.data.maxItemsPerRun }),
      warn: !settings.data.enabled,
    },
  ];
  return (
    <div className="cmp-cards" role="list" aria-label={t('library.compaction.summary')}>
      {cards.map((c) => (
        <Pane key={c.label} className="cmp-card" role="listitem" aria-label={c.label}>
          <div className="al-label" data-tone={c.warn ? 'warn' : undefined}>
            {c.label}
          </div>
          <div className="cmp-card__value al-num">{c.value}</div>
          <div className="al-caption">{c.caption}</div>
        </Pane>
      ))}
    </div>
  );
}

function CandidatesPane() {
  const toast = useToast();
  const search = useCompactionSearch();
  const [media, setMedia] = useState<MediaFilter>('all');
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [media, text]);
  const query = { page, pageSize: PAGE_SIZE, ...(media !== 'all' ? { mediaType: media } : {}), ...(text.trim() ? { search: text.trim() } : {}) };
  const candidates = useCompactionCandidates(query);

  const columns: Column<CompactionCandidate>[] = [
    {
      key: 'item',
      header: t('library.compaction.item'),
      cell: (c) => (
        <div className="cmp-pathcell">
          <ItemTitle row={c} />
          <div className="al-num al-caption cmp-path">{c.relativePath}</div>
        </div>
      ),
    },
    { key: 'quality', header: t('common.quality'), cell: (c) => c.qualityName },
    { key: 'size', header: t('common.size'), mono: true, align: 'right', cell: (c) => formatBytes(c.sizeBytes) },
    {
      key: 'rate',
      header: t('library.compaction.mbPerHour'),
      mono: true,
      align: 'right',
      cell: (c) => (c.mbPerHour === null ? '—' : String(c.mbPerHour)),
    },
    { key: 'reason', header: t('library.compaction.why'), cell: (c) => <Chip tone="neutral" dot="none">{reasonLabel(c.reason)}</Chip> },
    {
      key: 'last',
      header: t('library.compaction.lastSearch'),
      cell: (c) =>
        c.lastResult ? (
          <div className="cmp-last">
            <Chip tone={RESULT_TONE[c.lastResult]}>{resultLabel(c.lastResult)}</Chip>
            <span className="al-caption" title={c.lastMessage ?? undefined}>
              {c.lastSearchedAt ? relativeTime(c.lastSearchedAt) : ''}
            </span>
            {c.lastMessage ? <span className="al-caption cmp-message">{c.lastMessage}</span> : null}
          </div>
        ) : (
          <span className="al-caption">{t('library.compaction.neverSearched')}</span>
        ),
    },
    {
      key: 'actions',
      header: <span className="al-sr-only">{t('common.actions')}</span>,
      align: 'right',
      cell: (c) => (
        <Button
          size="sm"
          variant="secondary"
          aria-label={t('library.compaction.searchItem', { title: c.title })}
          onClick={() =>
            search.mutate(
              { mediaFileId: c.mediaFileId },
              { onSuccess: () => toast.push({ tone: 'info', title: t('library.compaction.searchStarted'), message: t('library.compaction.resultsRefreshWhenDone') }) },
            )
          }
        >
          {t('library.compaction.search')}
        </Button>
      ),
    },
  ];

  return (
    <Pane title={t('library.compaction.candidates')} flush>
      <div className="cmp-filters">
        <Segmented
          aria-label={t('common.type')}
          variant="soft"
          value={media}
          onChange={setMedia}
          options={[
            { value: 'all', label: t('common.all') },
            { value: 'movie', label: t('common.movies') },
            { value: 'series', label: t('common.series') },
          ]}
        />
        <Input aria-label={t('library.compaction.filter')} placeholder={t('library.compaction.filter')} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {candidates.isError ? (
        <ErrorBlock title={t('library.compaction.couldNotLoadCandidates')} />
      ) : !candidates.data ? (
        <Skeleton lines={4} />
      ) : candidates.data.records.length === 0 ? (
        <EmptyState title={t('library.compaction.noCandidates')}>{t('library.compaction.noCandidatesHint')}</EmptyState>
      ) : (
        <>
          <Table columns={columns} rows={candidates.data.records} rowKey={(c) => c.mediaFileId} />
          <Pager page={page} pageSize={PAGE_SIZE} total={candidates.data.totalRecords} onPage={setPage} />
        </>
      )}
    </Pane>
  );
}

function HistoryPane() {
  const [page, setPage] = useState(1);
  const history = useCompactionHistory({ page, pageSize: PAGE_SIZE });
  const columns: Column<CompactionHistoryRecord>[] = [
    {
      key: 'item',
      header: t('library.compaction.item'),
      cell: (r) => (
        <div className="cmp-pathcell">
          <ItemTitle row={r} />
          <div className="al-num al-caption cmp-path" title={r.oldTitle}>
            {t('library.compaction.fromTo', { from: r.oldTitle, to: r.newTitle })}
          </div>
        </div>
      ),
    },
    { key: 'quality', header: t('common.quality'), cell: (r) => r.qualityName },
    {
      key: 'sizes',
      header: t('common.size'),
      mono: true,
      align: 'right',
      cell: (r) => t('library.compaction.sizeChange', { from: formatBytes(r.oldSizeBytes), to: formatBytes(r.newSizeBytes) }),
    },
    { key: 'saved', header: t('library.compaction.saved'), mono: true, align: 'right', cell: (r) => formatBytes(r.savedBytes) },
    { key: 'status', header: t('common.status'), cell: (r) => <Chip tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</Chip> },
    { key: 'when', header: t('library.compaction.grabbed'), cell: (r) => <span className="al-caption">{relativeTime(r.grabbedAt)}</span> },
  ];
  return (
    <Pane title={t('library.compaction.history')} flush>
      {history.isError ? (
        <ErrorBlock title={t('library.compaction.couldNotLoadHistory')} />
      ) : !history.data ? (
        <Skeleton lines={4} />
      ) : history.data.records.length === 0 ? (
        <EmptyState title={t('library.compaction.noHistory')}>{t('library.compaction.noHistoryHint')}</EmptyState>
      ) : (
        <>
          <Table columns={columns} rows={history.data.records} rowKey={(r) => r.id} />
          <Pager page={page} pageSize={PAGE_SIZE} total={history.data.totalRecords} onPage={setPage} />
        </>
      )}
    </Pane>
  );
}

type NumberKey = 'largerThanMbPerHour' | 'largerThanPercentOfPreferred' | 'minSavingsPercent' | 'minSavingsMb' | 'floorPercentOfCurrent' | 'floorMbPerHour';

const NUMBER_FIELDS: ReadonlyArray<{ key: NumberKey; label: () => string; hint: () => string; group: 'large' | 'saving' | 'small'; max: number }> = [
  { key: 'largerThanMbPerHour', label: () => t('library.compaction.largerThanMbPerHour'), hint: () => t('library.compaction.largerThanMbPerHourHint'), group: 'large', max: 1_000_000 },
  {
    key: 'largerThanPercentOfPreferred',
    label: () => t('library.compaction.largerThanPercentOfPreferred'),
    hint: () => t('library.compaction.largerThanPercentOfPreferredHint'),
    group: 'large',
    max: 10_000,
  },
  { key: 'minSavingsPercent', label: () => t('library.compaction.minSavingsPercent'), hint: () => t('library.compaction.minSavingsPercentHint'), group: 'saving', max: 95 },
  { key: 'minSavingsMb', label: () => t('library.compaction.minSavingsMb'), hint: () => t('library.compaction.minSavingsMbHint'), group: 'saving', max: 1_000_000 },
  { key: 'floorPercentOfCurrent', label: () => t('library.compaction.floorPercentOfCurrent'), hint: () => t('library.compaction.floorPercentOfCurrentHint'), group: 'small', max: 100 },
  { key: 'floorMbPerHour', label: () => t('library.compaction.floorMbPerHour'), hint: () => t('library.compaction.floorMbPerHourHint'), group: 'small', max: 1_000_000 },
];

const GROUPS = [
  { id: 'large', title: () => t('library.compaction.tooLarge'), caption: () => t('library.compaction.tooLargeCaption') },
  { id: 'saving', title: () => t('library.compaction.minimumSaving'), caption: () => t('library.compaction.minimumSavingCaption') },
  { id: 'small', title: () => t('library.compaction.tooSmall'), caption: () => t('library.compaction.tooSmallCaption') },
] as const;

const num = (v: string, max: number) => Math.min(max, Math.max(0, Number(v) || 0));

function ProfileRules({ draft, onChange }: { draft: CompactionSettings; onChange: (profiles: CompactionProfileRule[]) => void }) {
  const profiles = useQualityProfiles();
  if (!profiles.data) return <Skeleton lines={2} />;
  const ruleOf = (id: number) => draft.profiles.find((p) => p.qualityProfileId === id);
  const put = (id: number, rule: CompactionProfileRule | null) => {
    const rest = draft.profiles.filter((p) => p.qualityProfileId !== id);
    onChange(rule ? [...rest, rule] : rest);
  };
  return (
    <div className="cmp-profiles">
      {profiles.data.map((p) => {
        const rule = ruleOf(p.id);
        const enabled = rule?.enabled ?? true;
        const own = rule !== undefined && NUMBER_FIELDS.some((f) => rule[f.key] !== undefined);
        return (
          <div key={p.id} className="cmp-profile" data-testid={`compaction-profile-${p.id}`}>
            <div className="cmp-profile__head">
              <span className="cmp-strong">{p.name}</span>
              <Toggle
                label={t('library.compaction.compactThisProfile')}
                checked={enabled}
                onChange={(e) => put(p.id, { ...(rule ?? { qualityProfileId: p.id }), qualityProfileId: p.id, enabled: e.target.checked })}
              />
              <Toggle
                label={t('library.compaction.ownRules')}
                checked={own}
                disabled={!enabled}
                onChange={(e) => {
                  if (e.target.checked) {
                    const seeded: CompactionProfileRule = { qualityProfileId: p.id, enabled };
                    for (const f of NUMBER_FIELDS) seeded[f.key] = draft[f.key];
                    put(p.id, seeded);
                  } else {
                    put(p.id, enabled ? null : { qualityProfileId: p.id, enabled });
                  }
                }}
              />
            </div>
            {own && enabled && rule ? (
              <div className="cmp-grid">
                {NUMBER_FIELDS.map((f) => (
                  <Field key={f.key} label={f.label()} htmlFor={`cmp-${p.id}-${f.key}`}>
                    <Input
                      id={`cmp-${p.id}-${f.key}`}
                      type="number"
                      min={0}
                      max={f.max}
                      value={rule[f.key] ?? draft[f.key]}
                      onChange={(e) => put(p.id, { ...rule, [f.key]: num(e.target.value, f.max) })}
                    />
                  </Field>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function SettingsForm({ value }: { value: CompactionSettings }) {
  const save = useSaveCompactionSettings();
  const toast = useToast();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const set = (patch: Partial<CompactionSettings>) => setDraft((d) => ({ ...d, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);
  return (
    <form
      className="cmp-settings"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(draft, { onSuccess: () => toast.push({ tone: 'ok', title: t('library.compaction.settingsSaved') }) });
      }}
    >
      <Pane title={t('library.compaction.schedule')}>
        <div className="cmp-stack">
          <Toggle label={t('library.compaction.enabled')} checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <p className="al-caption">{t('library.compaction.enabledHint')}</p>
          <div className="cmp-row">
            <Toggle label={t('common.movies')} checked={draft.movies} onChange={(e) => set({ movies: e.target.checked })} />
            <Toggle label={t('common.series')} checked={draft.series} onChange={(e) => set({ series: e.target.checked })} />
          </div>
          <div className="cmp-grid">
            <Field label={t('library.compaction.maxItemsPerRun')} hint={t('library.compaction.maxItemsPerRunHint')} htmlFor="cmp-max">
              <Input id="cmp-max" type="number" min={1} max={500} value={draft.maxItemsPerRun} onChange={(e) => set({ maxItemsPerRun: Math.max(1, num(e.target.value, 500)) })} />
            </Field>
            <Field label={t('library.compaction.recheckDays')} hint={t('library.compaction.recheckDaysHint')} htmlFor="cmp-recheck">
              <Input id="cmp-recheck" type="number" min={0} max={365} value={draft.recheckDays} onChange={(e) => set({ recheckDays: num(e.target.value, 365) })} />
            </Field>
          </div>
        </div>
      </Pane>
      {GROUPS.map((g) => (
        <Pane key={g.id} title={g.title()}>
          <div className="cmp-stack">
            <p className="al-caption">{g.caption()}</p>
            <div className="cmp-grid">
              {NUMBER_FIELDS.filter((f) => f.group === g.id).map((f) => (
                <Field key={f.key} label={f.label()} hint={f.hint()} htmlFor={`cmp-${f.key}`}>
                  <Input id={`cmp-${f.key}`} type="number" min={0} max={f.max} value={draft[f.key]} onChange={(e) => set({ [f.key]: num(e.target.value, f.max) })} />
                </Field>
              ))}
            </div>
          </div>
        </Pane>
      ))}
      <Pane title={t('library.compaction.match')}>
        <div className="cmp-stack">
          <p className="al-caption">{t('library.compaction.matchCaption')}</p>
          <Toggle label={t('library.compaction.matchCodec')} checked={draft.matchCodec} onChange={(e) => set({ matchCodec: e.target.checked })} />
          <Toggle label={t('library.compaction.matchHdr')} checked={draft.matchHdr} onChange={(e) => set({ matchHdr: e.target.checked })} />
          <Toggle label={t('library.compaction.matchAudio')} checked={draft.matchAudio} onChange={(e) => set({ matchAudio: e.target.checked })} />
          <Toggle label={t('library.compaction.matchEdition')} checked={draft.matchEdition} onChange={(e) => set({ matchEdition: e.target.checked })} />
          <Toggle label={t('library.compaction.matchLanguages')} checked={draft.matchLanguages} onChange={(e) => set({ matchLanguages: e.target.checked })} />
        </div>
      </Pane>
      <Pane title={t('library.compaction.perProfile')}>
        <div className="cmp-stack">
          <p className="al-caption">{t('library.compaction.perProfileCaption')}</p>
          <ProfileRules draft={draft} onChange={(profiles) => set({ profiles })} />
        </div>
      </Pane>
      <div>
        <Button type="submit" variant="primary" disabled={!dirty} loading={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

function SettingsPane() {
  const settings = useCompactionSettings();
  if (settings.isError) return <ErrorBlock title={t('library.compaction.couldNotLoadSettings')} />;
  if (!settings.data) return <Skeleton lines={6} />;
  return <SettingsForm value={settings.data} />;
}

/** Library → Compaction (/library/compaction, admin). */
export function CompactionPage() {
  const [tab, setTab] = useState<TabId>('candidates');
  const run = useCompactionRun();
  const toast = useToast();
  useEffect(() => {
    document.title = t('library.compaction.documentTitle');
  }, []);
  return (
    <>
      <PageHeader
        index="02"
        title={t('common.compaction')}
        subtitle={t('library.compaction.subtitle')}
        actions={
          <Button
            variant="primary"
            loading={run.isPending}
            onClick={() =>
              run.mutate(undefined, {
                onSuccess: (job) =>
                  toast.push(
                    job.status === 'cancelled'
                      ? { tone: 'warning', title: t('library.compaction.alreadyRunning') }
                      : { tone: 'info', title: t('library.compaction.runStarted'), message: t('library.compaction.resultsRefreshWhenDone') },
                  ),
              })
            }
          >
            {t('library.compaction.runForLibrary')}
          </Button>
        }
      />
      <div className="cmp-page">
        <SummaryCards />
        <Tabs
          aria-label={t('common.compaction')}
          value={tab}
          onChange={(id) => setTab(id as TabId)}
          tabs={[
            { id: 'candidates', label: t('library.compaction.candidates') },
            { id: 'history', label: t('library.compaction.history') },
            { id: 'settings', label: t('common.settings') },
          ]}
        />
        {tab === 'candidates' ? <CandidatesPane /> : tab === 'history' ? <HistoryPane /> : <SettingsPane />}
      </div>
    </>
  );
}
