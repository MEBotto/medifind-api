# Public listing search

GET /catalog/listings is public and returns active pharmacy listings, including out-of-stock listings by default. No exact stock is exposed. Prices are indicative retail prices before coverage.

Query: q (optional), pharmacyId/categoryId/laboratoryId (comma-separated UUIDs), minPrice/maxPrice (decimal strings), available (true/false, omit for both), orderBy (name/price/updatedAt), order (ASC/DESC), page (default 1), limit (default 20, max 100). Null prices sort last and are excluded by price bounds. Stable listing ID tie-breaker.

Response: { data: [{ product, availability: { listingId, pharmacy, price, available, updatedAt, distanceKm: null } }], pagination: { page, limit, total, pages } }.

Existing product and listing detail routes are unchanged. Distance sorting and filter facet counts are not included in this endpoint.
