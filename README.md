# Inventory API

HTTP API for inventory management in a small shop. So far it has the database wiring, a health check, authentication of Users, User management by Admins and a catalogue of Products: every endpoint except the health check and login requires a Session ([ADR 0003](docs/adr/0003-deny-by-default-authentication.md)).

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

Every other endpoint needs a logged-in User, and there is no public registration. Create the first Admin from the command line (see [Creating Users from the command line](#creating-users-from-the-command-line)):

```sh
npm run user:create -- --email olena@example.com --name "Olena" --role admin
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
| `npm run user:create`  | Create a User from the command line, see below               |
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

A User can hold several Sessions at once, for example one per device. A successful login that carries a `session` cookie replaces that Session: the old token stops working, while the User's Sessions on other devices keep working. Every successful login also deletes all expired Sessions of all Users, so there is no background job to run.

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

### `POST /auth/logout`

Requires a Session. Ends the Session the request came with at once and clears the `session` cookie with the attributes it was set with. The User's other Sessions keep working.

- `204` with no body; the old token then gets `401 {"error":"unauthenticated"}`
- `401 {"error":"unauthenticated"}` without a valid Session (none, unknown, expired or already logged out)

```sh
curl -i -b cookies.txt -c cookies.txt -X POST http://localhost:3000/auth/logout
```

### Creating Users from the command line

```sh
npm run user:create -- --email <email> --name <name> [--role admin|worker]
```

Creates a User in the database at `DATABASE_PATH` (read from `.env` if it exists, like the server), with the same rules as the API: email, name, Role and password length (8 to 256 characters) are checked by the same Users module, and a taken email is refused in any letter case. Without `--role` the User is a Worker. Use it to create the first Admin, who can then log in and manage Users through the API.

The password is never an argument, so it does not end up in shell history or the process list:

- When stdin is a terminal, the command asks for it twice in a hidden prompt.
- Otherwise it reads the first line of stdin, for use in scripts.

```sh
# Interactive: asks for the password twice
npm run user:create -- --email olena@example.com --name "Olena" --role admin

# Scripted: password on stdin
printf '%s\n' "$ADMIN_PASSWORD" | npm run user:create -- --email olena@example.com --name "Olena" --role admin
```

On success it prints the created User, e.g. `Created Admin olena@example.com (id 1)`, and exits with `0`. On failure it prints a message to stderr and exits with:

- `1` for invalid input, a taken email, mismatched passwords or no password on stdin. No User is created.
- `2` for missing `--email` or `--name`, or any other argument, together with usage.
- `130` when the prompt is cancelled with Ctrl-C.

Then log in through the API with the new User and check who you are:

```sh
curl -i -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"olena@example.com","password":"<the password>"}' \
  http://localhost:3000/auth/login
curl -i -b cookies.txt http://localhost:3000/auth/me
```

## Managing Users

Only an Admin may list, add and delete Users; this is the only thing an Admin can do that a Worker cannot. Every endpoint in this section is Admin-only:

- `401 {"error":"unauthenticated"}` without a valid Session
- `403 {"error":"forbidden"}` for a Worker

The Role is the one stored for the User at the time of the request. Every other endpoint is open to any logged-in User. To make a new endpoint Admin-only, put `requireAdmin` (from `src/auth/middleware.ts`) before its handler, as `src/routes/users.ts` does.

### `GET /users`

Returns `200 [{"id", "email", "name", "role"}, ...]` with every User, oldest first. Password hashes are never included.

```sh
curl -i -b cookies.txt http://localhost:3000/users
```

### `POST /users`

Body `{"email": "...", "name": "...", "password": "...", "role": "admin" | "worker"}`. Creates the User with the same rules as the CLI. The new User can log in with that password at once. An Admin can create another Admin.

- `201 {"id", "email", "name", "role"}`, with the email trimmed and lower-cased and the name trimmed
- `400 {"error":"invalid_email"}`: not of the form `local@domain`, or contains whitespace
- `400 {"error":"invalid_name"}`: empty or longer than 100 characters after trimming
- `400 {"error":"invalid_role"}`: neither `admin` nor `worker`
- `400 {"error":"password_too_short"}` / `400 {"error":"password_too_long"}`: shorter than 8 or longer than 256 characters
- `409 {"error":"email_taken"}`: the email is already in use, in any letter case
- `400 {"error":"invalid_request"}`: malformed JSON, or a missing or non-string field

```sh
curl -i -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"taras@example.com","name":"Taras","password":"a long passphrase","role":"worker"}' \
  http://localhost:3000/users
```

### `DELETE /users/:id`

Deletes the User and ends all of their Sessions at once: their next request gets `401 {"error":"unauthenticated"}`, even if they are logged in right now. An Admin can delete another Admin.

- `204` with no body
- `400 {"error":"invalid_request"}`: the id is not a number (only decimal digits are accepted)
- `404 {"error":"not_found"}`: no User has this id
- `409 {"error":"cannot_delete_self"}`: the id is the Admin's own, so at least one Admin always remains

```sh
curl -i -b cookies.txt -X DELETE http://localhost:3000/users/2
```

## Stock keeping

The warehouse keeps a catalogue of Products, each with a name, a SKU and a Unit. Goods come in through a Receipt and leave through a Write-off, and a Product's Stock is its Receipts minus its Write-offs. See [`GLOSSARY.md`](GLOSSARY.md) for the terms. Every endpoint in this section is open to any logged-in User, Worker or Admin, and answers `401 {"error":"unauthenticated"}` without a valid Session.

A Product is shown as:

```json
{
  "id": 1,
  "name": "Blue mug",
  "sku": "MUG-BLUE",
  "unit": "pcs",
  "reorderLevel": 5,
  "stock": 0,
  "lowStock": true,
  "archived": false
}
```

- `unit` is always `pcs` (pieces), the only Unit.
- `reorderLevel` is `null` when the Product has no Reorder level.
- `stock` is the quantity in the warehouse right now: the Product's Receipts minus its Write-offs, never negative. It is 0 for a Product without Movements.
- `lowStock` is `true` when the Product is not Archived, has a Reorder level and its Stock is strictly below it. With Reorder level 5, Stock 5 is not Low stock and Stock 4 is. An Archived Product is never Low stock.
- `archived` is `true` for a Product the warehouse no longer keeps, see [Deleting and archiving Products](#deleting-and-archiving-products).

The fields of a Product follow these rules, both when it is created and when it is changed:

- `400 {"error":"invalid_name"}`: `name` is empty or longer than 100 characters after trimming
- `400 {"error":"invalid_sku"}`: `sku` is empty or longer than 50 characters after trimming, or has whitespace inside
- `400 {"error":"invalid_unit"}`: `unit` is anything but `pcs`
- `400 {"error":"invalid_reorder_level"}`: `reorderLevel` is neither `null` nor a whole number from 1 to 1,000,000
- `409 {"error":"sku_taken"}`: another Product has this SKU in any letter case. A Product's SKU can be changed to its own SKU in another letter case.
- `400 {"error":"invalid_request"}`: malformed JSON, a body that is not an object, or a field of the wrong JSON type (for example `reorderLevel` as a string). Unknown fields are ignored.

The name and SKU are trimmed, and the SKU is kept in the letter case given. A path id that is not plain decimal digits gives `400 {"error":"invalid_request"}`, and one no Product has gives `404 {"error":"not_found"}`. When several things are wrong, the first of these wins: `400 invalid_request`, `404 not_found`, a field's `400` code, `409 product_archived`, any other `409`.

### `POST /products`

Body `{"name": "...", "sku": "...", "unit"?: "pcs", "reorderLevel"?: <number> | null}`. `name` and `sku` are required. Without `unit` the Product is counted in pieces, and without `reorderLevel` it has no Reorder level.

- `201` with the Product: Stock 0, not Archived
- the field errors above; a missing `name` or `sku` gives `400 {"error":"invalid_request"}`. The SKU of an Archived Product stays taken.

```sh
curl -i -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"name":"Blue mug","sku":"MUG-BLUE","reorderLevel":5}' \
  http://localhost:3000/products
```

### `GET /products/:id`

- `200` with the Product, Archived or not
- `400 {"error":"invalid_request"}` / `404 {"error":"not_found"}` for a bad or unknown id

```sh
curl -i -b cookies.txt http://localhost:3000/products/1
```

### `PATCH /products/:id`

Body: any of `name`, `sku`, `unit` and `reorderLevel`, with the same rules as creation. A field left out stays as it is, `"reorderLevel": null` clears the Reorder level, and an empty object `{}` changes nothing. A refused change changes nothing at all.

- `200` with the updated Product
- the field errors above, and `400 {"error":"invalid_request"}` / `404 {"error":"not_found"}` for a bad or unknown id
- `409 {"error":"product_archived"}`: the Product is Archived and takes no edits, not even an empty `{}`. Unarchive it first.

```sh
curl -i -b cookies.txt -X PATCH -H 'Content-Type: application/json' \
  -d '{"name":"Big blue mug","reorderLevel":null}' \
  http://localhost:3000/products/1
```

### `POST /products/:id/movements`

Records a Movement of the Product: a Receipt (`"type": "receipt"`) adds its quantity to the Stock, and a Write-off (`"type": "write-off"`) takes it away, whatever the reason (sale, damage, own use). Body `{"type": "receipt" | "write-off", "quantity": <number>, "note"?: "..." | null}`.

The server stamps the Movement with the current time and with the logged-in User; neither can be set by the client. A Movement is shown as:

```json
{
  "id": 1,
  "productId": 1,
  "type": "receipt",
  "quantity": 10,
  "stockAfter": 10,
  "note": "Delivery 42",
  "recordedAt": "2026-03-02T09:00:00.000Z",
  "recordedBy": { "id": 2, "name": "Taras", "email": "taras@example.com" }
}
```

- `stockAfter` is the Product's Stock right after this Movement.
- `note` is trimmed, and `null` when there is none (left out, `null`, or empty after trimming).
- `recordedAt` is an ISO 8601 time.
- `recordedBy` is a copy of the User who recorded it, taken at that moment. It stays the same even after that User is deleted (ADR 0004).

Responses:

- `201` with the Movement
- `400 {"error":"invalid_type"}`: `type` is neither `receipt` nor `write-off`
- `400 {"error":"invalid_quantity"}`: `quantity` is not a whole number from 1 to 1,000,000
- `400 {"error":"invalid_note"}`: `note` is longer than 500 characters after trimming
- `409 {"error":"product_archived"}`: the Product is Archived and takes no Movements. Nothing is recorded. Unarchive it first.
- `409 {"error":"insufficient_stock"}`: a Write-off of more than the current Stock, including any Write-off on a Product with no Movements. Nothing is recorded. A Write-off of exactly the Stock is accepted and leaves Stock 0.
- `400 {"error":"invalid_request"}`: malformed JSON, a body that is not an object, a missing `type` or `quantity`, or a field of the wrong JSON type (for example `quantity` as a string); also a path id that is not plain decimal digits
- `404 {"error":"not_found"}`: no Product has this id

When several things are wrong, the first of these wins: `400 invalid_request`, `404 not_found`, a field's `400` code, `409 product_archived`, `409 insufficient_stock`.

```sh
curl -i -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"type":"receipt","quantity":10,"note":"Delivery 42"}' \
  http://localhost:3000/products/1/movements
```

#### Correcting a mistake

A Movement can never be changed or deleted, and there is no endpoint for it (ADR 0005). To correct a mistake, record the opposite Movement, with a note that explains it. For example, if a Receipt of 10 should have been 1, record a Write-off of 9:

```sh
curl -i -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"type":"write-off","quantity":9,"note":"Correction: delivery 42 was 1, not 10"}' \
  http://localhost:3000/products/1/movements
```

Correcting a Receipt whose goods were already written off can be refused with `insufficient_stock`. That is intended: Stock never goes negative.

### Pagination

Lists come one page at a time, chosen with two query parameters:

- `limit`: how many entries to return, a whole number from 1 to 200. Default 50.
- `offset`: how many entries to skip first, a whole number of at least 0. Default 0. An offset past the end gives an empty `items`.

Both accept only plain decimal digits. Any other value (`0` or `201` as the `limit`, a negative number, a fraction, text, an empty value, or a parameter given twice) gives `400 {"error":"invalid_request"}`.

The response is `200 {"items": [...], "total": N}`, where `total` counts every entry of the list, not only this page. For example, with 120 entries, `?limit=50&offset=100` returns the last 20, with `"total": 120`.

### `GET /products`

The Stock list: every Product that is not Archived, with its current Stock and Low stock flag, each shown as above. Products with Stock 0 are included. Paginated, see [Pagination](#pagination).

Sorted by name without regard to letter case, then by SKU without regard to letter case, then by id. Letter case is ignored beyond ASCII too, so `Блюдце` and `блюдце` sort together, as `Bowl` and `bowl` do. The id only keeps the order fixed when two Products have the same name and SKU apart from letter case.

Filters:

- `archived=true`: only the Archived Products, to find one again.
- `archived=false`, or left out: only the Products that are not Archived, the everyday Stock list.
- `lowStock=true`: only the Products that are Low stock, the ones to order again. An Archived Product is never Low stock, so `archived=true&lowStock=true` is always empty.
- `lowStock=false`: only the Products that are not Low stock, including those without a Reorder level.
- `lowStock` left out: both.

The two filters combine: `archived=false&lowStock=false` lists the Products in use that need no ordering. Each accepts exactly `true` or `false`.

- `200 {"items": [<Product>, ...], "total": N}`, where `total` counts every Product that matches both filters, not only this page
- `400 {"error":"invalid_request"}`: an `archived` or `lowStock` other than `true` or `false` (including another letter case or the filter given twice), or a bad `limit` or `offset`

```sh
curl -i -b cookies.txt 'http://localhost:3000/products?lowStock=true&limit=20'
curl -i -b cookies.txt 'http://localhost:3000/products?archived=true'
```

### `GET /products/:id/movements`

The Product's Movement history: its Movements, newest first, each shown as above with the Stock right after it and the User who recorded it. Paginated, see [Pagination](#pagination).

- `200 {"items": [<Movement>, ...], "total": N}`, Archived or not. A Product without Movements gives `{"items": [], "total": 0}`.
- `400 {"error":"invalid_request"}`: a bad `limit` or `offset`, or a path id that is not plain decimal digits
- `404 {"error":"not_found"}`: no Product has this id

A bad `limit` or `offset` is answered before an unknown Product.

```sh
curl -i -b cookies.txt 'http://localhost:3000/products/1/movements?limit=20&offset=20'
```

### Deleting and archiving Products

A Product with no Movements, for example one added by mistake, can be deleted. One with Movements cannot, because its history must never be lost (ADR 0006). Once its Stock is 0 it can be archived instead. An Archived Product:

- leaves the everyday Stock list, and is listed with `GET /products?archived=true`;
- takes no new Movements and no edits: both give `409 {"error":"product_archived"}`;
- is never Low stock;
- keeps its SKU taken, in any letter case;
- can still be read with `GET /products/:id`, together with its history at `GET /products/:id/movements`.

It can be unarchived, and then takes Movements and edits again.

On all three endpoints below, a path id that is not plain decimal digits gives `400 {"error":"invalid_request"}`, and one no Product has gives `404 {"error":"not_found"}`, before any `409`.

#### `DELETE /products/:id`

- `204` with no body. The Product is gone, Archived or not: `GET /products/:id` gives `404`, and its SKU can be used again.
- `409 {"error":"product_has_movements"}`: the Product has a Movement. Nothing changes. Archive it instead.

```sh
curl -i -b cookies.txt -X DELETE http://localhost:3000/products/1
```

#### `POST /products/:id/archive`

No body.

- `200` with the Product, now `"archived": true`. Archiving an Archived Product returns it unchanged.
- `409 {"error":"stock_not_zero"}`: the Product's Stock is not 0. Nothing changes. Write off what is left first.

```sh
curl -i -b cookies.txt -X POST http://localhost:3000/products/1/archive
```

#### `POST /products/:id/unarchive`

No body.

- `200` with the Product, now `"archived": false`. Unarchiving a Product that is not Archived returns it unchanged.

```sh
curl -i -b cookies.txt -X POST http://localhost:3000/products/1/unarchive
```

## Errors

Every error is JSON `{"error": "<code>"}`. An unexpected error gives `500 {"error":"internal_error"}`.

## Project layout

```
src/
  app.ts               createApp({ db, cookieSecure, now }): the Express app, without listening
  server.ts            entry point: config, database, listen
  cli/user-create.ts   npm run user:create: creates a User through the Users module
  config.ts            environment configuration
  users.ts             Users module: creating (with validation), listing and deleting Users, and checking credentials, shared by the API and the CLI
  stock-keeping.ts     Stock keeping module: creating (with validation), reading, listing (filtered and paged), changing, deleting, archiving and unarchiving Products, with their Stock and Low stock flag; recording and listing Movements
  auth/password.ts     scrypt password hashing
  auth/sessions.ts     Sessions: start one at login (replacing the browser's old one, deleting expired ones), look up by token, delete one
  auth/middleware.ts   deny-by-default authentication middleware and the requireAdmin guard
  db/client.ts         createDb(path): opens SQLite, registers unicode_lower for sorting and applies migrations
  db/schema.ts         Drizzle table definitions (users, sessions, products, movements)
  db/errors.ts         recognising database errors, such as a broken unique index
  routes/health.ts     GET /health
  routes/auth.ts       POST /auth/login, POST /auth/logout, GET /auth/me
  routes/users.ts      GET /users, POST /users, DELETE /users/:id (Admin-only)
  routes/products.ts   GET /products, POST /products, GET /products/:id, PATCH /products/:id, DELETE /products/:id, POST /products/:id/archive, POST /products/:id/unarchive, POST /products/:id/movements, GET /products/:id/movements
  routes/ids.ts        parsePathId: reads a numeric id in a path, shared by the routers
  routes/pagination.ts parsePagination: reads the limit and offset of a paginated list, shared by the list endpoints
  routes/errors.ts     JSON 404 and error handlers
drizzle/            generated SQL migrations
tests/              Vitest + supertest tests
```
