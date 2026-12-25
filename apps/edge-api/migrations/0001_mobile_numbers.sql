-- Written by hand from what drizzle-kit made: the CHECK keeps a learner's row
-- free of contact details (D-150), and SQLite takes it with the new column
-- without rebuilding the table.
ALTER TABLE `users` ADD `phone` text CONSTRAINT `users_learner_has_no_phone` CHECK (`kind` = 'adult' OR `phone` IS NULL);
