import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { createUser } from "../src/users.js";

const PASSWORD = "correct horse battery";

async function setup() {
  const db = createDb(":memory:");
  const app = createApp({
    db,
    cookieSecure: false,
    now: () => new Date("2026-03-02T09:00:00.000Z"),
  });
  await createUser(db, {
    email: "admin@example.com",
    name: "Shop Admin",
    password: PASSWORD,
    role: "admin",
  });
  await createUser(db, {
    email: "worker@example.com",
    name: "Warehouse Worker",
    password: PASSWORD,
    role: "worker",
  });
  const cookie = await login(app, "worker@example.com");
  return { app, cookie };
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

const newProduct = { name: "Blue mug", sku: "MUG-BLUE" };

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

describe("POST /products", () => {
  it("creates a Product in pieces, with Stock 0 and no Reorder level", async () => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send(newProduct);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(Number),
      name: "Blue mug",
      sku: "MUG-BLUE",
      unit: "pcs",
      reorderLevel: null,
      stock: 0,
      lowStock: false,
      archived: false,
    });
  });

  it("trims the name and SKU and keeps the SKU's letter case", async () => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ name: "  Blue mug \t", sku: " Mug-Blue  ", unit: "pcs" });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ name: "Blue mug", sku: "Mug-Blue" });
  });

  it("makes a Product with a Reorder level Low stock while its Stock is 0", async () => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ ...newProduct, reorderLevel: 1 });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      reorderLevel: 1,
      stock: 0,
      lowStock: true,
    });
  });

  it("accepts a Reorder level of null as no Reorder level", async () => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ ...newProduct, reorderLevel: null });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      reorderLevel: null,
      lowStock: false,
    });
  });

  it.each([
    ["a name of 100 characters", { name: "n".repeat(100) }],
    ["a SKU of 50 characters", { sku: "S".repeat(50) }],
    ["a Reorder level of 1", { reorderLevel: 1 }],
    ["a Reorder level of 1,000,000", { reorderLevel: 1_000_000 }],
  ])("accepts %s", async (_case, override) => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ ...newProduct, ...override });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject(override);
  });

  it.each([
    ["invalid_name", "an empty name", { name: "" }],
    ["invalid_name", "a name of only spaces", { name: "   " }],
    ["invalid_name", "a name of 101 characters", { name: "n".repeat(101) }],
    ["invalid_sku", "an empty SKU", { sku: "" }],
    ["invalid_sku", "a SKU of only spaces", { sku: "  " }],
    ["invalid_sku", "a SKU of 51 characters", { sku: "S".repeat(51) }],
    ["invalid_sku", "a SKU with a space inside", { sku: "MUG BLUE" }],
    ["invalid_sku", "a SKU with a tab inside", { sku: "MUG\tBLUE" }],
    ["invalid_unit", "a Unit of kg", { unit: "kg" }],
    ["invalid_unit", "a Unit of PCS", { unit: "PCS" }],
    ["invalid_unit", "an empty Unit", { unit: "" }],
    ["invalid_reorder_level", "a Reorder level of 0", { reorderLevel: 0 }],
    ["invalid_reorder_level", "a negative Reorder level", { reorderLevel: -1 }],
    [
      "invalid_reorder_level",
      "a fractional Reorder level",
      { reorderLevel: 1.5 },
    ],
    [
      "invalid_reorder_level",
      "a Reorder level of 1,000,001",
      { reorderLevel: 1_000_001 },
    ],
  ])("answers %s for %s", async (code, _case, override) => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ ...newProduct, ...override });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: code });
  });

  it.each(["MUG-BLUE", "mug-blue", " Mug-Blue "])(
    "answers the SKU %j, taken in some letter case, with 409 sku_taken",
    async (sku) => {
      const { app, cookie } = await setup();
      await createProduct(app, cookie, newProduct);

      const response = await request(app)
        .post("/products")
        .set("Cookie", cookie)
        .send({ name: "Another mug", sku });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "sku_taken" });
    },
  );

  it("answers an invalid field before a taken SKU", async () => {
    const { app, cookie } = await setup();
    await createProduct(app, cookie, newProduct);

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ ...newProduct, reorderLevel: 0 });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_reorder_level" });
  });

  it.each([
    ["no body", undefined],
    ["a missing name", { sku: "MUG-BLUE" }],
    ["a missing SKU", { name: "Blue mug" }],
    ["a non-string name", { ...newProduct, name: 42 }],
    ["a non-string SKU", { ...newProduct, sku: ["MUG-BLUE"] }],
    ["a non-string Unit", { ...newProduct, unit: 1 }],
    ["a null Unit", { ...newProduct, unit: null }],
    ["a Reorder level as a string", { ...newProduct, reorderLevel: "5" }],
    ["a Reorder level as a boolean", { ...newProduct, reorderLevel: true }],
    ["a JSON array", [newProduct]],
    ["a JSON string", "Blue mug"],
  ])("answers %s with invalid_request", async (_case, body) => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .type(body === undefined ? "text/plain" : "json")
      .send(JSON.stringify(body));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it("answers malformed JSON with invalid_request", async () => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .set("Content-Type", "application/json")
      .send('{"name": "Blue mug",');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it("answers a wrongly typed field before an invalid one", async () => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ name: "", sku: "MUG-BLUE", reorderLevel: "5" });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it("ignores unknown fields", async () => {
    const { app, cookie } = await setup();

    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ ...newProduct, stock: 5, archived: true, colour: "blue" });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ stock: 0, archived: false });
    expect(response.body).not.toHaveProperty("colour");
  });
});

describe("GET /products/:id", () => {
  it("returns the Product with its Stock", async () => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, {
      ...newProduct,
      reorderLevel: 3,
    });
    await createProduct(app, cookie, { name: "Red mug", sku: "MUG-RED" });

    const response = await request(app)
      .get(`/products/${created.id}`)
      .set("Cookie", cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: created.id,
      name: "Blue mug",
      sku: "MUG-BLUE",
      unit: "pcs",
      reorderLevel: 3,
      stock: 0,
      lowStock: true,
      archived: false,
    });
  });

  it.each(["999", "0", "99999999999999999999"])(
    "answers the unknown id %s with not_found",
    async (id) => {
      const { app, cookie } = await setup();
      await createProduct(app, cookie, newProduct);

      const response = await request(app)
        .get(`/products/${id}`)
        .set("Cookie", cookie);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "not_found" });
    },
  );

  it.each(["abc", "1.5", "-1", "1e2", "0x1", "%201"])(
    "answers the non-numeric id %j with invalid_request",
    async (id) => {
      const { app, cookie } = await setup();
      await createProduct(app, cookie, newProduct);

      const response = await request(app)
        .get(`/products/${id}`)
        .set("Cookie", cookie);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );
});

describe("PATCH /products/:id", () => {
  it("changes the fields given, trimmed, and keeps the others", async () => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, newProduct);

    const response = await request(app)
      .patch(`/products/${created.id}`)
      .set("Cookie", cookie)
      .send({ name: " Big blue mug ", reorderLevel: 5 });

    const expected = {
      id: created.id,
      name: "Big blue mug",
      sku: "MUG-BLUE",
      unit: "pcs",
      reorderLevel: 5,
      stock: 0,
      lowStock: true,
      archived: false,
    };
    expect(response.status).toBe(200);
    expect(response.body).toEqual(expected);
    const read = await request(app)
      .get(`/products/${created.id}`)
      .set("Cookie", cookie);
    expect(read.body).toEqual(expected);
  });

  it("changes the SKU, trimmed, and the Unit", async () => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, newProduct);

    const response = await request(app)
      .patch(`/products/${created.id}`)
      .set("Cookie", cookie)
      .send({ sku: " Mug-Navy ", unit: "pcs" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      name: "Blue mug",
      sku: "Mug-Navy",
      unit: "pcs",
    });
  });

  it("clears the Reorder level with null, so the Product is no longer Low stock", async () => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, {
      ...newProduct,
      reorderLevel: 5,
    });

    const response = await request(app)
      .patch(`/products/${created.id}`)
      .set("Cookie", cookie)
      .send({ reorderLevel: null });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      reorderLevel: null,
      lowStock: false,
    });
    const read = await request(app)
      .get(`/products/${created.id}`)
      .set("Cookie", cookie);
    expect(read.body).toMatchObject({ reorderLevel: null, lowStock: false });
  });

  it("changes nothing for an empty object", async () => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, {
      ...newProduct,
      reorderLevel: 5,
    });

    const response = await request(app)
      .patch(`/products/${created.id}`)
      .set("Cookie", cookie)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body).toEqual(created);
    const read = await request(app)
      .get(`/products/${created.id}`)
      .set("Cookie", cookie);
    expect(read.body).toEqual(created);
  });

  it("accepts the Product's own SKU in another letter case", async () => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, newProduct);

    const response = await request(app)
      .patch(`/products/${created.id}`)
      .set("Cookie", cookie)
      .send({ sku: "mug-blue" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ sku: "mug-blue" });
  });

  it.each(["MUG-RED", "mug-red"])(
    "answers another Product's SKU %j with 409 sku_taken and changes nothing",
    async (sku) => {
      const { app, cookie } = await setup();
      const created = await createProduct(app, cookie, newProduct);
      await createProduct(app, cookie, { name: "Red mug", sku: "MUG-RED" });

      const response = await request(app)
        .patch(`/products/${created.id}`)
        .set("Cookie", cookie)
        .send({ name: "Renamed", sku });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "sku_taken" });
      const read = await request(app)
        .get(`/products/${created.id}`)
        .set("Cookie", cookie);
      expect(read.body).toEqual(created);
    },
  );

  it.each([
    ["invalid_name", { name: " " }],
    ["invalid_name", { name: "n".repeat(101) }],
    ["invalid_sku", { sku: "" }],
    ["invalid_sku", { sku: "S".repeat(51) }],
    ["invalid_sku", { sku: "MUG BLUE" }],
    ["invalid_unit", { unit: "kg" }],
    ["invalid_reorder_level", { reorderLevel: 0 }],
    ["invalid_reorder_level", { reorderLevel: 2.5 }],
    ["invalid_reorder_level", { reorderLevel: 1_000_001 }],
  ])("answers %s for %j and changes nothing", async (code, changes) => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, newProduct);

    const response = await request(app)
      .patch(`/products/${created.id}`)
      .set("Cookie", cookie)
      .send({ name: "Renamed", ...changes });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: code });
    const read = await request(app)
      .get(`/products/${created.id}`)
      .set("Cookie", cookie);
    expect(read.body).toEqual(created);
  });

  it.each([
    ["no body", undefined],
    ["a non-string name", { name: 42 }],
    ["a null name", { name: null }],
    ["a null SKU", { sku: null }],
    ["a non-string Unit", { unit: ["pcs"] }],
    ["a Reorder level as a string", { reorderLevel: "5" }],
    ["a JSON array", []],
    ["a JSON number", 5],
  ])("answers %s with invalid_request", async (_case, body) => {
    const { app, cookie } = await setup();
    const created = await createProduct(app, cookie, newProduct);

    const response = await request(app)
      .patch(`/products/${created.id}`)
      .set("Cookie", cookie)
      .type(body === undefined ? "text/plain" : "json")
      .send(JSON.stringify(body));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it.each(["999", "99999999999999999999"])(
    "answers the unknown id %s with not_found",
    async (id) => {
      const { app, cookie } = await setup();

      const response = await request(app)
        .patch(`/products/${id}`)
        .set("Cookie", cookie)
        .send({ name: "Renamed" });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "not_found" });
    },
  );

  it.each(["abc", "1e2"])(
    "answers the non-numeric id %j with invalid_request",
    async (id) => {
      const { app, cookie } = await setup();

      const response = await request(app)
        .patch(`/products/${id}`)
        .set("Cookie", cookie)
        .send({ name: "Renamed" });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );

  describe("error precedence", () => {
    it("answers a wrongly typed field before an unknown id", async () => {
      const { app, cookie } = await setup();

      for (const id of ["999", "99999999999999999999"]) {
        const response = await request(app)
          .patch(`/products/${id}`)
          .set("Cookie", cookie)
          .send({ reorderLevel: "5" });

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
      }
    });

    it("answers an unknown id before an invalid field", async () => {
      const { app, cookie } = await setup();

      const response = await request(app)
        .patch("/products/999")
        .set("Cookie", cookie)
        .send({ name: "" });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "not_found" });
    });

    it("answers an invalid field before a taken SKU", async () => {
      const { app, cookie } = await setup();
      const created = await createProduct(app, cookie, newProduct);
      await createProduct(app, cookie, { name: "Red mug", sku: "MUG-RED" });

      const response = await request(app)
        .patch(`/products/${created.id}`)
        .set("Cookie", cookie)
        .send({ sku: "MUG-RED", reorderLevel: 0 });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_reorder_level" });
    });
  });
});

type Method = "get" | "post" | "patch";

// Each endpoint, with a request that succeeds for any logged-in User once the
// Product `productId` exists.
const endpoints: [
  string,
  Method,
  (productId: number) => string,
  number,
  object?,
][] = [
  [
    "POST /products",
    "post",
    () => "/products",
    201,
    { name: "Red mug", sku: "MUG-RED" },
  ],
  ["GET /products/:id", "get", (id) => `/products/${id}`, 200],
  [
    "PATCH /products/:id",
    "patch",
    (id) => `/products/${id}`,
    200,
    { name: "Renamed" },
  ],
  [
    "POST /products/:id/movements",
    "post",
    (id) => `/products/${id}/movements`,
    201,
    { type: "receipt", quantity: 1 },
  ],
];

describe("access to Products", () => {
  it.each(["worker@example.com", "admin@example.com"])(
    "lets %s use every endpoint",
    async (email) => {
      const { app, cookie: workerCookie } = await setup();
      const product = await createProduct(app, workerCookie, newProduct);
      const cookie = await login(app, email);

      for (const [, method, path, status, body] of endpoints) {
        const response = await request(app)
          [method](path(product.id))
          .set("Cookie", cookie)
          .send(body);

        expect(response.status).toBe(status);
      }
    },
  );

  it.each(endpoints)(
    "answers an anonymous %s with unauthenticated",
    async (_name, method, path, _status, body) => {
      const { app, cookie } = await setup();
      const product = await createProduct(app, cookie, newProduct);

      const response = await request(app)[method](path(product.id)).send(body);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthenticated" });
    },
  );

  it("answers an anonymous request before an invalid one", async () => {
    const { app } = await setup();

    const response = await request(app)
      .patch("/products/abc")
      .type("json")
      .send("{");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthenticated" });
  });
});
