CREATE TABLE `compile_months` (
	`month` text PRIMARY KEY NOT NULL,
	`jobs` integer NOT NULL,
	`ms` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `compile_use` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`jobs` integer NOT NULL,
	`minute` integer NOT NULL,
	`minute_jobs` integer NOT NULL,
	PRIMARY KEY(`user_id`, `day`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
