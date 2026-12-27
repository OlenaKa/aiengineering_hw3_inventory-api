import { describe, expect, it } from "vitest";
import { createDb } from "../src/db/client.js";
import { createUser } from "../src/users.js";

const valid = {
  email: "olena@example.com",
  name: "Olena",
  password: "correct horse",
  role: "worker",
};

describe("createUser", () => {
  it("creates a User with a trimmed, lower-cased email and a trimmed name", async () => {
    const db = createDb(":memory:");

    const user = await createUser(db, {
      ...valid,
      email: "  Olena@Example.COM ",
      name: "  Olena Kaminska  ",
      role: "admin",
    });

    expect(user).toEqual({
      id: expect.any(Number),
      email: "olena@example.com",
      name: "Olena Kaminska",
      role: "admin",
    });
  });

  it.each(["", "   ", "olena", "olena@", "@example.com", "ol ena@example.com"])(
    "rejects the email %j with invalid_email",
    async (email) => {
      const db = createDb(":memory:");

      await expect(createUser(db, { ...valid, email })).rejects.toMatchObject({
        code: "invalid_email",
      });
    },
  );

  it.each(["", "   ", "a".repeat(101)])(
    "rejects the name %j with invalid_name",
    async (name) => {
      const db = createDb(":memory:");

      await expect(createUser(db, { ...valid, name })).rejects.toMatchObject({
        code: "invalid_name",
      });
    },
  );

  it("accepts a name of 100 characters after trimming", async () => {
    const db = createDb(":memory:");
    const name = "a".repeat(100);

    const user = await createUser(db, { ...valid, name: ` ${name} ` });

    expect(user.name).toBe(name);
  });

  it.each(["", "Admin", "manager"])(
    "rejects the role %j with invalid_role",
    async (role) => {
      const db = createDb(":memory:");

      await expect(createUser(db, { ...valid, role })).rejects.toMatchObject({
        code: "invalid_role",
      });
    },
  );

  it.each([
    [7, "password_too_short"],
    [257, "password_too_long"],
  ])("rejects a password of %i characters with %s", async (length, code) => {
    const db = createDb(":memory:");
    const password = "p".repeat(length);

    await expect(createUser(db, { ...valid, password })).rejects.toMatchObject({
      code,
    });
  });

  it.each([8, 256])("accepts a password of %i characters", async (length) => {
    const db = createDb(":memory:");

    const user = await createUser(db, {
      ...valid,
      password: "p".repeat(length),
    });

    expect(user.email).toBe(valid.email);
  });

  it("rejects an email already taken in another letter case with email_taken", async () => {
    const db = createDb(":memory:");
    await createUser(db, valid);

    await expect(
      createUser(db, { ...valid, email: " OLENA@example.com" }),
    ).rejects.toMatchObject({ code: "email_taken" });
  });
});
