import type { Express } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { sessions, users } from "../src/db/schema.js";
import { createUser } from "../src/users.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const PASSWORD = "correct horse battery";

async function setup() {
  const db = createDb(":memory:");
  let current = new Date("2026-03-02T09:00:00.000Z");
  const clock = {
    advance(ms: number) {
      current = new Date(current.getTime() + ms);
    },
  };
  const app = createApp({ db, cookieSecure: false, now: () => current });
  const worker = await createUser(db, {
    email: "worker@example.com",
    name: "Warehouse Worker",
    password: PASSWORD,
    role: "worker",
  });
  return { db, app, clock, worker };
}

function sessionCookie(response: request.Response): string | undefined {
  const header = response.headers["set-cookie"] as unknown as
    string[] | undefined;
  return header?.find((cookie) => cookie.startsWith("session="));
}

/** Logs in and returns the `session=<token>` pair to send back as a Cookie. */
async function login(
  app: Express,
  email = "worker@example.com",
  password = PASSWORD,
): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ email, password });
  expect(response.status).toBe(200);
  const cookie = sessionCookie(response);
  if (!cookie) throw new Error("login set no session cookie");
  return cookie.split(";")[0]!;
}

describe("POST /auth/login", () => {
  it("returns the User and sets the session cookie", async () => {
    const { app, worker } = await setup();

    const response = await request(app)
      .post("/auth/login")
      .send({ email: "worker@example.com", password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: worker.id,
      email: "worker@example.com",
      name: "Warehouse Worker",
      role: "worker",
    });
    const cookie = sessionCookie(response);
    expect(cookie).toMatch(/^session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=604800");
    expect(cookie).not.toContain("Secure");
  });

  it("marks the cookie Secure unless cookieSecure is false", async () => {
    const { db } = await setup();
    const app = createApp({ db });

    const response = await request(app)
      .post("/auth/login")
      .send({ email: "worker@example.com", password: PASSWORD });

    expect(response.status).toBe(200);
    expect(sessionCookie(response)).toContain("Secure");
  });

  it("accepts the email in any letter case with surrounding spaces", async () => {
    const { app, worker } = await setup();

    const response = await request(app)
      .post("/auth/login")
      .send({ email: "  Worker@EXAMPLE.com ", password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body.id).toBe(worker.id);
  });

  it.each([
    ["a wrong password", "worker@example.com", "wrong password"],
    ["an unknown email", "nobody@example.com", PASSWORD],
  ])(
    "refuses %s with invalid_credentials and sets no cookie",
    async (_case, email, password) => {
      const { app } = await setup();

      const response = await request(app)
        .post("/auth/login")
        .send({ email, password });

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "invalid_credentials" });
      expect(sessionCookie(response)).toBeUndefined();
    },
  );

  it.each([
    ["no body", undefined],
    ["a missing password", { email: "worker@example.com" }],
    ["a missing email", { password: PASSWORD }],
    ["a non-string email", { email: 42, password: PASSWORD }],
    ["a non-string password", { email: "worker@example.com", password: [] }],
    ["a JSON array", [{ email: "worker@example.com", password: PASSWORD }]],
  ])("answers %s with invalid_request", async (_case, body) => {
    const { app } = await setup();

    const response = await request(app).post("/auth/login").send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it("answers malformed JSON with invalid_request", async () => {
    const { app } = await setup();

    const response = await request(app)
      .post("/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email": "worker@example.com",');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });
});

describe("GET /auth/me", () => {
  it("returns the User the Session belongs to", async () => {
    const { app, worker } = await setup();
    const cookie = await login(app);

    const response = await request(app).get("/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(worker);
  });

  it("reads the Role from the stored User on every request", async () => {
    const { app, db, worker } = await setup();
    const cookie = await login(app);
    db.update(users)
      .set({ role: "admin" })
      .where(eq(users.id, worker.id))
      .run();

    const response = await request(app).get("/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(200);
    expect(response.body.role).toBe("admin");
  });

  it.each([
    ["no cookie", undefined],
    ["an unknown token", "session=" + "A".repeat(43)],
    ["an empty token", "session="],
  ])("answers %s with unauthenticated", async (_case, cookie) => {
    const { app } = await setup();
    await login(app);

    const req = request(app).get("/auth/me");
    const response = await (cookie ? req.set("Cookie", cookie) : req);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthenticated" });
  });

  it("still accepts the Session just before seven days have passed", async () => {
    const { app, clock } = await setup();
    const cookie = await login(app);
    clock.advance(SEVEN_DAYS_MS - 1);

    const response = await request(app).get("/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(200);
  });

  it("refuses the Session seven days after login and deletes it", async () => {
    const { app, db, clock } = await setup();
    const cookie = await login(app);
    clock.advance(SEVEN_DAYS_MS);

    const response = await request(app).get("/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthenticated" });
    expect(db.select().from(sessions).all()).toEqual([]);
  });
});

describe("Session storage", () => {
  it("stores only the SHA-256 hash of the token, expiring seven days after creation", async () => {
    const { app, db, worker } = await setup();
    const cookie = await login(app);
    const token = cookie.slice("session=".length);

    const stored = db.select().from(sessions).all();

    expect(stored).toEqual([
      {
        tokenHash: createHash("sha256").update(token).digest("hex"),
        userId: worker.id,
        createdAt: new Date("2026-03-02T09:00:00.000Z"),
        expiresAt: new Date("2026-03-09T09:00:00.000Z"),
      },
    ]);
  });

  it("deletes a User's Sessions when the User is deleted", async () => {
    const { app, db, worker } = await setup();
    await login(app);

    db.delete(users).where(eq(users.id, worker.id)).run();

    expect(db.select().from(sessions).all()).toEqual([]);
  });
});

describe("access by default", () => {
  it.each([
    ["GET", "/does-not-exist"],
    ["GET", "/auth/me"],
    ["GET", "/auth/login"],
    ["PUT", "/auth/login"],
    ["POST", "/health"],
    ["DELETE", "/health"],
    ["OPTIONS", "/health"],
    ["OPTIONS", "/auth/login"],
  ])("answers anonymous %s %s with unauthenticated", async (method, path) => {
    const { app } = await setup();

    const response =
      await request(app)[
        method.toLowerCase() as "get" | "put" | "post" | "delete" | "options"
      ](path);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthenticated" });
  });

  it("keeps GET /health public", async () => {
    const { app } = await setup();

    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
  });

  it.each([
    ["GET", "/does-not-exist"],
    ["POST", "/health"],
  ])("answers an authenticated %s %s with not_found", async (method, path) => {
    const { app } = await setup();
    const cookie = await login(app);

    const response = await request(app)
      [method.toLowerCase() as "get" | "post"](path)
      .set("Cookie", cookie);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: "not_found" });
  });

  it("answers an unexpected error with internal_error", async () => {
    const { app, db } = await setup();
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    db.$client.close();

    const response = await request(app)
      .post("/auth/login")
      .send({ email: "worker@example.com", password: PASSWORD });

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "internal_error" });
    expect(logError).toHaveBeenCalled();
    logError.mockRestore();
  });
});
