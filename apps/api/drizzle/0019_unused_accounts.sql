-- Existing accounts count as used on the day this runs, so none is warned before a full period has passed.
ALTER TABLE `users` ADD `last_active_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);--> statement-breakpoint
ALTER TABLE `users` ALTER COLUMN `last_active_at` DROP DEFAULT;--> statement-breakpoint
ALTER TABLE `users` ADD `inactivity_warned_at` datetime(3);--> statement-breakpoint
CREATE INDEX `users_last_active_idx` ON `users` (`status`,`role`,`last_active_at`);
