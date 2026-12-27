# Opaque database sessions instead of JWT

Users authenticate with a session stored in the database, not a self-contained token such as a JWT. On login the server generates a random token (32 bytes, base64url), stores only its SHA-256 hash in the `sessions` table together with the User and an expiry, and sends the token itself to the client in an `HttpOnly`, `SameSite=Lax` cookie. Every authenticated request looks the session up by the hash of its cookie. We chose this because revoking access must be immediate and simple: deleting a session row (logout, deleting a User, or by hand in the database) invalidates the token at once, with no denylist and no signing keys to manage. The cost is one indexed SQLite read per request, which is negligible for a single-process app (see ADR 0001).

## Consequences

- A Session lasts seven days from login and is never extended (no sliding expiry, no refresh tokens). After that the User must log in again.
- A stolen copy of the database does not reveal usable tokens, because only their hashes are stored.
- The User's Role is read from the `users` row on every request, never stored in the session, so a change to a User takes effect immediately.
- Relying on `SameSite=Lax` and the absence of CORS as CSRF protection assumes the browser client is served from the same site. Requests that change state must never use `GET`. A cross-site front end would need CSRF tokens or a different scheme.
