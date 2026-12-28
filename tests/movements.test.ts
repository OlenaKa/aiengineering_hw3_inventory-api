import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { createUser } from "../src/users.js";

const PASSWORD = "correct horse battery";

async function setup() {
  const db = createDb(":memory:");
  const clock = { now: new Date("2026-03-02T09:00:00.000Z") };
  const app = createApp({ db, cookieSecure: false, now: () => clock.now });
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
  const cookie = await login(app, "worker@example.com");
  const product = await createProduct(app, cookie, {
    name: "Blue mug",
    sku: "MUG-BLUE",
  });
  return { app, clock, admin, worker, cookie, product };
}

/** Logs in and returns the `session=<token>` pair to send back as a Cookie. */
async function login(app: Express, email: string): Promise<string> {
  const response = await request(app)
    .post("/auth/login")
    .send({ email, password: PASSWORD });
  expect(response.status).toBe(200);
  const header = response.headers["set-cookie"] as unknown as string[];
  return header.find((cookie) => cookie.startsWith("session="))!.split(";")[0]!;
}

/** Creates a Product through the API and returns it. */
async function createProduct(
  app: Express,
  cookie: string,
  body: object,
): Promise<{ id: number } & Record<string, unknown>> {
  const response = await request(app)
    .post("/products")
    .set("Cookie", cookie)
    .send(body);
  expect(response.status).toBe(201);
  return response.body;
}

function recordMovement(
  app: Express,
  cookie: string,
  productId: number | string,
  body: unknown,
) {
  const req = request(app)
    .post(`/products/${productId}/movements`)
    .set("Cookie", cookie);
  return body === undefined ? req.send() : req.send(body as object);
}

async function getProduct(app: Express, cookie: string, productId: number) {
  const response = await request(app)
    .get(`/products/${productId}`)
    .set("Cookie", cookie);
  expect(response.status).toBe(200);
  return response.body;
}

describe("POST /products/:id/movements", () => {
  it("records a Receipt with the clock's time and the logged-in User", async () => {
    const { app, cookie, product, worker } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 10,
      note: "First delivery",
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(Number),
      productId: product.id,
      type: "receipt",
      quantity: 10,
      stockAfter: 10,
      note: "First delivery",
      recordedAt: "2026-03-02T09:00:00.000Z",
      recordedBy: {
        id: worker.id,
        name: "Warehouse Worker",
        email: "worker@example.com",
      },
    });
  });

  it("adds a Receipt to Stock and takes a Write-off from it, at each Movement's time", async () => {
    const { app, clock, cookie, product } = await setup();
    const sequence = [
      ["receipt", 10, 10, "2026-03-02T09:00:00.000Z"],
      ["write-off", 3, 7, "2026-03-02T10:15:00.000Z"],
      ["receipt", 5, 12, "2026-03-03T08:00:00.000Z"],
      ["write-off", 12, 0, "2026-03-04T17:30:00.000Z"],
      ["receipt", 1, 1, "2026-03-05T12:00:00.000Z"],
    ] as const;

    for (const [type, quantity, stockAfter, time] of sequence) {
      clock.now = new Date(time);
      const response = await recordMovement(app, cookie, product.id, {
        type,
        quantity,
      });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        type,
        quantity,
        stockAfter,
        recordedAt: time,
      });
      expect(await getProduct(app, cookie, product.id)).toMatchObject({
        stock: stockAfter,
      });
    }
  });

  it("keeps the Stock of each Product apart", async () => {
    const { app, cookie, product } = await setup();
    const other = await createProduct(app, cookie, {
      name: "Red mug",
      sku: "MUG-RED",
    });

    await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 4,
    });
    const response = await recordMovement(app, cookie, other.id, {
      type: "receipt",
      quantity: 9,
    });

    expect(response.body).toMatchObject({ productId: other.id, stockAfter: 9 });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 4,
    });
    expect(await getProduct(app, cookie, other.id)).toMatchObject({
      stock: 9,
    });
  });

  it("accepts a Write-off of exactly the Stock, leaving Stock 0", async () => {
    const { app, cookie, product } = await setup();
    await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 6,
    });

    const response = await recordMovement(app, cookie, product.id, {
      type: "write-off",
      quantity: 6,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ stockAfter: 0 });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 0,
    });
  });

  it("refuses a Write-off of more than the Stock, recording nothing", async () => {
    const { app, cookie, product } = await setup();
    await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 6,
    });

    const response = await recordMovement(app, cookie, product.id, {
      type: "write-off",
      quantity: 7,
    });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "insufficient_stock" });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 6,
    });
    // The next Movement follows on from the Stock before the refused one.
    const next = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 1,
    });
    expect(next.body).toMatchObject({ stockAfter: 7 });
  });

  it("refuses a Write-off on a Product with no Movements", async () => {
    const { app, cookie, product } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "write-off",
      quantity: 1,
    });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "insufficient_stock" });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 0,
    });
  });

  it.each([
    ["a quantity of 1", { quantity: 1 }],
    ["a quantity of 1,000,000", { quantity: 1_000_000 }],
    ["a note of 500 characters", { note: "n".repeat(500) }],
  ])("accepts %s", async (_case, override) => {
    const { app, cookie, product } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 2,
      ...override,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject(override);
  });

  it("trims the note", async () => {
    const { app, cookie, product } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 2,
      note: "  Delivery 42 \t",
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ note: "Delivery 42" });
  });

  it.each([
    ["no note", {}],
    ["a null note", { note: null }],
    ["an empty note", { note: "" }],
    ["a note of only spaces", { note: "   " }],
  ])("records %s as no note", async (_case, override) => {
    const { app, cookie, product } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 2,
      ...override,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ note: null });
  });

  it.each([
    ["invalid_type", "a type of adjustment", { type: "adjustment" }],
    ["invalid_type", "a type of Receipt", { type: "Receipt" }],
    ["invalid_type", "an empty type", { type: "" }],
    ["invalid_quantity", "a quantity of 0", { quantity: 0 }],
    ["invalid_quantity", "a negative quantity", { quantity: -1 }],
    ["invalid_quantity", "a fractional quantity", { quantity: 1.5 }],
    ["invalid_quantity", "a quantity of 1,000,001", { quantity: 1_000_001 }],
    ["invalid_note", "a note of 501 characters", { note: "n".repeat(501) }],
  ])("answers %s for %s, recording nothing", async (code, _case, override) => {
    const { app, cookie, product } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 2,
      ...override,
    });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: code });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 0,
    });
  });

  it("measures the note's length after trimming", async () => {
    const { app, cookie, product } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 2,
      note: `  ${"n".repeat(500)}  `,
    });

    expect(response.status).toBe(201);
    expect(response.body.note).toHaveLength(500);
  });

  it.each([
    ["no body", undefined],
    ["an array body", [{ type: "receipt", quantity: 1 }]],
    ["a missing type", { quantity: 1 }],
    ["a missing quantity", { type: "receipt" }],
    ["a null type", { type: null, quantity: 1 }],
    ["a null quantity", { type: "receipt", quantity: null }],
    ["a non-string type", { type: 1, quantity: 1 }],
    ["a quantity as a string", { type: "receipt", quantity: "1" }],
    ["a non-string note", { type: "receipt", quantity: 1, note: 42 }],
  ])("answers %s with invalid_request", async (_case, body) => {
    const { app, cookie, product } = await setup();

    const response = await recordMovement(app, cookie, product.id, body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it("answers malformed JSON with invalid_request", async () => {
    const { app, cookie, product } = await setup();

    const response = await request(app)
      .post(`/products/${product.id}/movements`)
      .set("Cookie", cookie)
      .type("json")
      .send('{"type": "receipt",');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it("ignores unknown fields", async () => {
    const { app, cookie, product, worker } = await setup();

    const response = await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 3,
      recordedAt: "2020-01-01T00:00:00.000Z",
      recordedBy: { id: 999, name: "Someone else", email: "x@example.com" },
      stockAfter: 100,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      stockAfter: 3,
      recordedAt: "2026-03-02T09:00:00.000Z",
      recordedBy: { id: worker.id, name: "Warehouse Worker" },
    });
  });

  it.each(["999", "0", "99999999999999999999"])(
    "answers the unknown Product id %s with not_found",
    async (id) => {
      const { app, cookie } = await setup();

      const response = await recordMovement(app, cookie, id, {
        type: "receipt",
        quantity: 1,
      });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "not_found" });
    },
  );

  it.each(["abc", "1.5", "-1", "1e2", "0x1", "%201"])(
    "answers the non-numeric Product id %j with invalid_request",
    async (id) => {
      const { app, cookie } = await setup();

      const response = await recordMovement(app, cookie, id, {
        type: "receipt",
        quantity: 1,
      });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );

  describe("error precedence", () => {
    it("answers a wrongly typed field before an unknown Product", async () => {
      const { app, cookie } = await setup();

      const response = await recordMovement(app, cookie, 999, {
        type: "receipt",
        quantity: "1",
      });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it("answers a non-numeric id before an invalid field", async () => {
      const { app, cookie } = await setup();

      const response = await recordMovement(app, cookie, "abc", {
        type: "adjustment",
        quantity: 1,
      });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it("answers an unknown Product before an invalid field", async () => {
      const { app, cookie } = await setup();

      const response = await recordMovement(app, cookie, 999, {
        type: "adjustment",
        quantity: 0,
      });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "not_found" });
    });

    it.each([
      ["invalid_type", { type: "adjustment" }],
      ["invalid_quantity", { quantity: 1.5 }],
      ["invalid_note", { note: "n".repeat(501) }],
    ])("answers %s before insufficient_stock", async (code, override) => {
      const { app, cookie, product } = await setup();

      const response = await recordMovement(app, cookie, product.id, {
        type: "write-off",
        quantity: 5,
        ...override,
      });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: code });
    });
  });
});

describe("Low stock", () => {
  it("follows the real Stock: Stock at the Reorder level is not Low stock, one below is", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie, {
      name: "Green mug",
      sku: "MUG-GREEN",
      reorderLevel: 5,
    });

    await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 5,
    });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 5,
      lowStock: false,
    });

    await recordMovement(app, cookie, product.id, {
      type: "write-off",
      quantity: 1,
    });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 4,
      lowStock: true,
    });
  });

  it("shows the real Stock and Low stock flag after a Product is changed", async () => {
    const { app, cookie, product } = await setup();
    await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 4,
    });

    const response = await request(app)
      .patch(`/products/${product.id}`)
      .set("Cookie", cookie)
      .send({ reorderLevel: 5 });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ stock: 4, lowStock: true });
  });
});

describe("the author of a Movement", () => {
  it("is still shown after an Admin deletes that User, and Movements keep working", async () => {
    const { app, cookie: workerCookie, product, worker } = await setup();
    const recorded = await recordMovement(app, workerCookie, product.id, {
      type: "receipt",
      quantity: 8,
    });
    expect(recorded.status).toBe(201);
    expect(recorded.body.recordedBy).toEqual({
      id: worker.id,
      name: "Warehouse Worker",
      email: "worker@example.com",
    });
    const adminCookie = await login(app, "admin@example.com");

    const deleted = await request(app)
      .delete(`/users/${worker.id}`)
      .set("Cookie", adminCookie);
    expect(deleted.status).toBe(204);

    // The Worker's Receipt is still counted: a Write-off of 3 leaves 5.
    // Reading its author back comes with the Movement history (ticket 03).
    const next = await recordMovement(app, adminCookie, product.id, {
      type: "write-off",
      quantity: 3,
    });
    expect(next.status).toBe(201);
    expect(next.body).toMatchObject({
      stockAfter: 5,
      recordedBy: { name: "Shop Admin", email: "admin@example.com" },
    });
    expect(await getProduct(app, adminCookie, product.id)).toMatchObject({
      stock: 5,
    });
  });
});

describe("access to Movements", () => {
  it.each(["worker@example.com", "admin@example.com"])(
    "lets %s record Movements",
    async (email) => {
      const { app, cookie: workerCookie, product } = await setup();
      const cookie = await login(app, email);

      const receipt = await recordMovement(app, cookie, product.id, {
        type: "receipt",
        quantity: 2,
      });
      const writeOff = await recordMovement(app, cookie, product.id, {
        type: "write-off",
        quantity: 1,
      });

      expect(receipt.status).toBe(201);
      expect(writeOff.status).toBe(201);
      expect(writeOff.body.recordedBy).toMatchObject({ email });
      expect(await getProduct(app, workerCookie, product.id)).toMatchObject({
        stock: 1,
      });
    },
  );

  it("answers an anonymous request with unauthenticated, recording nothing", async () => {
    const { app, cookie, product } = await setup();

    const response = await request(app)
      .post(`/products/${product.id}/movements`)
      .send({ type: "receipt", quantity: 1 });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthenticated" });
    expect(await getProduct(app, cookie, product.id)).toMatchObject({
      stock: 0,
    });
  });

  it.each(["put", "patch", "delete"] as const)(
    "has no way to %s a Movement",
    async (method) => {
      const { app, cookie, product } = await setup();
      const recorded = await recordMovement(app, cookie, product.id, {
        type: "receipt",
        quantity: 2,
      });

      for (const path of [
        `/products/${product.id}/movements/${recorded.body.id}`,
        `/products/${product.id}/movements`,
        `/movements/${recorded.body.id}`,
      ]) {
        const response = await request(app)
          [method](path)
          .set("Cookie", cookie)
          .send({ quantity: 1 });

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "not_found" });
      }
      expect(await getProduct(app, cookie, product.id)).toMatchObject({
        stock: 2,
      });
    },
  );
});
