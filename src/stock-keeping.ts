import { and, count, desc, eq, isNotNull, isNull, not, sql } from "drizzle-orm";
import type { Db, Transaction } from "./db/client.js";
import { isUniqueViolation } from "./db/errors.js";
import {
  movements,
  movementTypes,
  products,
  units,
  type MovementType,
  type Unit,
} from "./db/schema.js";
import type { User } from "./users.js";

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

/** A Movement as shown to the outside world, with the Stock right after it. */
export interface Movement {
  id: number;
  productId: number;
  type: MovementType;
  quantity: number;
  stockAfter: number;
  note: string | null;
  recordedAt: Date;
  recordedBy: { id: number; name: string; email: string };
}

export interface NewMovement {
  type: string;
  quantity: number;
  note?: string | null;
}

/** Which Products to list. */
export interface ProductFilter {
  /**
   * `true` keeps only Archived Products, `false` only the others. Left out, it
   * is `false`: Archived Products leave the everyday Stock list.
   */
  archived?: boolean;
  /** `true` keeps only Low stock Products, `false` only the others. Left out, it keeps both. */
  lowStock?: boolean;
}

/** Which page of a list to read: at most `limit` entries, after skipping `offset`. */
export interface Paging {
  limit: number;
  offset: number;
}

/** One page of a list, with the number of entries in the whole list. */
export interface Page<T> {
  items: T[];
  total: number;
}

export type StockKeepingErrorCode =
  | "invalid_name"
  | "invalid_sku"
  | "invalid_unit"
  | "invalid_reorder_level"
  | "invalid_type"
  | "invalid_quantity"
  | "invalid_note"
  | "sku_taken"
  | "insufficient_stock"
  | "product_has_movements"
  | "stock_not_zero"
  | "product_archived";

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
export const MAX_QUANTITY = 1_000_000;
export const MAX_NOTE_LENGTH = 500;

type ProductRow = typeof products.$inferSelect;

/** Whether the Product is Archived: it has a time of archiving. */
function isArchived(row: ProductRow): boolean {
  return row.archivedAt !== null;
}

/** Low stock here must match `isLowStockRow`, its SQL twin used by `listProducts`. */
function toProduct(row: ProductRow, stock: number): Product {
  const archived = isArchived(row);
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
  const row = refuseTakenSku(() =>
    db.insert(products).values(values).returning().get(),
  );
  // A new Product has no Movements yet.
  return toProduct(row, 0);
}

/** The Product with this id, Archived or not, or `undefined`. */
export function getProduct(db: Db, id: number): Product | undefined {
  const row = findProductRow(db, id);
  return row && toProduct(row, currentStock(db, id));
}

/**
 * The Stock of the Product in the current `products` row, in SQL: its latest
 * Movement's `stock_after`, or 0 without Movements. The same rule as
 * `currentStock`, for queries over many Products.
 */
// Qualified by hand: Drizzle leaves out table names in a query over one table,
// which would turn the outer `products.id` into the subquery's `movements.id`.
const stockOfRow = sql<number>`coalesce((
  select "movements"."stock_after" from "movements"
  where "movements"."product_id" = "products"."id"
  order by "movements"."id" desc
  limit 1
), 0)`;

/**
 * Whether the Product in the current `products` row is Low stock, in SQL: the
 * same rule as `toProduct`. Never NULL, so `not` of it is the other Products.
 */
const isLowStockRow = sql`(
  "products"."archived_at" is null
  and "products"."reorder_level" is not null
  and ${stockOfRow} < "products"."reorder_level"
)`;

/**
 * One page of the Products that match the filter, with their Stock, sorted by
 * name without regard to letter case, then by SKU without regard to letter
 * case, then by id. `total` counts every match, not only this page.
 */
export function listProducts(
  db: Db,
  filter: ProductFilter,
  { limit, offset }: Paging,
): Page<Product> {
  const where = and(
    filter.archived
      ? isNotNull(products.archivedAt)
      : isNull(products.archivedAt),
    filter.lowStock === undefined
      ? undefined
      : filter.lowStock
        ? isLowStockRow
        : not(isLowStockRow),
  );
  const rows = db
    .select({ product: products, stock: stockOfRow })
    .from(products)
    .where(where)
    // The id comes last to make the order total. It decides only when two
    // Products have the same name and the same SKU apart from non-ASCII letter
    // case, which the SKU index (ASCII lower()) does not refuse.
    .orderBy(
      // unicode_lower is registered by createDb.
      sql`unicode_lower(${products.name})`,
      sql`unicode_lower(${products.sku})`,
      products.id,
    )
    .limit(limit)
    .offset(offset)
    .all();
  // COUNT without GROUP BY always gives exactly one row.
  const { total } = db
    .select({ total: count() })
    .from(products)
    .where(where)
    .get()!;
  return {
    items: rows.map(({ product, stock }) => toProduct(product, stock)),
    total,
  };
}

/**
 * Changes the fields given of the Product with this id and returns it, or
 * `undefined` if there is no such Product. Nothing changes if any field breaks
 * a rule. An Archived Product takes no edits, not even an empty one.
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
  if (isArchived(row)) throw new StockKeepingError("product_archived");
  const stock = currentStock(db, id);
  if (Object.keys(values).length === 0) return toProduct(row, stock);
  const updated = refuseTakenSku(() =>
    db
      .update(products)
      .set(values)
      .where(eq(products.id, id))
      .returning()
      .get(),
  );
  // Read just above, and this runs synchronously, so the row is still there.
  return toProduct(updated!, stock);
}

/**
 * Deletes the Product with this id, Archived or not, and returns whether there
 * was one. A Product with any Movement is never deleted, so that no history is
 * lost (ADR 0006): it can be archived instead.
 *
 * Checking for Movements and deleting happen in one transaction, so no
 * Movement can come in between. The foreign key from `movements` would refuse
 * it anyway; this turns that into a rule with its own code.
 */
export function deleteProduct(db: Db, id: number): boolean {
  return db.transaction((tx) => {
    if (!findProductRow(tx, id)) return false;
    if (hasMovements(tx, id)) {
      throw new StockKeepingError("product_has_movements");
    }
    tx.delete(products).where(eq(products.id, id)).run();
    return true;
  });
}

/**
 * Archives the Product with this id at `archivedAt` and returns it, or
 * `undefined` if there is no such Product. Only a Product with Stock 0 can be
 * archived, so no Product with Stock leaves the Stock list. An Archived
 * Product is returned unchanged.
 *
 * Reading the Stock and archiving happen in one transaction, so no Receipt can
 * come in between.
 */
export function archiveProduct(
  db: Db,
  id: number,
  archivedAt: Date,
): Product | undefined {
  return db.transaction((tx) => {
    const row = findProductRow(tx, id);
    if (!row) return undefined;
    const stock = currentStock(tx, id);
    if (isArchived(row)) return toProduct(row, stock);
    if (stock !== 0) throw new StockKeepingError("stock_not_zero");
    const updated = tx
      .update(products)
      .set({ archivedAt })
      .where(eq(products.id, id))
      .returning()
      .get();
    // Read just above, in the same transaction, so the row is still there.
    return toProduct(updated!, stock);
  });
}

/**
 * Unarchives the Product with this id and returns it, or `undefined` if there
 * is no such Product. A Product that is not Archived is returned unchanged.
 */
export function unarchiveProduct(db: Db, id: number): Product | undefined {
  const row = db
    .update(products)
    .set({ archivedAt: null })
    .where(eq(products.id, id))
    .returning()
    .get();
  return row && toProduct(row, currentStock(db, id));
}

function hasMovements(db: Db | Transaction, productId: number): boolean {
  const first = db
    .select({ id: movements.id })
    .from(movements)
    .where(eq(movements.productId, productId))
    .limit(1)
    .get();
  return first !== undefined;
}

function findProductRow(db: Db | Transaction, id: number) {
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

/**
 * Records a Movement of the Product with this id, at `recordedAt`, by
 * `recordedBy`, and returns it, or `undefined` if there is no such Product.
 * An Archived Product takes no Movements. A Write-off of more than the current
 * Stock is refused, so Stock is never negative.
 *
 * Reading the Stock, checking it and inserting the Movement happen in one
 * transaction, so no other Movement can come in between (ADR 0005).
 */
export function recordMovement(
  db: Db,
  productId: number,
  input: NewMovement,
  recordedAt: Date,
  recordedBy: User,
): Movement | undefined {
  return db.transaction((tx) => {
    const productRow = findProductRow(tx, productId);
    if (!productRow) return undefined;
    const type = validType(input.type);
    const quantity = validQuantity(input.quantity);
    const note = validNote(input.note);
    if (isArchived(productRow)) throw new StockKeepingError("product_archived");
    const stock = currentStock(tx, productId);
    const stockAfter = type === "receipt" ? stock + quantity : stock - quantity;
    if (stockAfter < 0) throw new StockKeepingError("insufficient_stock");
    const row = tx
      .insert(movements)
      .values({
        productId,
        type,
        quantity,
        stockAfter,
        note,
        recordedAt,
        recordedByUserId: recordedBy.id,
        recordedByName: recordedBy.name,
        recordedByEmail: recordedBy.email,
      })
      .returning()
      .get();
    return toMovement(row);
  });
}

/**
 * One page of the Movements of the Product with this id, Archived or not,
 * newest first, or `undefined` if there is no such Product. Ids only increase,
 * so newest first is descending id.
 */
export function listMovements(
  db: Db,
  productId: number,
  { limit, offset }: Paging,
): Page<Movement> | undefined {
  if (!findProductRow(db, productId)) return undefined;
  const rows = db
    .select()
    .from(movements)
    .where(eq(movements.productId, productId))
    .orderBy(desc(movements.id))
    .limit(limit)
    .offset(offset)
    .all();
  // COUNT without GROUP BY always gives exactly one row.
  const { total } = db
    .select({ total: count() })
    .from(movements)
    .where(eq(movements.productId, productId))
    .get()!;
  return { items: rows.map(toMovement), total };
}

/**
 * The Product's Stock: its latest Movement's `stock_after`, or 0 without
 * Movements. Must match `stockOfRow`, its SQL twin used by `listProducts`.
 */
function currentStock(db: Db | Transaction, productId: number): number {
  const latest = db
    .select({ stockAfter: movements.stockAfter })
    .from(movements)
    .where(eq(movements.productId, productId))
    .orderBy(desc(movements.id))
    .limit(1)
    .get();
  return latest?.stockAfter ?? 0;
}

function toMovement(row: typeof movements.$inferSelect): Movement {
  return {
    id: row.id,
    productId: row.productId,
    type: row.type,
    quantity: row.quantity,
    stockAfter: row.stockAfter,
    note: row.note,
    recordedAt: row.recordedAt,
    recordedBy: {
      id: row.recordedByUserId,
      name: row.recordedByName,
      email: row.recordedByEmail,
    },
  };
}

function validType(type: string): MovementType {
  if (!(movementTypes as readonly string[]).includes(type)) {
    throw new StockKeepingError("invalid_type");
  }
  return type as MovementType;
}

function validQuantity(quantity: number): number {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw new StockKeepingError("invalid_quantity");
  }
  return quantity;
}

/** The note trimmed, or `null` for no note. */
function validNote(raw: string | null | undefined): string | null {
  const note = raw?.trim() ?? "";
  if (note.length > MAX_NOTE_LENGTH) {
    throw new StockKeepingError("invalid_note");
  }
  return note === "" ? null : note;
}
