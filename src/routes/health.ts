import { sql } from "drizzle-orm";
import type { RequestHandler } from "express";
import type { Db } from "../db/client.js";

/**
 * The handler for `GET /health`. `createApp` registers it on the app itself,
 * not through a Router: a Router would answer `OPTIONS /health` on its own
 * before the authentication middleware runs.
 */
export function healthHandler(db: Db): RequestHandler {
  return (_req, res) => {
    try {
      db.get(sql`select 1`);
    } catch {
      res.status(503).json({ status: "error", database: "error" });
      return;
    }
    res.status(200).json({ status: "ok", database: "ok" });
  };
}
