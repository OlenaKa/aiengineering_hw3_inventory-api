# Spec: authentication of Users

Status: ready-for-agent

Terms follow `GLOSSARY.md` (User, Role, Admin, Worker, Session). Decisions are recorded in ADR 0002 (opaque database sessions instead of JWT) and ADR 0003 (deny-by-default authentication, no public registration).

## Problem Statement

The Inventory API has no access control: anyone who can reach it over the network can call it. The shop wants only the people who work in its warehouse to use the API, wants to decide who those people are, and wants to be able to cut off someone's access at once, for example when they leave. As new endpoints are added, nobody should be able to forget to protect one.

## Solution

Every person who uses the API is a User with an email, a name, a password and one Role: Admin or Worker. A User logs in with email and password. The server then starts a Session that lasts seven days and is remembered by the client through a cookie. Without a Session only the health check and login are available. Every other endpoint, including every endpoint added in the future, answers `401` to anonymous requests. A User can log out, which ends their Session at once.

There is no public registration. The first Admin is created with a command-line tool. After that, Admins add and delete Users through the API. Deleting a User ends all of their Sessions at once. Managing Users is the only thing an Admin can do that a Worker cannot.

## User Stories

### Logging in and out

1. As a Worker, I want to log in with my email and password, so that I can use the API.
2. As an Admin, I want to log in the same way as a Worker, so that there is one login for everybody.
3. As a User, I want my email to be accepted regardless of letter case and surrounding spaces, so that a typing slip like `Olena@Example.com ` does not lock me out.
4. As a User, I want the login response to tell me who I am logged in as (id, email, name, Role), so that the client can show it straight away.
5. As a User, I want to stay logged in for seven days without logging in again, so that I am not interrupted during a working week.
6. As a User, I want to know that my Session ends seven days after login even if I keep using the API, so that a stolen cookie is not usable forever.
7. As a User, I want to be logged in on several devices at once (for example a warehouse terminal and a phone), so that logging in on one does not log me out of the other.
8. As a User, I want to log out, so that nobody else can use my Session on a shared terminal.
9. As a User, I want my old cookie to stop working the moment I log out, so that logging out really ends access.
10. As a User, I want logging in again in the same browser to replace my previous Session there, so that stale Sessions do not pile up.
11. As a User, I want a wrong password and an unknown email to produce the same answer, so that nobody can find out which emails have accounts.
12. As a User, I want the login check for an unknown email to take as long as for a known one, so that response timing does not reveal which emails have accounts either.
13. As a client developer, I want a malformed login request (missing fields, wrong types, invalid JSON) to give `400 invalid_request`, so that I can tell a bug in my client from wrong credentials.
14. As a User, I want to ask the API who I am currently logged in as, so that the client can restore its state after a reload.
15. As a User whose Session has expired, I want a clear `401 unauthenticated`, so that the client knows to send me to the login screen.

### Session security

16. As a User, I want the Session cookie to be unreadable by JavaScript in the page, so that a script injected into the page cannot steal it.
17. As a User, I want the Session cookie to be sent only over HTTPS in production, so that it cannot be sniffed on the network.
18. As a developer, I want to switch off the HTTPS-only attribute with a setting, so that I can work over plain `http://localhost`.
19. As a User, I want the cookie not to be sent on cross-site requests that change data, so that another website cannot act in my name.
20. As the shop, I want only a hash of each Session token stored in the database, so that a leaked copy of the database cannot be used to log in as anyone.
21. As the shop, I want to end any Session by deleting it from the database, so that access can be revoked by hand in an emergency.
22. As the shop, I want expired Sessions to be cleaned up without a separate background job, so that the database does not grow forever and there is nothing extra to run.

### Access by default

23. As the shop, I want every endpoint except the health check and login to require a Session, so that the API is closed unless deliberately opened.
24. As a developer adding a new endpoint, I want it to require a Session without my doing anything, so that I cannot forget to protect it.
25. As the shop, I want an anonymous request to a path that does not exist to get `401`, not `404`, so that anonymous clients cannot discover which routes exist.
26. As a logged-in User, I want a request to a path that does not exist to get `404 not_found` in JSON, so that the client sees a consistent error format.
27. As an operator, I want the health check to stay public, so that monitoring keeps working without credentials.
28. As a developer adding a new endpoint, I want it to be open to every logged-in User unless I explicitly mark it Admin-only, so that the default matches what most endpoints need.
29. As a client developer, I want every error to be JSON in the form `{"error": "<code>"}`, so that the client can handle errors in one place.

### Roles

30. As the shop, I want every User to have exactly one Role, Admin or Worker, so that what someone can do is never ambiguous.
31. As an Admin, I want to be able to do everything a Worker can do, so that I do not need a second account for day-to-day work.
32. As a Worker, I want to get `403 forbidden` when I call an Admin-only endpoint, so that I understand I am logged in but not allowed.
33. As the shop, I want a User's Role to be checked against the stored User on every request, so that what is in the database is always what applies.
34. As the shop, I want a Role to be fixed when the User is created, so that Roles change only by deleting the User and creating them again, which is rare and deliberate.

### Managing Users (Admin)

35. As an Admin, I want to see a list of all Users with their id, email, name and Role, so that I know who has access and can find the id of someone to delete.
36. As an Admin, I want that list never to include password hashes, so that managing Users does not expose credentials.
37. As an Admin, I want to add a User with an email, a name, an initial password and a Role, so that a new warehouse worker can start using the API.
38. As an Admin, I want to add another Admin, so that I am not the only person who can manage Users.
39. As an Admin, I want adding a User with an email that is already taken, in any letter case, to fail with `409 email_taken`, so that there are never two accounts for one email.
40. As an Admin, I want a specific error code when the new User's details are invalid (`invalid_email`, `invalid_name`, `invalid_role`, `password_too_short`, `password_too_long`), so that I know what to correct.
41. As an Admin, I want passwords to be allowed from 8 to 256 characters without rules like "must contain a digit", so that people can use long passphrases.
42. As an Admin, I want to set the new User's initial password myself, so that I can hand it to them in person.
43. As an Admin, I want to delete a User, so that someone who has left can no longer use the API.
44. As an Admin, I want deleting a User to end all of their Sessions at once, so that their next request is rejected even if they are logged in right now.
45. As an Admin, I want to be able to delete other Admins, so that I can remove an Admin who has left.
46. As an Admin, I want to be prevented from deleting my own User (`409 cannot_delete_self`), so that the shop can never end up with no Admin at all.
47. As an Admin, I want deleting a User who does not exist to give `404 not_found`, and an id that is not a number to give `400 invalid_request`, so that I know my request was wrong.
48. As an anonymous client, I want to be refused on all User-management endpoints with `401`, so that the rule is the same as everywhere else.

### Creating the first Admin (CLI)

49. As an operator setting up the shop, I want to create the first Admin from the command line, so that someone can log in and manage Users through the API.
50. As an operator, I want the command to create a Worker unless I ask for an Admin, so that I do not create an Admin by accident.
51. As an operator, I want the command to ask for the password without echoing it, and to ask twice, so that the password is not visible on screen or mistyped.
52. As an operator, I want the password never to be passed as a command-line argument, so that it does not end up in shell history or the process list.
53. As an operator automating setup, I want to pipe the password in on stdin, so that the command works in scripts.
54. As an operator, I want the command to apply the same validation as the API and to refuse a taken email, so that the CLI cannot create Users the API would reject.
55. As an operator, I want the command to print a clear message and exit with a non-zero code on failure, so that scripts notice when it fails.
56. As an operator, I want the command to print usage when required options are missing, so that I can see how to call it.

## Implementation Decisions

### Modules

- **Password hashing**: hashes a password and checks a password against a stored hash. It uses `scrypt` from `node:crypto` with a random salt per password and compares with `timingSafeEqual`. The stored string records the algorithm and its cost parameters, so the parameters can change later without breaking existing hashes. It also offers a "check against a dummy hash" operation, used for logins with an unknown email so that the timing matches. No new dependency is added.
- **Sessions**: starts a Session for a User at login and returns the token, finds the User behind a token (or nothing if there is no Session or it has expired), and deletes a Session by token (used by logout). Starting a Session (`startSession`) takes the token of the Session the logging-in browser already had, if any, and in one transaction deletes that Session, deletes all expired Sessions of all Users and creates the new one, so the login rules in "Session rules" live in this module and not in the route. Tokens are 32 random bytes encoded as base64url. Only their SHA-256 hash is stored. Every operation that depends on time takes the current time from the caller.
- **Users**: creates a User from email, name, password and Role, validates the input and reports a typed error code. It also finds a User by email, lists Users, and deletes a User by id. It is the single place for the User rules, shared by the API and the CLI. The User shape it returns to the outside world is `{id, email, name, role}` and never contains the password hash.
- **Authentication middleware**: reads the Session cookie, looks up the User, and either rejects with `401 unauthenticated` or makes the current User available to later handlers. The current User includes the Role read from the `users` row on this request.
- **Admin-only guard**: marks an endpoint as Admin-only and answers `403 forbidden` to a Worker. It runs after the authentication middleware.
- **Auth routes**: login (public), logout and "who am I" (protected).
- **User-management routes**: list, create and delete Users (Admin-only).
- **CLI command `user:create`**: a thin wrapper around the Users module that reads arguments and the password and exits with the right code.
- **App assembly (`createApp`)**: mounts the public routes first (health check, login), then the authentication middleware, then the JSON body parser and all protected routes, then a JSON `404` handler and a JSON error handler. It is the one place where "public or protected" is decided.

### `createApp` interface

`createApp` takes:

- `db`, as today;
- `cookieSecure`, whether the cookie gets the `Secure` attribute, default `true`;
- `now`, a clock function returning the current time, default the system clock.

The server passes `cookieSecure` from configuration. Tests pass `cookieSecure: false` and a controllable `now`.

### Configuration

A new environment variable `COOKIE_SECURE`. Anything other than `false` means `true`. `.env.example` sets it to `false` for local development, and README documents it.

### Schema

Added through a generated migration:

- **`users`**: integer id (primary key, autoincrement), `email` (text, unique, stored trimmed and lower-cased), `name` (text), `password_hash` (text), `role` (text, constrained to `admin` or `worker` by a CHECK), `created_at` (timestamp).
- **`sessions`**: `token_hash` (text, primary key), `user_id` (references `users.id`, `ON DELETE CASCADE`), `created_at`, `expires_at` (timestamps). It has indexes on `user_id` and `expires_at`.
- Foreign-key enforcement is switched on explicitly for every database connection, so the cascade does not depend on how SQLite was compiled.

### Session rules

- `expires_at = created_at + 7 days`. A Session is valid while `expires_at > now`. It is never extended.
- An expired Session found while checking a request is deleted. Every successful login also deletes all expired Sessions. There is no background job.
- On login, if the request carries a Session cookie, that Session is deleted before the new one is created. Other Sessions of the same User are not touched.
- A User may have any number of Sessions.

### Cookie

The cookie is named `session` and carries the raw token. Its attributes are `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800` (seven days), and `Secure` unless `cookieSecure` is false. Logout clears it with the same attributes. CSRF protection relies on `SameSite=Lax` and the absence of CORS. Requests that change state never use `GET` (ADR 0002).

### User rules

- Email is trimmed and lower-cased before it is stored or compared. It must look like `local@domain` with no whitespace.
- Name is trimmed, non-empty, at most 100 characters.
- Role is `admin` or `worker`, fixed at creation.
- Password is 8 to 256 characters, with no composition rules.
- An Admin may delete any User except their own.

### API contract

| Endpoint              | Access        | Request body                        | Success                                                                     |
| --------------------- | ------------- | ----------------------------------- | --------------------------------------------------------------------------- |
| `GET /health`         | public        |                                     | unchanged                                                                   |
| `POST /auth/login`    | public        | `{email, password}`                 | `200 {id, email, name, role}`, sets the cookie                              |
| `POST /auth/logout`   | authenticated |                                     | `204`, deletes the Session, clears the cookie                               |
| `GET /auth/me`        | authenticated |                                     | `200 {id, email, name, role}`                                               |
| `GET /users`          | Admin         |                                     | `200 [{id, email, name, role}]`                                             |
| `POST /users`         | Admin         | `{email, name, password, role}`     | `201 {id, email, name, role}`                                               |
| `DELETE /users/:id`   | Admin         |                                     | `204`, deletes the User and all of their Sessions                           |

Errors are always `{"error": "<code>"}`:

| Status | Code                     | When                                                                                    |
| ------ | ------------------------ | --------------------------------------------------------------------------------------- |
| 400    | `invalid_request`        | Malformed JSON, missing or wrongly typed fields, a non-numeric User id                  |
| 400    | `invalid_email`, `invalid_name`, `invalid_role`, `password_too_short`, `password_too_long` | `POST /users` validation |
| 401    | `invalid_credentials`    | Login with an unknown email or a wrong password. Both are indistinguishable, in timing too |
| 401    | `unauthenticated`        | No valid Session on a protected path, including a path that does not exist             |
| 403    | `forbidden`              | A Worker calling an Admin-only endpoint                                                 |
| 404    | `not_found`              | An authenticated request to an unknown path or an unknown User id                       |
| 409    | `email_taken`            | Creating a User with an email already in use                                            |
| 409    | `cannot_delete_self`     | An Admin deleting their own User                                                        |
| 500    | `internal_error`         | An unexpected error                                                                     |

### CLI contract

`npm run user:create -- --email <email> --name <name> [--role admin|worker]`

- `--role` defaults to `worker`.
- The password comes from a hidden prompt (asked twice) when stdin is a terminal. Otherwise it is the first line of stdin. It never comes from arguments.
- On success the command prints the created User and exits with `0`.
- Missing options print usage. Invalid input, a taken email or mismatched passwords print a message and exit with a non-zero code.
- The command uses `DATABASE_PATH` like the server.

## Testing Decisions

- **What makes a good test here**: it exercises behaviour through a public seam and asserts what a client or operator can observe: status codes, JSON bodies, cookie attributes, whether a token still works, CLI exit codes and output. It does not assert on internal function calls. Looking at the database is acceptable only to check a rule that is about storage itself: only a token hash is stored, a Session expires seven days after it was created, the cascade removes Sessions.
- **Seam 1, HTTP through `createApp`, the main one**: supertest against `createApp({ db, cookieSecure: false, now })` with a fresh in-memory SQLite database per test. It covers login, logout, "who am I", cookie attributes (including `Secure` by default), deny-by-default (anonymous `401` on unknown paths and on non-public methods of public paths, authenticated `404`), Session expiry by moving the injected clock past seven days, replacing the Session on re-login, keeping other Sessions, cleaning up expired Sessions, Role read on every request, the Admin-only guard (`403` for a Worker), the three User-management endpoints, and immediate loss of access after a User is deleted.
- **Seam 2, the Users module**: used to create the first Admin and other fixtures in HTTP tests, since no User can be created through the API without an existing Admin. It is also where the full set of validation rules (email, name, Role, password length boundaries 7/8/256/257, taken email in any case) is tested. The HTTP tests for `POST /users` cover only a representative subset of validation plus `409 email_taken`.
- **Seam 3, the CLI as a subprocess**: a few tests run `user:create` with a temporary database file and the password on stdin. They check the exit code, the output, and that the User exists with the right Role. They also cover the default Role, an invalid Role, a taken email and missing options.
- **Prior art**: the existing health check tests already use `createApp` with an in-memory database and supertest. The new HTTP tests follow the same pattern.

## Out of Scope

- Public self-registration.
- Changing a password, password reset, changing a Role, deactivating a User without deleting them.
- Rate limiting and account lockout on login.
- CSRF tokens and CORS. The assumption is a same-site browser client or non-browser clients (ADR 0002).
- Sliding Sessions, refresh tokens, "remember me" options.
- Any Admin privilege other than listing, adding and deleting Users.
- CLI commands other than `user:create`.

## Further Notes

- Implementation is split into four tickets under `.scratch/auth/issues/`:
  - `01-login-and-me`: schema, Users module, Sessions, login, "who am I", deny-by-default.
  - `02-cli-create-user`: the `user:create` command.
  - `03-logout-and-session-lifecycle`: logout, replacing the browser's Session on re-login, cleanup of expired Sessions.
  - `04-admin-user-management`: the Admin-only marking and the three User endpoints.

  02, 03 and 04 are each blocked only by 01 and are independent of one another.
- Because an Admin cannot delete themselves and only Admins can delete Users, at least one Admin always remains once the first one exists.
- If the shop ever needs a front end on a different site, the CSRF assumption in ADR 0002 must be revisited before that.
