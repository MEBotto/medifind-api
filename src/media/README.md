# Media storage foundation

The provider registry separates storage operations from business logic.
Only the local adapter is currently implemented. S3/R2 and Cloudinary can be
registered later. The adapter accepts already-normalized WebP bytes; it is
not an upload endpoint or an image validator. Image processing, asset metadata
and authorization must be implemented before exposing upload routes.

For local development use STORAGE_PROVIDER=local and STORAGE_LOCAL_PATH=./uploads.
For Docker/VPS mount a persistent application-owned directory, outside the
public web root. Do not allow untrusted users or other processes to write there.
Back up the volume together with the database. Never serve the directory
directly before implementing access controls.

Run npm test -- --runInBand src/media/providers/LocalStorageProvider.test.ts.
