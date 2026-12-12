CREATE TABLE `pending_registrations` (
	`id` varchar(36) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`email` varchar(254) NOT NULL,
	`role` enum('player','club') NOT NULL,
	`first_name` varchar(60) NOT NULL,
	`last_name` varchar(60) NOT NULL,
	`locale` enum('ro','en') NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `pending_registrations_id` PRIMARY KEY(`id`),
	CONSTRAINT `pending_registrations_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
DELETE FROM `auth_tokens` WHERE `type` = 'verify_email';--> statement-breakpoint
ALTER TABLE `auth_tokens` MODIFY COLUMN `type` enum('reset_password') NOT NULL;--> statement-breakpoint
CREATE INDEX `pending_registrations_email_idx` ON `pending_registrations` (`email`);--> statement-breakpoint
CREATE INDEX `pending_registrations_expires_idx` ON `pending_registrations` (`expires_at`);--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `email_verified_at`;