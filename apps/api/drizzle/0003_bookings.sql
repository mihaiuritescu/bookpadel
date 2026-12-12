CREATE TABLE `booking_slots` (
	`court_id` varchar(36) NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`booking_id` varchar(36) NOT NULL,
	CONSTRAINT `booking_slots_court_id_starts_at_pk` PRIMARY KEY(`court_id`,`starts_at`)
);
--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`court_id` varchar(36) NOT NULL,
	`kind` enum('player','manual','block') NOT NULL,
	`status` enum('confirmed','cancelled') NOT NULL DEFAULT 'confirmed',
	`starts_at` datetime(3) NOT NULL,
	`ends_at` datetime(3) NOT NULL,
	`price` int,
	`organiser_id` varchar(36),
	`customer_name` varchar(120),
	`customer_phone` varchar(30),
	`note` varchar(200),
	`free_cancel_until` datetime(3),
	`cancelled_at` datetime(3),
	`cancelled_by` enum('player','club'),
	`cancel_reason` varchar(300),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `bookings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `clubs` ADD `booking_window_days` smallint DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE `courts` ADD `archive_key` varchar(36) DEFAULT '' NOT NULL;--> statement-breakpoint
-- One statement, because a foreign key needs an index on club_id at all times.
ALTER TABLE `courts` DROP INDEX `courts_club_name_idx`, ADD CONSTRAINT `courts_club_name_idx` UNIQUE(`club_id`,`name`,`archive_key`);--> statement-breakpoint
ALTER TABLE `booking_slots` ADD CONSTRAINT `booking_slots_court_id_courts_id_fk` FOREIGN KEY (`court_id`) REFERENCES `courts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_slots` ADD CONSTRAINT `booking_slots_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_court_id_courts_id_fk` FOREIGN KEY (`court_id`) REFERENCES `courts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_organiser_id_users_id_fk` FOREIGN KEY (`organiser_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `bookings_club_time_idx` ON `bookings` (`club_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `bookings_organiser_time_idx` ON `bookings` (`organiser_id`,`ends_at`);