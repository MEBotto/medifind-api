# Media storage

Use STORAGE_PROVIDER=local and STORAGE_LOCAL_PATH=./uploads in development.
Remote adapters are also available: s3, r2, minio and cloudinary. Configuration is lazy; local needs no cloud credentials.
For Docker/VPS mount a private persistent application-owned volume outside the
public web root. Back up the database and media directory together.

## Avatar API

- PUT /api/users/me/avatar: authenticated raw binary JPEG, PNG or WebP body,
  Content-Type image/jpeg, image/png, image/webp or application/octet-stream.
  Maximum 5 MiB. Sharp validates and normalizes to static 512x512 WebP.
- DELETE /api/users/me/avatar: authenticated, idempotent.
- GET /api/media/:id: authenticated avatar owner or authorized pending-request viewer, private/no-store.
- Auth responses include avatarId and avatarUrl (relative API path).
  In React fetch with bearer authorization, convert to Blob and use an object URL;
  revoke object URLs on replacement/unmount. Never put tokens in image URLs.

## Product and pharmacy media

- Admin: GET/POST /api/catalog/:id/images; PUT /api/catalog/:id/images/order with JSON {imageIds: [...]}; PUT/DELETE /api/catalog/:id/images/:assetId.
- Admin or pharmacist of the requesting pharmacy: same operations under /api/catalog-requests/:id/images for pending product requests. Approval transfers associations atomically; rejection detaches images for cleanup. Up to eight images; lowest position is primary.
- Admin or assigned pharmacist: PUT/DELETE /api/pharmacys/:pharmacyId/logo and /cover. Uploads use raw binary, same allowed types as avatars, with category-specific limits.
- GET /api/media/public/:id serves only referenced ready catalog/pharmacy assets; private request images use authenticated GET /api/media/:id. Public cache TTL is five minutes.
- Cleanup covers all categories. Run npm run media:cleanup periodically.
Metadata is staged before storing bytes; a locked transaction publishes an avatar
and detaches the old one. Old objects are deleted after commit. Failed uploads,
failed deletions and media of deleted accounts or catalog entities are recoverable with
npm run media:cleanup (up to 500 candidates per run). Staged uploads are eligible
after 24 hours. Server cleanup runs every 60 minutes by default (MEDIA_CLEANUP_INTERVAL_MINUTES); set 0 to use an external scheduler and npm run media:cleanup.
Do not expose the storage directory via static serving or wipe its contents while
the database references them.

Apply npm run migration:run after installing dependencies. Run npm test -- --runInBand.

## Optional remote storage

Use a private bucket and scoped object read/write/delete credentials. For AWS set S3_REGION and S3_BUCKET. R2 and MinIO have independent R2_* and MINIO_* configurations (see .env.example); R2 defaults to region auto. For MinIO use MINIO_FORCE_PATH_STYLE=true. HTTP is allowed only on loopback for local testing. Cloudinary uses authenticated image uploads and signed server-side downloads. Do not expose credentials or signed URLs to clients. All providers store normalized WebP bytes. Mock HTTP tests do not establish compatibility with a live account; run a real upload/read/delete smoke test before switching production storage. Existing assets retain their provider name: retain the old provider configuration and files until explicitly migrated. Changing an endpoint or bucket for an existing provider does not migrate data.

Public catalog/listing responses include imageUrl and ordered images; public pharmacy responses include logoUrl/coverUrl. Cart snapshots include imageUrl. Order detail returns the current catalog image when available (nullable); historical product names and price snapshots remain unchanged. Inventory and authenticated pharmacy responses also include images. Upload processing is limited to 30 attempts per minute per account and four concurrent processing/storage operations per process. Configure request size/rate limits at the reverse proxy as well; multi-instance deployments need shared limits.
