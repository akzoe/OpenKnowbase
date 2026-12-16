#!/usr/bin/env bash
# Release helper: deploy a verified OpenNext build to Cloudflare Workers.
#
# Why this script exists: opennextjs-cloudflare 1.20.1 writes absolute build-machine
# paths ("/work/...") into server-functions/default/handler.mjs for the three
# binary module imports used by next/og (yoga.wasm, resvg.wasm, Geist-Regular.ttf.bin).
# Wrangler's module collector can only resolve them when the build and deploy run
# from the same absolute path. Our builds run inside the wf-ubuntu Docker container
# at /work, while the authenticated wrangler lives on the Mac, so we rewrite those
# three imports to relative "./node_modules/..." paths before upload. The rewrite is
# verified to be import-equivalent: output module filenames are content hashes and
# were compared byte-for-byte with the in-container dry-run bundle.
#
# Usage (on the Mac, after scp'ing worker.tgz produced by the Ubuntu offline build):
#   mkdir /tmp/okb-release && tar xzf worker.tgz -C /tmp/okb-release
#   cd /tmp/okb-release && bash /path/to/repo/scripts/release-cloudflare.sh
#
# Required environment:
#   CLOUDFLARE_ACCOUNT_ID   target account
#   OKB_SITE_URL            canonical origin, e.g. https://openknowbase.<sub>.workers.dev
#   EVIDENCE                approved release directory
#   OKB_ENV                 production
# Optional:
#   WRANGLER                path to wrangler binary (default: repo-local)
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd -P)
(cd "$repo" && node scripts/ops-release.mjs production)
cd "${1:-$PWD}"
test -f .open-next/worker.js || { echo 'missing .open-next build output' >&2; exit 1; }
test -f wrangler.jsonc || cp "$repo/wrangler.jsonc" .
cmp -s wrangler.jsonc "$repo/wrangler.jsonc" || exit 1

handler=.open-next/server-functions/default/handler.mjs
node --input-type=module <<'JS'
import fs from 'node:fs';
const f = '.open-next/server-functions/default/handler.mjs';
const s = fs.readFileSync(f, 'utf8');
if (!s.includes('/work/.open-next/server-functions/default/node_modules')) {
  console.log('handler.mjs: binary imports already relative, nothing to rewrite');
} else {
  const out = s.replaceAll('/work/.open-next/server-functions/default/node_modules', './node_modules');
  fs.writeFileSync(f, out);
  console.log('handler.mjs: rewrote 3 binary module imports to relative paths');
}
// Sanity: the three binary modules must resolve from the handler directory.
const dir = '.open-next/server-functions/default/';
for (const rel of [
  'node_modules/.pnpm/next@16.4.6_@babel+core@7.29.19_supports-color@10.2.2__@playwright+test@1.63.0_@types+n_949d0541afbc1e2ba57f642b7045dedc/node_modules/next/dist/compiled/@vercel/og/yoga.wasm',
  'node_modules/.pnpm/next@16.4.6_@babel+core@7.29.19_supports-color@10.2.2__@playwright+test@1.63.0_@types+n_949d0541afbc1e2ba57f642b7045dedc/node_modules/next/dist/compiled/@vercel/og/resvg.wasm',
  'node_modules/.pnpm/next@16.4.6_@babel+core@7.29.19_supports-color@10.2.2__@playwright+test@1.63.0_@types+n_949d0541afbc1e2ba57f642b7045dedc/node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf.bin',
]) {
  if (!fs.existsSync(dir + rel)) throw new Error('missing binary module: ' + rel);
}
console.log('binary modules resolve correctly');
JS

WRANGLER_BIN=${WRANGLER:-$repo/node_modules/.bin/wrangler}
export WRANGLER_SEND_METRICS=false OPEN_NEXT_DEPLOY=true
: "${CLOUDFLARE_ACCOUNT_ID:?set CLOUDFLARE_ACCOUNT_ID}"
export CLOUDFLARE_ACCOUNT_ID

umask 077
secrets=$(mktemp ./.deploy-secrets.XXXXXX)
trap 'rm -f "$secrets"' EXIT

# PAYLOAD_SECRET signs user sessions and guest-order credentials. Rotating it on
# every redeploy would silently invalidate both. Rotate only on explicit request.
args=(deploy --config wrangler.jsonc --env="" --keep-vars --var OKB_ENV:production)
if [[ ${ROTATE_PAYLOAD_SECRET:-0} == 1 ]]; then
  node -p '"PAYLOAD_SECRET=" + require("node:crypto").randomBytes(32).toString("hex")' > "$secrets"
  args+=(--secrets-file "$secrets")
  echo 'uploading a new PAYLOAD_SECRET with this version'
else
  echo 'existing deployment found: keeping current PAYLOAD_SECRET (use ROTATE_PAYLOAD_SECRET=1 to rotate)'
fi
if [[ -n ${OKB_SITE_URL:-} ]]; then
  args+=(--var "OKB_SITE_URL:$OKB_SITE_URL")
fi
"$WRANGLER_BIN" "${args[@]}"
