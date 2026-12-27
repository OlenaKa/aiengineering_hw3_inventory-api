# 02: CLI to create a User (the first Admin)

Status: ready-for-agent

Spec: `.scratch/auth/spec.md`

**What to build:** An operator setting up the shop creates the first Admin, or any User, from the command line with `npm run user:create -- --email <email> --name <name> [--role admin|worker]`. The command reuses the Users module from 01, so it applies exactly the same rules as the API. The password never appears in arguments or on screen. Afterwards the operator can log in through the API with the new User. This makes ticket 01 demoable by hand: create an Admin, log in with curl, call "who am I".

**Blocked by:** 01 (Login, "who am I", and an API closed by default).

- [ ] Without `--role` the command creates a Worker. With `--role admin` it creates an Admin.
- [ ] When stdin is a terminal, the password is asked in a hidden prompt, twice. Mismatched entries fail. When stdin is not a terminal, the password is the first line of stdin. There is no option to pass it as an argument.
- [ ] On success it prints the created User (Role, email, id) and exits with `0`.
- [ ] Invalid email, name, Role or password length, and a taken email, print a readable message and exit with a non-zero code. No User is created.
- [ ] Missing `--email` or `--name` prints usage and exits with a non-zero code.
- [ ] The command uses `DATABASE_PATH` (and `.env` if it exists) like the server.
- [ ] Tests run the command as a subprocess against a temporary database file, with the password on stdin.
- [ ] README documents the command, including how to create the first Admin.
- [ ] `npm run check` passes.
