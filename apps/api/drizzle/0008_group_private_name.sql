ALTER TABLE `groups` ADD `private_name` text;--> statement-breakpoint
-- Les libellés étaient annoncés comme personnels : on ne les montre pas au groupe.
ALTER TABLE `members` DROP COLUMN `group_label`;