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

/** Records a Movement through the API. */
async function recordMovement(
  app: Express,
  cookie: string,
  productId: number,
  type: "receipt" | "write-off",
  quantity: number,
): Promise<void> {
  const response = await request(app)
    .post(`/products/${productId}/movements`)
    .set("Cookie", cookie)
    .send({ type, quantity });
  expect(response.status).toBe(201);
}

function getList(app: Express, cookie: string, query = "") {
  return request(app).get(`/products${query}`).set("Cookie", cookie);
}

describe("GET /products", () => {
  it("lists every Product with its Stock and Low stock flag, with the total", async () => {
    const { app, cookie } = await setup();
    const mug = await createProduct(app, cookie, {
      name: "Blue mug",
      sku: "MUG-BLUE",
      reorderLevel: 5,
    });
    const plate = await createProduct(app, cookie, {
      name: "Plate",
      sku: "PLATE",
    });
    await recordMovement(app, cookie, mug.id, "receipt", 10);
    await recordMovement(app, cookie, mug.id, "write-off", 7);
    await recordMovement(app, cookie, plate.id, "receipt", 4);
    await recordMovement(app, cookie, plate.id, "write-off", 4);

    const response = await getList(app, cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        {
          id: mug.id,
          name: "Blue mug",
          sku: "MUG-BLUE",
          unit: "pcs",
          reorderLevel: 5,
          stock: 3,
          lowStock: true,
          archived: false,
        },
        {
          id: plate.id,
          name: "Plate",
          sku: "PLATE",
          unit: "pcs",
          reorderLevel: null,
          stock: 0,
          lowStock: false,
          archived: false,
        },
      ],
      total: 2,
    });
  });
});

/** The SKUs of the listed Products, in order: each names one Product. */
function skus(body: { items: { sku: string }[] }): string[] {
  return body.items.map((p) => p.sku);
}

describe("the order of the Stock list", () => {
  it("sorts by name, then by SKU, both without regard to letter case", async () => {
    const { app, cookie } = await setup();
    for (const [name, sku] of [
      ["plate", "P-2"],
      ["Bowl", "b-2"],
      ["apron", "A-1"],
      ["Plate", "p-1"],
      ["bowl", "B-1"],
      ["Bowl", "B-3"],
      ["Zebra mug", "Z-1"],
    ]) {
      await createProduct(app, cookie, { name, sku });
    }

    const response = await getList(app, cookie);

    expect(skus(response.body)).toEqual([
      "A-1",
      "B-1",
      "b-2",
      "B-3",
      "p-1",
      "P-2",
      "Z-1",
    ]);
  });

  it("ignores letter case beyond ASCII too", async () => {
    const { app, cookie } = await setup();
    for (const [name, sku] of [
      ["чашка", "CUP"],
      ["Блюдце", "SAUCER"],
      ["банка", "JAR"],
      ["Ёмкость", "TANK"],
    ]) {
      await createProduct(app, cookie, { name, sku });
    }

    const response = await getList(app, cookie);

    // In Unicode order ё comes after every other Cyrillic lower-case letter.
    expect(skus(response.body)).toEqual(["JAR", "SAUCER", "CUP", "TANK"]);
  });

  it("orders Products with the same name by SKU, not by when they were added", async () => {
    const { app, cookie } = await setup();
    await createProduct(app, cookie, { name: "Mug", sku: "M-3" });
    await createProduct(app, cookie, { name: "MUG", sku: "m-1" });
    const renamed = await createProduct(app, cookie, {
      name: "Apron",
      sku: "M-2",
    });
    const response = await request(app)
      .patch(`/products/${renamed.id}`)
      .set("Cookie", cookie)
      .send({ name: "mug" });
    expect(response.status).toBe(200);

    const list = await getList(app, cookie);

    expect(skus(list.body)).toEqual(["m-1", "M-2", "M-3"]);
  });
});

/**
 * Creates Products around the Low stock boundary, each with Reorder level 5
 * unless it has none, and returns them by SKU.
 */
async function seedAroundReorderLevel(app: Express, cookie: string) {
  const products = [
    { name: "A at level", sku: "AT-LEVEL", reorderLevel: 5, stock: 5 },
    { name: "B one below", sku: "BELOW", reorderLevel: 5, stock: 4 },
    { name: "C above", sku: "ABOVE", reorderLevel: 5, stock: 6 },
    { name: "D empty", sku: "EMPTY", reorderLevel: 5, stock: 0 },
    { name: "E no level", sku: "NO-LEVEL", reorderLevel: null, stock: 0 },
  ];
  for (const { stock, ...body } of products) {
    const product = await createProduct(app, cookie, body);
    if (stock > 0)
      await recordMovement(app, cookie, product.id, "receipt", stock);
  }
}

describe("the lowStock filter", () => {
  it("lowStock=true keeps only Products with Stock below their Reorder level", async () => {
    const { app, cookie } = await setup();
    await seedAroundReorderLevel(app, cookie);

    const response = await getList(app, cookie, "?lowStock=true");

    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([
      expect.objectContaining({ sku: "BELOW", stock: 4, lowStock: true }),
      expect.objectContaining({ sku: "EMPTY", stock: 0, lowStock: true }),
    ]);
    expect(response.body.total).toBe(2);
  });

  it("lowStock=false keeps only the others, Stock at the Reorder level included", async () => {
    const { app, cookie } = await setup();
    await seedAroundReorderLevel(app, cookie);

    const response = await getList(app, cookie, "?lowStock=false");

    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([
      expect.objectContaining({ sku: "AT-LEVEL", stock: 5, lowStock: false }),
      expect.objectContaining({ sku: "ABOVE", stock: 6, lowStock: false }),
      expect.objectContaining({ sku: "NO-LEVEL", stock: 0, lowStock: false }),
    ]);
    expect(response.body.total).toBe(3);
  });

  it("without the filter lists every Product, each flagged", async () => {
    const { app, cookie } = await setup();
    await seedAroundReorderLevel(app, cookie);

    const response = await getList(app, cookie);

    expect(
      response.body.items.map((p: { sku: string; lowStock: boolean }) => [
        p.sku,
        p.lowStock,
      ]),
    ).toEqual([
      ["AT-LEVEL", false],
      ["BELOW", true],
      ["ABOVE", false],
      ["EMPTY", true],
      ["NO-LEVEL", false],
    ]);
    expect(response.body.total).toBe(5);
  });

  it.each([
    "TRUE",
    "1",
    "yes",
    "",
    "true&lowStock=true",
    "true&lowStock=false",
  ])("answers lowStock=%s with invalid_request", async (value) => {
    const { app, cookie } = await setup();
    await seedAroundReorderLevel(app, cookie);

    const response = await getList(app, cookie, `?lowStock=${value}`);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });
});

/** Creates this many Products named "Product 001" and so on, in name order. */
async function seedProducts(
  app: Express,
  cookie: string,
  count: number,
  reorderLevel: number | null = null,
): Promise<void> {
  for (let i = 1; i <= count; i++) {
    const n = String(i).padStart(3, "0");
    await createProduct(app, cookie, {
      name: `Product ${n}`,
      sku: `P-${n}`,
      reorderLevel,
    });
  }
}

describe("paging the Stock list", () => {
  it("pages through the Products that match a filter, with their total", async () => {
    const { app, cookie } = await setup();
    // Odd-numbered Products are Low stock: Reorder level 1 and Stock 0.
    for (let i = 1; i <= 7; i++) {
      const product = await createProduct(app, cookie, {
        name: `Product ${i}`,
        sku: `P-${i}`,
        reorderLevel: 1,
      });
      if (i % 2 === 0)
        await recordMovement(app, cookie, product.id, "receipt", 1);
    }

    const first = await getList(app, cookie, "?lowStock=true&limit=2");
    const second = await getList(
      app,
      cookie,
      "?lowStock=true&limit=2&offset=2",
    );
    const others = await getList(
      app,
      cookie,
      "?lowStock=false&limit=2&offset=2",
    );

    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      items: [
        expect.objectContaining({ sku: "P-1" }),
        expect.objectContaining({ sku: "P-3" }),
      ],
      total: 4,
    });
    expect(second.body).toEqual({
      items: [
        expect.objectContaining({ sku: "P-5" }),
        expect.objectContaining({ sku: "P-7" }),
      ],
      total: 4,
    });
    expect(others.body).toEqual({
      items: [expect.objectContaining({ sku: "P-6" })],
      total: 3,
    });
  });

  it("answers an offset past the end with no items and the right total", async () => {
    const { app, cookie } = await setup();
    await seedProducts(app, cookie, 3);

    for (const query of [
      "?offset=3",
      "?offset=1000",
      "?offset=9007199254740993",
      "?lowStock=false&offset=3",
    ]) {
      const response = await getList(app, cookie, query);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [], total: 3 });
    }
  });

  it("answers a filter nothing matches with no items and total 0", async () => {
    const { app, cookie } = await setup();
    await seedProducts(app, cookie, 2);

    const response = await getList(app, cookie, "?lowStock=true");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [], total: 0 });
  });

  it("returns 50 by default, and accepts a limit from 1 to 200", async () => {
    const { app, cookie } = await setup();
    await seedProducts(app, cookie, 201);

    const byDefault = await getList(app, cookie);
    const one = await getList(app, cookie, "?limit=1");
    const most = await getList(app, cookie, "?limit=200");

    expect(byDefault.body.items).toHaveLength(50);
    expect(byDefault.body.items[49].sku).toBe("P-050");
    expect(byDefault.body.total).toBe(201);
    expect(skus(one.body)).toEqual(["P-001"]);
    expect(most.body.items).toHaveLength(200);
    expect(most.body.items[199].sku).toBe("P-200");
  });

  it.each([
    ["limit=0"],
    ["limit=201"],
    ["limit=1.5"],
    ["limit=ten"],
    ["limit="],
    ["offset=-1"],
    ["offset=1.5"],
    ["offset=0&offset=1"],
    ["lowStock=true&limit=0"],
  ])("answers %s with invalid_request", async (query) => {
    const { app, cookie } = await setup();
    await seedProducts(app, cookie, 1);

    const response = await getList(app, cookie, `?${query}`);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });
});

describe("access to the Stock list", () => {
  it.each(["worker@example.com", "admin@example.com"])(
    "lets %s read it",
    async (email) => {
      const { app, cookie: workerCookie } = await setup();
      await seedProducts(app, workerCookie, 2);
      const cookie = await login(app, email);

      const response = await getList(app, cookie);

      expect(response.status).toBe(200);
      expect(skus(response.body)).toEqual(["P-001", "P-002"]);
      expect(response.body.total).toBe(2);
    },
  );

  it("answers an anonymous request with unauthenticated", async () => {
    const { app, cookie } = await setup();
    await seedProducts(app, cookie, 1);

    const response = await request(app).get("/products");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthenticated" });
  });
});
