CREATE TABLE `barred_addresses` (
	`email_hash` varchar(64) NOT NULL,
	`reason` enum('abuse','spam','fake','no_show','other'),
	`since` datetime(3) NOT NULL,
	`until_at` datetime(3) NOT NULL,
	CONSTRAINT `barred_addresses_email_hash` PRIMARY KEY(`email_hash`)
);
--> statement-breakpoint
ALTER TABLE `auth_tokens` MODIFY COLUMN `type` enum('reset_password','data_request') NOT NULL;