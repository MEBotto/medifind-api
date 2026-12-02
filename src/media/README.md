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
- GET /api/media/:id: authenticated owner only, private/no-store.
- Auth responses include avatarId and avatarUrl (relative API path).
  In React fetch with bearer authorization, convert to Blob and use an object URL;
  revoke object URLs on replacement/unmount. Never put tokens in image URLs.

The other image presets are ready for future product and pharmacy endpoints.
Metadata is staged before storing bytes; a locked transaction publishes an avatar
and detaches the old one. Old objects are deleted after commit. Failed uploads,
failed deletions and avatars of deleted accounts are recoverable with
npm run media:cleanup (up to 500 candidates per run). Staged uploads are eligible
after 24 hours. Run periodically from a scheduler in a deployment.
Do not expose the storage directory via static serving or wipe its contents while
the database references them.

Apply npm run migration:run after installing dependencies. Run npm test -- --runInBand.

## Optional remote storage

Use a private bucket and scoped object read/write/delete credentials. For AWS set S3_REGION and S3_BUCKET. For R2 set S3_REGION=auto and S3_ENDPOINT to the account endpoint; for MinIO set its endpoint and S3_FORCE_PATH_STYLE=true. HTTP is allowed only on loopback for local testing. Cloudinary uses authenticated image uploads and signed server-side downloads. Do not expose credentials or signed URLs to clients. All providers store normalized WebP bytes. Mock HTTP tests do not establish compatibility with a live account; run a real upload/read/delete smoke test before switching production storage. Existing assets retain their provider name: retain the old provider configuration and files until explicitly migrated. Changing an endpoint or bucket for an existing provider does not migrate data.
