# Customer order history
GET /api/orders/me supports page (default 1), limit (default 6, max 100), search (literal substring, maximum 120 characters, order UUID/number, pharmacy name/address; case and Spanish accent insensitive), state (optional OrderState), sort (newest or oldest).
Response data: { orders, total, page, limit, totalPages, historyTotal, stateCounts }. total is filtered count. historyTotal ignores search/state. stateCounts includes all five states matching search, independent of the selected state and page. When zero matches: orders=[], total=0, totalPages=0, page=1. Out-of-range page is clamped to the last existing page. Stable ID tie-break, counts and rows share a repeatable-read snapshot. All queries scoped to authenticated owner. Pharmacy listing defaults unchanged. No migration or dependency changes.

A search consisting of # followed by digits matches the exact order number (leading zeroes accepted); unprefixed text remains a substring search.
