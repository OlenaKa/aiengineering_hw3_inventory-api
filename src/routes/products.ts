import { Router, type Response } from "express";
import { currentUser } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { parsePathId } from "./ids.js";
import { parsePagination } from "./pagination.js";
import {
  archiveProduct,
  createProduct,
  deleteProduct,
  getProduct,
  listMovements,
  listProducts,
  recordMovement,
  unarchiveProduct,
  updateProduct,
  StockKeepingError,
  type NewMovement,
  type NewProduct,
  type ProductChanges,
  type StockKeepingErrorCode,
} from "../stock-keeping.js";

export interface ProductRouteDeps {
  db: Db;
  /** The current time, for the time of a Movement or of archiving. */
  now: () => Date;
}

/** Stock keeping, open to every logged-in User. Mounted after `authenticate`. */
export function productsRouter({ db, now }: ProductRouteDeps): Router {
  const router = Router();

  router.post("/products", (req, res) => {
    const body: unknown = req.body;
    if (!isNewProduct(body)) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const { name, sku, unit, reorderLevel } = body;
    try {
      res
        .status(201)
        .json(createProduct(db, { name, sku, unit, reorderLevel }));
    } catch (error) {
      answerBrokenRule(res, error);
    }
  });

  router.get("/products", (req, res) => {
    const archived = parseFlag(req.query.archived);
    const lowStock = parseFlag(req.query.lowStock);
    const paging = parsePagination(req.query);
    if (
      archived === "invalid" ||
      lowStock === "invalid" ||
      paging === "invalid"
    ) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    res.status(200).json(listProducts(db, { archived, lowStock }, paging));
  });

  router.get("/products/:id", (req, res) => {
    const id = parsePathId(req.params.id);
    if (id === "invalid") {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const product = id === undefined ? undefined : getProduct(db, id);
    if (!product) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.status(200).json(product);
  });

  router.patch("/products/:id", (req, res) => {
    const id = parsePathId(req.params.id);
    const body: unknown = req.body;
    if (id === "invalid" || !isProductChanges(body)) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const { name, sku, unit, reorderLevel } = body;
    try {
      const product =
        id === undefined
          ? undefined
          : updateProduct(db, id, { name, sku, unit, reorderLevel });
      if (!product) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.status(200).json(product);
    } catch (error) {
      answerBrokenRule(res, error);
    }
  });

  router.delete("/products/:id", (req, res) => {
    const id = parsePathId(req.params.id);
    if (id === "invalid") {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    try {
      if (id === undefined || !deleteProduct(db, id)) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.status(204).end();
    } catch (error) {
      answerBrokenRule(res, error);
    }
  });

  router.post("/products/:id/archive", (req, res) => {
    const id = parsePathId(req.params.id);
    if (id === "invalid") {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    try {
      const product =
        id === undefined ? undefined : archiveProduct(db, id, now());
      if (!product) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.status(200).json(product);
    } catch (error) {
      answerBrokenRule(res, error);
    }
  });

  router.post("/products/:id/unarchive", (req, res) => {
    const id = parsePathId(req.params.id);
    if (id === "invalid") {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const product = id === undefined ? undefined : unarchiveProduct(db, id);
    if (!product) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.status(200).json(product);
  });

  router.post("/products/:id/movements", (req, res) => {
    const id = parsePathId(req.params.id);
    const body: unknown = req.body;
    if (id === "invalid" || !isNewMovement(body)) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const { type, quantity, note } = body;
    try {
      const movement =
        id === undefined
          ? undefined
          : recordMovement(
              db,
              id,
              { type, quantity, note },
              now(),
              currentUser(res),
            );
      if (!movement) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.status(201).json(movement);
    } catch (error) {
      answerBrokenRule(res, error);
    }
  });

  router.get("/products/:id/movements", (req, res) => {
    const id = parsePathId(req.params.id);
    const paging = parsePagination(req.query);
    if (id === "invalid" || paging === "invalid") {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const page = id === undefined ? undefined : listMovements(db, id, paging);
    if (!page) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.status(200).json(page);
  });

  return router;
}

/**
 * Reads a yes-or-no filter of a query: exactly `true` or `false`, or
 * `undefined` when it is left out. Anything else, including the filter given
 * twice, is `"invalid"`.
 */
function parseFlag(raw: unknown): boolean | undefined | "invalid" {
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return "invalid";
}

/** Answers a broken Stock keeping rule with its code, and rethrows any other error. */
function answerBrokenRule(res: Response, error: unknown): void {
  if (!(error instanceof StockKeepingError)) throw error;
  res.status(statusOf(error.code)).json({ error: error.code });
}

/** Codes for a request that is well-formed but conflicts with the current state. */
const conflicts: readonly StockKeepingErrorCode[] = [
  "sku_taken",
  "insufficient_stock",
  "product_has_movements",
  "stock_not_zero",
  "product_archived",
];

function statusOf(code: StockKeepingErrorCode): number {
  return conflicts.includes(code) ? 409 : 400;
}

function isNewProduct(body: unknown): body is NewProduct {
  return (
    isProductChanges(body) && body.name !== undefined && body.sku !== undefined
  );
}

/** Whether the body is an object whose Product fields, if any, have the right JSON types. */
function isProductChanges(body: unknown): body is ProductChanges {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return false;
  }
  const { name, sku, unit, reorderLevel } = body as Record<string, unknown>;
  return (
    (name === undefined || typeof name === "string") &&
    (sku === undefined || typeof sku === "string") &&
    (unit === undefined || typeof unit === "string") &&
    (reorderLevel === undefined ||
      reorderLevel === null ||
      typeof reorderLevel === "number")
  );
}

/** Whether the body is an object with a Movement's fields of the right JSON types. */
function isNewMovement(body: unknown): body is NewMovement {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return false;
  }
  const { type, quantity, note } = body as Record<string, unknown>;
  return (
    typeof type === "string" &&
    typeof quantity === "number" &&
    (note === undefined || note === null || typeof note === "string")
  );
}
