# Inventory API

HTTP API for inventory management in a small shop. So far it has the database wiring, a health check and authentication of Users: every endpoint except the health check and login requires a Session ([ADR 0003](docs/adr/0003-deny-by-default-authentication.md)).

## Stack

- Node.js 24+, TypeScript (ESM)
- Express
- Drizzle ORM with SQLite in a file (`better-sqlite3`), see [ADR 0001](docs/adr/0001-sqlite-file-with-better-sqlite3.md)
- Vitest + supertest, ESLint, Prettier

## Getting started

```sh
npm install
cp .env.example .env   # optional; defaults are used otherwise
npm run dev
```

Then check that the server is up:

```sh
curl -i http://localhost:3000/health
```

## Configuration

Environment variables, read from `.env` if it exists:

| Variable        | Default               | Description                                                                                                                                              |
| --------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`          | `3000`                | Port the HTTP server binds to                                                                                                                            |
| `DATABASE_PATH` | `./data/inventory.db` | Path to the SQLite file                                                                                                                                  |
| `COOKIE_SECURE` | `true`                | Whether the `session` cookie gets `Secure` (sent over HTTPS only). Anything but `false` means `true`. `.env.example` sets `false` for `http://localhost` |

## Scripts

| Script                 | What it does                                                 |
| ---------------------- | ------------------------------------------------------------ |
| `npm run dev`          | Start the server with reload on change                       |
| `npm run build`        | Compile TypeScript to `dist/`                                |
| `npm start`            | Run the compiled server                                      |
| `npm test`             | Run the test suite                                           |
| `npm run typecheck`    | Type-check without emitting                                  |
| `npm run lint`         | Lint with ESLint                                             |
| `npm run format`       | Format with Prettier                                         |
| `npm run format:check` | Check formatting                                             |
| `npm run db:generate`  | Generate a migration from `src/db/schema.ts` into `drizzle/` |
| `npm run check`        | typecheck + lint + format:check + test                       |

## Database migrations

Tables are defined in `src/db/schema.ts`. After changing it, run `npm run db:generate` and commit the new files in `drizzle/`. Pending migrations are applied automatically whenever the database is opened (on server start and in each test).

## Health check

`GET /health` runs `SELECT 1` against the database.

- `200 {"status":"ok","database":"ok"}` when the server and database are up
- `503 {"status":"error","database":"error"}` when the database is unreachable

## Authentication

A User logs in with email and password and gets a Session that lasts seven days from login and is never extended ([ADR 0002](docs/adr/0002-opaque-database-sessions.md)). The client keeps it in the `session` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800`, and `Secure` unless `COOKIE_SECURE=false`). Only the SHA-256 hash of the token is stored in the database.

Without a valid Session only `GET /health` and `POST /auth/login` answer. Every other request, including one to a path that does not exist and any endpoint added later, gets `401 {"error":"unauthenticated"}`. A logged-in User gets `404 {"error":"not_found"}` for an unknown path.

### `POST /auth/login`

Public. Body `{"email": "...", "password": "..."}`. The email is matched in any letter case and with surrounding spaces ignored.

- `200 {"id", "email", "name", "role"}` and sets the `session` cookie
- `401 {"error":"invalid_credentials"}` for an unknown email or a wrong password (indistinguishable, in timing too), no cookie
- `400 {"error":"invalid_request"}` for malformed JSON or a missing or non-string field

```sh
curl -i -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"olena@example.com","password":"correct horse"}' \
  http://localhost:3000/auth/login
```

### `GET /auth/me`

Requires a Session. Returns `200 {"id", "email", "name", "role"}` for the logged-in User, with the Role as stored right now, or `401 {"error":"unauthenticated"}` without a valid Session (none, unknown, or expired).

```sh
curl -i -b cookies.txt http://localhost:3000/auth/me
```

### Errors

Every error is JSON `{"error": "<code>"}`. An unexpected error gives `500 {"error":"internal_error"}`.

## Project layout

```
src/
  app.ts               createApp({ db, cookieSecure, now }): the Express app, without listening
  server.ts            entry point: config, database, listen
  config.ts            environment configuration
  users.ts             Users module: creating Users (with validation) and checking credentials
  auth/password.ts     scrypt password hashing
  auth/sessions.ts     Sessions: create, look up by token
  auth/middleware.ts   deny-by-default authentication middleware
  db/client.ts         createDb(path): opens SQLite and applies migrations
  db/schema.ts         Drizzle table definitions (users, sessions)
  routes/health.ts     GET /health
  routes/auth.ts       POST /auth/login, GET /auth/me
  routes/errors.ts     JSON 404 and error handlers
drizzle/            generated SQL migrations
tests/              Vitest + supertest tests
```
