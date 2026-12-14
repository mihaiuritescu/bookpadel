CREATE TABLE `billing_details` (
	`user_id` varchar(36) NOT NULL,
	`person` json,
	`company` json,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `billing_details_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `club_invoicing` (
	`club_id` varchar(36) NOT NULL,
	`cui` varchar(10) NOT NULL,
	`name` varchar(150) NOT NULL,
	`reg_number` varchar(40),
	`county` varchar(2) NOT NULL,
	`city` varchar(80) NOT NULL,
	`address` varchar(200) NOT NULL,
	`pays_vat` boolean NOT NULL,
	`vat_rate` tinyint,
	`series` varchar(10) NOT NULL,
	`next_number` int NOT NULL,
	`active_since` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `club_invoicing_club_id` PRIMARY KEY(`club_id`),
	CONSTRAINT `club_invoicing_series_idx` UNIQUE(`cui`,`series`)
);
--> statement-breakpoint
ALTER TABLE `payments` ADD `buyer` json;--> statement-breakpoint
ALTER TABLE `billing_details` ADD CONSTRAINT `billing_details_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `club_invoicing` ADD CONSTRAINT `club_invoicing_club_id_clubs_id_fk` FOREIGN KEY (`club_id`) REFERENCES `clubs`(`id`) ON DELETE no action ON UPDATE no action;