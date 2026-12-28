CREATE TABLE `qa_library_tree` (
  `id` text PRIMARY KEY NOT NULL,
  `document` text NOT NULL,
  `version` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `qa_library_cases` (
  `id` text PRIMARY KEY NOT NULL,
  `folder_id` text NOT NULL,
  `jira_key` text,
  `document` text NOT NULL,
  `version` integer NOT NULL,
  `archived` integer NOT NULL,
  `updated_at` text NOT NULL,
  `updated_by` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `qa_library_jira_key` ON `qa_library_cases` (`jira_key`);
