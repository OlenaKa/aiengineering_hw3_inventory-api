import type { ErrorRequestHandler, RequestHandler } from "express";

/** Answers every request no route handled. Mounted after all routes. */
export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "not_found" });
};

/** Turns any error into a JSON `{"error": "<code>"}` response. Mounted last. */
export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (isBodyParserError(error)) {
    res.status(400).json({ error: "invalid_request" });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "internal_error" });
};

// body-parser marks its own errors (malformed JSON, unsupported charset, body
// too large, ...) with a `type` and a 4xx `status`.
function isBodyParserError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    typeof error.type === "string" &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  );
}
