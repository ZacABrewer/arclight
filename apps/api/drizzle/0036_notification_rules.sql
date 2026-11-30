CREATE TABLE `notification_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`events` text DEFAULT '[]' NOT NULL,
	`service_ids` text DEFAULT '[]' NOT NULL,
	`filters` text DEFAULT '{"mediaTypes":[],"qualities":[],"users":[]}' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`include_health_warnings` integer DEFAULT false NOT NULL,
	`respect_quiet_hours` integer DEFAULT true NOT NULL,
	`quiet_hours` text,
	`templates` text DEFAULT '{}' NOT NULL,
	`source_notification_id` integer,
	`added_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_rules_name_unique` ON `notification_rules` (`name`);--> statement-breakpoint
CREATE TABLE `notification_templates` (
	`event_key` text PRIMARY KEY NOT NULL,
	`message` text,
	`email` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `notification_deliveries` ADD `rule_id` integer;--> statement-breakpoint
CREATE INDEX `notification_deliveries_rule_idx` ON `notification_deliveries` (`rule_id`,`id`);--> statement-breakpoint
ALTER TABLE `notification_held` ADD `rule_id` integer;