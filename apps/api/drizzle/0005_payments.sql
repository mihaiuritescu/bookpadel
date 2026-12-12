CREATE TABLE `payments` (
	`id` varchar(36) NOT NULL,
	`booking_id` varchar(36) NOT NULL,
	`payer_id` varchar(36) NOT NULL,
	`account` varchar(64) NOT NULL,
	`kind` enum('full','share','rest','auto') NOT NULL,
	`status` enum('pending','paid','failed','expired') NOT NULL DEFAULT 'pending',
	`amount` int NOT NULL,
	`session_id` varchar(120),
	`session_url` varchar(2000),
	`intent_id` varchar(64),
	`paid_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `payments_session_id_unique` UNIQUE(`session_id`),
	CONSTRAINT `payments_intent_id_unique` UNIQUE(`intent_id`)
);
--> statement-breakpoint
CREATE TABLE `refunds` (
	`id` varchar(36) NOT NULL,
	`payment_id` varchar(36) NOT NULL,
	`amount` int NOT NULL,
	`status` enum('pending','done','failed') NOT NULL DEFAULT 'pending',
	`attempts` int NOT NULL DEFAULT 0,
	`next_attempt_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `refunds_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `bookings` MODIFY COLUMN `status` enum('pending','confirmed','cancelled','expired') NOT NULL DEFAULT 'confirmed';--> statement-breakpoint
ALTER TABLE `notifications` MODIFY COLUMN `type` enum('match_invite','match_joined','match_left','match_declined','match_request','match_accepted','match_rejected','match_removed','match_cancelled','friend_request','friend_accepted','payment_reminder','payment_charged','payment_failed','payment_refunded') NOT NULL;--> statement-breakpoint
ALTER TABLE `booking_players` ADD `payment_id` varchar(36);--> statement-breakpoint
ALTER TABLE `bookings` ADD `payment_mode` enum('split','full','club') DEFAULT 'club' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `payment_state` enum('open','settled','overdue');--> statement-breakpoint
ALTER TABLE `bookings` ADD `payment_due_at` datetime(3);--> statement-breakpoint
ALTER TABLE `bookings` ADD `reminded_at` datetime(3);--> statement-breakpoint
ALTER TABLE `bookings` ADD `hold_until` datetime(3);--> statement-breakpoint
ALTER TABLE `bookings` ADD `customer_id` varchar(64);--> statement-breakpoint
ALTER TABLE `bookings` ADD `card_id` varchar(64);--> statement-breakpoint
ALTER TABLE `bookings` ADD `invite_from_id` varchar(36);--> statement-breakpoint
ALTER TABLE `clubs` ADD `pay_at_club` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD `payment_account` varchar(64);--> statement-breakpoint
ALTER TABLE `clubs` ADD `can_charge` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `clubs` ADD CONSTRAINT `clubs_payment_account_unique` UNIQUE(`payment_account`);--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_payer_id_users_id_fk` FOREIGN KEY (`payer_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `payments_booking_idx` ON `payments` (`booking_id`);--> statement-breakpoint
CREATE INDEX `payments_status_idx` ON `payments` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `refunds_payment_idx` ON `refunds` (`payment_id`);--> statement-breakpoint
CREATE INDEX `refunds_due_idx` ON `refunds` (`status`,`next_attempt_at`);--> statement-breakpoint
ALTER TABLE `booking_players` ADD CONSTRAINT `booking_players_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `bookings_hold_idx` ON `bookings` (`status`,`hold_until`);--> statement-breakpoint
CREATE INDEX `bookings_payment_due_idx` ON `bookings` (`payment_state`,`payment_due_at`);