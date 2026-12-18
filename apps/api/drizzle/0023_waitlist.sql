CREATE TABLE `waitlist_entries` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`duration` smallint NOT NULL,
	`notified_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `waitlist_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `waitlist_entries_unique_idx` UNIQUE(`user_id`,`club_id`,`starts_at`,`duration`)
);
--> statement-breakpoint
ALTER TABLE `notifications` MODIFY COLUMN `type` enum('match_invite','match_joined','match_left','match_declined','match_request','match_accepted','match_rejected','match_removed','match_cancelled','friend_request','friend_accepted','payment_reminder','payment_charged','payment_failed','payment_refunded','payment_refund_failed','invoice_issued','payment_late','waitlist_free','result_submitted','result_confirmed','result_rejected','result_change_submitted','result_change_confirmed','result_change_rejected') NOT NULL;--> statement-breakpoint
ALTER TABLE `waitlist_entries` ADD CONSTRAINT `waitlist_entries_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `waitlist_entries` ADD CONSTRAINT `waitlist_entries_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `waitlist_entries_club_time_idx` ON `waitlist_entries` (`club_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `waitlist_entries_time_idx` ON `waitlist_entries` (`starts_at`);