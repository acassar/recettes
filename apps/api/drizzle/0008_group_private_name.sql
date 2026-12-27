ALTER TABLE `groups` ADD `private_name` text;--> statement-breakpoint
-- Le libellé était propre à chaque personne : le groupe reprend le plus ancien.
UPDATE `groups` SET `private_name` = (
  SELECT `group_label` FROM `members`
  WHERE `members`.`group_id` = `groups`.`id` AND `group_label` IS NOT NULL
  ORDER BY `members`.`created_at` LIMIT 1
);--> statement-breakpoint
ALTER TABLE `members` DROP COLUMN `group_label`;