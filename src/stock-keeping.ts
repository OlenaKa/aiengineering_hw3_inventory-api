import { eq } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { isUniqueViolation } from "./db/errors.js";
import { products, units, type Unit } from "./db/schema.js";

/** A Product as shown to the outside world, with its Stock. */
export interface Product {
  id: number;
  name: string;
  sku: string;
  unit: Unit;
  reorderLevel: number | null;
  stock: number;
  lowStock: boolean;
  archived: boolean;
}

export interface NewProduct {
  name: string;
  sku: string;
  unit?: string;
  reorderLevel?: number | null;
}

/** Changes to a Product: a field left out stays as it is. */
export type ProductChanges = Partial<NewProduct>;

export type StockKeepingErrorCode =
  | "invalid_name"
  | "invalid_sku"
  | "invalid_unit"
  | "invalid_reorder_level"
  | "sku_taken";

/** Thrown by the Stock keeping module when the input breaks one of its rules. */
export class StockKeepingError extends Error {
  constructor(readonly code: StockKeepingErrorCode) {
    super(code);
    this.name = "StockKeepingError";
  }
}

export const MAX_PRODUCT_NAME_LENGTH = 100;
export const MAX_SKU_LENGTH = 50;
export const MAX_REORDER_LEVEL = 1_000_000;

function toProduct(row: typeof products.$inferSelect): Product {
  // No Movements exist yet, so every Product's Stock is 0.
  const stock = 0;
  const archived = row.archivedAt !== null;
  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    unit: row.unit,
    reorderLevel: row.reorderLevel,
    stock,
    lowStock:
      !archived && row.reorderLevel !== null && stock < row.reorderLevel,
    archived,
  };
}

export function createProduct(db: Db, input: NewProduct): Product {
  const values = {
    name: validName(input.name),
    sku: validSku(input.sku),
    unit: validUnit(input.unit ?? "pcs"),
    reorderLevel: validReorderLevel(input.reorderLevel ?? null),
  };
  return toProduct(
    refuseTakenSku(() => db.insert(products).values(values).returning().get()),
  );
}

/** The Product with this id, Archived or not, or `undefined`. */
export function getProduct(db: Db, id: number): Product | undefined {
  const row = findProductRow(db, id);
  return row && toProduct(row);
}

/**
 * Changes the fields given of the Product with this id and returns it, or
 * `undefined` if there is no such Product. Nothing changes if any field breaks
 * a rule.
 */
export function updateProduct(
  db: Db,
  id: number,
  changes: ProductChanges,
): Product | undefined {
  const row = findProductRow(db, id);
  if (!row) return undefined;
  const values: Partial<typeof products.$inferInsert> = {};
  if (changes.name !== undefined) values.name = validName(changes.name);
  if (changes.sku !== undefined) values.sku = validSku(changes.sku);
  if (changes.unit !== undefined) values.unit = validUnit(changes.unit);
  if (changes.reorderLevel !== undefined) {
    values.reorderLevel = validReorderLevel(changes.reorderLevel);
  }
  if (Object.keys(values).length === 0) return toProduct(row);
  const updated = refuseTakenSku(() =>
    db
      .update(products)
      .set(values)
      .where(eq(products.id, id))
      .returning()
      .get(),
  );
  // Read just above, and this runs synchronously, so the row is still there.
  return toProduct(updated!);
}

function findProductRow(db: Db, id: number) {
  return db.select().from(products).where(eq(products.id, id)).get();
}

/**
 * Runs a write to `products` and turns a broken SKU index into `sku_taken`.
 * The SKU is the only unique value, compared in lower case, so this catches a
 * SKU taken in any letter case. A Product keeps its own SKU, so changing only
 * its letter case is allowed.
 */
function refuseTakenSku<T>(write: () => T): T {
  try {
    return write();
  } catch (error) {
    if (isUniqueViolation(error)) throw new StockKeepingError("sku_taken");
    throw error;
  }
}

function validName(raw: string): string {
  const name = raw.trim();
  if (name.length === 0 || name.length > MAX_PRODUCT_NAME_LENGTH) {
    throw new StockKeepingError("invalid_name");
  }
  return name;
}

function validSku(raw: string): string {
  const sku = raw.trim();
  if (sku.length === 0 || sku.length > MAX_SKU_LENGTH || /\s/.test(sku)) {
    throw new StockKeepingError("invalid_sku");
  }
  return sku;
}

function validUnit(unit: string): Unit {
  if (!(units as readonly string[]).includes(unit)) {
    throw new StockKeepingError("invalid_unit");
  }
  return unit as Unit;
}

function validReorderLevel(level: number | null): number | null {
  if (
    level !== null &&
    !(Number.isInteger(level) && level >= 1 && level <= MAX_REORDER_LEVEL)
  ) {
    throw new StockKeepingError("invalid_reorder_level");
  }
  return level;
}
