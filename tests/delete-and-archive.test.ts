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
  body: object = { name: "Blue mug", sku: "MUG-BLUE" },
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

function getProduct(app: Express, cookie: string, id: number) {
  return request(app).get(`/products/${id}`).set("Cookie", cookie);
}

describe("DELETE /products/:id", () => {
  it("deletes a Product with no Movements, freeing its SKU", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);

    const response = await request(app)
      .delete(`/products/${product.id}`)
      .set("Cookie", cookie);

    expect(response.status).toBe(204);
    expect(response.text).toBe("");
    const read = await request(app)
      .get(`/products/${product.id}`)
      .set("Cookie", cookie);
    expect(read.status).toBe(404);
    expect(read.body).toEqual({ error: "not_found" });
    await createProduct(app, cookie, { name: "Red mug", sku: "mug-blue" });
  });

  it("refuses to delete a Product with Movements, leaving it as it was", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);
    await recordMovement(app, cookie, product.id, "receipt", 3);
    await recordMovement(app, cookie, product.id, "write-off", 3);

    const response = await request(app)
      .delete(`/products/${product.id}`)
      .set("Cookie", cookie);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "product_has_movements" });
    const read = await getProduct(app, cookie, product.id);
    expect(read.status).toBe(200);
    expect(read.body).toEqual(product);
    const history = await request(app)
      .get(`/products/${product.id}/movements`)
      .set("Cookie", cookie);
    expect(history.body.total).toBe(2);
  });
});

function archive(app: Express, cookie: string, id: number | string) {
  return request(app).post(`/products/${id}/archive`).set("Cookie", cookie);
}

function unarchive(app: Express, cookie: string, id: number | string) {
  return request(app).post(`/products/${id}/unarchive`).set("Cookie", cookie);
}

describe("POST /products/:id/archive", () => {
  it("archives a Product whose Stock is back to 0, keeping its history", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie, {
      name: "Blue mug",
      sku: "MUG-BLUE",
      reorderLevel: 5,
    });
    await recordMovement(app, cookie, product.id, "receipt", 4);
    await recordMovement(app, cookie, product.id, "write-off", 4);

    const response = await archive(app, cookie, product.id);

    const archived = {
      id: product.id,
      name: "Blue mug",
      sku: "MUG-BLUE",
      unit: "pcs",
      reorderLevel: 5,
      stock: 0,
      lowStock: false,
      archived: true,
    };
    expect(response.status).toBe(200);
    expect(response.body).toEqual(archived);
    const read = await getProduct(app, cookie, product.id);
    expect(read.status).toBe(200);
    expect(read.body).toEqual(archived);
    const history = await request(app)
      .get(`/products/${product.id}/movements`)
      .set("Cookie", cookie);
    expect(history.status).toBe(200);
    expect(history.body.items).toEqual([
      expect.objectContaining({ type: "write-off", stockAfter: 0 }),
      expect.objectContaining({ type: "receipt", stockAfter: 4 }),
    ]);
    expect(history.body.total).toBe(2);
  });

  it("archives a Product that never had Movements", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);

    const response = await archive(app, cookie, product.id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...product, archived: true });
  });

  it("refuses to archive a Product with Stock, leaving it as it was", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);
    await recordMovement(app, cookie, product.id, "receipt", 1);

    const response = await archive(app, cookie, product.id);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "stock_not_zero" });
    const read = await getProduct(app, cookie, product.id);
    expect(read.body).toEqual({ ...product, stock: 1, archived: false });
  });

  it("returns an Archived Product unchanged", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);
    const first = await archive(app, cookie, product.id);

    const second = await archive(app, cookie, product.id);

    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
  });
});

describe("POST /products/:id/unarchive", () => {
  it("unarchives a Product, which then takes Movements and edits again", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie, {
      name: "Blue mug",
      sku: "MUG-BLUE",
      reorderLevel: 5,
    });
    await archive(app, cookie, product.id);

    const response = await unarchive(app, cookie, product.id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...product,
      archived: false,
      lowStock: true,
    });
    const movement = await request(app)
      .post(`/products/${product.id}/movements`)
      .set("Cookie", cookie)
      .send({ type: "receipt", quantity: 2 });
    expect(movement.status).toBe(201);
    const edit = await request(app)
      .patch(`/products/${product.id}`)
      .set("Cookie", cookie)
      .send({ name: "Big blue mug" });
    expect(edit.status).toBe(200);
    expect(edit.body).toEqual({
      ...product,
      name: "Big blue mug",
      stock: 2,
      lowStock: true,
      archived: false,
    });
  });

  it("returns a Product that is not Archived unchanged", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);
    await recordMovement(app, cookie, product.id, "receipt", 3);

    const response = await unarchive(app, cookie, product.id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...product, stock: 3, archived: false });
  });
});

/** Creates a Product with Stock 0 and archives it. */
async function createArchivedProduct(
  app: Express,
  cookie: string,
  body?: object,
): Promise<{ id: number } & Record<string, unknown>> {
  const product = await createProduct(app, cookie, body);
  const response = await archive(app, cookie, product.id);
  expect(response.status).toBe(200);
  return response.body;
}

describe("an Archived Product", () => {
  it("takes no new Movements, recording nothing", async () => {
    const { app, cookie } = await setup();
    const product = await createArchivedProduct(app, cookie);

    const response = await request(app)
      .post(`/products/${product.id}/movements`)
      .set("Cookie", cookie)
      .send({ type: "receipt", quantity: 1 });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "product_archived" });
    const read = await getProduct(app, cookie, product.id);
    expect(read.body).toEqual(product);
    const history = await request(app)
      .get(`/products/${product.id}/movements`)
      .set("Cookie", cookie);
    expect(history.body).toEqual({ items: [], total: 0 });
  });

  it.each([{ name: "Renamed" }, { reorderLevel: null }, {}])(
    "takes no edits: %j",
    async (body) => {
      const { app, cookie } = await setup();
      const product = await createArchivedProduct(app, cookie, {
        name: "Blue mug",
        sku: "MUG-BLUE",
        reorderLevel: 5,
      });

      const response = await request(app)
        .patch(`/products/${product.id}`)
        .set("Cookie", cookie)
        .send(body);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "product_archived" });
      const read = await getProduct(app, cookie, product.id);
      expect(read.body).toEqual(product);
    },
  );

  describe("error precedence", () => {
    it.each([
      [{ type: "receipt" }, 400, "invalid_request"],
      [{ type: "receipt", quantity: "1" }, 400, "invalid_request"],
      [{ type: "return", quantity: 1 }, 400, "invalid_type"],
      [{ type: "receipt", quantity: 0 }, 400, "invalid_quantity"],
      [
        { type: "receipt", quantity: 1, note: "x".repeat(501) },
        400,
        "invalid_note",
      ],
      [{ type: "write-off", quantity: 1 }, 409, "product_archived"],
    ])("answers the Movement %j with %i %s", async (body, status, error) => {
      const { app, cookie } = await setup();
      const product = await createArchivedProduct(app, cookie);

      const response = await request(app)
        .post(`/products/${product.id}/movements`)
        .set("Cookie", cookie)
        .send(body);

      expect(response.status).toBe(status);
      expect(response.body).toEqual({ error });
    });

    it.each([
      [{ name: 1 }, 400, "invalid_request"],
      [{ name: " " }, 400, "invalid_name"],
      [{ sku: "A B" }, 400, "invalid_sku"],
      [{ unit: "kg" }, 400, "invalid_unit"],
      [{ reorderLevel: 0 }, 400, "invalid_reorder_level"],
      [{ sku: "PLATE" }, 409, "product_archived"],
    ])("answers the edit %j with %i %s", async (body, status, error) => {
      const { app, cookie } = await setup();
      await createProduct(app, cookie, { name: "Plate", sku: "PLATE" });
      const product = await createArchivedProduct(app, cookie);

      const response = await request(app)
        .patch(`/products/${product.id}`)
        .set("Cookie", cookie)
        .send(body);

      expect(response.status).toBe(status);
      expect(response.body).toEqual({ error });
    });

    it("answers malformed JSON before product_archived", async () => {
      const { app, cookie } = await setup();
      const product = await createArchivedProduct(app, cookie);

      for (const path of [
        `/products/${product.id}`,
        `/products/${product.id}/movements`,
      ]) {
        const response = await request(app)
          [path.endsWith("movements") ? "post" : "patch"](path)
          .set("Cookie", cookie)
          .type("json")
          .send("{");

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
      }
    });
  });
});

/** The SKUs of the listed Products, in order: each names one Product. */
function skus(body: { items: { sku: string }[] }): string[] {
  return body.items.map((p) => p.sku);
}

function getList(app: Express, cookie: string, query = "") {
  return request(app).get(`/products${query}`).set("Cookie", cookie);
}

/**
 * Creates two Archived and three other Products, all with Reorder level 5 and
 * Stock 0, so all Low stock unless Archived, except "STOCKED" with Stock 5.
 */
async function seedArchivedAndNot(app: Express, cookie: string) {
  await createArchivedProduct(app, cookie, {
    name: "A old",
    sku: "OLD-A",
    reorderLevel: 5,
  });
  await createProduct(app, cookie, {
    name: "B low",
    sku: "LOW-B",
    reorderLevel: 5,
  });
  const stocked = await createProduct(app, cookie, {
    name: "C stocked",
    sku: "STOCKED",
    reorderLevel: 5,
  });
  await recordMovement(app, cookie, stocked.id, "receipt", 5);
  await createArchivedProduct(app, cookie, {
    name: "D old",
    sku: "OLD-D",
    reorderLevel: 5,
  });
  await createProduct(app, cookie, {
    name: "E low",
    sku: "LOW-E",
    reorderLevel: 5,
  });
}

describe("the archived filter of the Stock list", () => {
  it.each(["", "?archived=false"])(
    "%s lists only the Products that are not Archived",
    async (query) => {
      const { app, cookie } = await setup();
      await seedArchivedAndNot(app, cookie);

      const response = await getList(app, cookie, query);

      expect(response.status).toBe(200);
      expect(skus(response.body)).toEqual(["LOW-B", "STOCKED", "LOW-E"]);
      expect(response.body.total).toBe(3);
    },
  );

  it("archived=true lists only the Archived Products, never Low stock", async () => {
    const { app, cookie } = await setup();
    await seedArchivedAndNot(app, cookie);

    const response = await getList(app, cookie, "?archived=true");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        expect.objectContaining({
          sku: "OLD-A",
          archived: true,
          lowStock: false,
        }),
        expect.objectContaining({
          sku: "OLD-D",
          archived: true,
          lowStock: false,
        }),
      ],
      total: 2,
    });
  });

  it.each([
    ["?lowStock=true", ["LOW-B", "LOW-E"], 2],
    ["?archived=false&lowStock=true", ["LOW-B", "LOW-E"], 2],
    ["?archived=false&lowStock=false", ["STOCKED"], 1],
    ["?archived=true&lowStock=true", [], 0],
    ["?archived=true&lowStock=false", ["OLD-A", "OLD-D"], 2],
    ["?archived=true&limit=1&offset=1", ["OLD-D"], 2],
    ["?lowStock=true&limit=1", ["LOW-B"], 2],
  ])("%s lists %j of %i", async (query, expected, total) => {
    const { app, cookie } = await setup();
    await seedArchivedAndNot(app, cookie);

    const response = await getList(app, cookie, query);

    expect(response.status).toBe(200);
    expect(skus(response.body)).toEqual(expected);
    expect(response.body.total).toBe(total);
  });

  it("moves a Product between the lists when it is archived and unarchived", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);

    await archive(app, cookie, product.id);
    const whileArchived = await getList(app, cookie);
    const archivedList = await getList(app, cookie, "?archived=true");
    await unarchive(app, cookie, product.id);
    const afterwards = await getList(app, cookie);

    expect(whileArchived.body).toEqual({ items: [], total: 0 });
    expect(skus(archivedList.body)).toEqual(["MUG-BLUE"]);
    expect(skus(afterwards.body)).toEqual(["MUG-BLUE"]);
  });

  it.each(["TRUE", "1", "", "true&archived=false"])(
    "answers archived=%s with invalid_request",
    async (value) => {
      const { app, cookie } = await setup();

      const response = await getList(app, cookie, `?archived=${value}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );
});

describe("the SKU of an Archived Product", () => {
  it.each(["MUG-BLUE", "mug-blue", " Mug-Blue "])(
    "stays taken for a new Product: %s",
    async (sku) => {
      const { app, cookie } = await setup();
      await createArchivedProduct(app, cookie);

      const response = await request(app)
        .post("/products")
        .set("Cookie", cookie)
        .send({ name: "Another mug", sku });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "sku_taken" });
    },
  );

  it.each(["MUG-BLUE", "mug-blue"])(
    "stays taken for a renamed Product: %s",
    async (sku) => {
      const { app, cookie } = await setup();
      await createArchivedProduct(app, cookie);
      const plate = await createProduct(app, cookie, {
        name: "Plate",
        sku: "PLATE",
      });

      const response = await request(app)
        .patch(`/products/${plate.id}`)
        .set("Cookie", cookie)
        .send({ sku });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "sku_taken" });
    },
  );
});

describe("deleting an Archived Product", () => {
  it("deletes one with no Movements, freeing its SKU", async () => {
    const { app, cookie } = await setup();
    const product = await createArchivedProduct(app, cookie);

    const response = await request(app)
      .delete(`/products/${product.id}`)
      .set("Cookie", cookie);

    expect(response.status).toBe(204);
    const read = await getProduct(app, cookie, product.id);
    expect(read.status).toBe(404);
    const list = await getList(app, cookie, "?archived=true");
    expect(list.body).toEqual({ items: [], total: 0 });
    await createProduct(app, cookie, { name: "New mug", sku: "MUG-BLUE" });
  });

  it("refuses one with Movements, leaving it Archived", async () => {
    const { app, cookie } = await setup();
    const product = await createProduct(app, cookie);
    await recordMovement(app, cookie, product.id, "receipt", 2);
    await recordMovement(app, cookie, product.id, "write-off", 2);
    const archived = await archive(app, cookie, product.id);

    const response = await request(app)
      .delete(`/products/${product.id}`)
      .set("Cookie", cookie);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "product_has_movements" });
    const read = await getProduct(app, cookie, product.id);
    expect(read.body).toEqual(archived.body);
  });
});

type Method = "post" | "delete";

/** Deleting, archiving and unarchiving, each with what a Worker gets on a fresh Product. */
const endpoints: [string, Method, (id: number | string) => string, number][] = [
  ["DELETE /products/:id", "delete", (id) => `/products/${id}`, 204],
  [
    "POST /products/:id/archive",
    "post",
    (id) => `/products/${id}/archive`,
    200,
  ],
  [
    "POST /products/:id/unarchive",
    "post",
    (id) => `/products/${id}/unarchive`,
    200,
  ],
];

describe("ids on deleting, archiving and unarchiving", () => {
  it.each(endpoints)(
    "%s answers an unknown id with not_found",
    async (_name, method, path) => {
      const { app, cookie } = await setup();
      const product = await createProduct(app, cookie);

      for (const id of [String(product.id + 1), "0", "99999999999999999999"]) {
        const response = await request(app)
          [method](path(id))
          .set("Cookie", cookie);

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "not_found" });
      }
    },
  );

  it.each(endpoints)(
    "%s answers an id that is not plain decimal digits with invalid_request",
    async (_name, method, path) => {
      const { app, cookie } = await setup();
      await createProduct(app, cookie);

      for (const id of ["abc", "1.5", "-1", "1e2", "0x1", "%201"]) {
        const response = await request(app)
          [method](path(id))
          .set("Cookie", cookie);

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
      }
    },
  );
});

describe("access to deleting, archiving and unarchiving", () => {
  it.each(["worker@example.com", "admin@example.com"])(
    "lets %s delete, archive and unarchive",
    async (email) => {
      const { app, cookie: workerCookie } = await setup();
      const cookie = await login(app, email);

      for (const [i, [, method, path, status]] of endpoints.entries()) {
        const product = await createProduct(app, workerCookie, {
          name: "Mug",
          sku: `MUG-${i}`,
        });

        const response = await request(app)
          [method](path(product.id))
          .set("Cookie", cookie);

        expect(response.status).toBe(status);
      }
      const product = await createArchivedProduct(app, workerCookie);
      const unarchived = await unarchive(app, cookie, product.id);
      expect(unarchived.body.archived).toBe(false);
    },
  );

  it.each(endpoints)(
    "answers an anonymous %s with unauthenticated, changing nothing",
    async (_name, method, path) => {
      const { app, cookie } = await setup();
      const product = await createProduct(app, cookie);

      const response = await request(app)[method](path(product.id));

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthenticated" });
      const read = await getProduct(app, cookie, product.id);
      expect(read.body).toEqual(product);
    },
  );
});
