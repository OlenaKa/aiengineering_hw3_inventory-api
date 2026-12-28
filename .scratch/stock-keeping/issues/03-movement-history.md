# 03: Movement history of a Product

Status: ready-for-agent

Spec: `.scratch/stock-keeping/spec.md`

**What to build:** Any logged-in User can see the Movements of one Product, newest first, page by page. Each Movement shows its kind, quantity, Stock right after it, note, time and the User who recorded it. The response says how many Movements there are in all.

Pagination (`limit` and `offset`, response `{"items", "total"}`) is shared with the Stock list in ticket 04. Whichever of the two tickets is done first adds the shared pagination parsing, and the other one reuses it.

**Blocked by:** 02 (Record Receipts and Write-offs, with Stock).

- [ ] `GET /products/:id/movements` returns `200 {"items": [<Movement>, ...], "total": N}`:
  - Movements are newest first, which means descending id;
  - each Movement has the shape from ticket 02;
  - `total` counts all of the Product's Movements.
- [ ] A Product without Movements returns `{"items": [], "total": 0}`.
- [ ] Only the requested Product's Movements are included.
- [ ] `limit` defaults to 50 and accepts 1 to 200. `offset` defaults to 0 and accepts any whole number of at least 0. An offset past the end returns an empty `items` with the correct `total`.
- [ ] A `limit` of 0, 201, a fraction, a negative number or text, or an `offset` that is negative or not a whole number, gives `400 invalid_request`.
- [ ] A path id that is not plain decimal digits gives `400 invalid_request`. An unknown Product gives `404 not_found`.
- [ ] A Worker and an Admin can both read the history. An anonymous request gets `401 unauthenticated`.
- [ ] Tested through the HTTP API, including paging across more Movements than one page.
- [ ] `README.md` documents the endpoint and the pagination parameters.
