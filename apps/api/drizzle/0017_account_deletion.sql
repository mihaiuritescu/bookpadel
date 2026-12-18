CREATE TABLE `account_deletions` (
	`user_id` varchar(36) NOT NULL,
	`deleted_at` datetime(3) NOT NULL,
	`hides_messages` boolean NOT NULL,
	`erased_at` datetime(3),
	`completed_at` datetime(3),
	`next_step_at` datetime(3) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	CONSTRAINT `account_deletions_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `deleted_identities` (
	`user_id` varchar(36) NOT NULL,
	`email` varchar(254) NOT NULL,
	`first_name` varchar(60) NOT NULL,
	`last_name` varchar(60) NOT NULL,
	`locale` enum('ro','en') NOT NULL,
	CONSTRAINT `deleted_identities_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
ALTER TABLE `users` MODIFY COLUMN `status` enum('active','suspended','deleted') NOT NULL DEFAULT 'active';--> statement-breakpoint
ALTER TABLE `messages` ADD `hidden_at` datetime(3);--> statement-breakpoint
ALTER TABLE `account_deletions` ADD CONSTRAINT `account_deletions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deleted_identities` ADD CONSTRAINT `deleted_identities_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `account_deletions_due_idx` ON `account_deletions` (`completed_at`,`next_step_at`);