import { Router } from "express";
import { currentUser, requireAdmin } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import {
  createUser,
  deleteUser,
  listUsers,
  UserError,
  type NewUser,
} from "../users.js";

export interface UserRouteDeps {
  db: Db;
}

/** User management, all Admin-only. Mounted after `authenticate`. */
export function usersRouter({ db }: UserRouteDeps): Router {
  const router = Router();

  router.get("/users", requireAdmin, (_req, res) => {
    res.status(200).json(listUsers(db));
  });

  router.post("/users", requireAdmin, async (req, res) => {
    const body: unknown = req.body;
    if (!isNewUser(body)) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const { email, name, password, role } = body;
    try {
      res
        .status(201)
        .json(await createUser(db, { email, name, password, role }));
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      res
        .status(error.code === "email_taken" ? 409 : 400)
        .json({ error: error.code });
    }
  });

  router.delete("/users/:id", requireAdmin, (req, res) => {
    // Only plain decimal digits: `Number` alone would also accept " 1", "1e2"
    // and "0x1".
    const rawId = req.params.id;
    if (typeof rawId !== "string" || !/^\d+$/.test(rawId)) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const id = Number(rawId);
    // Deleting oneself is refused so that at least one Admin always remains.
    if (id === currentUser(res).id) {
      res.status(409).json({ error: "cannot_delete_self" });
      return;
    }
    // An id too large to be exact cannot belong to any User.
    if (!Number.isSafeInteger(id) || !deleteUser(db, id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.status(204).end();
  });

  return router;
}

function isNewUser(body: unknown): body is NewUser {
  return (
    typeof body === "object" &&
    body !== null &&
    "email" in body &&
    typeof body.email === "string" &&
    "name" in body &&
    typeof body.name === "string" &&
    "password" in body &&
    typeof body.password === "string" &&
    "role" in body &&
    typeof body.role === "string"
  );
}
