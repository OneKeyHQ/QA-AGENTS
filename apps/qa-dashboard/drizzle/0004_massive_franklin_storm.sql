CREATE TABLE `result_history` (
	`run_id` text NOT NULL,
	`scenario_id` text NOT NULL,
	`version` integer NOT NULL,
	`status` text NOT NULL,
	`note` text NOT NULL,
	`link` text NOT NULL,
	`checks` text NOT NULL,
	`actor_id` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_by` text NOT NULL,
	`archived_at` text NOT NULL,
	PRIMARY KEY(`run_id`, `scenario_id`, `version`),
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE no action
);
