# Movements are append-only, and Stock is the sum of them

A Movement (a Receipt or a Write-off) is never edited or deleted: there are no endpoints for it. A mistake is corrected by recording the opposite Movement, with a note if the User wants to explain it; there is no separate adjustment kind. A Movement's time is the server's clock when it is recorded, and cannot be set by the client. A Product's Stock is always its Receipts minus its Write-offs, and a Write-off that would take it below zero is refused with `409 insufficient_stock`.

We chose this so the history of a Product is a trustworthy record of what happened and who did it. Because Movements are only ever added at the end, with the current time, checking that Stock stays non-negative only needs the current Stock, not a replay of the history; backdating a Write-off could otherwise make some earlier point in the history negative.

## Consequences

- Correcting a Receipt whose goods were already written off may be refused, because the correction would make Stock negative. That is intended: the correction would not be true either.
- A correction looks like an ordinary Receipt or Write-off; only its note tells them apart.
