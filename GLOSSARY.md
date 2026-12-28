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

## Stock keeping

**Product**:
A kind of goods the warehouse keeps, identified by its SKU and counted in its Unit.
_Avoid_: Item, Goods, Article

**SKU**:
The code that identifies a Product, unique among all Products regardless of letter case.
_Avoid_: Article number, Code

**Unit**:
What a Product's quantities are counted in. The only Unit is pieces, so every quantity is a whole number.
_Avoid_: UoM, Measure

**Movement**:
A record that a quantity of one Product came into or left the warehouse, with the User who recorded it and when. A Movement is never changed or removed; a mistaken one is corrected by recording the opposite Movement.
_Avoid_: Transaction, Operation, Adjustment

**Receipt**:
A Movement that brings a quantity of a Product into the warehouse.
_Avoid_: Arrival, Inbound, Delivery

**Write-off**:
A Movement that takes a quantity of a Product out of the warehouse, for any reason: sale, damage or own use.
_Avoid_: Issue, Outbound, Shipment

**Stock**:
The quantity of a Product in the warehouse right now: its Receipts minus its Write-offs. It is never negative.
_Avoid_: Balance, Quantity on hand, Inventory

**Reorder level**:
An optional quantity set on a Product; when its Stock falls below it, the Product is Low stock.
_Avoid_: Minimum stock, Threshold, Safety stock

**Low stock**:
The state of a Product that is not Archived and whose Stock is below its Reorder level, meaning it should be ordered again.
_Avoid_: Shortage, Out of stock

**Archived**:
The state of a Product the warehouse no longer keeps: its Stock is zero, it takes no new Movements, and its history is kept. An archived Product can be unarchived.
_Avoid_: Deleted, Inactive, Discontinued
