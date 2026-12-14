#!/usr/bin/env bash
# Runs inside the disposable Docker container. No credentials enter the image.
set -euo pipefail
export OKB_LOCAL=1 OKB_SANDBOX=1 PORT=3451
export PLAYWRIGHT_BASE_URL=http://127.0.0.1:3451 OKB_SITE_URL=http://127.0.0.1:3451
PAYLOAD_SECRET=$(node -p 'crypto.randomBytes(32).toString("hex")')
OKB_SEED_PASSWORD=$(node -p 'crypto.randomBytes(16).toString("hex")')
export PAYLOAD_SECRET OKB_SEED_PASSWORD
pnpm generate:types
pnpm generate:importmap
pnpm migrate
pnpm seed
if [[ $1 == worker ]]; then
  exec bash scripts/wf-worker.sh
fi
if [[ $1 != preview ]]; then
  pnpm lint
  pnpm typecheck
  pnpm test:int
fi
[[ $1 != check ]] || exit 0
pnpm build
if [[ $1 == preview ]]; then
  (umask 077; printf '%s\n' "$OKB_SEED_PASSWORD" > "$HOME/preview-login")
  unset OKB_SEED_PASSWORD
  exec pnpm start --hostname 0.0.0.0
fi
pnpm start --hostname 127.0.0.1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for ((attempt=0; attempt<60; attempt++)); do
  kill -0 "$server"
  if curl -fs --max-time 3 "$PLAYWRIGHT_BASE_URL/api/health/ready"; then
    node scripts/verify-preview.mjs
    pnpm test:e2e
    exit 0
  fi
  sleep 1
done
echo 'Next server readiness timed out' >&2
exit 1
