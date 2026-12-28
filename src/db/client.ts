import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  drizzle,
  type BetterSQLite3Database,
} from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.js";

export type Db = BetterSQLite3Database<typeof schema> & {
  $client: Database.Database;
};

/** A transaction on a `Db`, as `db.transaction` passes it to its callback. */
export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Resolves to <project root>/drizzle from both src/db and dist/db.
const migrationsFolder = fileURLToPath(
  new URL("../../drizzle", import.meta.url),
);

/**
 * Opens the SQLite database at `path` (or `:memory:`) and applies all pending migrations.
 */
export function createDb(path: string): Db {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const sqlite = new Database(path);
  // Off by default in SQLite; needed for ON DELETE CASCADE from users to sessions.
  sqlite.pragma("foreign_keys = ON");
  // SQLite's own lower() changes only ASCII letters. This one changes every
  // letter JavaScript knows, so that sorting ignores letter case in names
  // like "Блюдце" too. Only queries use it, never the schema.
  sqlite.function("unicode_lower", { deterministic: true }, (value: unknown) =>
    typeof value === "string" ? value.toLowerCase() : value,
  );
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder });
  return db;
}
