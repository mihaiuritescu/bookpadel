CREATE TABLE `favourite_clubs` (
	`user_id` varchar(36) NOT NULL,
	`club_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `favourite_clubs_user_id_club_id_pk` PRIMARY KEY(`user_id`,`club_id`)
);
--> statement-breakpoint
ALTER TABLE `favourite_clubs` ADD CONSTRAINT `favourite_clubs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `favourite_clubs` ADD CONSTRAINT `favourite_clubs_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `favourite_clubs_club_idx` ON `favourite_clubs` (`club_id`);