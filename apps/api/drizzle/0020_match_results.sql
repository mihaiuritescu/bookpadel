CREATE TABLE `match_result_players` (
	`id` varchar(36) NOT NULL,
	`result_id` varchar(36) NOT NULL,
	`entry_id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`team` enum('a','b') NOT NULL,
	CONSTRAINT `match_result_players_id` PRIMARY KEY(`id`),
	CONSTRAINT `match_result_players_entry_idx` UNIQUE(`result_id`,`entry_id`)
);
--> statement-breakpoint
CREATE TABLE `match_results` (
	`id` varchar(36) NOT NULL,
	`booking_id` varchar(36) NOT NULL,
	`status` enum('pending','confirmed','rejected') NOT NULL,
	`format` enum('best_of_3','one_set') NOT NULL,
	`sets` json NOT NULL,
	`winner` enum('a','b') NOT NULL,
	`sets_a` tinyint NOT NULL,
	`sets_b` tinyint NOT NULL,
	`is_competitive` boolean NOT NULL,
	`submitted_by` varchar(36) NOT NULL,
	`submitted_at` datetime(3) NOT NULL,
	`decided_by` varchar(36),
	`decided_at` datetime(3),
	`confirms_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `match_results_id` PRIMARY KEY(`id`),
	CONSTRAINT `match_results_booking_id_unique` UNIQUE(`booking_id`)
);
--> statement-breakpoint
ALTER TABLE `notifications` MODIFY COLUMN `type` enum('match_invite','match_joined','match_left','match_declined','match_request','match_accepted','match_rejected','match_removed','match_cancelled','friend_request','friend_accepted','payment_reminder','payment_charged','payment_failed','payment_refunded','payment_refund_failed','invoice_issued','payment_late','result_submitted','result_confirmed','result_rejected') NOT NULL;--> statement-breakpoint
ALTER TABLE `match_result_players` ADD CONSTRAINT `match_result_players_result_id_match_results_id_fk` FOREIGN KEY (`result_id`) REFERENCES `match_results`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `match_result_players` ADD CONSTRAINT `match_result_players_entry_id_booking_players_id_fk` FOREIGN KEY (`entry_id`) REFERENCES `booking_players`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `match_result_players` ADD CONSTRAINT `match_result_players_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `match_results` ADD CONSTRAINT `match_results_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `match_results` ADD CONSTRAINT `match_results_submitted_by_users_id_fk` FOREIGN KEY (`submitted_by`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `match_result_players_user_idx` ON `match_result_players` (`user_id`,`result_id`);--> statement-breakpoint
CREATE INDEX `match_results_status_idx` ON `match_results` (`status`,`confirms_at`);