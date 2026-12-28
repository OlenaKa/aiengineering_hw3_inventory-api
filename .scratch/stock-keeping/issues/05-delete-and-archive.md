# 05: Delete and archive Products

Status: ready-for-agent

Spec: `.scratch/stock-keeping/spec.md`

**What to build:** Any logged-in User can delete a Product that has no Movements, for example one added by mistake. A Product with Movements cannot be deleted. Once its Stock is zero, it can be archived instead (ADR 0006). An Archived Product:

- leaves the everyday Stock list;
- takes no new Movements and no edits;
- is never Low stock;
- keeps its SKU taken;
- stays readable together with its history.

It can be unarchived.

**Blocked by:**

- 02 (Record Receipts and Write-offs, with Stock);
- 04 (Stock list of all Products).

- [ ] `DELETE /products/:id` returns `204` for a Product with no Movements, whether Archived or not. Afterwards `GET /products/:id` gives `404 not_found`, and its SKU can be used again.
- [ ] `DELETE /products/:id` gives `409 product_has_movements` for a Product with any Movement, and the Product stays as it was.
- [ ] `POST /products/:id/archive` returns `200` with the Product showing `archived: true` when its Stock is 0. It gives `409 stock_not_zero` otherwise. Archiving an Archived Product returns it unchanged with `200`.
- [ ] `POST /products/:id/unarchive` returns `200` with `archived: false`. Unarchiving a Product that is not Archived returns it unchanged with `200`. After unarchiving, the Product takes Movements and edits again.
- [ ] For an Archived Product:
  - `POST /products/:id/movements` gives `409 product_archived`;
  - `PATCH /products/:id` gives `409 product_archived`;
  - `409 product_archived` comes after `400 invalid_request`, `404 not_found` and the field codes, and before any other `409`.
- [ ] An Archived Product with a Reorder level is never Low stock: `lowStock` is false.
- [ ] `GET /products` shows only Products that are not Archived by default. `archived=true` shows only Archived Products. `archived=false` is the same as the default, and any other value gives `400 invalid_request`. `archived` combines with `lowStock`, and `total` follows both.
- [ ] `GET /products/:id` and `GET /products/:id/movements` still work for an Archived Product.
- [ ] Creating or renaming a Product to the SKU of an Archived Product, in any letter case, gives `409 sku_taken`.
- [ ] Unknown ids give `404 not_found`. Ids that are not plain decimal digits give `400 invalid_request` on all three new endpoints.
- [ ] A Worker and an Admin can both delete, archive and unarchive. An anonymous request gets `401 unauthenticated`.
- [ ] Tested through the HTTP API.
- [ ] `README.md` documents deleting, archiving, unarchiving and the `archived` filter.
