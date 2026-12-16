ALTER TABLE `payments` ADD `invoice_told_buyer` json;--> statement-breakpoint
-- What was asked so far is taken as told, so that the update emails nobody.
UPDATE `payments` SET `invoice_told_buyer` = `buyer` WHERE `invoice_asked_at` IS NOT NULL;
