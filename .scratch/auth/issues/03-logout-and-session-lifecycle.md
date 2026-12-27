# 03: Logout and Session lifecycle

Status: ready-for-agent

Spec: `.scratch/auth/spec.md`

**What to build:** A User can log out, which ends their Session at once and clears the cookie. Logging in again from the same browser replaces the Session that browser had, without touching the User's Sessions on other devices. Expired Sessions are cleaned up on every login, so the database does not grow forever and no background job is needed.

**Blocked by:** 01 (Login, "who am I", and an API closed by default).

- [ ] `POST /auth/logout` with a valid Session returns `204`, deletes that Session and clears the `session` cookie with the same attributes it was set with.
- [ ] After logout the old token gets `401 unauthenticated` on `GET /auth/me`.
- [ ] `POST /auth/logout` without a valid Session gets `401 unauthenticated`.
- [ ] Logout ends only the Session it was called with. The User's other Sessions keep working.
- [ ] A login request that carries a Session cookie deletes that Session before creating the new one. The old token stops working, and the User's other Sessions keep working.
- [ ] A User can hold several Sessions at once, for example two logins from different clients.
- [ ] Every successful login deletes all expired Sessions of all Users (checked with the injected clock). Sessions that are still valid are kept.
- [ ] README documents logout.
- [ ] `npm run check` passes.
