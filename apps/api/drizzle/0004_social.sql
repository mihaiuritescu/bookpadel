CREATE TABLE `blocks` (
	`blocker_id` varchar(36) NOT NULL,
	`blocked_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `blocks_blocker_id_blocked_id_pk` PRIMARY KEY(`blocker_id`,`blocked_id`)
);
--> statement-breakpoint
CREATE TABLE `booking_players` (
	`id` varchar(36) NOT NULL,
	`booking_id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`guest_name` varchar(60),
	`status` enum('joined','invited','requested','declined','removed') NOT NULL,
	`share` int,
	`paid_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `booking_players_id` PRIMARY KEY(`id`),
	CONSTRAINT `booking_players_booking_user_idx` UNIQUE(`booking_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `conversation_members` (
	`conversation_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`last_read_id` varchar(36) NOT NULL DEFAULT '',
	CONSTRAINT `conversation_members_conversation_id_user_id_pk` PRIMARY KEY(`conversation_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` varchar(36) NOT NULL,
	`type` enum('direct','match') NOT NULL,
	`booking_id` varchar(36),
	`pair_key` varchar(73),
	`status` enum('open','request','declined') NOT NULL DEFAULT 'open',
	`requested_by` varchar(36),
	`last_message_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `conversations_id` PRIMARY KEY(`id`),
	CONSTRAINT `conversations_booking_id_unique` UNIQUE(`booking_id`),
	CONSTRAINT `conversations_pair_key_unique` UNIQUE(`pair_key`)
);
--> statement-breakpoint
CREATE TABLE `friendships` (
	`pair_key` varchar(73) NOT NULL,
	`requester_id` varchar(36) NOT NULL,
	`addressee_id` varchar(36) NOT NULL,
	`accepted_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `friendships_pair_key` PRIMARY KEY(`pair_key`)
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` varchar(36) NOT NULL,
	`conversation_id` varchar(36) NOT NULL,
	`sender_id` varchar(36),
	`event` enum('joined','left','removed','cancelled'),
	`body` varchar(2000) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`type` enum('match_invite','match_joined','match_left','match_declined','match_request','match_accepted','match_rejected','match_removed','match_cancelled','friend_request','friend_accepted') NOT NULL,
	`data` json NOT NULL,
	`read_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` varchar(36) NOT NULL,
	`reporter_id` varchar(36) NOT NULL,
	`reported_id` varchar(36) NOT NULL,
	`reason` enum('abuse','spam','fake','no_show','other') NOT NULL,
	`details` varchar(1000),
	`messages` json NOT NULL,
	`closed_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `reports_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `visibility` enum('private','open') DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `join_mode` enum('instant','request') DEFAULT 'instant' NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `level_min` decimal(2,1);--> statement-breakpoint
ALTER TABLE `bookings` ADD `level_max` decimal(2,1);--> statement-breakpoint
ALTER TABLE `bookings` ADD `invite_token` varchar(43);--> statement-breakpoint
ALTER TABLE `player_profiles` ADD `is_searchable` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_invite_token_unique` UNIQUE(`invite_token`);--> statement-breakpoint
ALTER TABLE `blocks` ADD CONSTRAINT `blocks_blocker_id_users_id_fk` FOREIGN KEY (`blocker_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `blocks` ADD CONSTRAINT `blocks_blocked_id_users_id_fk` FOREIGN KEY (`blocked_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_players` ADD CONSTRAINT `booking_players_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_players` ADD CONSTRAINT `booking_players_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversation_members` ADD CONSTRAINT `conversation_members_conversation_id_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversation_members` ADD CONSTRAINT `conversation_members_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_requested_by_users_id_fk` FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `friendships` ADD CONSTRAINT `friendships_requester_id_users_id_fk` FOREIGN KEY (`requester_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `friendships` ADD CONSTRAINT `friendships_addressee_id_users_id_fk` FOREIGN KEY (`addressee_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `messages` ADD CONSTRAINT `messages_conversation_id_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `messages` ADD CONSTRAINT `messages_sender_id_users_id_fk` FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reports` ADD CONSTRAINT `reports_reporter_id_users_id_fk` FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reports` ADD CONSTRAINT `reports_reported_id_users_id_fk` FOREIGN KEY (`reported_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `blocks_blocked_idx` ON `blocks` (`blocked_id`);--> statement-breakpoint
CREATE INDEX `booking_players_user_status_idx` ON `booking_players` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `conversation_members_user_idx` ON `conversation_members` (`user_id`);--> statement-breakpoint
CREATE INDEX `friendships_requester_idx` ON `friendships` (`requester_id`);--> statement-breakpoint
CREATE INDEX `friendships_addressee_idx` ON `friendships` (`addressee_id`);--> statement-breakpoint
CREATE INDEX `messages_conversation_idx` ON `messages` (`conversation_id`,`id`);--> statement-breakpoint
CREATE INDEX `notifications_user_idx` ON `notifications` (`user_id`,`id`);--> statement-breakpoint
CREATE INDEX `reports_created_idx` ON `reports` (`created_at`);--> statement-breakpoint
CREATE INDEX `bookings_visibility_time_idx` ON `bookings` (`visibility`,`starts_at`);--> statement-breakpoint
-- Bookings made before matches existed: the organiser is in, and has a room.
INSERT INTO `booking_players` (`id`, `booking_id`, `user_id`, `status`, `created_at`, `updated_at`)
SELECT UUID(), `id`, `organiser_id`, 'joined', `created_at`, `created_at` FROM `bookings` WHERE `kind` = 'player';--> statement-breakpoint
INSERT INTO `conversations` (`id`, `type`, `booking_id`, `last_message_at`, `created_at`)
SELECT UUID(), 'match', `id`, `created_at`, `created_at` FROM `bookings` WHERE `kind` = 'player';--> statement-breakpoint
INSERT INTO `conversation_members` (`conversation_id`, `user_id`)
SELECT `conversations`.`id`, `bookings`.`organiser_id` FROM `conversations` JOIN `bookings` ON `bookings`.`id` = `conversations`.`booking_id`;
