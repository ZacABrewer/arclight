CREATE TABLE `compaction_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`media_type` text NOT NULL,
	`series_id` integer,
	`movie_id` integer,
	`episode_ids` text NOT NULL,
	`media_file_id` integer NOT NULL,
	`title` text NOT NULL,
	`old_title` text NOT NULL,
	`old_size_bytes` integer NOT NULL,
	`new_title` text NOT NULL,
	`new_size_bytes` integer NOT NULL,
	`quality_name` text NOT NULL,
	`indexer` text,
	`download_id` text,
	`status` text NOT NULL,
	`grabbed_at` text NOT NULL,
	`imported_at` text
);
--> statement-breakpoint
CREATE INDEX `compaction_history_download_idx` ON `compaction_history` (`download_id`);--> statement-breakpoint
CREATE INDEX `compaction_history_status_idx` ON `compaction_history` (`status`);--> statement-breakpoint
CREATE TABLE `compaction_searches` (
	`media_file_id` integer PRIMARY KEY NOT NULL,
	`searched_at` text NOT NULL,
	`result` text NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`releases` integer DEFAULT 0 NOT NULL
);
