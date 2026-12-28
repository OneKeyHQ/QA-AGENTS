ALTER TABLE `runs` ADD `version` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `deleted_at` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `deleted_by` text;