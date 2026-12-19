ALTER TABLE `recipe_ingredients` ADD `replaceable` text;--> statement-breakpoint
ALTER TABLE `recipe_ingredients` ADD `substitute_ids` text DEFAULT '[]' NOT NULL;