import { Suspense, lazy } from 'react';
import { Outlet, createRootRouteWithContext, createRoute, composeRewrites, createRouter, lazyRouteComponent, redirect, useRouterState, type ErrorComponentProps } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';

import { ErrorView } from './components/error-boundary.js';
import { Skeleton } from './arclight/index.js';
import { AppShell } from './layout/app-shell.js';
import { AuthProvider } from './auth/auth-context.js';
import { SHELLLESS_PATHS, isPlayerPath, isPublicPath, loadAuthStatus, resolveAuthRedirect } from './auth/guard.js';
import { LoginPage } from './pages/login.js';
import { SetupWizard } from './pages/setup/setup-wizard.js';
import { SecurityPage } from './pages/settings/security/security-page.js';

import { DashboardPage } from './pages/dashboard.js';
import { NotFoundPage } from './pages/not-found.js';
import { SearchPage } from './pages/search.js';
import { CalendarPage } from './pages/calendar/calendar-page.js';
import { AddNewPage, parseAddNewSearch } from './pages/library/add-new.js';
import { ArtistIndexPage } from './pages/library/music/artist-index.js';
import { ArtistDetailsPage } from './pages/library/music/artist-details.js';
import { AlbumDetailsPage } from './pages/library/music/album-details.js';
import { MusicPlaylistsPage } from './pages/library/music/playlists.js';
import { AuthorIndexPage } from './pages/library/audiobooks/author-index.js';
import { AuthorDetailsPage } from './pages/library/audiobooks/author-details.js';
import { BookDetailsPage } from './pages/library/audiobooks/book-details.js';
import { SeriesDetailsPage as BookSeriesDetailsPage } from './pages/library/audiobooks/series-details.js';
import { AudiobookLibraryImportPage, MusicLibraryImportPage } from './pages/library/library-import/library-import-page.js';
import { BooksShelfPage } from './pages/library/books/books-shelf.js';
import { EbookAuthorDetailsPage } from './pages/library/books/ebook-author-details.js';
import { EbookSeriesDetailsPage } from './pages/library/books/ebook-series-details.js';
import { ComicSeriesDetailsPage } from './pages/library/books/comic-details.js';
import { BooksAddPage } from './pages/library/books/books-add.js';
import { BooksWantedPage } from './pages/library/books/books-wanted.js';
import { BooksSettingsPage } from './pages/settings/books/books-settings-page.js';
import { MovieLibraryPage, SeriesLibraryPage } from './pages/library/library-index.js';
import { MovieDetailsPage } from './pages/library/movie-details.js';
import { SeriesDetailsPage } from './pages/library/series-details.js';
import { CollectionDetailPage, CollectionsPage } from './pages/library/collections.js';
import { HealthDocsPage } from './pages/docs/health-docs-page.js';
import { SolverSettingsPage } from './pages/settings/solver/solver-page.js';
import { UpdatesSettingsPage } from './pages/settings/updates/updates-settings-page.js';
import { WantedCutoffPage, WantedMismatchPage, WantedMissingPage } from './pages/wanted/wanted-page.js';
import { SystemHealthPage } from './pages/system/health.js';
import { SystemStatusPage } from './pages/system/status.js';
import { SystemTasksPage } from './pages/system/tasks.js';
import { SystemLogsPage } from './pages/system/logs.js';
import { SystemDebuggingPage } from './pages/system/debugging.js';
import { SystemBackupsPage } from './pages/system/backups.js';
import { SystemMigratePage } from './pages/system/migrate.js';
import { SystemUpdatesPage } from './pages/system/updates.js';
import { BlocklistPage } from './pages/activity/blocklist-page.js';
import { HistoryPage } from './pages/activity/history-page.js';
import { parseHistorySearch } from './pages/activity/history-search.js';
import { QueuePage } from './pages/activity/queue-page.js';
import { PendingReleasesPage } from './pages/activity/pending-page.js';
import { ManualImportPage, parseManualImportSearch } from './pages/activity/manual-import/manual-import-page.js';
import { CustomFormatsPage } from './pages/settings/custom-formats/custom-formats-page.js';
import { TagsSettingsPage } from './pages/settings/tags/tags-page.js';
import { DownloadClientsPage } from './pages/settings/download-clients/download-clients-page.js';
import { GeneralPage } from './pages/settings/general/general-page.js';
import { IndexersPage } from './pages/settings/indexers/indexers-page.js';
import { IndexerProxiesPage } from './pages/settings/indexer-proxies/indexer-proxies-page.js';
import { IndexerOptionsPage } from './pages/settings/indexer-options/indexer-options-page.js';
import { IndexerCataloguePage } from './pages/settings/indexer-catalogue/indexer-catalogue-page.js';
import { IndexerStatsPage } from './pages/indexers/stats-page.js';
import { MediaManagementPage } from './pages/settings/media-management/media-management-page.js';
import { ImportListsPage } from './pages/settings/import-lists/import-lists-page.js';
import { NotificationsPage } from './pages/settings/notifications/notifications-page.js';
import { ProfilesPage } from './pages/settings/profiles/profiles-page.js';
import { QualityPage } from './pages/settings/quality/quality-page.js';
import { VpnSettingsPage } from './pages/settings/vpn.js';
import { TorrentSettingsPage } from './pages/settings/torrent.js';
import { WantedSubtitlesPage } from './pages/subtitles/wanted-subtitles-page.js';
import { SubtitleHistoryPage } from './pages/subtitles/subtitle-history-page.js';
import { SubtitleBlacklistPage } from './pages/subtitles/subtitle-blacklist-page.js';
import { SubtitleSettingsPage } from './pages/settings/subtitles/subtitle-settings-page.js';
import { DiscoverHomePage } from './pages/discover/discover-home.js';
import { discoverChildren } from './pages/discover/discover-routes.js';
import { RequestsPage } from './pages/requests/requests-page.js';
import { MyRequestsPage } from './pages/requests/my-requests-page.js';
import { WatchlistPage } from './pages/requests/watchlist-page.js';
import { IssueDetailPage, IssuesPage } from './pages/issues/issues-page.js';
import { RequestsSettingsPage } from './pages/settings/requests/requests-settings-page.js';
import { UsersPage } from './pages/settings/users/users-page.js';
import { ProfilePage } from './pages/profile-page.js';
import { GuidesSettingsPage } from './pages/settings/guides/guides-page.js';
import { MediaServersPage } from './pages/settings/media-servers/media-servers-page.js';
import { StatsCollectionsSettingsPage } from './pages/settings/stats-collections/stats-collections-page.js';
import { SystemFeedsPage } from './pages/system/feeds.js';
import { SystemStatsPage } from './pages/system/stats/stats-page.js';
import { SystemAuditPage } from './pages/system/audit/audit-page.js';
import { RetentionPage } from './pages/library/retention/retention-page.js';
import { CompactionPage } from './pages/library/compaction/compaction-page.js';
import { SmartCollectionsPage } from './pages/library/smart-collections/smart-collections-page.js';
import { HygienePage } from './pages/library/hygiene/hygiene-page.js';
import { RequestDeepLinkPage, parseRequestActionSearch } from './pages/requests/request-deep-link.js';
import { CrossSeedSettingsPage } from './pages/settings/cross-seed/cross-seed-settings-page.js';
import { CrossSeedActivityPage } from './pages/activity/cross-seed-page.js';
import { TranscodeSettingsPage } from './pages/settings/transcode/transcode-settings-page.js';
import { TranscodeJobsPage } from './pages/activity/transcode-jobs-page.js';
import { StreamsPage } from './pages/activity/streams-page.js';
import { WatchHistoryPage } from './features/watch-history/watch-history.js';
import { PlaybackStatsPage } from './features/watch-stats/playback-stats.js';
import { PodcastIndexPage } from './pages/podcasts/podcast-index.js';
import { PodcastDetailsPage } from './pages/podcasts/podcast-details.js';
import { PodcastEpisodesPage } from './pages/podcasts/podcast-episodes.js';
import { PodcastAddPage } from './pages/podcasts/podcast-add.js';
import { PodcastSuggestionsPage } from './pages/podcasts/podcast-suggestions.js';
import { PodcastSettingsPage } from './pages/settings/podcasts/podcasts-settings-page.js';
import { PlayerSettingsPage } from './pages/settings/player/player-settings-page.js';
import { DiscordBotSettingsPage } from './pages/settings/discord-bot/discord-bot-page.js';
import { PortalHomePage, PortalIssueDetailPage, PortalIssuesPage, PortalLayout, PortalProfilePage, PortalRequestsPage } from './pages/portal/portal-page.js';
import { portalOnlyRedirect, portalRewrite } from './features/discover/portal-location.js';
import { playerOnlyRedirect, playerRewrite } from './features/player/player-location.js';
import { basePath } from './lib/base-path.js';
import { parseProfilesSearch, profileRedirect } from './features/player/redesign/profile-session.js';
import type { PlayerDocument, PortalDocument } from '@arclight/shared';
import { TrackerStatsPage } from './pages/indexers/tracker-stats-page.js';

// Code-based route tree. Every page is a createRoute whose component is the page. The
// rail and the section sub-navs live in nav.ts.

export interface RouterContext {
  queryClient: QueryClient;
  /** How this page relates to the request portal (portal paths / hostnames); null: plain app page. */
  portal?: PortalDocument | null;
  /** How this page relates to the player address (player paths / hostnames); null: plain app page. */
  player?: PlayerDocument | null;
}

function RouteError({ error, reset }: ErrorComponentProps) {
  return <ErrorView error={error} onRetry={reset} />;
}

/** /login, /setup, /design, the portal and the player draw their own chrome; everything else lives in the app shell. */
function RootLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const shellless = SHELLLESS_PATHS.has(pathname) || isPublicPath(pathname) || isPlayerPath(pathname);
  return <AuthProvider>{shellless ? <Outlet /> : <AppShell />}</AuthProvider>;
}

function PendingPage() {
  return <Skeleton lines={4} />;
}

// The component gallery is only for admins checking the design system: load it on demand.
const LazyDesignPage = lazy(() => import('./pages/design.js').then((m) => ({ default: m.DesignPage })));
function DesignRoute() {
  return (
    <Suspense fallback={<PendingPage />}>
      <LazyDesignPage />
    </Suspense>
  );
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
  // Guard every navigation: the admin account first (first launch), setup, sign-in, then what
  // the person may open (non-admins: the portal plus any app areas an admin granted).
  beforeLoad: async ({ context, location }) => {
    // A portal-only hostname never shows the app (signed-in admins included).
    const portalOnly = portalOnlyRedirect(context.portal, location.pathname);
    if (portalOnly) throw redirect({ href: portalOnly, replace: true });
    // A player-only hostname shows only the player (plus sign-in and setup).
    const playerOnly = playerOnlyRedirect(context.player, location.pathname);
    if (playerOnly) throw redirect({ href: playerOnly, replace: true });
    const status = await loadAuthStatus(context.queryClient);
    const search = location.search as Record<string, unknown>;
    const target = resolveAuthRedirect(status, location.pathname, location.href, search['redirect']);
    if (target && target !== location.href) throw redirect({ href: target, replace: true });
    // A non-owner household profile keeps the whole browser session inside /player (§4.6).
    const confined = profileRedirect(status?.session, location.pathname);
    if (confined) throw redirect({ href: confined, replace: true });
  },
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  // `expired` comes from the 401 handler in main.tsx and shows the "session expired" banner.
  // `ssoError` + `returnTo` come back from a failed identity-provider sign-in; `local=1` is
  // the break-glass password form when the admin hid it.
  validateSearch: (search: Record<string, unknown>): { redirect?: string; expired?: true; ssoError?: string; returnTo?: string; local?: true } => ({
    ...(typeof search.redirect === 'string' ? { redirect: search.redirect } : {}),
    ...(search.expired === true || search.expired === 1 || search.expired === '1' ? { expired: true as const } : {}),
    ...(typeof search.ssoError === 'string' ? { ssoError: search.ssoError } : {}),
    ...(typeof search.returnTo === 'string' ? { returnTo: search.returnTo } : {}),
    ...(search.local === true || search.local === 1 || search.local === '1' ? { local: true as const } : {}),
  }),
  component: LoginPage,
});

const page = <TPath extends string>(path: TPath, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });


/** Section roots (e.g. /settings) send you to their first child. */
const sectionRedirect = <TPath extends string>(path: TPath, to: AppPathLiteral) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    beforeLoad: () => {
      throw redirect({ to, replace: true });
    },
  });

// Literal list used by sectionRedirect before the router type exists.
type AppPathLiteral =
  | '/library/tv'
  | '/activity/queue'
  | '/wanted/missing'
  | '/wanted/cutoff'
  | '/wanted/mismatch'
  | '/settings/mediamanagement'
  | '/settings/customformats'
  | '/settings/downloadclients'
  | '/subtitles/wanted'
  | '/system/status';

const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search',
  validateSearch: (search: Record<string, unknown>): { q: string } => ({
    q: typeof search.q === 'string' ? search.q : '',
  }),
  component: SearchPage,
});

// ?eventType=&seriesId=|episodeId=|movieId= deep links (decision log "View grab in History").
const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/activity/history',
  validateSearch: parseHistorySearch,
  component: HistoryPage,
});

// ?type=music / ?type=audiobook opens the Music or Audiobooks tab ("Add artist", "Add author").
const addNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library/add',
  validateSearch: parseAddNewSearch,
  component: AddNewPage,
});

const manualImportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/activity/manual-import',
  validateSearch: parseManualImportSearch,
  component: ManualImportPage,
});

// Discover (pages/discover) in the app, and the same pages in the public request portal.
const discoverRoute = createRoute({ getParentRoute: () => rootRoute, path: '/discover', component: Outlet });
const portalRoute = createRoute({ getParentRoute: () => rootRoute, path: '/portal', component: PortalLayout });
const portalRequestsRoute = createRoute({ getParentRoute: () => portalRoute, path: 'requests', component: PortalRequestsPage });
const portalProfileRoute = createRoute({ getParentRoute: () => portalRoute, path: 'profile', component: PortalProfilePage });
const portalIssuesRoute = createRoute({ getParentRoute: () => portalRoute, path: 'issues', component: PortalIssuesPage });
const portalIssueRoute = createRoute({ getParentRoute: () => portalRoute, path: 'issues/$id', component: PortalIssueDetailPage });

// The player portal (features/player): its own chrome and one audio engine for every page
// under it, so playback carries on while browsing. Loaded on demand.
const playerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/player',
  component: lazyRouteComponent(() => import('./features/player/ui/player-layout.js'), 'PlayerLayout'),
});
const playerHomeRoute = createRoute({
  getParentRoute: () => playerRoute,
  path: '/',
  // The redesign Home (features/player/redesign).
  component: lazyRouteComponent(() => import('./features/player/redesign/pages/home.js'), 'RdHomePage'),
});
const playerNowPlayingRoute = createRoute({
  getParentRoute: () => playerRoute,
  path: 'now-playing',
  component: lazyRouteComponent(() => import('./features/player/ui/now-playing.js'), 'NowPlayingPage'),
});
/**
 * Browse pages of the player (/player/music/..., /player/books/..., /player/search) go here,
 * each `createRoute({ getParentRoute: () => playerRoute, path: 'music', ... })` with a lazy
 * component, so they render inside PlayerLayout (header, mini-player, the shared engine).
 */
const playerBrowse = (path: string, load: () => Promise<Record<string, unknown>>, name: string) =>
  createRoute({ getParentRoute: () => playerRoute, path, component: lazyRouteComponent(load as never, name as never) });
const playerSectionRoutes = [
  playerBrowse('music', () => import('./features/player/browse/music-home.js'), 'MusicHomePage'),
  playerBrowse('music/albums', () => import('./features/player/browse/library.js'), 'AlbumsPage'),
  playerBrowse('music/artists', () => import('./features/player/browse/library.js'), 'ArtistsPage'),
  playerBrowse('music/album/$albumId', () => import('./features/player/browse/album-page.js'), 'AlbumPage'),
  playerBrowse('music/artist/$artistId', () => import('./features/player/browse/artist-page.js'), 'ArtistPage'),
  playerBrowse('music/playlists', () => import('./features/player/browse/playlists.js'), 'PlaylistsPage'),
  playerBrowse('music/playlist/$playlistId', () => import('./features/player/browse/playlists.js'), 'PlaylistPage'),
  playerBrowse('books', () => import('./features/player/browse/books.js'), 'BooksHomePage'),
  playerBrowse('books/$bookId', () => import('./features/player/browse/book-page.js'), 'BookPage'),
  playerBrowse('search', () => import('./features/player/browse/search-page.js'), 'PlayerSearchPage'),
  // Movies & TV: the redesign pages (features/player/redesign/pages).
  playerBrowse('watch', () => import('./features/player/redesign/pages/home.js'), 'RdHomePage'),
  playerBrowse('watch/movies', () => import('./features/player/redesign/pages/browse.js'), 'RdMoviesPage'),
  playerBrowse('watch/movies/$id', () => import('./features/player/redesign/pages/detail.js'), 'RdMoviePage'),
  playerBrowse('watch/shows', () => import('./features/player/redesign/pages/browse.js'), 'RdShowsPage'),
  playerBrowse('watch/shows/$id', () => import('./features/player/redesign/pages/detail.js'), 'RdShowPage'),
  playerBrowse('watch/my-list', () => import('./features/player/redesign/pages/browse.js'), 'RdMyListPage'),
  playerBrowse('watch/search', () => import('./features/player/redesign/pages/search.js'), 'RdSearchPage'),
  playerBrowse('settings', () => import('./features/player/redesign/pages/settings.js'), 'RdSettingsPage'),
  createRoute({
    getParentRoute: () => playerRoute,
    path: 'profiles',
    validateSearch: parseProfilesSearch,
    component: lazyRouteComponent(() => import('./features/player/redesign/pages/profiles.js'), 'RdProfilesPage'),
  }),
  playerBrowse('watch/play/$itemKey', () => import('./features/player/video/player-page.js'), 'VideoPlayerPage'),
  playerBrowse('link', () => import('./features/player/video/link-page.js'), 'SignInTvPage'),
];

// Notification deep links: /requests/:id?action=approve|decline.
const requestDeepLinkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/requests/$id',
  validateSearch: parseRequestActionSearch,
  component: RequestDeepLinkPage,
});


export const routeTree = rootRoute.addChildren([
  loginRoute,
  page('/setup', SetupWizard),
  // Public request portal: reachable without signing in (auth/guard.ts PUBLIC_PATHS).
  portalRoute.addChildren([...discoverChildren(() => portalRoute, PortalHomePage), portalRequestsRoute, portalProfileRoute, portalIssuesRoute, portalIssueRoute]),
  // The player portal: signed-in users the player is on for (the layout checks /playback/me).
  playerRoute.addChildren([playerHomeRoute, playerNowPlayingRoute, ...playerSectionRoutes]),
  page('/', DashboardPage),
  searchRoute,

  // Library (pages/library, pages/calendar, pages/wanted).
  sectionRedirect('/library', '/library/tv'),
  page('/library/tv', SeriesLibraryPage),
  page('/library/movies', MovieLibraryPage),
  addNewRoute,
  // Music (feature flag `music`; the pages answer 404 while it is off).
  page('/library/music', ArtistIndexPage),
  page('/library/music/import', MusicLibraryImportPage),
  page('/library/music/artist/$id', ArtistDetailsPage),
  page('/library/music/album/$id', AlbumDetailsPage),
  page('/library/music/playlists', MusicPlaylistsPage),
  // Audiobooks (feature flag `audiobooks`; the pages answer 404 while it is off).
  page('/library/audiobooks', AuthorIndexPage),
  page('/library/audiobooks/import', AudiobookLibraryImportPage),
  page('/library/audiobooks/author/$id', AuthorDetailsPage),
  page('/library/audiobooks/book/$id', BookDetailsPage),
  page('/library/audiobooks/series/$id', BookSeriesDetailsPage),
  // Podcasts (feature flag `podcasts`; the pages answer 404 while it is off).
  page('/podcasts', PodcastIndexPage),
  page('/podcasts/episodes', PodcastEpisodesPage),
  page('/podcasts/add', PodcastAddPage),
  page('/podcasts/suggestions', PodcastSuggestionsPage),
  page('/podcasts/$id', PodcastDetailsPage),
  // Books: ebooks and comics (feature flag `books`; the pages answer 404 while it is off).
  page('/library/books', BooksShelfPage),
  page('/library/books/add', BooksAddPage),
  page('/library/books/wanted', BooksWantedPage),
  page('/library/books/authors/$id', EbookAuthorDetailsPage),
  page('/library/books/series/$id', EbookSeriesDetailsPage),
  page('/library/books/comics/$id', ComicSeriesDetailsPage),
  page('/library/series/$id', SeriesDetailsPage),
  page('/library/movie/$id', MovieDetailsPage),
  page('/library/collections', CollectionsPage),
  page('/library/collections/$tmdbId', CollectionDetailPage),
  page('/library/retention', RetentionPage),
  page('/library/compaction', CompactionPage),
  page('/library/smartcollections', SmartCollectionsPage),
  page('/library/hygiene', HygienePage),

  // Discover, requests, issues, watchlist (Phase 4).
  discoverRoute.addChildren(discoverChildren(() => discoverRoute, DiscoverHomePage)),
  page('/requests', RequestsPage),
  page('/requests/mine', MyRequestsPage),
  requestDeepLinkRoute,
  page('/issues', IssuesPage),
  page('/issues/$id', IssueDetailPage),
  page('/watchlist', WatchlistPage),
  page('/profile', ProfilePage),
  page('/calendar', CalendarPage),

  sectionRedirect('/activity', '/activity/queue'),
  // Activity (pages/activity).
  page('/activity/queue', QueuePage),
  page('/activity/streams', StreamsPage),
  historyRoute,
  page('/activity/blocklist', BlocklistPage),
  page('/activity/pending', PendingReleasesPage),
  page('/activity/crossseed', CrossSeedActivityPage),
  page('/activity/transcode', TranscodeJobsPage),
  page('/activity/watchhistory', WatchHistoryPage),
  page('/activity/playbackstats', PlaybackStatsPage),
  manualImportRoute,

  sectionRedirect('/wanted', '/wanted/missing'),
  page('/wanted/missing', WantedMissingPage),
  page('/wanted/cutoff', WantedCutoffPage),
  page('/wanted/mismatch', WantedMismatchPage),
  sectionRedirect('/wanted/cutoff-unmet', '/wanted/cutoff'),

  sectionRedirect('/subtitles', '/subtitles/wanted'),
  page('/subtitles/wanted', WantedSubtitlesPage),
  page('/subtitles/history', SubtitleHistoryPage),
  page('/subtitles/blacklist', SubtitleBlacklistPage),
  // Indexers (the list is shared with Settings → Indexers).
  page('/indexers', IndexersPage),
  page('/indexers/stats', IndexerStatsPage),
  page('/indexers/trackers', TrackerStatsPage),

  // Settings (pages/settings). Paths follow the *arr convention (no hyphens); the earlier
  // hyphenated paths redirect so old links keep working.
  sectionRedirect('/settings', '/settings/mediamanagement'),
  page('/settings/mediamanagement', MediaManagementPage),
  page('/settings/profiles', ProfilesPage),
  page('/settings/quality', QualityPage),
  page('/settings/customformats', CustomFormatsPage),
  page('/settings/tags', TagsSettingsPage),
  page('/settings/guides', GuidesSettingsPage),
  page('/settings/mediaservers', MediaServersPage),
  page('/settings/statscollections', StatsCollectionsSettingsPage),
  page('/settings/indexers', IndexersPage),
  page('/settings/indexerproxies', IndexerProxiesPage),
  page('/settings/indexeroptions', IndexerOptionsPage),
  page('/settings/indexercatalogue', IndexerCataloguePage),
  page('/settings/downloadclients', DownloadClientsPage),
  page('/settings/importlists', ImportListsPage),
  page('/settings/notifications', NotificationsPage),
  page('/settings/general', GeneralPage),
  page('/settings/security', SecurityPage),
  page('/settings/requests', RequestsSettingsPage),
  page('/settings/users', UsersPage),
  page('/settings/vpn', VpnSettingsPage),
  page('/settings/torrent', TorrentSettingsPage),
  page('/settings/crossseed', CrossSeedSettingsPage),
  page('/settings/transcode', TranscodeSettingsPage),
  page('/settings/discordbot', DiscordBotSettingsPage),
  page('/settings/subtitles', SubtitleSettingsPage),
  page('/settings/podcasts', PodcastSettingsPage),
  page('/settings/player', PlayerSettingsPage),
  page('/settings/books', BooksSettingsPage),
  page('/settings/solver', SolverSettingsPage),
  page('/settings/updates', UpdatesSettingsPage),
  sectionRedirect('/settings/media-management', '/settings/mediamanagement'),
  sectionRedirect('/settings/custom-formats', '/settings/customformats'),
  sectionRedirect('/settings/download-clients', '/settings/downloadclients'),

  sectionRedirect('/system', '/system/status'),
  page('/system/status', SystemStatusPage),
  page('/system/tasks', SystemTasksPage),
  page('/system/logs', SystemLogsPage),
  page('/system/debugging', SystemDebuggingPage),
  page('/system/backup', SystemBackupsPage),
  page('/system/health', SystemHealthPage),
  page('/system/migrate', SystemMigratePage),
  page('/system/updates', SystemUpdatesPage),
  page('/system/feeds', SystemFeedsPage),
  page('/system/stats', SystemStatsPage),
  page('/system/audit', SystemAuditPage),
  // In-app health check docs: the health checks' wikiUrl links point here.
  page('/docs/system/health', HealthDocsPage),

  // Component gallery (admins; rendered without the shell, loaded on demand).
  page('/design', DesignRoute),
]);

/** `base`: the sub-path this page was served under (lib/base-path.ts); "" at the root. */
export function createAppRouter(queryClient: QueryClient, portal: PortalDocument | null = null, base: string = basePath(), player: PlayerDocument | null = null) {
  // Portal first, then player; their addresses never overlap (the server refuses clashes).
  const rewrites = [portalRewrite(portal), playerRewrite(player)].filter((r) => r !== undefined);
  const rewrite = rewrites.length > 1 ? composeRewrites(rewrites) : rewrites[0];
  return createRouter({
    routeTree,
    context: { queryClient, portal, player },
    // The base path is stripped before the portal mapping and added back after it.
    ...(base ? { basepath: base } : {}),
    ...(rewrite ? { rewrite } : {}),
    defaultPreload: 'intent',
    defaultPendingComponent: PendingPage,
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: NotFoundPage,
    scrollRestoration: true,
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;
/**
 * Every concrete path in the app; the sidebar config is typed against it. Index routes of
 * layout routes (/discover/, /portal/) are reached through their parent path.
 */
export type AppPath = Exclude<keyof AppRouter['routesByPath'], `${string}/`> | '/';

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
