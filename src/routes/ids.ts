/**
 * Parses the numeric id in a path such as `/users/:id`. Shared by every
 * router, so that all of them read ids the same way:
 *
 * - `"invalid"` when it is not plain decimal digits: routes answer
 *   `400 invalid_request`. `Number` alone would also accept " 1", "1e2" and
 *   "0x1".
 * - `undefined` when it is too large to be exact, so that no row can have it:
 *   routes answer `404 not_found`.
 * - the id otherwise.
 */
export function parsePathId(raw: unknown): number | undefined | "invalid" {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return "invalid";
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : undefined;
}
