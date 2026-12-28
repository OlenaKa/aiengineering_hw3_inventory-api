import type { Express } from "express";
import request from "supertest";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { users } from "../src/db/schema.js";
import { createUser } from "../src/users.js";

const PASSWORD = "correct horse battery";

async function setup() {
  const db = createDb(":memory:");
  const app = createApp({
    db,
    cookieSecure: false,
    now: () => new Date("2026-03-02T09:00:00.000Z"),
  });
  const admin = await createUser(db, {
    email: "admin@example.com",
    name: "Shop Admin",
    password: PASSWORD,
    role: "admin",
  });
  const worker = await createUser(db, {
    email: "worker@example.com",
    name: "Warehouse Worker",
    password: PASSWORD,
    role: "worker",
  });
  return { db, app, admin, worker };
}

/** Logs in and returns the `session=<token>` pair to send back as a Cookie. */
async function login(
  app: Express,
  email: string,
  password = PASSWORD,
): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ email, password });
  expect(response.status).toBe(200);
  const header = response.headers["set-cookie"] as unknown as string[];
  return header.find((cookie) => cookie.startsWith("session="))!.split(";")[0]!;
}

describe("GET /users", () => {
  it("returns every User without password hashes", async () => {
    const { app, admin, worker } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app).get("/users").set("Cookie", cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      {
        id: admin.id,
        email: "admin@example.com",
        name: "Shop Admin",
        role: "admin",
      },
      {
        id: worker.id,
        email: "worker@example.com",
        name: "Warehouse Worker",
        role: "worker",
      },
    ]);
  });
});

const newUser = {
  email: "new@example.com",
  name: "New Worker",
  password: "a long passphrase",
  role: "worker",
};

describe("POST /users", () => {
  it("creates a User who can then log in with that password", async () => {
    const { app } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .post("/users")
      .set("Cookie", cookie)
      .send({ ...newUser, email: " New@Example.com " });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(Number),
      email: "new@example.com",
      name: "New Worker",
      role: "worker",
    });
    const loggedIn = await request(app)
      .post("/auth/login")
      .send({ email: "new@example.com", password: "a long passphrase" });
    expect(loggedIn.status).toBe(200);
    expect(loggedIn.body).toEqual(response.body);
  });

  it("lets an Admin create another Admin", async () => {
    const { app } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .post("/users")
      .set("Cookie", cookie)
      .send({ ...newUser, role: "admin" });

    expect(response.status).toBe(201);
    expect(response.body.role).toBe("admin");
    const newAdmin = await login(app, "new@example.com", newUser.password);
    const list = await request(app).get("/users").set("Cookie", newAdmin);
    expect(list.status).toBe(200);
  });

  it.each([
    ["invalid_email", { email: "not-an-email" }],
    ["invalid_name", { name: "   " }],
    ["invalid_role", { role: "manager" }],
    ["password_too_short", { password: "7 chars" }],
    ["password_too_long", { password: "a".repeat(257) }],
  ])("answers invalid input with 400 %s", async (code, override) => {
    const { app } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .post("/users")
      .set("Cookie", cookie)
      .send({ ...newUser, ...override });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: code });
  });

  it("answers an email taken in another letter case with 409 email_taken", async () => {
    const { app } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .post("/users")
      .set("Cookie", cookie)
      .send({ ...newUser, email: "Worker@EXAMPLE.com" });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "email_taken" });
  });

  it.each([
    ["no body", undefined],
    ["a missing email", { ...newUser, email: undefined }],
    ["a missing name", { ...newUser, name: undefined }],
    ["a missing password", { ...newUser, password: undefined }],
    ["a missing role", { ...newUser, role: undefined }],
    ["a non-string name", { ...newUser, name: 42 }],
    ["a non-string role", { ...newUser, role: ["admin"] }],
    ["a JSON array", [newUser]],
  ])("answers %s with invalid_request", async (_case, body) => {
    const { app } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .post("/users")
      .set("Cookie", cookie)
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it("answers malformed JSON with invalid_request", async () => {
    const { app } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .post("/users")
      .set("Cookie", cookie)
      .set("Content-Type", "application/json")
      .send('{"email": "new@example.com",');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });
});

describe("DELETE /users/:id", () => {
  it("deletes the User and ends all of their Sessions at once", async () => {
    const { app, admin, worker } = await setup();
    const adminCookie = await login(app, "admin@example.com");
    const terminal = await login(app, "worker@example.com");
    const phone = await login(app, "worker@example.com");

    const response = await request(app)
      .delete(`/users/${worker.id}`)
      .set("Cookie", adminCookie);

    expect(response.status).toBe(204);
    expect(response.text).toBe("");
    for (const cookie of [terminal, phone]) {
      const me = await request(app).get("/auth/me").set("Cookie", cookie);
      expect(me.status).toBe(401);
      expect(me.body).toEqual({ error: "unauthenticated" });
    }
    const list = await request(app).get("/users").set("Cookie", adminCookie);
    expect(list.body).toEqual([admin]);
    const relogin = await request(app)
      .post("/auth/login")
      .send({ email: "worker@example.com", password: PASSWORD });
    expect(relogin.status).toBe(401);
  });

  it("lets an Admin delete another Admin", async () => {
    const { app, db } = await setup();
    const other = await createUser(db, {
      email: "other-admin@example.com",
      name: "Other Admin",
      password: PASSWORD,
      role: "admin",
    });
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .delete(`/users/${other.id}`)
      .set("Cookie", cookie);

    expect(response.status).toBe(204);
  });

  it("refuses to delete the Admin's own User with 409 cannot_delete_self", async () => {
    const { app, admin } = await setup();
    const cookie = await login(app, "admin@example.com");

    const response = await request(app)
      .delete(`/users/${admin.id}`)
      .set("Cookie", cookie);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "cannot_delete_self" });
    const me = await request(app).get("/auth/me").set("Cookie", cookie);
    expect(me.status).toBe(200);
  });

  it.each(["999", "0", "99999999999999999999"])(
    "answers the unknown id %s with not_found",
    async (id) => {
      const { app } = await setup();
      const cookie = await login(app, "admin@example.com");

      const response = await request(app)
        .delete(`/users/${id}`)
        .set("Cookie", cookie);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "not_found" });
    },
  );

  it.each(["abc", "1.5", "-1", "1e2", "0x1", "%201"])(
    "answers the non-numeric id %j with invalid_request",
    async (id) => {
      const { app, worker } = await setup();
      const cookie = await login(app, "admin@example.com");

      const response = await request(app)
        .delete(`/users/${id}`)
        .set("Cookie", cookie);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      const list = await request(app).get("/users").set("Cookie", cookie);
      expect(list.body).toContainEqual(worker);
    },
  );
});

type Method = "get" | "post" | "delete";

// Each Admin-only endpoint, with a request that would succeed for an Admin.
const adminOnly: [string, Method, (adminId: number) => string, object?][] = [
  ["GET /users", "get", () => "/users"],
  ["POST /users", "post", () => "/users", newUser],
  ["DELETE /users/:id", "delete", (adminId) => `/users/${adminId}`],
];

describe("Admin-only endpoints", () => {
  it.each(adminOnly)(
    "answers a Worker calling %s with forbidden",
    async (_name, method, path, body) => {
      const { app, admin } = await setup();
      const cookie = await login(app, "worker@example.com");

      const response = await request(app)
        [method](path(admin.id))
        .set("Cookie", cookie)
        .send(body);

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ error: "forbidden" });
    },
  );

  it.each(adminOnly)(
    "answers an anonymous %s with unauthenticated",
    async (_name, method, path, body) => {
      const { app, admin } = await setup();

      const response = await request(app)[method](path(admin.id)).send(body);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthenticated" });
    },
  );

  it("goes by the Role stored at the time of the request", async () => {
    const { app, db, admin, worker } = await setup();
    const workerCookie = await login(app, "worker@example.com");
    const adminCookie = await login(app, "admin@example.com");
    db.update(users)
      .set({ role: "admin" })
      .where(eq(users.id, worker.id))
      .run();
    db.update(users)
      .set({ role: "worker" })
      .where(eq(users.id, admin.id))
      .run();

    const promoted = await request(app)
      .get("/users")
      .set("Cookie", workerCookie);
    const demoted = await request(app).get("/users").set("Cookie", adminCookie);

    expect(promoted.status).toBe(200);
    expect(demoted.status).toBe(403);
  });
});
