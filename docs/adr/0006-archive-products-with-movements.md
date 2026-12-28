# Products with Movements are archived, not deleted

A Product can be deleted only while it has no Movements; otherwise deletion is refused with `409 product_has_movements`. A Product that is no longer kept can instead be archived, and only when its Stock is zero. An archived Product disappears from the Stock list by default, accepts no Movements and no edits, keeps its SKU taken, and can be unarchived. Its details and Movement history stay readable. This keeps the history complete, which Movements depend on (ADR 0005), while still letting discontinued Products leave the everyday list.
