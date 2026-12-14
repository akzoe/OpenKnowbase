# Reuse across TypeScript projects

Keep React, Next.js and Payload in OpenKnowbase. Keep product rules in the application. Extract standalone functions when a caller can supply the settings without importing application code. Once a second project uses a module, verify both callers before publishing a versioned package. Keep one maintained source.

## Single image upload

[Raster upload](../src/modules/raster-upload.ts) uses standard Web APIs. The caller supplies an unread Request, the file size limit in bytes and an optional field name. For example, a cover upload can use a different policy from an avatar.

```ts
import { readRasterUpload } from '@/modules/raster-upload'

const image = await readRasterUpload(request, 2 * 1024 * 1024, 'cover')
```

The request must contain one multipart field. The default field is `file`. The function returns `null` for invalid input, `'oversize'` for a size violation, or `{ bytes, contentType }`. It allows 16 KiB for multipart overhead and buffers the upload in memory. It checks PNG, JPEG and WebP container markers. It does not decode the image or limit pixel dimensions.

The [avatar adapter](../src/lib/avatar.ts) keeps the 5 MiB policy, object keys and URLs. The application controls authorization and storage. Run `pnpm exec vitest run tests/int/raster-upload.int.spec.ts tests/int/avatar.int.spec.ts` to test the module and the existing integration.

## Payload R2 media storage

Reuse the official `@payloadcms/storage-r2` plugin directly. Do not wrap it, and do not keep a parallel upload registry. Both consumers register the same public configuration option:

```ts
r2Storage({ bucket: binding, collections: { media: true } })
```

Version boundaries matter. Payload 3.96.0 registers the plugin in `plugins: [...]`. Payload 4.0.0-beta.14 moved storage adapters to the top-level `storage: [...]` array. Use the registration style of the Payload version you run.

What the plugin owns: one `media` row, its `_objectkey` column (present in the 3.96.0 initial migration) and the matching R2 object. On Workers it streams reads through Payload's `/api/media/file/<filename>` route, which enforces the collection's `access.read` on every request. No direct R2 URL is generated. `clientUploads` stays off unless a product needs browser-direct uploads. Never enable upload temp files on Workers: that path imports `fs`.

Installation and configuration for a Payload app on Cloudflare Workers:

1. Add `@payloadcms/storage-r2` at the exact Payload version.
2. Add a `media` upload collection with `crop: false` and `focalPoint: false` (no sharp on Workers), and decide its access rules.
3. Bind an R2 bucket in `wrangler.jsonc` and pass it to `r2Storage` in `payload.config.ts`.
4. Regenerate Payload types and the admin import map with the app's scripts. The initial migration keeps `_objectkey`; removing the plugin later needs a migration that drops it.
5. Run the app's own checks plus the probe below.

Probe for any running instance, Node-only and dependency-free:

```bash
node scripts/probe-r2-upload.mjs --base http://127.0.0.1:3451 \
  --collection media --filename seed-probe-pixel.png \
  --email admin@example.com --password '...'          # or --token <jwt>
```

It proves that an upload creates a row and an object, and the file endpoint returns the same bytes. It records the guest read status; add `--require-private` to fail when anonymous reads are allowed. Run it again with `--expect-existing` after a Worker restart to prove persistence. For shared machines set `PROBE_PASSWORD` or `PROBE_TOKEN` from a protected file instead of passing a value on the command line. The OpenKnowbase variant uses phone login, so its Worker smoke in `scripts/wf-worker.sh` covers the same checks instead. `scripts/seed.ts` writes one known `seed-probe-pixel.png` row through the plugin for that smoke; the seed is idempotent and rebuilds the row if its object is missing.

Test and removal notes per consumer:

| Consumer | Files it still needs | Notes |
| --- | --- | --- |
| Official template | `src/payload.config.ts` (`storage` array), `src/collections/Media.ts`, `wrangler.jsonc` R2 binding | Media read is public in the template; the probe checks an authenticated write/read and reports the guest read. Removing the storage adapter makes uploads fail with `EPERM /bundle/media` on workerd and write no R2 object; re-enabling it after a rebuild restores upload and persistence across restart. |
| OpenKnowbase | `src/payload.config.ts` (`plugins` array), `src/collections/Media.ts`, `src/collections/access.ts`, `wrangler.jsonc`, `scripts/seed.ts` fixture, `tests/int/media.int.spec.ts`, `scripts/wf-worker.sh` smoke | Media access is admin-only; every product write stays denied. Avatars still write R2 directly under `avatars/{id}` and do not use the plugin. Removing the plugin also means removing the fixture, spec assertions and the `_objectkey` column migration. |

Local Worker evidence covers local workerd only. Do not claim cross-product savings until a second real product uses this recipe; the template is a compatibility check.
