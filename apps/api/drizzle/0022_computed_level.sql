CREATE TABLE `locks` (
	`name` varchar(40) NOT NULL,
	CONSTRAINT `locks_name` PRIMARY KEY(`name`)
);
--> statement-breakpoint
ALTER TABLE `player_profiles` MODIFY COLUMN `level` decimal(3,2);--> statement-breakpoint
ALTER TABLE `match_result_players` ADD `level_before` decimal(3,2);--> statement-breakpoint
ALTER TABLE `match_result_players` ADD `level_after` decimal(3,2);--> statement-breakpoint
ALTER TABLE `match_result_players` ADD `reliability_before` decimal(3,2);--> statement-breakpoint
ALTER TABLE `match_result_players` ADD `reliability_after` decimal(3,2);--> statement-breakpoint
ALTER TABLE `match_results` ADD `rating_pending` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `player_profiles` ADD `start_level` decimal(2,1);--> statement-breakpoint
ALTER TABLE `player_profiles` ADD `level_reliability` decimal(3,2) DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `match_results_rating_idx` ON `match_results` (`rating_pending`);--> statement-breakpoint
-- What was declared so far is where every level starts. The one lock the ratings need.
UPDATE `player_profiles` SET `start_level` = `level`;--> statement-breakpoint
INSERT INTO `locks` (`name`) VALUES ('ratings');--> statement-breakpoint
-- Results that already count are worked into levels by the next check.
UPDATE `match_results` SET `rating_pending` = true WHERE `status` = 'confirmed' AND `is_competitive` = true;
