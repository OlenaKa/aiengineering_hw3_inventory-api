import { createHash, randomBytes } from "node:crypto";
import { eq, lte } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { sessions, users } from "../db/schema.js";
import { toUser, type User } from "../users.js";

export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Starts a Session for the User at login and returns its token. Only the
 * token's SHA-256 hash is stored. The Session expires seven days after `now`.
 *
 * `previousToken` is the Session the logging-in browser already had: it is
 * ended first, whoever it belonged to, while the User's Sessions on other
 * devices are kept. Every expired Session of every User is deleted too, so
 * there is no background job. All of it happens in one transaction.
 */
export function startSession(
  db: Db,
  userId: number,
  now: Date,
  previousToken?: string,
): string {
  return db.transaction((tx) => {
    if (previousToken) deleteSession(tx, previousToken);
    tx.delete(sessions).where(lte(sessions.expiresAt, now)).run();
    const token = randomBytes(32).toString("base64url");
    tx.insert(sessions)
      .values({
        tokenHash: hashToken(token),
        userId,
        createdAt: now,
        expiresAt: new Date(now.getTime() + SESSION_DURATION_MS),
      })
      .run();
    return token;
  });
}

/**
 * Returns the User behind the token, with the Role as stored right now, or
 * `undefined` if there is no such Session or it has expired. An expired
 * Session found this way is deleted.
 */
export function findSessionUser(
  db: Db,
  token: string,
  now: Date,
): User | undefined {
  const tokenHash = hashToken(token);
  const row = db
    .select({ user: users, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, tokenHash))
    .get();
  if (!row) return undefined;
  if (row.expiresAt.getTime() <= now.getTime()) {
    db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
    return undefined;
  }
  return toUser(row.user);
}

/** Ends the Session with this token, if there is one. */
export function deleteSession(db: Db | Transaction, token: string): void {
  db.delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .run();
}
