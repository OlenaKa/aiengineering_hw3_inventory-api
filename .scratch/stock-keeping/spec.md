# Stock keeping: Products, Receipts, Write-offs and Stock

Status: ready-for-agent

## Problem Statement

The people who work in the shop's warehouse have no way to keep track of what is on the shelves. They cannot see how much of each Product is in the warehouse right now, they cannot tell which Products are running low and should be ordered again, and when a number looks wrong they cannot see what came in, what went out, and who recorded it. Nothing stops them from writing off goods that are not there.

## Solution

The API keeps a catalogue of Products, each with a name, a SKU and a Unit (pieces). Goods come into the warehouse through a Receipt and leave it through a Write-off. Every Movement records who recorded it and when, and it is never changed or removed: a mistake is corrected by recording the opposite Movement. A Product's Stock is its Receipts minus its Write-offs. It can never go negative, so a Write-off of more than is in Stock is refused.

Any logged-in User can see the current Stock of every Product, page by page, filtered to the Products that are Low stock (below their optional Reorder level) if they want. They can also see the full Movement history of one Product, newest first. A Product with no Movements can be deleted. One with a history is Archived instead once its Stock is zero: it leaves the everyday list, takes no new Movements, and can be unarchived later.

## User Stories

1. As a Worker, I want to add a Product with a name and a SKU, so that the warehouse can start keeping it.
2. As a Worker, I want a new Product to be counted in pieces without having to say so, so that adding a Product takes as little typing as possible.
3. As a Worker, I want a Product's SKU to be refused if another Product already has it in any letter case, so that every SKU points to exactly one Product.
4. As a Worker, I want the SKU of an Archived Product to stay taken, so that an old code is never reused for different goods and history stays unambiguous.
5. As a Worker, I want surrounding spaces in a name or SKU to be ignored, so that typing mistakes do not create look-alike Products.
6. As a Worker, I want a SKU with spaces inside it to be refused, so that SKUs stay easy to read and type.
7. As a Worker, I want a clear error when a name or SKU is empty or too long, so that I know what to fix.
8. As a Worker, I want a clear error when I give a Unit other than pieces, so that no Product is counted in a Unit the warehouse does not use.
9. As a Worker, I want to set an optional Reorder level on a Product, so that the API tells me when to order it again.
10. As a Worker, I want a Reorder level that is not a whole number of at least one to be refused, so that the Low stock flag always means something.
11. As a Worker, I want to change a Product's name, SKU or Reorder level, so that the catalogue stays correct when things change.
12. As a Worker, I want to clear a Product's Reorder level, so that a Product I no longer reorder stops being flagged.
13. As a Worker, I want a Product's Movement history to stay attached to it when I change its SKU, so that renaming codes never loses history.
14. As a Worker, I want to record a Receipt of a whole number of pieces, so that goods that arrive are added to Stock.
15. As a Worker, I want to record a Write-off of a whole number of pieces, whatever the reason (sale, damage, own use), so that goods that leave are taken out of Stock.
16. As a Worker, I want a Write-off of more than the current Stock to be refused, so that Stock is never negative.
17. As a Worker, I want a Write-off of exactly the current Stock to be accepted, so that I can empty a Product's Stock.
18. As a Worker, I want a quantity of zero, a negative quantity, a fraction or an absurdly large quantity to be refused, so that a typo never corrupts Stock.
19. As a Worker, I want to add an optional note to a Movement, so that I can explain a correction or an unusual Write-off.
20. As a Worker, I want a note that is too long to be refused, so that the history stays readable.
21. As a Worker, I want each Movement to be timestamped by the server when I record it, so that nobody can rewrite when things happened.
22. As a Worker, I want each Movement to show the User who recorded it, so that I know whom to ask about it.
23. As a Worker, I want to fix a mistaken Movement by recording the opposite Movement with a note, so that the mistake is corrected and the history still shows what happened.
24. As a Worker, I want there to be no way to edit or delete a Movement, so that the history can be trusted.
25. As a Worker, I want each Movement to show the Stock right after it, so that I can follow how Stock changed without adding things up myself.
26. As a Worker, I want to see the current Stock of every Product in one list, so that I know what is in the warehouse.
27. As a Worker, I want Products with zero Stock to appear in that list, so that I can see what has run out.
28. As a Worker, I want the list sorted by name, so that I can find a Product quickly.
29. As a Worker, I want the list to come in pages, with the total count, so that it stays fast and I know how many pages there are.
30. As a Worker, I want each Product in the list to say whether it is Low stock, so that I can see at a glance what needs ordering.
31. As a Worker, I want to list only the Products that are Low stock, so that I can prepare an order.
32. As a Worker, I want a Product without a Reorder level never to be Low stock, so that Products I do not reorder do not clutter the list.
33. As a Worker, I want to see one Product with its current Stock, so that I can check it without paging through the list.
34. As a Worker, I want to see the Movement history of one Product, newest first and page by page, so that I can find out why its Stock is what it is.
35. As a Worker, I want to delete a Product that has no Movements, so that a Product added by mistake disappears.
36. As a Worker, I want deleting a Product that has Movements to be refused, so that history is never lost.
37. As a Worker, I want to archive a Product the warehouse no longer keeps, once its Stock is zero, so that it leaves the everyday list but keeps its history.
38. As a Worker, I want archiving a Product that still has Stock to be refused, so that goods on the shelves never disappear from the list.
39. As a Worker, I want an Archived Product to refuse new Movements and edits, so that nobody records goods for a Product we no longer keep.
40. As a Worker, I want an Archived Product never to be Low stock, so that discontinued Products are not flagged for reordering.
41. As a Worker, I want to list the Archived Products, so that I can find one again.
42. As a Worker, I want to see an Archived Product and its history, so that old Movements stay explainable.
43. As a Worker, I want to unarchive a Product, so that the warehouse can start keeping it again.
44. As an Admin, I want to do everything a Worker can do with Products and Movements, so that I can help in the warehouse.
45. As an Admin, I want Movements recorded by a User I later delete to keep showing that User's name and email, so that offboarding someone never erases who did what.
46. As an anonymous client, I want every stock keeping endpoint to answer `401`, so that the warehouse data is only visible to Users.

## Implementation Decisions

### Roles

- Every endpoint here is open to any logged-in User, Worker or Admin, so none of them uses the Admin-only guard. They are mounted after the authentication middleware, so they are protected without anything else (ADR 0003). This matches the glossary: a Worker may do everything except manage Users.

### Modules

- **A new Stock keeping module**, the counterpart of the Users module. It owns every rule about Products and Movements: validation, SKU uniqueness, Stock, Low stock, archiving and deletion. It has an interface along the lines of: create Product, get Product, list Products (with filters and paging), update Product, delete Product, archive and unarchive Product, record Movement, list a Product's Movements (with paging). It reports a broken rule by throwing a typed error carrying one of the error codes below, as `UserError` does. The routes only parse the request shape, call the module and map codes to statuses.
- **A new products router** mounted in `createApp` after `authenticate`, beside the users router. It receives the database and the clock (`now`), because a Movement's time comes from the injected clock.
- **Schema**: two new tables in a newly generated migration.

### Schema

- `products`:
  - `id`: integer primary key.
  - `name`: text.
  - `sku`: text, stored as entered after trimming, unique without regard to letter case, enforced by a unique index on the case-folded value.
  - `unit`: text, constrained to `pcs`.
  - `reorder_level`: nullable integer, constrained to at least 1.
  - `archived_at`: nullable timestamp. Null means not Archived.
  - `created_at`: timestamp.
- `movements`:
  - `id`: integer primary key. Ids only increase, so newest first means descending id.
  - `product_id`: foreign key to `products`, restricting deletion (never cascading).
  - `type`: text, constrained to `receipt` or `write-off`.
  - `quantity`: integer, constrained to 1 to 1,000,000.
  - `stock_after`: integer, at least 0. The Product's Stock right after this Movement.
  - `note`: nullable text.
  - `recorded_at`: timestamp from the injected clock.
  - `recorded_by_user_id`, `recorded_by_name`, `recorded_by_email`: a snapshot of the User who recorded it (ADR 0004). The id is not a foreign key and may point to a User who no longer exists.
  - An index on `(product_id, id)`.
- There is no mutable stock column on `products`. Stock comes from the Movements (ADR 0005). Because Movements are only ever appended with the current time, the latest Movement's `stock_after` is the Product's Stock. A Product without Movements has Stock 0.
- Recording a Movement reads the current Stock, checks it and inserts the Movement with its `stock_after` in one database transaction. That makes the check and the insert atomic, so a Write-off can never take Stock below zero. With a single process and a synchronous driver (ADR 0001) this is enough.
- Deleting a User touches no Movement.

### Validation rules

- **name**: a string, trimmed, 1 to 100 characters, otherwise `invalid_name`.
- **sku**: a string, trimmed, 1 to 50 characters, no whitespace inside, otherwise `invalid_sku`. Another Product, Archived or not, with the same SKU in any letter case gives `sku_taken`. Changing a Product's SKU to its own SKU in another letter case is allowed.
- **unit**: optional, a string, default `pcs`. Anything but `pcs` gives `invalid_unit`.
- **reorderLevel**: optional, `null` (no Reorder level) or a JSON number that is a whole number from 1 to 1,000,000, otherwise `invalid_reorder_level`.
- **type**: `receipt` or `write-off`, otherwise `invalid_type`.
- **quantity**: a JSON number that is a whole number from 1 to 1,000,000, otherwise `invalid_quantity`.
- **note**: optional, `null` or a string, trimmed. Empty after trimming is stored as no note. Over 500 characters gives `invalid_note`.
- Malformed JSON, a body that is not an object, a missing required field, or a field of the wrong JSON type gives `400 invalid_request`. A string where a number is expected also counts as the wrong type. Unknown fields are ignored.
- A path id that is not plain decimal digits gives `400 invalid_request`. A well-formed id that no Product has, including one too large to be exact, gives `404 not_found`. This is the same as `DELETE /users/:id`.
- When several things are wrong, the first in this order wins:
  1. `400 invalid_request`
  2. `404 not_found`
  3. a field's `400` code
  4. `409 product_archived`
  5. any other `409`

### Low stock

- A Product is Low stock when it is not Archived, it has a Reorder level, and its Stock is strictly below that level.

### API contract

All bodies are JSON. Every error is `{"error": "<code>"}`.

**A Product** is shown as:

```
{"id", "name", "sku", "unit", "reorderLevel", "stock", "lowStock", "archived"}
```

- `reorderLevel` is `null` when the Product has none.
- `stock` is a whole number.
- `lowStock` and `archived` are booleans.

**A Movement** is shown as:

```
{"id", "productId", "type", "quantity", "stockAfter", "note", "recordedAt", "recordedBy": {"id", "name", "email"}}
```

- `note` is `null` when there is none.
- `recordedAt` is an ISO 8601 string.

**Pagination** works the same on both list endpoints:

- `limit`: a whole number from 1 to 200, default 50.
- `offset`: a whole number of at least 0, default 0.
- Any other value gives `400 invalid_request`.
- The response is `200 {"items": [...], "total": N}`, where `total` counts every match of the filters, not only this page.

**Endpoints:**

- `GET /products`
  - Lists Products with their Stock, sorted by name without regard to letter case, then by SKU without regard to letter case, then by id.
  - Shows only Products that are not Archived by default. `archived=true` shows only Archived Products.
  - `lowStock=true` keeps only Low stock Products.
  - Each filter accepts `true` or `false`. Any other value gives `400 invalid_request`.
  - Paginated.
- `POST /products`
  - Body: `{"name", "sku", "unit"?, "reorderLevel"?}`.
  - `201` with the Product: Stock 0, not Archived.
  - Errors: `400 invalid_name`, `invalid_sku`, `invalid_unit`, `invalid_reorder_level` or `invalid_request`; `409 sku_taken`.
- `GET /products/:id`
  - `200` with the Product, Archived or not.
  - Errors: `404 not_found`.
- `PATCH /products/:id`
  - Body: any of `name`, `sku`, `unit`, `reorderLevel`, with the same rules as creation. `reorderLevel: null` clears it. An empty object changes nothing.
  - `200` with the updated Product.
  - Errors: the creation errors, plus `404 not_found` and `409 product_archived`.
- `DELETE /products/:id`
  - `204`. A Product with no Movements can be deleted whether Archived or not.
  - Errors: `404 not_found`; `409 product_has_movements` when it has any Movement (ADR 0006).
- `POST /products/:id/archive`
  - `200` with the Product, now Archived. Archiving an Archived Product returns it unchanged.
  - Errors: `404 not_found`; `409 stock_not_zero` when its Stock is not zero.
- `POST /products/:id/unarchive`
  - `200` with the Product, no longer Archived. Unarchiving a Product that is not Archived returns it unchanged.
  - Errors: `404 not_found`.
- `POST /products/:id/movements`
  - Body: `{"type", "quantity", "note"?}`.
  - Records the Movement with the current time from the injected clock and a snapshot of the logged-in User.
  - `201` with the Movement.
  - Errors: `400 invalid_type`, `invalid_quantity`, `invalid_note` or `invalid_request`; `404 not_found`; `409 product_archived`; `409 insufficient_stock` when a Write-off's quantity exceeds the current Stock.
- `GET /products/:id/movements`
  - The Product's Movements, newest first, Archived or not.
  - Paginated.
  - Errors: `404 not_found`.
- There is no endpoint that edits or deletes a Movement (ADR 0005). `PATCH`, `PUT` and `DELETE` on a Movement path get the usual `404 not_found` for a logged-in User.

### Documentation

- `README.md` gets a "Stock keeping" section describing these endpoints in the same style as "Managing Users", and the project layout is updated.
- `GLOSSARY.md` and ADRs 0004 to 0006 already describe the domain and the decisions.

## Testing Decisions

- **One seam: the HTTP API.** Each test builds the app with `createApp` over a fresh in-memory database (`:memory:`) with an injected clock, seeds Users through the Users module, logs in and drives the endpoints with supertest. Every rule above, including Stock never going negative, Low stock, archiving, pagination and the author snapshot, is checked through the endpoints. There are no direct tests of the Stock keeping module.
- **Test only external behaviour.** Assert on status codes, response bodies and what later requests return, never on table contents or module internals. For example, check that a refused Write-off leaves Stock unchanged by reading the Product again, not by counting rows.
- Things to cover:
  - Every error code, and the precedence between them.
  - The boundaries:
    - a Write-off of exactly the Stock versus one more;
    - quantity 1 and 1,000,000 versus 0 and 1,000,001;
    - a fractional quantity;
    - a quantity sent as a string;
    - a name of 100 versus 101 characters;
    - a SKU of 50 versus 51 characters;
    - a note of 500 versus 501 characters;
    - Stock equal to the Reorder level (not Low stock) versus one below (Low stock).
  - SKU uniqueness across letter case and across Archived Products.
  - That `stockAfter` follows a sequence of Receipts and Write-offs.
  - That `recordedAt` comes from the injected clock.
  - That a Worker can use every endpoint.
  - That Movements still show the author's name and email after an Admin deletes that User.
  - Paging boundaries and `total` with filters.
  - That anonymous requests to these paths get `401`.
- **Prior art:** the user management tests (setup with `createApp` and in-memory SQLite, a `login` helper returning the cookie, an injected `now`) and the auth tests.

## Out of Scope

- Units other than pieces and fractional quantities.
- A separate adjustment Movement kind.
- Stocktaking and counting workflows.
- Editing, deleting or backdating Movements.
- Several warehouses or storage locations.
- Prices, stock valuation, suppliers and purchase orders.
- Notifications when a Product becomes Low stock.
- Searching Products by name or SKU.
- Recording who created or edited a Product. Only Movements have an author.
- Cursor-based pagination.
- Paging `GET /users`.
- Reports and exports.

## Further Notes

- ADRs 0004 (Movement keeps an author snapshot), 0005 (append-only Movements, Stock is their sum) and 0006 (Products with Movements are archived, not deleted) record the decisions behind this spec.
- Correcting a Receipt whose goods were already written off can be refused with `insufficient_stock`. That is intended (ADR 0005).
- Adding fractional Units later would change the types of quantities, `stock_after` and Reorder level, and the validation rules. It is deliberately not prepared for now.
