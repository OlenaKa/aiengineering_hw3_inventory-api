# 04: Admin manages Users

Status: ready-for-agent

Spec: `.scratch/auth/spec.md`

**What to build:** An Admin can list all Users, add a User (with an initial password and a Role), and delete a User. Deleting a User ends all of their Sessions at once. A Worker who calls any of these gets `403 forbidden`. This introduces the explicit "Admin-only" marking for endpoints. Every endpoint without it stays open to any logged-in User. Managing Users is the only Admin privilege.

**Blocked by:** 01 (Login, "who am I", and an API closed by default).

- [ ] An endpoint can be marked Admin-only. A Worker calling it gets `403 {"error":"forbidden"}`, and an anonymous client gets `401 unauthenticated`. The Role is the one stored for the User at the time of the request.
- [ ] `GET /users` returns `200` with every User as `{id, email, name, role}`, never including password hashes.
- [ ] `POST /users` with `{email, name, password, role}` creates the User and returns `201 {id, email, name, role}`. The new User can log in with that password.
- [ ] `POST /users` applies the Users module's rules: invalid input gives `400` with the specific code (`invalid_email`, `invalid_name`, `invalid_role`, `password_too_short`, `password_too_long`), a taken email in any letter case gives `409 email_taken`, and missing or wrongly typed fields or malformed JSON give `400 invalid_request`.
- [ ] An Admin can create another Admin.
- [ ] `DELETE /users/:id` returns `204` and deletes the User. All of that User's Sessions end at once: their next request gets `401`.
- [ ] `DELETE /users/:id` returns `404 not_found` for an unknown id, `400 invalid_request` for a non-numeric id, and `409 cannot_delete_self` for the Admin's own id. An Admin can delete another Admin.
- [ ] README documents the three endpoints.
- [ ] `npm run check` passes.
