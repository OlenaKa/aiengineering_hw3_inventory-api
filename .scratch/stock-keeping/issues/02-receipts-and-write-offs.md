# 02: Record Receipts and Write-offs, with Stock

Status: ready-for-agent

Spec: `.scratch/stock-keeping/spec.md`

**What to build:** Any logged-in User can record a Receipt or a Write-off of a whole number of pieces for a Product, with an optional note. The server stamps the Movement with the current time and with the name and email of the User who recorded it. It also records the Stock right after the Movement. A Write-off of more than the current Stock is refused, so Stock never goes negative. The Product then shows its real Stock and Low stock flag. A Movement can never be edited or deleted. A mistake is corrected by recording the opposite Movement (ADR 0005). Deleting a User leaves their Movements, and the author shown on them, untouched (ADR 0004).

This ticket introduces the `movements` table. Products get their Stock from their latest Movement's `stock_after`, or 0 without Movements. There is no stock column on `products`. See the spec's Schema section.

**Blocked by:** 01 (Create, view and edit Products).

- [ ] A generated migration adds the `movements` table:
  - `product_id` is a foreign key to `products` that restricts deletion;
  - `type` is constrained to `receipt` or `write-off`;
  - `quantity` is constrained to 1 to 1,000,000;
  - `stock_after` is at least 0;
  - `note` is nullable;
  - `recorded_at` is a timestamp;
  - the author snapshot is `recorded_by_user_id` (no foreign key), `recorded_by_name` and `recorded_by_email`;
  - there is an index on `(product_id, id)`.
- [ ] `POST /products/:id/movements` with `{"type", "quantity", "note"?}` returns `201 {"id", "productId", "type", "quantity", "stockAfter", "note", "recordedAt", "recordedBy": {"id", "name", "email"}}`, where:
  - `recordedAt` is the injected clock's time as an ISO 8601 string;
  - `recordedBy` is the logged-in User.
- [ ] A Receipt adds its quantity to Stock and a Write-off subtracts it. After a sequence of Movements, each Movement's `stockAfter` and the Product's `stock` from `GET /products/:id` match the running total.
- [ ] A Write-off of exactly the current Stock is accepted and leaves Stock 0.
- [ ] A Write-off of more than the current Stock gives `409 insufficient_stock`, records nothing and leaves Stock unchanged. A Write-off on a Product with no Movements also gives `insufficient_stock`.
- [ ] Reading the current Stock, checking it and inserting the Movement happen in one database transaction.
- [ ] `lowStock` on the Product follows its real Stock. With Reorder level 5:
  - Stock 5 is not Low stock;
  - Stock 4 is Low stock.
- [ ] Validation errors:
  - `400 invalid_type`: anything but `receipt` or `write-off`;
  - `400 invalid_quantity`: 0, a negative number, a fraction or 1,000,001 (1 and 1,000,000 are accepted);
  - `400 invalid_note`: over 500 characters after trimming (500 is accepted).
- [ ] An empty note after trimming, or `null`, is stored as no note and shown as `null`.
- [ ] Malformed JSON, a non-object body, a missing `type` or `quantity`, or a field of the wrong JSON type (for example `quantity` as a string) gives `400 invalid_request`.
- [ ] A path id that is not plain decimal digits gives `400 invalid_request`. An unknown Product gives `404 not_found`.
- [ ] Error precedence:
  1. `400 invalid_request`
  2. `404 not_found`
  3. a field's `400` code
  4. `409 insufficient_stock`
- [ ] After an Admin deletes the User who recorded a Movement, that Movement still shows the User's id, name and email. Recording and reading Movements keeps working.
- [ ] There is no endpoint to edit or delete a Movement.
- [ ] A Worker and an Admin can both record Movements. An anonymous request gets `401 unauthenticated`.
- [ ] All of the above is tested through the HTTP API with an injected clock.
- [ ] `README.md` documents the endpoint, the Movement shape and how to correct a mistake with the opposite Movement.
