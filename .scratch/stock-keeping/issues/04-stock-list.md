# 04: Stock list of all Products

Status: ready-for-agent

Spec: `.scratch/stock-keeping/spec.md`

**What to build:** Any logged-in User can list every Product with its current Stock and Low stock flag, sorted by name, page by page, with the total count. Products with zero Stock are included. With `lowStock=true` they see only the Products that need ordering again.

Pagination (`limit` and `offset`, response `{"items", "total"}`) is shared with the Movement history in ticket 03. Whichever of the two tickets is done first adds the shared pagination parsing, and the other one reuses it.

**Blocked by:** 02 (Record Receipts and Write-offs, with Stock).

- [ ] `GET /products` returns `200 {"items": [<Product>, ...], "total": N}`:
  - each Product has the shape from ticket 01, with its real Stock and `lowStock`;
  - Products with Stock 0 are included.
- [ ] Products are sorted by name without regard to letter case, then by SKU without regard to letter case, then by id.
- [ ] `lowStock=true` keeps only Low stock Products. `lowStock=false` keeps only the others. Any other value gives `400 invalid_request`.
- [ ] `total` counts every Product that matches the filter, not only the current page.
- [ ] `limit` defaults to 50 and accepts 1 to 200. `offset` defaults to 0 and accepts any whole number of at least 0. Any other value gives `400 invalid_request`. An offset past the end returns an empty `items` with the correct `total`.
- [ ] A Worker and an Admin can both read the list. An anonymous request gets `401 unauthenticated`.
- [ ] Tested through the HTTP API, including:
  - sort order with mixed letter case and equal names;
  - Stock equal to the Reorder level (not Low stock) versus one below (Low stock);
  - paging with a filter.
- [ ] `README.md` documents the endpoint, its filters and its sort order.
