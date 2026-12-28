ALTER TABLE `runs` ADD COLUMN `run_category` text;
--> statement-breakpoint
ALTER TABLE `runs` ADD COLUMN `hardware_models` text DEFAULT '[]' NOT NULL;
