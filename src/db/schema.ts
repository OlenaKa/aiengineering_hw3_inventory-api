import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const roles = ["admin", "worker"] as const;
export type Role = (typeof roles)[number];

export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // Stored trimmed and lower-cased, so uniqueness ignores letter case.
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role", { enum: roles }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [check("users_role_check", sql`${t.role} in ('admin', 'worker')`)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    // SHA-256 of the token; the token itself is never stored (ADR 0002).
    tokenHash: text("token_hash").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
  ],
);

export const units = ["pcs"] as const;
export type Unit = (typeof units)[number];

export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    // Stored trimmed, in the letter case given.
    sku: text("sku").notNull(),
    unit: text("unit", { enum: units }).notNull(),
    reorderLevel: integer("reorder_level"),
    // Null means not Archived.
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    // A SKU is unique among all Products without regard to letter case.
    uniqueIndex("products_sku_unique").on(sql`lower(${t.sku})`),
    check("products_unit_check", sql`${t.unit} in ('pcs')`),
    check(
      "products_reorder_level_check",
      sql`${t.reorderLevel} is null or ${t.reorderLevel} >= 1`,
    ),
  ],
);
