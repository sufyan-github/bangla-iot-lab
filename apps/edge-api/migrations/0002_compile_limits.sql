CREATE TABLE `compile_use` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`jobs` integer NOT NULL,
	`minute` integer NOT NULL,
	`minute_jobs` integer NOT NULL,
	PRIMARY KEY(`user_id`, `day`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
