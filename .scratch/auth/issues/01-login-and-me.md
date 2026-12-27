# 01: Login, "who am I", and an API closed by default

Status: ready-for-agent

Spec: `.scratch/auth/spec.md`

**What to build:** A User can log in with email and password and gets a seven-day Session cookie. With it they can ask who they are logged in as. Without a valid Session, every path except the health check and login answers `401 unauthenticated`. That includes paths that do not exist and any endpoint added later. A logged-in User gets JSON `404 not_found` for unknown paths, and every error is JSON `{"error": "<code>"}`.

This ticket introduces the `users` and `sessions` tables, the Users module (creating a User with full validation, used by the tests to seed Users), password hashing, Sessions stored as token hashes, the deny-by-default middleware, the `COOKIE_SECURE` setting, and the new `createApp` dependencies `cookieSecure` and `now` (a clock function). See the spec's Implementation Decisions and Testing Decisions.

**Blocked by:** None (can start immediately).

- [ ] `users` and `sessions` tables exist through a generated migration. Role is constrained to `admin`/`worker`, emails are unique, deleting a User cascades to their Sessions, and foreign keys are enforced on every connection.
- [ ] The Users module creates a User with a trimmed, lower-cased email, a trimmed name and a hashed password. It returns `{id, email, name, role}` without the hash. It rejects with a typed code: `invalid_email`, `invalid_name` (empty or over 100 characters), `invalid_role`, `password_too_short` (under 8), `password_too_long` (over 256), `email_taken` (in any letter case).
- [ ] `POST /auth/login` with a correct email (any case, surrounding spaces) and password returns `200 {id, email, name, role}`. It sets the `session` cookie with `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800`, and `Secure` unless `cookieSecure` is false (default true).
- [ ] Only the SHA-256 hash of the token is stored. The Session expires exactly seven days after it was created.
- [ ] An unknown email and a wrong password both give `401 {"error":"invalid_credentials"}` and set no cookie. An unknown email is still checked against a dummy hash. Missing or wrongly typed fields and malformed JSON give `400 {"error":"invalid_request"}`.
- [ ] `GET /auth/me` with a valid cookie returns the current User, with the Role read from the stored User on that request.
- [ ] `GET /auth/me` returns `401 {"error":"unauthenticated"}` without a cookie, with an unknown token, and once the injected clock is seven days past login. In the last case the expired Session is deleted.
- [ ] An anonymous request to any path other than `GET /health` and `POST /auth/login` gets `401`. That includes a path that does not exist and other methods on those two paths. An authenticated request to an unknown path gets `404 {"error":"not_found"}`. An unexpected error gives `500 {"error":"internal_error"}`.
- [ ] `GET /health` still works without a Session, and its existing tests pass.
- [ ] `COOKIE_SECURE` is read from the environment (anything but `false` means true), passed to `createApp` by the server, set to `false` in `.env.example`, and documented in README together with the auth endpoints.
- [ ] `npm run check` passes.
