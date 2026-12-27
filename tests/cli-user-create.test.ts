import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDb } from "../src/db/client.js";
import { users } from "../src/db/schema.js";
import { authenticateUser, createUser } from "../src/users.js";

const PASSWORD = "correct horse battery";

interface Result {
  code: number | null;
  stdout: string;
  stderr: string;
}

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDatabasePath(): string {
  const dir = mkdtempSync(join(tmpdir(), "user-create-"));
  tempDirs.push(dir);
  return join(dir, "inventory.db");
}

/**
 * Runs `npm run user:create -- <args>` as typed in a shell, against the
 * database at `databasePath`, with `stdin` piped in.
 */
function runUserCreate(
  args: string[],
  { databasePath, stdin }: { databasePath: string; stdin: string },
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "npm",
      ["run", "--silent", "user:create", "--", ...args],
      {
        cwd: join(import.meta.dirname, ".."),
        env: { ...process.env, DATABASE_PATH: databasePath },
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

/** Logs in through the Users module, as the API would. */
async function logIn(databasePath: string, email: string, password: string) {
  const db = createDb(databasePath);
  try {
    return await authenticateUser(db, email, password);
  } finally {
    db.$client.close();
  }
}

/**
 * How many Users are stored. Read from the database because "no User is
 * created" is a rule about storage, and the Users module cannot list Users.
 */
function userCount(databasePath: string): number {
  const db = createDb(databasePath);
  try {
    return db.select().from(users).all().length;
  } finally {
    db.$client.close();
  }
}

describe("npm run user:create", () => {
  it("creates a Worker when no Role is given, prints it and exits with 0", async () => {
    const databasePath = tempDatabasePath();

    const result = await runUserCreate(
      ["--email", "worker@example.com", "--name", "Warehouse Worker"],
      { databasePath, stdin: `${PASSWORD}\n` },
    );

    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(
      /Created Worker worker@example\.com \(id 1\)/,
    );
    expect(await logIn(databasePath, "worker@example.com", PASSWORD)).toEqual({
      id: 1,
      email: "worker@example.com",
      name: "Warehouse Worker",
      role: "worker",
    });
  });

  it("creates an Admin with --role admin", async () => {
    const databasePath = tempDatabasePath();

    const result = await runUserCreate(
      [
        "--email",
        "admin@example.com",
        "--name",
        "Shop Admin",
        "--role",
        "admin",
      ],
      { databasePath, stdin: `${PASSWORD}\n` },
    );

    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/Created Admin admin@example\.com \(id 1\)/);
    expect(await logIn(databasePath, "admin@example.com", PASSWORD)).toEqual(
      expect.objectContaining({ role: "admin" }),
    );
  });

  it.each([
    [
      "an invalid email",
      ["--email", "not-an-email", "--name", "Olena"],
      PASSWORD,
      'Invalid email "not-an-email": it must look like name@example.com.',
    ],
    [
      "an invalid name",
      ["--email", "olena@example.com", "--name", "  "],
      PASSWORD,
      "Invalid name: it must be 1 to 100 characters long.",
    ],
    [
      "an invalid Role",
      ["--email", "olena@example.com", "--name", "Olena", "--role", "manager"],
      PASSWORD,
      'Invalid Role "manager": use admin or worker.',
    ],
    [
      "a password that is too short",
      ["--email", "olena@example.com", "--name", "Olena"],
      "1234567",
      "The password is too short: it must be at least 8 characters.",
    ],
    [
      "a password that is too long",
      ["--email", "olena@example.com", "--name", "Olena"],
      "p".repeat(257),
      "The password is too long: it must be at most 256 characters.",
    ],
  ])(
    "refuses %s with a message and exit code 1",
    async (_case, args, password, message) => {
      const databasePath = tempDatabasePath();

      const result = await runUserCreate(args, {
        databasePath,
        stdin: `${password}\n`,
      });

      expect(result.code).toBe(1);
      expect(result.stderr).toContain(message);
      expect(result.stderr).not.toMatch(/^\s+at /m);
      expect(result.stdout).toBe("");
      expect(userCount(databasePath)).toBe(0);
    },
  );

  it("refuses an email that is already taken, in any letter case", async () => {
    const databasePath = tempDatabasePath();
    const db = createDb(databasePath);
    await createUser(db, {
      email: "olena@example.com",
      name: "Olena",
      password: PASSWORD,
      role: "worker",
    });
    db.$client.close();

    const result = await runUserCreate(
      ["--email", "Olena@Example.com", "--name", "Other Olena"],
      { databasePath, stdin: "another password\n" },
    );

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      'A User with the email "Olena@Example.com" already exists.',
    );
    expect(result.stdout).toBe("");
    expect(userCount(databasePath)).toBe(1);
    expect(await logIn(databasePath, "olena@example.com", PASSWORD)).toEqual(
      expect.objectContaining({ name: "Olena" }),
    );
  });

  it("refuses an empty stdin with a message and exit code 1", async () => {
    const databasePath = tempDatabasePath();

    const result = await runUserCreate(
      ["--email", "olena@example.com", "--name", "Olena"],
      { databasePath, stdin: "" },
    );

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      "No password given: stdin is not a terminal, so the password must be its first line.",
    );
    expect(result.stdout).toBe("");
    expect(userCount(databasePath)).toBe(0);
  });

  it.each([
    ["--email is missing", ["--name", "Olena"]],
    ["--name is missing", ["--email", "olena@example.com"]],
    [
      "the password is given as an option",
      [
        "--email",
        "olena@example.com",
        "--name",
        "Olena",
        "--password",
        PASSWORD,
      ],
    ],
    [
      "there is an extra argument",
      ["--email", "olena@example.com", "--name", "Olena", PASSWORD],
    ],
  ])("prints usage and exits with 2 when %s", async (_case, args) => {
    const databasePath = tempDatabasePath();

    const result = await runUserCreate(args, {
      databasePath,
      stdin: `${PASSWORD}\n`,
    });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain(
      "Usage: npm run user:create -- --email <email> --name <name> [--role admin|worker]",
    );
    expect(result.stdout).toBe("");
    expect(userCount(databasePath)).toBe(0);
  });
});
