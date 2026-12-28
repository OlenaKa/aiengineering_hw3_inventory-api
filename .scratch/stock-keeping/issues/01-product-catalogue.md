# 01: Create, view and edit Products

Status: ready-for-agent

Spec: `.scratch/stock-keeping/spec.md`

**What to build:** Any logged-in User can add a Product with a name, a SKU, a Unit (pieces only, the default) and an optional Reorder level. They can see one Product by id and change its name, SKU, Unit or Reorder level. A SKU is unique among all Products without regard to letter case. Every rule is enforced with a precise error code. Stock is always 0 until Movements exist (ticket 02), but a Product is already shown with its Stock and Low stock flag.

This ticket introduces the `products` table and the Stock keeping module, the counterpart of the Users module. The module owns the Product rules and throws a typed error with a code. It also adds a products router mounted after `authenticate`, with access to the database and the injected clock. As a prefactor, the parsing of a numeric path id now inside `DELETE /users/:id` (plain decimal digits, otherwise `400 invalid_request`; too large to be exact means `404 not_found`) is extracted into a shared helper, and both routers use it. See the spec's Implementation Decisions.

**Blocked by:** None (can start immediately).

- [ ] The id-parsing prefactor changes no behaviour of `DELETE /users/:id`, and its existing tests still pass.
- [ ] A generated migration adds the `products` table:
  - `unit` is constrained to `pcs`;
  - `reorder_level` is null or at least 1;
  - `archived_at` is nullable, for ticket 05;
  - `sku` is unique without regard to letter case.
- [ ] `POST /products` with `{"name", "sku", "unit"?, "reorderLevel"?}` returns `201 {"id", "name", "sku", "unit", "reorderLevel", "stock", "lowStock", "archived"}`, with:
  - name and SKU trimmed;
  - the SKU kept in the letter case given;
  - `unit` `pcs` when omitted;
  - `reorderLevel` `null` when omitted;
  - `stock` 0;
  - `archived` false.
- [ ] `lowStock` is true exactly when the Product has a Reorder level and its Stock is strictly below it. With Stock 0, any Product with a Reorder level is Low stock.
- [ ] Validation errors:
  - `400 invalid_name`: empty, or over 100 characters, after trimming (100 is accepted);
  - `400 invalid_sku`: empty, or over 50 characters, after trimming (50 is accepted), or whitespace inside;
  - `400 invalid_unit`: anything but `pcs`;
  - `400 invalid_reorder_level`: not a whole number from 1 to 1,000,000, so 0, a fraction or 1,000,001 is refused;
  - `409 sku_taken`: another Product's SKU in any letter case.
- [ ] Malformed JSON, a non-object body, a missing `name` or `sku`, or a field of the wrong JSON type (for example `reorderLevel` as a string) gives `400 invalid_request`. Unknown fields are ignored.
- [ ] `GET /products/:id` returns `200` with the Product. Errors:
  - `400 invalid_request` for an id that is not plain decimal digits;
  - `404 not_found` for an id no Product has.
- [ ] `PATCH /products/:id`:
  - accepts any of `name`, `sku`, `unit`, `reorderLevel`, with the same rules and codes as creation;
  - `reorderLevel: null` clears the Reorder level;
  - an empty object changes nothing;
  - returns `200` with the updated Product.
- [ ] Changing a Product's SKU to its own SKU in another letter case is accepted. Changing it to another Product's SKU gives `409 sku_taken`.
- [ ] Error precedence:
  1. `400 invalid_request`
  2. `404 not_found`
  3. a field's `400` code
  4. `409`
- [ ] A Worker and an Admin can both use every endpoint here. An anonymous request gets `401 unauthenticated`.
- [ ] All of the above is tested through the HTTP API with `createApp` over an in-memory database, like the user management tests.
- [ ] `README.md` gets a "Stock keeping" section for these endpoints, and the project layout lists the new module and router.
