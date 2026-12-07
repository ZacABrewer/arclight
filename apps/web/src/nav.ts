import type { RailCode } from './arclight/index.js';
import type { AppPath } from './router.js';
import { t } from './i18n/index.js';
import { canOpenAppPath, toAccess, type Access } from './auth/access.js';
import type { FeatureSettings } from '@arclight/shared';

// The navigation tree. Each section sits under one of the 11 rail codes (several sections can
// share a code: Issues and Watchlist live under RQ, Search under IX); the shell turns the
// sections under the active code into the section tabs above the page. Labels here are also
// the titles of the ComingSoon placeholders, so a route's name is written once.

export interface NavLeaf {
  label: string;
  to: AppPath;
  phase?: string;
  /** Hidden from everyone but admins (the api refuses them anyway). */
  adminOnly?: boolean;
  /** Shown only to non-admins (the way back to the request portal). */
  userOnly?: boolean;
  /** Shown only while this feature flag (Settings → General → Features) is on. */
  feature?: FeatureFlag;
}

/** The optional media types behind a flag (shared FeatureSettings). */
export type FeatureFlag = keyof FeatureSettings;


export interface NavSection extends NavLeaf {
  /** Rail code the section lives under (handoff README: DB LB DS RQ CL WN AC SB IX ST SY). */
  rail: RailCode;
  /** The page draws its own sub-navigation (Settings, Page 06); the shell shows no section tabs. */
  pageNav?: boolean;
  /** Path prefix that marks the section active (defaults to `to`). */
  base?: string;
  children?: readonly NavLeaf[];
}

/** Every section and leaf, feature-gated ones included (titles, `navEntry`). */
export const FULL_NAV: readonly NavSection[] = [
  { get label() { return t('common.dashboard'); }, to: '/', rail: 'DB' },
  // Non-admins: their home is the request portal (discover, requests, account).
  { get label() { return t('nav.requestPortal'); }, to: '/portal', rail: 'DS', userOnly: true },
  {
    get label() {
      return t('common.library');
    },
    to: '/library/tv',
    base: '/library',
    rail: 'LB',
    children: [
      { get label() { return t('common.tv'); }, to: '/library/tv' },
      { get label() { return t('common.movies'); }, to: '/library/movies' },
      { get label() { return t('common.music'); }, to: '/library/music', feature: 'music' },
      { get label() { return t('musicPlaylists.navLabel'); }, to: '/library/music/playlists', feature: 'music', adminOnly: true },
      { get label() { return t('common.audiobooks'); }, to: '/library/audiobooks', feature: 'audiobooks' },
      { get label() { return t('books.title'); }, to: '/library/books', feature: 'books' },
      { get label() { return t('common.collections'); }, to: '/library/collections' },
      { get label() { return t('nav.addNew'); }, to: '/library/add' },
      { get label() { return t('common.retention'); }, to: '/library/retention', adminOnly: true },
      { get label() { return t('common.compaction'); }, to: '/library/compaction', adminOnly: true },
      { get label() { return t('nav.smartCollections'); }, to: '/library/smartcollections', adminOnly: true },
      { get label() { return t('common.hygiene'); }, to: '/library/hygiene', adminOnly: true },
    ],
  },
  // Podcasts are their own section (RSS subscriptions, no indexers), behind the feature flag.
  {
    get label() {
      return t('common.podcasts');
    },
    to: '/podcasts',
    base: '/podcasts',
    rail: 'LB',
    feature: 'podcasts',
    children: [
      { get label() { return t('common.podcasts'); }, to: '/podcasts' },
      { get label() { return t('nav.podcastEpisodes'); }, to: '/podcasts/episodes' },
      { get label() { return t('nav.addPodcast'); }, to: '/podcasts/add', adminOnly: true },
      { get label() { return t('nav.podcastSuggestions'); }, to: '/podcasts/suggestions', adminOnly: true },
    ],
  },
  {
    get label() {
      return t('common.discover');
    },
    to: '/discover',
    base: '/discover',
    rail: 'DS',
    children: [
      { get label() { return t('nav.home'); }, to: '/discover' },
      { get label() { return t('common.movies'); }, to: '/discover/movies' },
      { get label() { return t('common.tv'); }, to: '/discover/tv' },
      { get label() { return t('common.music'); }, to: '/discover/music', feature: 'music' },
      { get label() { return t('common.audiobooks'); }, to: '/discover/audiobooks', feature: 'audiobooks' },
      { get label() { return t('common.podcasts'); }, to: '/discover/podcasts', feature: 'podcasts' },
      { get label() { return t('common.trending'); }, to: '/discover/trending' },
    ],
  },
  {
    get label() {
      return t('common.requests');
    },
    to: '/requests',
    base: '/requests',
    rail: 'RQ',
    children: [
      { get label() { return t('nav.allRequests'); }, to: '/requests' },
      { get label() { return t('common.myRequests'); }, to: '/requests/mine' },
    ],
  },
  { get label() { return t('common.issues'); }, to: '/issues', rail: 'RQ' },
  { get label() { return t('common.watchlist'); }, to: '/watchlist', rail: 'RQ' },
  { get label() { return t('common.calendar'); }, to: '/calendar', rail: 'CL' },
  {
    get label() {
      return t('common.activity');
    },
    adminOnly: true,
    to: '/activity/queue',
    base: '/activity',
    rail: 'AC',
    children: [
      { get label() { return t('common.queue'); }, to: '/activity/queue' },
      { get label() { return t('nav.nowPlaying'); }, to: '/activity/streams' },
      { get label() { return t('common.history'); }, to: '/activity/history' },
      { get label() { return t('common.blocklist'); }, to: '/activity/blocklist' },
      { get label() { return t('common.pending'); }, to: '/activity/pending' },
      { get label() { return t('nav.crossSeeds'); }, to: '/activity/crossseed' },
      { get label() { return t('nav.transcodeJobs'); }, to: '/activity/transcode' },
      { get label() { return t('nav.watchHistory'); }, to: '/activity/watchhistory' },
      { get label() { return t('nav.playbackStats'); }, to: '/activity/playbackstats' },
      { get label() { return t('common.manualImport'); }, to: '/activity/manual-import' },
    ],
  },
  {
    get label() {
      return t('common.wanted');
    },
    to: '/wanted/missing',
    base: '/wanted',
    rail: 'WN',
    children: [
      { get label() { return t('status.missing'); }, to: '/wanted/missing' },
      { get label() { return t('status.cutoffUnmet'); }, to: '/wanted/cutoff' },
      { get label() { return t('profileMigration.wanted.tab'); }, to: '/wanted/mismatch' },
    ],
  },
  {
    get label() {
      return t('common.subtitles');
    },
    adminOnly: true,
    to: '/subtitles/wanted',
    base: '/subtitles',
    rail: 'SB',
    children: [
      { get label() { return t('common.wanted'); }, to: '/subtitles/wanted' },
      { get label() { return t('common.history'); }, to: '/subtitles/history' },
      { get label() { return t('common.blacklist'); }, to: '/subtitles/blacklist' },
    ],
  },
  {
    get label() {
      return t('common.indexers');
    },
    adminOnly: true,
    to: '/indexers',
    base: '/indexers',
    rail: 'IX',
    children: [
      { get label() { return t('common.indexers'); }, to: '/indexers' },
      { get label() { return t('nav.stats'); }, to: '/indexers/stats' },
      { get label() { return t('nav.trackerStats'); }, to: '/indexers/trackers' },
    ],
  },
  { get label() { return t('common.search'); }, to: '/search', rail: 'IX', adminOnly: true },
  {
    get label() {
      return t('common.settings');
    },
    adminOnly: true,
    to: '/settings/mediamanagement',
    base: '/settings',
    rail: 'ST',
    pageNav: true,
    children: [
      { get label() { return t('nav.mediaManagement'); }, to: '/settings/mediamanagement' },
      { get label() { return t('common.profiles'); }, to: '/settings/profiles' },
      { get label() { return t('common.quality'); }, to: '/settings/quality' },
      { get label() { return t('nav.customFormats'); }, to: '/settings/customformats' },
      { get label() { return t('common.tags'); }, to: '/settings/tags' },
      { get label() { return t('common.guides'); }, to: '/settings/guides' },
      { get label() { return t('common.indexers'); }, to: '/settings/indexers' },
      { get label() { return t('nav.indexerProxies'); }, to: '/settings/indexerproxies' },
      { get label() { return t('nav.indexerOptions'); }, to: '/settings/indexeroptions' },
      { get label() { return t('nav.indexerCatalogue'); }, to: '/settings/indexercatalogue' },
      { get label() { return t('nav.challengeSolver'); }, to: '/settings/solver' },
      { get label() { return t('nav.downloadClients'); }, to: '/settings/downloadclients' },
      { get label() { return t('nav.torrentEngine'); }, to: '/settings/torrent' },
      { get label() { return t('nav.crossSeed'); }, to: '/settings/crossseed' },
      { get label() { return t('nav.transcode'); }, to: '/settings/transcode' },
      { get label() { return t('nav.importLists'); }, to: '/settings/importlists' },
      { get label() { return t('common.notifications'); }, to: '/settings/notifications' },
      { get label() { return t('nav.mediaServers'); }, to: '/settings/mediaservers' },
      { get label() { return t('nav.statsCollections'); }, to: '/settings/statscollections' },
      { get label() { return t('common.podcasts'); }, to: '/settings/podcasts', feature: 'podcasts' },
      { get label() { return t('common.subtitles'); }, to: '/settings/subtitles' },
      { get label() { return t('books.title'); }, to: '/settings/books', feature: 'books' },
      { get label() { return t('common.vpn'); }, to: '/settings/vpn' },
      { get label() { return t('common.general'); }, to: '/settings/general' },
      { get label() { return t('common.security'); }, to: '/settings/security' },
      { get label() { return t('common.requests'); }, to: '/settings/requests' },
      { get label() { return t('nav.discordBot'); }, to: '/settings/discordbot' },
      { get label() { return t('common.users'); }, to: '/settings/users' },
      { get label() { return t('common.updates'); }, to: '/settings/updates' },
    ],
  },
  {
    get label() {
      return t('common.system');
    },
    adminOnly: true,
    to: '/system/status',
    base: '/system',
    rail: 'SY',
    children: [
      { get label() { return t('common.status'); }, to: '/system/status' },
      { get label() { return t('common.tasks'); }, to: '/system/tasks' },
      { get label() { return t('common.logs'); }, to: '/system/logs' },
      { get label() { return t('nav.debugging'); }, to: '/system/debugging' },
      { get label() { return t('common.backups'); }, to: '/system/backup' },
      { get label() { return t('nav.health'); }, to: '/system/health' },
      { get label() { return t('common.import'); }, to: '/system/migrate' },
      { get label() { return t('common.updates'); }, to: '/system/updates' },
      { get label() { return t('nav.stats'); }, to: '/system/stats' },
      { get label() { return t('common.feeds'); }, to: '/system/feeds' },
      { get label() { return t('nav.audit'); }, to: '/system/audit' },
    ],
  },
  // In-app docs for health check fixes (the checks' wikiUrl targets), under the System rail code.
  { get label() { return t('nav.healthDocs'); }, to: '/docs/system/health', base: '/docs', rail: 'SY', adminOnly: true },
];

/** The tree with the leaves of switched-off features removed (`undefined`: every flag off). */
export function navFor(features: Partial<FeatureSettings> | undefined, nav: readonly NavSection[] = FULL_NAV): NavSection[] {
  const on = (leaf: NavLeaf) => leaf.feature === undefined || features?.[leaf.feature] === true;
  return nav.filter(on).map((s) => {
    if (!s.children || s.children.every(on)) return s;
    // Copy the descriptors, not the values: labels are getters that follow the UI language.
    const copy = Object.defineProperties({}, Object.getOwnPropertyDescriptors(s)) as NavSection;
    return Object.defineProperty(copy, 'children', { value: s.children.filter(on), enumerable: true });
  });
}

/** The default tree: optional media types off (what a fresh install shows). */
export const NAV: readonly NavSection[] = navFor(undefined);

/**
 * The navigation as a person sees it (`true`/`false`: admin or a portal-only user). Admins see
 * every section; anyone else only the pages they may open (the granted app areas, request and
 * issue management with those permissions) and the link back to the portal.
 */
export function visibleNav(who: Access | boolean, nav: readonly NavSection[] = NAV): NavSection[] {
  const access = toAccess(who);
  if (access.admin) return nav.filter((s) => !s.userOnly);
  const may = (leaf: NavLeaf) => !leaf.adminOnly && (leaf.userOnly === true || canOpenAppPath(access, leaf.to));
  return nav.flatMap((s): NavSection[] => {
    if (!s.children) return may(s) ? [s] : [];
    if (s.adminOnly) return [];
    const children = s.children.filter(may);
    if (children.length === 0) return [];
    return [{ ...s, to: children[0]!.to, children }];
  });
}

/** Find the nav entry for a path (used for placeholder titles and the document title). */
export function navEntry(path: string): { label: string; phase?: string | undefined; section?: string } | undefined {
  for (const section of FULL_NAV) {
    if (section.to === path && !section.children) return section;
    for (const child of section.children ?? []) {
      if (child.to === path) {
        return { label: child.label, phase: child.phase, section: section.label };
      }
    }
  }
  return undefined;
}

export function isSectionActive(section: NavSection, pathname: string): boolean {
  const base = section.base ?? section.to;
  if (base === '/') return pathname === '/';
  return pathname === base || pathname.startsWith(`${base}/`);
}

// ---------------------------------------------------------------------------------------
// Rail, section tabs and mobile tabs (pure; the shell renders them)
// ---------------------------------------------------------------------------------------

/** Order, 9px labels and names of the 11 rail codes (mirrors arclight RAIL_ITEMS). */
export const RAIL_CODES: ReadonlyArray<{ code: RailCode; label: string; title: string }> = [
  { code: 'DB', get label() { return t('nav.dash'); }, get title() { return t('common.dashboard'); } },
  { code: 'LB', get label() { return t('nav.lib'); }, get title() { return t('common.library'); } },
  { code: 'DS', get label() { return t('nav.disc'); }, get title() { return t('common.discover'); } },
  { code: 'RQ', get label() { return t('nav.req'); }, get title() { return t('common.requests'); } },
  { code: 'CL', get label() { return t('nav.cal'); }, get title() { return t('common.calendar'); } },
  { code: 'WN', get label() { return t('nav.want'); }, get title() { return t('common.wanted'); } },
  { code: 'AC', get label() { return t('nav.act'); }, get title() { return t('common.activity'); } },
  { code: 'SB', get label() { return t('nav.subs'); }, get title() { return t('common.subtitles'); } },
  { code: 'IX', get label() { return t('nav.indx'); }, get title() { return t('common.indexers'); } },
  { code: 'ST', get label() { return t('nav.set'); }, get title() { return t('common.settings'); } },
  { code: 'SY', get label() { return t('nav.sys'); }, get title() { return t('common.system'); } },
];

export interface RailEntry {
  code: RailCode;
  label: string;
  title: string;
  href: AppPath;
}

/** Rail items for a role: a code shows when at least one section under it is visible. */
export function railFor(who: Access | boolean, nav: readonly NavSection[] = NAV): RailEntry[] {
  const visible = visibleNav(who, nav);
  return RAIL_CODES.flatMap((r) => {
    const first = visible.find((s) => s.rail === r.code);
    return first ? [{ ...r, href: first.to }] : [];
  });
}

/** The section that owns `pathname`, if any. */
export function activeSection(pathname: string, nav: readonly NavSection[] = NAV): NavSection | undefined {
  return nav.find((s) => isSectionActive(s, pathname));
}

/** Rail code for a path; null when no section owns it (404, profile, design). */
export function activeRailCode(pathname: string, nav: readonly NavSection[] = NAV): RailCode | null {
  return activeSection(pathname, nav)?.rail ?? null;
}

/**
 * Section tabs shown above the page for the rail code that owns `pathname`: the children of
 * every visible section under that code, and childless sections as one tab each. Empty when
 * the page draws its own sub-nav or there is only one destination.
 */
export function sectionTabs(pathname: string, who: Access | boolean, nav: readonly NavSection[] = NAV): NavLeaf[] {
  const code = activeRailCode(pathname, nav);
  if (!code) return [];
  const sections = visibleNav(who, nav).filter((s) => s.rail === code && !s.userOnly);
  if (sections.some((s) => s.pageNav)) return [];
  const leaves = sections.flatMap((s): NavLeaf[] => (s.children ? [...s.children] : [{ label: s.label, to: s.to }]));
  return leaves.length > 1 ? leaves : [];
}

/** The tab that matches `pathname` best (longest prefix), so detail pages keep their tab lit. */
export function activeTab(pathname: string, tabs: readonly NavLeaf[]): NavLeaf | undefined {
  let best: NavLeaf | undefined;
  for (const navLeaf of tabs) {
    const hit = pathname === navLeaf.to || (navLeaf.to !== '/' && pathname.startsWith(`${navLeaf.to}/`));
    if (hit && (!best || navLeaf.to.length > best.to.length)) best = navLeaf;
  }
  return best;
}

export type MobileTabId = 'home' | 'library' | 'discover' | 'activity' | 'requests' | 'more';

export interface MobileTab {
  id: MobileTabId;
  label: string;
  href: AppPath | null;
  icon: 'home' | 'library' | 'discover' | 'activity' | 'inbox' | 'more';
}

/**
 * Bottom tab bar (Page 10): Home, Library, Discover, Activity, More for admins. Anyone else:
 * the portal, Library when granted, More (the rest of what they may open).
 */
export function mobileTabsFor(who: Access | boolean): MobileTab[] {
  const access = toAccess(who);
  if (!access.admin) {
    return [
      { id: 'home', label: t('nav.requestPortal'), href: '/portal', icon: 'home' },
      ...(access.areas.includes('library') ? [{ id: 'library' as const, label: t('common.library'), href: '/library/tv' as const, icon: 'library' as const }] : []),
      { id: 'more', label: t('common.more'), href: null, icon: 'more' },
    ];
  }
  return [
    { id: 'home', label: t('nav.home'), href: '/', icon: 'home' },
    { id: 'library', label: t('common.library'), href: '/library/tv', icon: 'library' },
    { id: 'discover', label: t('common.discover'), href: '/discover', icon: 'discover' },
    { id: 'activity', label: t('common.activity'), href: '/activity/queue', icon: 'activity' },
    { id: 'more', label: t('common.more'), href: null, icon: 'more' },
  ];
}

export function activeMobileTab(pathname: string, who: Access | boolean): MobileTabId {
  const isAdmin = toAccess(who).admin;
  const code = activeRailCode(pathname);
  if (code === 'DB') return 'home';
  if (code === 'LB') return 'library';
  if (code === 'DS') return isAdmin ? 'discover' : 'home';
  if (code === 'AC' && isAdmin) return 'activity';
  if (code === 'RQ' && !isAdmin) return 'requests';
  return 'more';
}
