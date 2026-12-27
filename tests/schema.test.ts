import { describe, expect, it } from "vitest";
import { createDb } from "../src/db/client.js";

describe("users table", () => {
  it("refuses a Role other than admin or worker", () => {
    const db = createDb(":memory:");
    const insert = db.$client.prepare(
      "insert into users (email, name, password_hash, role, created_at) values (?, ?, ?, ?, ?)",
    );

    expect(() => insert.run("a@example.com", "A", "x", "manager", 0)).toThrow(
      /CHECK constraint failed/,
    );
    expect(() =>
      insert.run("b@example.com", "B", "x", "worker", 0),
    ).not.toThrow();
  });
});
