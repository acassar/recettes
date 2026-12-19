-- Ingrédients hors catalogue : ingredient_id devient facultatif, nom libre dans name.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_recipe_ingredients` (
	`id` text PRIMARY KEY NOT NULL,
	`recipe_id` text NOT NULL,
	`ingredient_id` text,
	`name` text,
	`position` integer NOT NULL,
	`quantity` real,
	`unit` text,
	`note` text,
	`section` text,
	`optional` integer DEFAULT false NOT NULL,
	`replaceable` text,
	`substitute_ids` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
INSERT INTO `__new_recipe_ingredients`("id", "recipe_id", "ingredient_id", "name", "position", "quantity", "unit", "note", "section", "optional", "replaceable", "substitute_ids") SELECT "id", "recipe_id", "ingredient_id", NULL, "position", "quantity", "unit", "note", "section", "optional", "replaceable", "substitute_ids" FROM `recipe_ingredients`;--> statement-breakpoint
DROP TABLE `recipe_ingredients`;--> statement-breakpoint
ALTER TABLE `__new_recipe_ingredients` RENAME TO `recipe_ingredients`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `recipe_ingredients_recipe_idx` ON `recipe_ingredients` (`recipe_id`);--> statement-breakpoint
CREATE INDEX `recipe_ingredients_ingredient_idx` ON `recipe_ingredients` (`ingredient_id`);