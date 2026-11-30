import { relative } from 'node:path';
import { desc, eq } from 'drizzle-orm';
import type { AuthorInfo, BookInfo, MediaFileInfo, MediaInfo, NotificationEvent, ReleaseInfo } from '@arclight/notifications';
import type { AudioFile } from '@arclight/shared';
import type { AppContext } from './app.js';
import { downloadClients, trackedDownloads } from './db/schema.js';
import { dataValue, historyServiceFor } from './modules/history/index.js';
import type { AudiobookImportedEvent } from './modules/imports/index.js';
import { audiobookContextFromDb, releaseFrom } from './modules/notifications/index.js';

// Audiobook imports in the pipeline wiring (wiring.ts re-exports these): one history record and
// one "Author – Title (narrated by X)" notification per imported book. The media-server refresh
// for the book folder goes through `importsDeps(ctx).mediaServers.refreshPath` like music.

/** imports' AudiobookImportedEvent -> history.recordImport with an audiobook target (one record per book). */
export function recordAudiobookImportInHistory(ctx: AppContext, event: AudiobookImportedEvent): void {
  const history = historyServiceFor(ctx);
  const grabbed = event.downloadId ? history.mostRecentForDownloadId(event.downloadId, 'grabbed') : null;
  const downloadClient = grabbed ? dataValue(grabbed.data, 'downloadClient') : undefined;
  const downloadClientName = grabbed ? dataValue(grabbed.data, 'downloadClientName') : undefined;
  const first = event.files[0];
  history.recordImport({
    target: { mediaType: 'audiobook', authorId: event.authorId, bookIds: event.bookIds },
    quality: event.quality,
    languages: [],
    sceneName: event.sourceTitle,
    droppedPath: event.sourcePath,
    importedPath: event.bookFolder,
    ...(first ? { fileId: first.id } : {}),
    downloadId: event.downloadId,
    size: event.files.reduce((n, f) => n + f.sizeBytes, 0),
    ...(first?.releaseGroup ? { releaseGroup: first.releaseGroup } : {}),
    ...(downloadClient ? { downloadClient } : {}),
    ...(downloadClientName ? { downloadClientName } : {}),
    ...(grabbed && grabbed.customFormatScore !== 0 ? { customFormatScore: grabbed.customFormatScore } : {}),
  });
}

/**
 * Notification context of an audiobook item: the author as `MediaInfo`, plus author and book
 * details. Null when the author is gone. The body lives with the notifications module.
 */
export function audiobookNotificationContext(
  ctx: Pick<AppContext, 'db'>,
  authorId: number,
  bookId?: number,
): { media: MediaInfo; author: AuthorInfo; book?: BookInfo } | null {
  return audiobookContextFromDb(ctx.db, authorId, bookId);
}

function audioFileInfoFrom(file: AudioFile): MediaFileInfo {
  return {
    id: file.id,
    path: file.path,
    relativePath: file.relativePath,
    quality: file.quality.quality.name,
    qualityVersion: file.quality.revision.version,
    ...(file.releaseGroup ? { releaseGroup: file.releaseGroup } : {}),
    size: file.sizeBytes,
    dateAdded: file.dateAdded,
    languages: [],
  };
}

/** An `import` (or `upgrade`) notification for one imported book. */
export function buildAudiobookImportNotification(ctx: AppContext, event: AudiobookImportedEvent): NotificationEvent | null {
  const context = audiobookNotificationContext(ctx, event.authorId, event.bookId);
  const firstFile = event.files[0];
  if (!context || !firstFile) return null;
  const db = ctx.db;
  const authorPath = context.author.path ?? event.bookFolder;
  // The book as one "file": its folder, total size and best quality.
  const file: MediaFileInfo = {
    id: firstFile.id,
    path: event.bookFolder,
    relativePath: relative(authorPath, event.bookFolder),
    quality: event.quality.quality.name,
    qualityVersion: event.quality.revision.version,
    ...(firstFile.releaseGroup ? { releaseGroup: firstFile.releaseGroup } : {}),
    size: event.files.reduce((n, f) => n + f.sizeBytes, 0),
    dateAdded: firstFile.dateAdded,
    languages: [],
    sourcePath: event.sourcePath,
  };
  const tracked = event.downloadId
    ? db
        .select({ row: trackedDownloads, clientName: downloadClients.name, clientType: downloadClients.implementation })
        .from(trackedDownloads)
        .leftJoin(downloadClients, eq(trackedDownloads.clientId, downloadClients.id))
        .where(eq(trackedDownloads.downloadId, event.downloadId))
        .orderBy(desc(trackedDownloads.id))
        .get()
    : undefined;
  const release: ReleaseInfo | undefined = tracked ? releaseFrom(event.sourceTitle, tracked.row.grabbedRelease, tracked.row.size) : undefined;
  const common = {
    instanceName: 'Arclight',
    timestamp: new Date().toISOString(),
    media: context.media,
    author: context.author,
    ...(context.book ? { book: { ...context.book, path: event.bookFolder } } : {}),
    file,
    ...(release ? { release } : {}),
    ...(tracked?.clientName ? { downloadClient: tracked.clientName } : {}),
    ...(tracked?.clientType ? { downloadClientType: tracked.clientType } : {}),
    ...(event.downloadId ? { downloadId: event.downloadId } : {}),
  };
  if (event.isUpgrade && event.replacedFiles.length > 0) {
    return { ...common, type: 'upgrade', oldFiles: event.replacedFiles.map(audioFileInfoFrom) };
  }
  return { ...common, type: 'import' };
}
