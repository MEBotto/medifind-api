# Pharmacy order management

Existing role and pharmacy authorization applies to all routes (administrator retains cross-pharmacy access).
GET /api/orders/pharmacy/:pharmacyId: page, limit (default 6), state, search, sort; response orders, total, page, limit, totalPages, historyTotal, stateCounts. Counts are search-scoped but independent of selected state. Search includes number, UUID, username and customer name; #digits exact number. Customer summary contains only customer ID, username and names, not contact, identity document or credentials.
GET /api/orders/pharmacy/:pharmacyId/:id: same order summary plus items.
PATCH /api/orders/pharmacy/:pharmacyId/:id/state: {state: preparing|ready|delivered}; sequential transitions, retry idempotence.
POST /api/orders/pharmacy/:pharmacyId/:id/cancel: {reason: string 1–500 characters}; pending/preparing/ready only; delivered is terminal. Shared atomic stock restoration and row lock with customer cancellation; repeated cancellation does not restore stock twice. Reject inventory mismatches. Audit transition and cancellation without storing extra customer information in audit metadata. No price changes, notifications or medical coverage. No migration or dependency changes.

## Date filters and activity

Optional dateFrom/dateTo (YYYY-MM-DD, valid calendar date, inclusive endpoints, may be open-ended). Compared against the existing timestamp-without-time-zone order date as stored, without guessing a time zone. End date uses an exclusive next-day bound. Counts match search and dates before state filtering; historyTotal remains unfiltered. No changes to customer list filters. The unfiltered summary query stays global.

Pharmacy detail now includes activity: [{id,kind,state,occurredAt,actor:{kind,username}}]. Kinds registered, state_changed, cancelled; registered has null state, since imported historic orders may not have started pending. Actual transitions come from pharmacy-scoped audit logs; actor kind staff, customer or unknown. Staff username is the current username if available; no internal audit data, IDs, IP, or customer credentials. Cancellation uses recorded voidedAt and a single audit event; older cancellations without audit use the recorded owner when identifiable or unknown. Missing times remain null. No invented historic transitions. Customer cancellations now log a minimal event in the same stock-restoration transaction. No migration or dependency changes.
