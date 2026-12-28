## Agent skills

### Issue tracker

Issues are tracked as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

Do not read the spec of a completed feature (`.scratch/<feature>/spec.md`) unless I ask you to. A feature is completed when every ticket in `.scratch/<feature>/issues/` has `Status: done`. Learn how completed features behave from the code, the tests, `README.md`, `GLOSSARY.md` and `docs/adr/` instead.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

- After implementing a ticket, leave it open and tell me it is ready for review. Never mark a ticket done on your own judgment: the ticket is done only when I say its review has passed.
- When I say the review has passed:
  1. Commit all of the ticket's uncommitted changes.
  2. Set `Status: done` in the ticket's markdown file and commit that change on its own.
  3. Push the commits.
- Write commit messages in English, in Conventional Commits format (`<type>(<scope>): <summary>`).
- Every commit for a ticket names the ticket: use the ticket's file name without `.md` as the scope, e.g. `feat(01-register): add user registration endpoint` and `chore(01-register): mark ticket done`.
