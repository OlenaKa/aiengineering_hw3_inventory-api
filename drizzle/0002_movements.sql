CREATE TABLE `movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` integer NOT NULL,
	`type` text NOT NULL,
	`quantity` integer NOT NULL,
	`stock_after` integer NOT NULL,
	`note` text,
	`recorded_at` integer NOT NULL,
	`recorded_by_user_id` integer NOT NULL,
	`recorded_by_name` text NOT NULL,
	`recorded_by_email` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "movements_type_check" CHECK("movements"."type" in ('receipt', 'write-off')),
	CONSTRAINT "movements_quantity_check" CHECK("movements"."quantity" between 1 and 1000000),
	CONSTRAINT "movements_stock_after_check" CHECK("movements"."stock_after" >= 0)
);
--> statement-breakpoint
CREATE INDEX `movements_product_id_id_idx` ON `movements` (`product_id`,`id`);