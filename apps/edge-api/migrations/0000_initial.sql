CREATE TABLE `audit_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`occurred_at` integer NOT NULL,
	`actor_id` text,
	`school_id` text,
	`action` text NOT NULL,
	`target_type` text,
	`target_id` text,
	`metadata` text,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `audit_logs_time_idx` ON `audit_logs` (`occurred_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_actor_idx` ON `audit_logs` (`actor_id`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `class_enrollments` (
	`id` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`learner_id` text NOT NULL,
	`pseudonym` text NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`learner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `class_enrollments_learner_idx` ON `class_enrollments` (`learner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `class_enrollments_learner_unique` ON `class_enrollments` (`class_id`,`learner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `class_enrollments_pseudonym_unique` ON `class_enrollments` (`class_id`,`pseudonym`);--> statement-breakpoint
CREATE TABLE `classes` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`teacher_id` text NOT NULL,
	`name` text NOT NULL,
	`grade` integer NOT NULL,
	`join_code_hash` text,
	`join_code_expires_at` integer,
	`created_at` integer NOT NULL,
	`archived_at` integer,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "classes_grade_range" CHECK("classes"."grade" BETWEEN 6 AND 12)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `classes_join_code_hash_unique` ON `classes` (`join_code_hash`);--> statement-breakpoint
CREATE INDEX `classes_school_idx` ON `classes` (`school_id`);--> statement-breakpoint
CREATE INDEX `classes_teacher_idx` ON `classes` (`teacher_id`);--> statement-breakpoint
CREATE TABLE `consent_records` (
	`id` text PRIMARY KEY NOT NULL,
	`learner_id` text NOT NULL,
	`school_id` text,
	`scope` text NOT NULL,
	`granted_by` text NOT NULL,
	`policy_version` text NOT NULL,
	`recorded_by` text NOT NULL,
	`granted_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`learner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "consent_records_scope_valid" CHECK("consent_records"."scope" IN ('platform_use', 'ai_tutor', 'gallery')),
	CONSTRAINT "consent_records_grantor_valid" CHECK("consent_records"."granted_by" IN ('guardian', 'school')),
	CONSTRAINT "consent_records_school_or_guardian" CHECK("consent_records"."granted_by" = 'guardian' OR "consent_records"."school_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `consent_records_learner_idx` ON `consent_records` (`learner_id`,`scope`);--> statement-breakpoint
CREATE TABLE `dev_mail` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`to` text NOT NULL,
	`subject` text NOT NULL,
	`text` text NOT NULL,
	`sent_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `email_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`purpose` text NOT NULL,
	`email` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "email_tokens_purpose_valid" CHECK("email_tokens"."purpose" IN ('verify-email', 'approve-learner', 'reset-password', 'close-account'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_tokens_token_hash_unique` ON `email_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `email_tokens_user_idx` ON `email_tokens` (`user_id`,`purpose`);--> statement-breakpoint
CREATE TABLE `guardian_links` (
	`id` text PRIMARY KEY NOT NULL,
	`learner_id` text NOT NULL,
	`email` text NOT NULL,
	`approved_at` integer,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`learner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `guardian_links_learner_idx` ON `guardian_links` (`learner_id`);--> statement-breakpoint
CREATE TABLE `lesson_assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`lesson_id` text NOT NULL,
	`due_at` integer,
	`created_at` integer NOT NULL,
	`removed_at` integer,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `lesson_assignments_class_idx` ON `lesson_assignments` (`class_id`);--> statement-breakpoint
CREATE TABLE `payment_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`trx_id` text NOT NULL,
	`amount` integer NOT NULL,
	`months` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`decided_by` text,
	`decided_at` integer,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "payment_requests_status_valid" CHECK("payment_requests"."status" IN ('pending', 'approved', 'refused')),
	CONSTRAINT "payment_requests_amount_positive" CHECK("payment_requests"."amount" > 0),
	CONSTRAINT "payment_requests_months_positive" CHECK("payment_requests"."months" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_requests_trx_unique` ON `payment_requests` (upper("trx_id"));--> statement-breakpoint
CREATE INDEX `payment_requests_status_idx` ON `payment_requests` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `payment_requests_user_idx` ON `payment_requests` (`user_id`);--> statement-breakpoint
CREATE TABLE `progress_events` (
	`id` text PRIMARY KEY NOT NULL,
	`learner_id` text NOT NULL,
	`lesson_id` text NOT NULL,
	`step` integer NOT NULL,
	`outcome` text NOT NULL,
	`client_event_id` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`learner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "progress_events_outcome_valid" CHECK("progress_events"."outcome" IN ('step-done', 'lesson-done')),
	CONSTRAINT "progress_events_step_positive" CHECK("progress_events"."step" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `progress_events_client_event_id_unique` ON `progress_events` (`client_event_id`);--> statement-breakpoint
CREATE INDEX `progress_events_learner_idx` ON `progress_events` (`learner_id`,`lesson_id`);--> statement-breakpoint
CREATE INDEX `progress_events_occurred_idx` ON `progress_events` (`occurred_at`);--> statement-breakpoint
CREATE TABLE `project_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`version` integer NOT NULL,
	`schema_version` integer NOT NULL,
	`document` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "project_versions_positive" CHECK("project_versions"."version" > 0)
);
--> statement-breakpoint
CREATE INDEX `project_versions_created_idx` ON `project_versions` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `project_versions_unique` ON `project_versions` (`project_id`,`version`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`title` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `projects_owner_idx` ON `projects` (`owner_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `school_memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` integer NOT NULL,
	`ended_at` integer,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "school_memberships_role_valid" CHECK("school_memberships"."role" IN ('school_admin', 'teacher', 'student', 'guardian'))
);
--> statement-breakpoint
CREATE INDEX `school_memberships_user_idx` ON `school_memberships` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `school_memberships_unique` ON `school_memberships` (`school_id`,`user_id`,`role`);--> statement-breakpoint
CREATE TABLE `schools` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`eiin` text,
	`district` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`archived_at` integer,
	CONSTRAINT "schools_status_valid" CHECK("schools"."status" IN ('pending', 'active', 'suspended'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `schools_eiin_unique` ON `schools` (`eiin`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	`persistent` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `teacher_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`created_by` text NOT NULL,
	`code_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_by` text,
	`accepted_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`accepted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teacher_invites_code_hash_unique` ON `teacher_invites` (`code_hash`);--> statement-breakpoint
CREATE INDEX `teacher_invites_school_idx` ON `teacher_invites` (`school_id`);--> statement-breakpoint
CREATE TABLE `usage_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`detail` text,
	`seconds` integer,
	`client_event_id` text,
	`occurred_at` integer NOT NULL,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "usage_events_kind_valid" CHECK("usage_events"."kind" IN ('sign-in', 'page-open', 'lesson-open', 'circuit-made', 'program-run', 'time-spent')),
	CONSTRAINT "usage_events_seconds_valid" CHECK("usage_events"."seconds" IS NULL OR "usage_events"."seconds" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usage_events_client_event_id_unique` ON `usage_events` (`client_event_id`);--> statement-breakpoint
CREATE INDEX `usage_events_user_idx` ON `usage_events` (`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `usage_events_occurred_idx` ON `usage_events` (`occurred_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`display_name` text NOT NULL,
	`email` text,
	`password_hash` text,
	`sign_in_key_hash` text,
	`username` text,
	`email_verified_at` integer,
	`platform_role` text,
	`locale` text DEFAULT 'bn' NOT NULL,
	`paid_until` integer,
	`created_at` integer NOT NULL,
	`deactivated_at` integer,
	`suspended_at` integer,
	`erased_at` integer,
	CONSTRAINT "users_kind_valid" CHECK("users"."kind" IN ('adult', 'learner')),
	CONSTRAINT "users_username_is_for_learners" CHECK("users"."kind" = 'learner' OR "users"."username" IS NULL),
	CONSTRAINT "users_learner_has_no_contact_details" CHECK("users"."kind" = 'adult' OR "users"."email" IS NULL),
	CONSTRAINT "users_learner_has_no_platform_role" CHECK("users"."kind" = 'adult' OR "users"."platform_role" IS NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_sign_in_key_hash_unique` ON `users` (`sign_in_key_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (lower("username"));