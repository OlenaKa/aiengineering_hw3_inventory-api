# A Movement keeps a snapshot of the User who recorded it

Every Movement stores the id, name and email of the User who recorded it, copied at the moment it is recorded, instead of only a foreign key to `users`. Deleting a User is how an Admin ends someone's access at once (it already deletes their Sessions), and Movements must still show who recorded them after that, so the author cannot depend on the `users` row still existing. The id is kept for reference only: it is not a cascading foreign key, and it may point to no User.

## Considered Options

- Refuse to delete a User who has recorded Movements: rejected, because it would block offboarding exactly for the people who did the work.
- Deactivate Users instead of deleting them: rejected for now, because it changes User management, which is already done, and every Session check would have to learn about deactivated Users.

## Consequences

- If a User's name or email changes later, their old Movements keep showing what it was when they were recorded.
