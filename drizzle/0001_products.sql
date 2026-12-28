CREATE TABLE `products` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`sku` text NOT NULL,
	`unit` text NOT NULL,
	`reorder_level` integer,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT "products_unit_check" CHECK("products"."unit" in ('pcs')),
	CONSTRAINT "products_reorder_level_check" CHECK("products"."reorder_level" is null or "products"."reorder_level" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_sku_unique` ON `products` (lower("sku"));