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

/** Records a Movement through the API and returns it. */
async function recordMovement(
  app: Express,
  cookie: string,
  productId: number,
  body: object,
): Promise<{ id: number } & Record<string, unknown>> {
  const response = await request(app)
    .post(`/products/${productId}/movements`)
    .set("Cookie", cookie)
    .send(body);
  expect(response.status).toBe(201);
  return response.body;
}

/** Records this many Receipts of 1, so that Stock after the n-th is n. */
async function recordReceipts(
  app: Express,
  cookie: string,
  productId: number,
  count: number,
): Promise<void> {
  for (let i = 0; i < count; i++) {
    await recordMovement(app, cookie, productId, {
      type: "receipt",
      quantity: 1,
    });
  }
}

function getHistory(
  app: Express,
  cookie: string,
  productId: number | string,
  query = "",
) {
  return request(app)
    .get(`/products/${productId}/movements${query}`)
    .set("Cookie", cookie);
}

describe("GET /products/:id/movements", () => {
  it("lists the Product's Movements newest first, with the total", async () => {
    const { app, clock, cookie, product, worker } = await setup();
    clock.now = new Date("2026-03-02T09:00:00.000Z");
    await recordMovement(app, cookie, product.id, {
      type: "receipt",
      quantity: 10,
      note: "Delivery 42",
    });
    clock.now = new Date("2026-03-02T10:15:00.000Z");
    await recordMovement(app, cookie, product.id, {
      type: "write-off",
      quantity: 3,
    });

    const response = await getHistory(app, cookie, product.id);

    expect(response.status).toBe(200);
    const recordedBy = {
      id: worker.id,
      name: "Warehouse Worker",
      email: "worker@example.com",
    };
    expect(response.body).toEqual({
      items: [
        {
          id: expect.any(Number),
          productId: product.id,
          type: "write-off",
          quantity: 3,
          stockAfter: 7,
          note: null,
          recordedAt: "2026-03-02T10:15:00.000Z",
          recordedBy,
        },
        {
          id: expect.any(Number),
          productId: product.id,
          type: "receipt",
          quantity: 10,
          stockAfter: 10,
          note: "Delivery 42",
          recordedAt: "2026-03-02T09:00:00.000Z",
          recordedBy,
        },
      ],
      total: 2,
    });
  });

  it("answers a Product without Movements with an empty list", async () => {
    const { app, cookie, product } = await setup();

    const response = await getHistory(app, cookie, product.id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [], total: 0 });
  });

  it("includes only the requested Product's Movements", async () => {
    const { app, cookie, product } = await setup();
    const other = await createProduct(app, cookie, {
      name: "Red mug",
      sku: "MUG-RED",
    });
    await recordReceipts(app, cookie, other.id, 2);
    await recordReceipts(app, cookie, product.id, 1);
    await recordReceipts(app, cookie, other.id, 1);

    const response = await getHistory(app, cookie, product.id);
    const otherResponse = await getHistory(app, cookie, other.id);

    expect(response.body.total).toBe(1);
    expect(response.body.items).toEqual([
      expect.objectContaining({ productId: product.id, stockAfter: 1 }),
    ]);
    expect(otherResponse.body.total).toBe(3);
    expect(
      otherResponse.body.items.map(
        (m: { productId: number; stockAfter: number }) => [
          m.productId,
          m.stockAfter,
        ],
      ),
    ).toEqual([
      [other.id, 3],
      [other.id, 2],
      [other.id, 1],
    ]);
  });
});

/** The Stock after each listed Movement: with Receipts of 1, it names the Movement. */
function stockAfters(body: { items: { stockAfter: number }[] }): number[] {
  return body.items.map((m) => m.stockAfter);
}

describe("paging the Movement history", () => {
  it("pages through more Movements than one page holds, newest first", async () => {
    const { app, cookie, product } = await setup();
    await recordReceipts(app, cookie, product.id, 5);

    const first = await getHistory(app, cookie, product.id, "?limit=2");
    const second = await getHistory(
      app,
      cookie,
      product.id,
      "?limit=2&offset=2",
    );
    const last = await getHistory(app, cookie, product.id, "?limit=2&offset=4");

    expect(first.status).toBe(200);
    expect(stockAfters(first.body)).toEqual([5, 4]);
    expect(first.body.total).toBe(5);
    expect(stockAfters(second.body)).toEqual([3, 2]);
    expect(second.body.total).toBe(5);
    expect(stockAfters(last.body)).toEqual([1]);
    expect(last.body.total).toBe(5);
  });

  it("answers an offset past the end with no items and the right total", async () => {
    const { app, cookie, product } = await setup();
    await recordReceipts(app, cookie, product.id, 3);

    for (const offset of ["3", "4", "1000", "9007199254740993"]) {
      const response = await getHistory(
        app,
        cookie,
        product.id,
        `?offset=${offset}`,
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [], total: 3 });
    }
  });

  it("returns 50 by default, and accepts a limit from 1 to 200", async () => {
    const { app, cookie, product } = await setup();
    await recordReceipts(app, cookie, product.id, 201);

    const byDefault = await getHistory(app, cookie, product.id);
    const one = await getHistory(app, cookie, product.id, "?limit=1");
    const most = await getHistory(app, cookie, product.id, "?limit=200");
    const zeroOffset = await getHistory(app, cookie, product.id, "?offset=0");

    expect(byDefault.body.items).toHaveLength(50);
    expect(byDefault.body.items[0].stockAfter).toBe(201);
    expect(byDefault.body.items[49].stockAfter).toBe(152);
    expect(byDefault.body.total).toBe(201);
    expect(stockAfters(one.body)).toEqual([201]);
    expect(most.body.items).toHaveLength(200);
    expect(most.body.items[199].stockAfter).toBe(2);
    expect(stockAfters(zeroOffset.body)).toEqual(stockAfters(byDefault.body));
  });
});

describe("refused Movement history requests", () => {
  it.each([
    ["limit=0"],
    ["limit=201"],
    ["limit=1.5"],
    ["limit=-1"],
    ["limit=ten"],
    ["limit="],
    ["limit=1e1"],
    ["limit=%201"],
    ["limit=1&limit=2"],
    ["offset=-1"],
    ["offset=1.5"],
    ["offset=one"],
    ["offset="],
    ["offset=0x1"],
    ["offset=0&offset=1"],
  ])("answers %s with invalid_request", async (query) => {
    const { app, cookie, product } = await setup();
    await recordReceipts(app, cookie, product.id, 1);

    const response = await getHistory(app, cookie, product.id, `?${query}`);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
  });

  it.each(["abc", "1.5", "-1", "0x1", "1e2", "%201"])(
    "answers the path id %s with invalid_request",
    async (id) => {
      const { app, cookie } = await setup();

      const response = await getHistory(app, cookie, id);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );

  it.each(["999", "99999999999999999999"])(
    "answers the unknown Product %s with not_found",
    async (id) => {
      const { app, cookie } = await setup();

      const response = await getHistory(app, cookie, id);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "not_found" });
    },
  );

  it.each(["limit=0", "offset=-1"])(
    "answers %s before an unknown Product",
    async (query) => {
      const { app, cookie } = await setup();

      const response = await getHistory(app, cookie, 999, `?${query}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );
});

describe("access to the Movement history", () => {
  it.each(["worker@example.com", "admin@example.com"])(
    "lets %s read it",
    async (email) => {
      const { app, cookie: workerCookie, product } = await setup();
      await recordReceipts(app, workerCookie, product.id, 2);
      const cookie = await login(app, email);

      const response = await getHistory(app, cookie, product.id);

      expect(response.status).toBe(200);
      expect(stockAfters(response.body)).toEqual([2, 1]);
    },
  );

  it("answers an anonymous request with unauthenticated", async () => {
    const { app, cookie, product } = await setup();
    await recordReceipts(app, cookie, product.id, 1);

    const response = await request(app).get(
      `/products/${product.id}/movements`,
    );

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthenticated" });
  });
});
