import express, { type Express } from "express";
import { authenticate } from "./auth/middleware.js";
import type { Db } from "./db/client.js";
import { loginHandler, protectedAuthRouter } from "./routes/auth.js";
import { errorHandler, notFound } from "./routes/errors.js";
import { healthHandler } from "./routes/health.js";
import { productsRouter } from "./routes/products.js";
import { usersRouter } from "./routes/users.js";

export interface AppDeps {
  db: Db;
  /** Whether the session cookie gets the `Secure` attribute. Default `true`. */
  cookieSecure?: boolean;
  /** The current time. Default the system clock. */
  now?: () => Date;
}

/**
 * The one place where "public or protected" is decided (ADR 0003): only the
 * routes mounted before `authenticate` are public. Every router mounted after
 * it, including any added later, requires a Session.
 */
export function createApp({
  db,
  cookieSecure = true,
  now = () => new Date(),
}: AppDeps): Express {
  const app = express();

  // Public: GET /health and POST /auth/login only. Registered on the app, not
  // through Routers, so that other methods on these paths (OPTIONS included)
  // fall through to `authenticate`. HEAD /health is public too, on purpose:
  // Express serves it with the GET handler, and monitoring may use it.
  app.get("/health", healthHandler(db));
  app.post(
    "/auth/login",
    express.json(),
    loginHandler({ db, cookieSecure, now }),
  );

  app.use(authenticate(db, now));

  // Protected.
  app.use(express.json());
  app.use(protectedAuthRouter({ db, cookieSecure }));
  app.use(usersRouter({ db }));
  app.use(productsRouter({ db, now }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
