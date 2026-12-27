# Inventory

Inventory management for a small shop's warehouse, used by the people who work in it.

## Access

**User**:
A person who has an account in the API and can log in. Every User has exactly one Role.
_Avoid_: Account, Employee, Staff, Member

**Role**:
What a User is allowed to do: either Admin or Worker. Assigned when the User is created.
_Avoid_: Permission, group

**Worker**:
The Role of a warehouse worker: may do everything in the API except manage Users.
_Avoid_: Employee, operator

**Admin**:
The Role that may do everything a Worker may, and also add and delete Users.
_Avoid_: Superuser, manager, owner

**Session**:
The period during which a User stays logged in after logging in. It lasts seven days from login, is never extended, and ends early when the User logs out or is deleted.
_Avoid_: Login, token
