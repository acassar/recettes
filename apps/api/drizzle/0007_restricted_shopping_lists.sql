CREATE TABLE `shopping_list_members` (
	`list_id` text NOT NULL,
	`member_id` text NOT NULL,
	PRIMARY KEY(`list_id`, `member_id`),
	FOREIGN KEY (`list_id`) REFERENCES `shopping_lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `shopping_list_members_member_idx` ON `shopping_list_members` (`member_id`);--> statement-breakpoint
ALTER TABLE `shopping_lists` ADD `restricted` integer DEFAULT false NOT NULL;