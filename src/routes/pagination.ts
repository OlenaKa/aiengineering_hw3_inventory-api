import type { Paging } from "../stock-keeping.js";

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

/**
 * Parses the `limit` and `offset` query parameters of a paginated list.
 * Shared by every list endpoint, so that all of them page the same way:
 *
 * - `limit`: a whole number from 1 to 200, default 50.
 * - `offset`: a whole number of at least 0, default 0. One too large to be
 *   exact is past the end of any list, so it is read as the largest exact
 *   number, which gives an empty page.
 * - `"invalid"` for anything else, including a parameter given twice: routes
 *   answer `400 invalid_request`. Only plain decimal digits are accepted, as in
 *   `parsePathId`, so " 1", "1e2", "0x1", "1.0" and "" are refused.
 */
export function parsePagination(query: unknown): Paging | "invalid" {
  const { limit: rawLimit, offset: rawOffset } = (query ?? {}) as Record<
    string,
    unknown
  >;
  const limit = parseWholeNumber(rawLimit, DEFAULT_LIMIT);
  const offset = parseWholeNumber(rawOffset, 0);
  if (limit === "invalid" || limit < 1 || limit > MAX_LIMIT) return "invalid";
  if (offset === "invalid") return "invalid";
  return { limit, offset: Math.min(offset, Number.MAX_SAFE_INTEGER) };
}

function parseWholeNumber(raw: unknown, fallback: number): number | "invalid" {
  if (raw === undefined) return fallback;
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return "invalid";
  return Number(raw);
}
