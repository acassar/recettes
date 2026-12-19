CREATE TABLE `shopping_list_item_recipes` (
	`item_id` text NOT NULL,
	`recipe_id` text NOT NULL,
	`quantity` real,
	PRIMARY KEY(`item_id`, `recipe_id`),
	FOREIGN KEY (`item_id`) REFERENCES `shopping_list_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `shopping_list_item_recipes_recipe_idx` ON `shopping_list_item_recipes` (`recipe_id`);