CREATE TABLE `assignments` (
	`run_id` text NOT NULL,
	`scenario_id` text NOT NULL,
	`member_id` text NOT NULL,
	`assigned_by` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`run_id`, `scenario_id`),
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`last_seen` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `results` (
	`run_id` text NOT NULL,
	`scenario_id` text NOT NULL,
	`status` text NOT NULL,
	`note` text NOT NULL,
	`link` text NOT NULL,
	`checks` text NOT NULL,
	`version` integer NOT NULL,
	`actor_id` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`run_id`, `scenario_id`),
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`snapshot` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL
);
