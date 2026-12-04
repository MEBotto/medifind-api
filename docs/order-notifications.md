# Realtime order notifications

Reuses the authenticated SSE and PostgreSQL LISTEN/NOTIFY infrastructure. No new transport or dependency. Migration 1800000012000 adds nullable orderId to notifications. Existing catalog notifications are unchanged.

Checkout and each real transition/cancellation create persistent notifications in the same transaction for the order's customer and all currently assigned pharmacists (including the operator). No extra events on idempotent retries; no product names, patient data, prices or cancellation reasons. No notification for unrelated pharmacies. Types ORDER_PENDING, ORDER_PREPARING, ORDER_READY, ORDER_DELIVERED, ORDER_CANCELLED. Inbox and stream are scoped to the authenticated user. Stream rechecks authorization at heartbeat and before delivery; closes if session, role or pharmacy changes. Reconnect and invalidate inbox and active order queries to recover missed events. Existing catalog events stay compatible.

Clients should invalidate Orders, PharmacyOrders, Inventory and Catalog when receiving order events; after reconnect refresh active queries. SSE is best-effort live delivery; persistent inbox is authoritative. Keep proxy buffering disabled and timeouts above heartbeat. No push/email or direct order details in payload.

## Read synchronization

PATCH /api/notifications/read-all marks all unread notifications owned by the authenticated user, including rows beyond the list limit of 100. Returns {success:true,updated:number}. Individual PATCH /api/notifications/:id/read remains idempotent; original readAt is preserved and foreign IDs return 404. A single notification:read SSE event with {userId} is delivered after commit for each operation that changed rows; clients invalidate Notifications only. No schema change.
