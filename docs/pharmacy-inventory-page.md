# Pharmacy inventory page

GET /api/pharmacy-inventory/page: optional pharmacyId (required for admin), page, limit (1–100, default 6), search (name, barcode, presentation, lab, category; literal case/accent-insensitive), status all/active/inactive/low/out/unpriced, sort recent/name/stock_asc/stock_desc. Returns listings, total, page, limit, totalPages, summary, lowStockThreshold. Summary is global for the authorized pharmacy, independent of filters. Low stock = 1–5 inclusive, out = 0; both count inactive listings too. Existing GET /pharmacy-inventory stays compatible.

PATCH /api/pharmacy-inventory/:id supports optional expectedQuantity paired with quantity, compares under the same row lock used by checkout/cancel; mismatch returns 409 INVENTORY_STOCK_CHANGED. Clients should send only changed fields and use expectedQuantity for stock corrections. Existing clients may still omit it. Stock is available-to-reserve quantity, not total physical stock including reservations. No new schema.
