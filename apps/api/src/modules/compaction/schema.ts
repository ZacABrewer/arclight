import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { CompactionHistoryStatus, CompactionMediaType, CompactionResult } from '@arclight/shared';

// Compaction state. Rows point at media files / series / movies by id without foreign keys
// (modules do not reference each other's tables); a search result whose file is gone is
// simply never shown, and history outlives the files it replaced on purpose.

/** The last compaction search of each library file (drives the recheck interval and the UI). */
export const compactionSearches = sqliteTable('compaction_searches', {
  mediaFileId: integer('media_file_id').primaryKey(),
  searchedAt: text('searched_at').notNull(),
  result: text('result').$type<CompactionResult>().notNull(),
  message: text('message').notNull().default(''),
  releases: integer('releases').notNull().default(0),
});

/** Every compaction grab, and how much it saved once imported. */
export const compactionHistory = sqliteTable(
  'compaction_history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    mediaType: text('media_type').$type<CompactionMediaType>().notNull(),
    seriesId: integer('series_id'),
    movieId: integer('movie_id'),
    episodeIds: text('episode_ids', { mode: 'json' }).$type<number[]>().notNull(),
    mediaFileId: integer('media_file_id').notNull(),
    title: text('title').notNull(),
    oldTitle: text('old_title').notNull(),
    oldSizeBytes: integer('old_size_bytes').notNull(),
    newTitle: text('new_title').notNull(),
    newSizeBytes: integer('new_size_bytes').notNull(),
    qualityName: text('quality_name').notNull(),
    indexer: text('indexer'),
    downloadId: text('download_id'),
    status: text('status').$type<CompactionHistoryStatus>().notNull(),
    grabbedAt: text('grabbed_at').notNull(),
    importedAt: text('imported_at'),
  },
  (t) => [index('compaction_history_download_idx').on(t.downloadId), index('compaction_history_status_idx').on(t.status)],
);

export type CompactionHistoryRow = typeof compactionHistory.$inferSelect;
export type CompactionSearchRow = typeof compactionSearches.$inferSelect;
