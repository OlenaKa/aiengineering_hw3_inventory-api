import { asc, eq } from "drizzle-orm";
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "./auth/password.js";
import type { Db } from "./db/client.js";
import { roles, users, type Role } from "./db/schema.js";

/** A User as shown to the outside world: never includes the password hash. */
export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export interface NewUser {
  email: string;
  name: string;
  password: string;
  role: string;
}

export type UserErrorCode =
  | "invalid_email"
  | "invalid_name"
  | "invalid_role"
  | "password_too_short"
  | "password_too_long"
  | "email_taken";

/** Thrown by `createUser` when the input breaks one of the User rules. */
export class UserError extends Error {
  constructor(readonly code: UserErrorCode) {
    super(code);
    this.name = "UserError";
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;
export const MAX_NAME_LENGTH = 100;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 256;

function isRole(value: string): value is Role {
  return (roles as readonly string[]).includes(value);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function toUser(row: typeof users.$inferSelect): User {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export async function createUser(db: Db, input: NewUser): Promise<User> {
  const email = normalizeEmail(input.email);
  if (!EMAIL_PATTERN.test(email)) throw new UserError("invalid_email");
  const name = input.name.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    throw new UserError("invalid_name");
  }
  const role = input.role;
  if (!isRole(role)) throw new UserError("invalid_role");
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new UserError("password_too_short");
  }
  if (input.password.length > MAX_PASSWORD_LENGTH) {
    throw new UserError("password_too_long");
  }

  const passwordHash = await hashPassword(input.password);
  try {
    const row = db
      .insert(users)
      .values({ email, name, passwordHash, role })
      .returning()
      .get();
    return toUser(row);
  } catch (error) {
    // `email` is the only unique column, and it is stored normalized, so this
    // catches a taken email in any letter case.
    if (isUniqueViolation(error)) throw new UserError("email_taken");
    throw error;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE"
  );
}

/**
 * Returns the User with this email (any letter case, surrounding spaces) and
 * password, or `undefined`. An unknown email costs as much time as a wrong
 * password, so the two cannot be told apart.
 */
export async function authenticateUser(
  db: Db,
  email: string,
  password: string,
): Promise<User | undefined> {
  const row = db
    .select()
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .get();
  if (!row) {
    await verifyDummyPassword(password);
    return undefined;
  }
  return (await verifyPassword(password, row.passwordHash))
    ? toUser(row)
    : undefined;
}

/** Every User, oldest first. */
export function listUsers(db: Db): User[] {
  return db.select().from(users).orderBy(asc(users.id)).all().map(toUser);
}

/**
 * Deletes the User with this id and returns whether there was one. Their
 * Sessions go with them (`ON DELETE CASCADE`), so they lose access at once.
 */
export function deleteUser(db: Db, id: number): boolean {
  return db.delete(users).where(eq(users.id, id)).run().changes > 0;
}
