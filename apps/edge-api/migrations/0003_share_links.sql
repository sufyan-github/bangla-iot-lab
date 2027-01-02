CREATE TABLE `shares` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`project_id` text NOT NULL,
	`document` text NOT NULL,
	`allow_copy` integer NOT NULL,
	`show_name` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`closed_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shares_code_unique` ON `shares` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `shares_one_open` ON `shares` (`project_id`) WHERE "shares"."closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX `shares_project_idx` ON `shares` (`project_id`);