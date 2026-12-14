ALTER TABLE `payments` ADD `attempts` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `next_attempt_at` datetime(3);