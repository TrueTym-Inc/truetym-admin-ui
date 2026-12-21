# Image library

The Next.js admin application owns `/image-libary` (the requested route spelling),
its sidebar entry and `/api/image-library`. The implementation ports image validation,
immutable object keys, metadata and the bounded library scan from `truetym-upload`.
React components replace the old DOM code; the existing admin login replaces the
uploader's separate credentials. No database migration or image copy is required.

## Configuration

See `.env.example` for variable names. Keep real values in ignored local environment
files and the deployment secret manager. Never commit them or put storage credentials
or token secrets into `NEXT_PUBLIC_*` variables.

The existing GitHub image build selects `DEV_ENV` for `tt-dev`, `UAT_ENV` for `tt-uat`
and `PROD_ENV` for `tt-prod`. GitHub cannot reveal saved secret values. Confirm the
actual running resource's runtime configuration separately from these build inputs.
`NEXT_PUBLIC_TRUETYM_ADMIN_URL` is needed at build time. The image-library secrets
must be available to the running Node process, not just Docker build arguments.
The admin UI does not need database, payment or Redis credentials for this feature.

Set `IMAGE_LIBRARY_JWT_SECRET` to the matching admin backend's access-token verification
secret. This is an explicit, server-only integration setting, not an automatic fallback
to an arbitrary `.env` key. Tokens must be HS256, signed correctly, have an expiry and
a string `sub`, `userId` or `id`, and a signed `role` matching `AdminRole`. Optional
issuer/audience settings enforce those claims when the backend issues them.
Confirm those claims against the actual admin backend before rollout. Missing
configuration, unsigned/expired tokens, missing identities and unknown roles fail closed.
The OTP-cookie endpoint and client session state do not establish API authorization.

All known admin roles may list images. `view_only` cannot upload. Other known admin
roles may upload. This policy is enforced on the server. Role changes/revocation take
effect when the backend's access token expires; immediate revocation would require a
backend session-validation integration. No existing login endpoints are changed.

Obtain bucket-scoped S3 Object Read & Write credentials in R2. A Worker binding or
ordinary Cloudflare API token is not an S3 access-key pair. Configure the same bucket
and CDN origin already in use. For local development use the actual browser origin
(`http://localhost:3000` and `http://127.0.0.1:3000` are different origins).
Do not upload test files into the production bucket: use mocked storage for tests.

## Storage and request behavior

- Keep `website-images/` object keys and `/m/` public paths unchanged. Only validated
  image keys can be listed. Other contents of the shared bucket are never exposed.
- Image data is shared across users; uploader identity is informational metadata.
- Upload original bytes serially, up to 20 files per batch. Validate actual image
  headers/dimensions, allowed formats, 10 MiB, 20,000 pixels per side and 80 megapixels.
  SVG is excluded. Unique keys and conditional puts prevent overwrites.
- API responses use `private, no-store`. API requests require a real Bearer token;
  mutations also require the exact configured Origin. There is no environment-token
  fallback and no cookie-only API access.
- Search is bounded to 150 objects per call, with continuation cursors. Each normal
  page lists 50 keys. Unlike a Worker R2 binding, S3 listing omits custom metadata, so
  the server reads metadata separately, five objects at a time. This adds bounded
  Class B operations. File names and original metadata remain visible.
- Uploads/storage calls have timeouts, no automatic upload retries and no recurring
  deployment tasks. User retries are explicit. On a network timeout, refresh the
  library before retrying because the write may already have completed.
- Per-process request windows permit 30 uploads and 60 lists per user per minute.
  The map is bounded and expires entries. For multiple replicas add an ingress/shared
  rate limit; these windows are not a distributed quota.
- UI thumbnails use the public CDN directly with lazy loading. Uploads do not resize
  or recompress originals. The CDN retains immutable one-year caching and ETags.

## Migration and retirement

1. Keep `upload.truetym.com` and its Worker active throughout implementation and QA.
2. Validate admin login/token claims, roles, missing/expired credentials, uploads,
   search, pagination and copied URLs. Test storage with mocks before live approval.
3. Confirm an existing production image URL and bytes are unchanged after integration.
4. `cloudflare/image-cdn/` contains the CDN-only successor Worker. It serves GET/HEAD
   image paths and the legacy redirect, with Cache API and conditional 304 responses.
   It cannot serve login, listing, upload APIs or arbitrary shared-bucket cache objects.
   Its configuration deliberately has no domain routes; nothing takes over production
   by merely building or deploying the admin application.
5. Separately review and deploy the CDN Worker, then move ONLY `cdn.truetym.com` to it.
   Verify existing URLs, image bytes, cache headers, HEAD/304 and unrelated-path 404s.
   Keep the old Worker available for rollback during the observation period.
6. Only after those checks remove the `upload.truetym.com` domain and old UI Worker,
   revoke its unused login/deployment credentials and archive/delete `truetym-upload`.
   Retain this repository's CDN source, the bucket, every image and the CDN hostname.

Do not publish the whole R2 bucket directly: it also stores landing-page cache data,
and direct publication would lose the established `/m/` mapping. Deleting a GitHub
repository does not delete its running Worker; retire infrastructure explicitly.

## Local checks

`npm run test:image-library` runs isolated authentication, storage, input-validation
and CDN tests with fake credentials and mocked storage. `npx tsc --noEmit` and the
production build check integration. Passing these does not verify the real admin
backend token contract, production R2 credentials or a live Cloudflare cutover.
