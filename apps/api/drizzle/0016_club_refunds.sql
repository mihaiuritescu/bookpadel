ALTER TABLE `refunds` ADD `by_club` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `refunds` ADD `provider_refund_id` varchar(64);--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_provider_refund_id_unique` UNIQUE(`provider_refund_id`);