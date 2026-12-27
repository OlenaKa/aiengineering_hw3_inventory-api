# Inventory API

HTTP API for inventory management in a small shop. This is the project skeleton: it has the structure, database wiring, automated tests and a health check, but no business endpoints yet.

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

| Variable        | Default               | Description                   |
| --------------- | --------------------- | ----------------------------- |
| `PORT`          | `3000`                | Port the HTTP server binds to |
| `DATABASE_PATH` | `./data/inventory.db` | Path to the SQLite file       |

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

## Project layout

```
src/
  app.ts            createApp({ db }): the Express app, without listening
  server.ts         entry point: config, database, listen
  config.ts         environment configuration
  db/client.ts      createDb(path): opens SQLite and applies migrations
  db/schema.ts      Drizzle table definitions
  routes/health.ts  GET /health
drizzle/            generated SQL migrations
tests/              Vitest + supertest tests
```
