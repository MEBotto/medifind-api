# Pharmacy order management

Existing role and pharmacy authorization applies to all routes (administrator retains cross-pharmacy access).
GET /api/orders/pharmacy/:pharmacyId: page, limit (default 6), state, search, sort; response orders, total, page, limit, totalPages, historyTotal, stateCounts. Counts are search-scoped but independent of selected state. Search includes number, UUID, username and customer name; #digits exact number. Customer summary contains only customer ID, username and names, not contact, identity document or credentials.
GET /api/orders/pharmacy/:pharmacyId/:id: same order summary plus items.
PATCH /api/orders/pharmacy/:pharmacyId/:id/state: {state: preparing|ready|delivered}; sequential transitions, retry idempotence.
POST /api/orders/pharmacy/:pharmacyId/:id/cancel: {reason: string 1–500 characters}; pending/preparing/ready only; delivered is terminal. Shared atomic stock restoration and row lock with customer cancellation; repeated cancellation does not restore stock twice. Reject inventory mismatches. Audit transition and cancellation without storing extra customer information in audit metadata. No price changes, notifications or medical coverage. No migration or dependency changes.
