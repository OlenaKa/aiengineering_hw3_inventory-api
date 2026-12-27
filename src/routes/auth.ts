import { Router, type CookieOptions, type RequestHandler } from "express";
import { currentUser, SESSION_COOKIE } from "../auth/middleware.js";
import { createSession, SESSION_DURATION_MS } from "../auth/sessions.js";
import type { Db } from "../db/client.js";
import { authenticateUser } from "../users.js";

export interface AuthRouteDeps {
  db: Db;
  cookieSecure: boolean;
  now: () => Date;
}

function sessionCookieOptions(cookieSecure: boolean): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DURATION_MS,
    secure: cookieSecure,
  };
}

function isCredentials(
  body: unknown,
): body is { email: string; password: string } {
  return (
    typeof body === "object" &&
    body !== null &&
    "email" in body &&
    typeof body.email === "string" &&
    "password" in body &&
    typeof body.password === "string"
  );
}

/**
 * The handler for `POST /auth/login`, the only public auth route. `createApp`
 * registers it on the app itself, not through a Router: a Router would answer
 * `OPTIONS /auth/login` on its own before the authentication middleware runs.
 */
export function loginHandler({
  db,
  cookieSecure,
  now,
}: AuthRouteDeps): RequestHandler {
  return async (req, res) => {
    const body: unknown = req.body;
    if (!isCredentials(body)) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    const { email, password } = body;
    const user = await authenticateUser(db, email, password);
    if (!user) {
      res.status(401).json({ error: "invalid_credentials" });
      return;
    }
    const token = createSession(db, user.id, now());
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(cookieSecure));
    res.status(200).json(user);
  };
}

/** Auth routes that need a Session. Mounted after `authenticate`. */
export function protectedAuthRouter(): Router {
  const router = Router();

  router.get("/auth/me", (_req, res) => {
    res.status(200).json(currentUser(res));
  });

  return router;
}
