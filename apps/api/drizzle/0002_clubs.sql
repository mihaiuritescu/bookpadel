CREATE TABLE `closures` (
	`id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`start_date` date NOT NULL,
	`end_date` date NOT NULL,
	`reason` varchar(100),
	CONSTRAINT `closures_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `club_photos` (
	`id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`file` varchar(100) NOT NULL,
	`position` int NOT NULL,
	CONSTRAINT `club_photos_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `clubs` (
	`id` varchar(36) NOT NULL,
	`owner_id` varchar(36) NOT NULL,
	`status` enum('draft','pending','approved','rejected','suspended') NOT NULL DEFAULT 'draft',
	`status_note` varchar(500),
	`submitted_at` datetime(3),
	`name` varchar(80) NOT NULL,
	`description` varchar(2000),
	`county` varchar(2) NOT NULL,
	`city` varchar(80) NOT NULL,
	`address` varchar(200) NOT NULL,
	`phone` varchar(21) NOT NULL,
	`website` varchar(255),
	`timezone` varchar(40) NOT NULL DEFAULT 'Europe/Bucharest',
	`amenities` json NOT NULL,
	`durations` json NOT NULL,
	`cancellation_hours` smallint NOT NULL DEFAULT 24,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `clubs_id` PRIMARY KEY(`id`),
	CONSTRAINT `clubs_owner_id_unique` UNIQUE(`owner_id`)
);
--> statement-breakpoint
CREATE TABLE `courts` (
	`id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`name` varchar(40) NOT NULL,
	`type` enum('double','single') NOT NULL,
	`environment` enum('indoor','covered','outdoor') NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `courts_id` PRIMARY KEY(`id`),
	CONSTRAINT `courts_club_name_idx` UNIQUE(`club_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `opening_hours` (
	`id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`weekday` tinyint NOT NULL,
	`start_minute` smallint NOT NULL,
	`end_minute` smallint NOT NULL,
	CONSTRAINT `opening_hours_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `price_rules` (
	`id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`court_id` varchar(36),
	`weekdays` json NOT NULL,
	`start_minute` smallint NOT NULL,
	`end_minute` smallint NOT NULL,
	`price_per_hour` int NOT NULL,
	CONSTRAINT `price_rules_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `closures` ADD CONSTRAINT `closures_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `club_photos` ADD CONSTRAINT `club_photos_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clubs` ADD CONSTRAINT `clubs_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `courts` ADD CONSTRAINT `courts_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `opening_hours` ADD CONSTRAINT `opening_hours_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `price_rules` ADD CONSTRAINT `price_rules_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `price_rules` ADD CONSTRAINT `price_rules_court_id_courts_id_fk` FOREIGN KEY (`court_id`) REFERENCES `courts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `clubs_status_idx` ON `clubs` (`status`);