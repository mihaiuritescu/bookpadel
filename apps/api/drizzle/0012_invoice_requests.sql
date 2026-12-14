CREATE TABLE `invoice_documents` (
	`subject_id` varchar(36) NOT NULL,
	`payment_id` varchar(36) NOT NULL,
	`kind` enum('invoice','credit_note') NOT NULL,
	`amount` int NOT NULL,
	`number` varchar(40) NOT NULL,
	`file` varchar(100),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `invoice_documents_subject_id` PRIMARY KEY(`subject_id`)
);
--> statement-breakpoint
ALTER TABLE `notifications` MODIFY COLUMN `type` enum('match_invite','match_joined','match_left','match_declined','match_request','match_accepted','match_rejected','match_removed','match_cancelled','friend_request','friend_accepted','payment_reminder','payment_charged','payment_failed','payment_refunded','payment_refund_failed','invoice_issued') NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `invoice_asked_at` datetime(3);--> statement-breakpoint
ALTER TABLE `payments` ADD `invoice_reminded_at` datetime(3);--> statement-breakpoint
ALTER TABLE `refunds` ADD `is_before_invoice` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `refunds` ADD `invoice_asked_at` datetime(3);--> statement-breakpoint
ALTER TABLE `refunds` ADD `invoice_reminded_at` datetime(3);--> statement-breakpoint
ALTER TABLE `invoice_documents` ADD CONSTRAINT `invoice_documents_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `invoice_documents_payment_idx` ON `invoice_documents` (`payment_id`);