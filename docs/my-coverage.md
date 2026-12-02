# Customer medical coverage

All endpoints require a CUSTOMER session; identity is derived from the token.
- GET /api/users/me/coverage: data is null or { insurancePlanId, planName, insuranceId, insuranceName, active, membershipNumber }.
- GET /api/users/me/coverage/options: data is an array of { id, name, plans: [{ id, name }] }, containing named active plans only.
- PUT /api/users/me/coverage: { insurancePlanId: UUID, membershipNumber: string|null }. The number is optional as information, but the key must be provided; preserve leading zeroes.
- DELETE /api/users/me/coverage: clears coverage, preserves the customer and orders, returns data:null.

Only personal coverage is supported. Existing Customer records are reused, with an account-level lock shared with checkout. Ambiguous multiple or mismatched person records require admin review. Complete name and surname before saving. No enrollment verification, discount calculation or price guarantee. The catalog is managed by administrators. No fictional production insurers seeded. Apply migration 1800000009000. No new environment variables.
