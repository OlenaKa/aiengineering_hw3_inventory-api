import type { Request, RequestHandler, Response } from "express";
import type { Db } from "../db/client.js";
import type { User } from "../users.js";
import { findSessionUser } from "./sessions.js";

export const SESSION_COOKIE = "session";

/**
 * Lets a request through only with a valid Session cookie, and makes its User
 * and token available through `currentUser` and `currentSessionToken`.
 * Everything mounted after it is protected.
 */
export function authenticate(db: Db, now: () => Date): RequestHandler {
  return (req, res, next) => {
    const token = sessionToken(req);
    const user = token ? findSessionUser(db, token, now()) : undefined;
    if (!user) {
      res.status(401).json({ error: "unauthenticated" });
      return;
    }
    res.locals.user = user;
    res.locals.sessionToken = token;
    next();
  };
}

/** The logged-in User. Only for handlers mounted after `authenticate`. */
export function currentUser(res: Response): User {
  return res.locals.user as User;
}

/** The token of the request's Session. Only for handlers mounted after `authenticate`. */
export function currentSessionToken(res: Response): string {
  return res.locals.sessionToken as string;
}

/** The token in the request's Session cookie, or `undefined` if it has none. */
export function sessionToken(req: Request): string | undefined {
  return readCookie(req.headers.cookie, SESSION_COOKIE) || undefined;
}

function readCookie(
  header: string | undefined,
  name: string,
): string | undefined {
  for (const pair of header?.split(";") ?? []) {
    const separator = pair.indexOf("=");
    if (separator !== -1 && pair.slice(0, separator).trim() === name) {
      return pair.slice(separator + 1).trim();
    }
  }
  return undefined;
}
