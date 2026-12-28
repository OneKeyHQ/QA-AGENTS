CREATE TABLE `run_snapshot_parts` (
 `run_id` text NOT NULL REFERENCES `runs`(`id`),
 `part` integer NOT NULL,
 `document` text NOT NULL,
 PRIMARY KEY(`run_id`, `part`)
);
