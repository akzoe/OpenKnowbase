# Project context

## Large goal

Keep React, Next.js and Payload. Extract reusable TypeScript modules from OpenKnowbase to reduce repeated work across projects.

## Library

- docs/
- plans/
- preferences.md

## Tracker

- 2026-12-14 [Payload plugin reuse on Cloudflare](plans/payload-cloudflare-reuse.plan.md) planned. Steps 0-5 of the reuse plan executed; pilot adopted storage-r2 as-is (see the entry below). Use this plan for plugin selection, template trials and upgrade checks.
- 2026-12-14 Extracted the first independent TypeScript module for raster uploads. Local checks passed (152 tests, 4 skipped). See [reuse notes](docs/reusable-modules.md). A second product has not adopted it yet.
- 2026-12-14 Payload R2 plugin reuse pilot: **adopt the official `@payloadcms/storage-r2` directly** (no wrapper, no new package). Template valid/disabled/restored controls pass on workerd (disabled upload 500 `EPERM /bundle/media`, zero objects; re-enabled copy passes upload/restart; cold restart of a fresh enabled copy proves homepage/admin/media persistence byte-identically); template's identical-artifact comparison is HELD (no payload 3.96.x template revision exists upstream, last 3.x pin is 3.82.1) so it is a cross-version compatibility check only; template native suites run (int 1/1 pass, e2e 3/4 with one template-native list-view failure). OpenKnowbase: test-only seed fixture + Node spec + extended repeatable Worker smoke prove admin read, exact-403 denials for reader/guest file and collection reads, admin/reader/guest create/PATCH/DELETE refusal with unchanged row and object counts, login, reading access, restart and rollback drills. Final runs exit 0: ci `run.BYfRsBHe` (159 Vitest, 57 HTTP, 15 Chromium), worker `run.lez33tF5`, both Source SHA-256 `e06adf85…`; hash-verified replays pass against frozen baseline and final candidate trees. Evidence: [verification](docs/verification.md), recipe: [reuse notes](docs/reusable-modules.md). Gaps: no commerce writes in workerd (sandbox disabled by design), cross-product reuse unproven until a second real product, bundle size unknown. Tracker note: deleting the plugin or migrating avatars into it remains a deferred product decision.
- 2026-12-14 Redesign admin backend UI: done. Modern SaaS direction (cool slate surfaces, dark sidebar, indigo accent) applied to both the operations workspace and the Payload admin. wf-ubuntu CI green (148 Vitest, 57 HTTP, 15 Chromium flows, run.NJmAHnMf); visual evidence in docs/previews/admin-redesign/ and docs/verification.md.

## Local

"Local" means the user's computer.

- Current branch: main
- Uncommitted changes: yes — the repository carries intentional uncommitted source changes from earlier work (snapshot-based acceptance). Do not commit or revert them.
- Running processes: preview container okb-preview-20261214 on wf-ubuntu serves 127.0.0.1:3451 through the SSH tunnel; the tunnel job must be running on the Mac for local access.
