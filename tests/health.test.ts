import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";

describe("GET /health", () => {
  it("responds 200 when the server and database are up", async () => {
    const db = createDb(":memory:");
    const app = createApp({ db });

    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", database: "ok" });
  });

  it("responds 503 when the database is unreachable", async () => {
    const db = createDb(":memory:");
    const app = createApp({ db });
    db.$client.close();

    const response = await request(app).get("/health");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "error", database: "error" });
  });
});
