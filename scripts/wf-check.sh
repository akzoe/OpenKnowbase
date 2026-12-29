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
# Snapshot the idle build and Wrangler state before any server opens SQLite.
# Only dependencies are shared. Each shard keeps Playwright's single worker.
shards=3
scratch=$(mktemp -d)
for ((i=2; i<=shards; i++)); do
  mkdir "$scratch/$i"
  tar --exclude=./node_modules --exclude=./.next/cache -cf - . | tar -xf - -C "$scratch/$i"
  ln -s "$PWD/node_modules" "$scratch/$i/node_modules"
done

# Invoked indirectly by the background shard’s EXIT trap.
# shellcheck disable=SC2317
stop_server() {
  local group="-$1" attempt
  kill -TERM -- "$group" 2>/dev/null || true
  for ((attempt=0; attempt<50; attempt++)); do
    kill -0 -- "$group" 2>/dev/null || break
    sleep 0.1
  done
  kill -KILL -- "$group" 2>/dev/null || true
  wait "$1" 2>/dev/null || true
}

run_shard() {
  if (( $1 > 1 )); then cd "$scratch/$1"; fi
  export PORT=$((3450 + $1))
  export PLAYWRIGHT_BASE_URL="http://127.0.0.1:$PORT" OKB_SITE_URL="http://127.0.0.1:$PORT"
  # Stop the whole pnpm process group, including the Next server.
  setsid pnpm start --hostname 127.0.0.1 &
  server=$!
  trap 'stop_server "$server"' EXIT
  for ((attempt=0; attempt<60; attempt++)); do
    kill -0 "$server"
    if curl -fs --max-time 3 "$PLAYWRIGHT_BASE_URL/api/health/ready"; then
      if (( $1 == 1 )); then node scripts/verify-preview.mjs; fi
      pnpm test:e2e --shard="$1/$shards"
      return 0
    fi
    sleep 1
  done
  echo "Next server readiness timed out for shard $1" >&2
  return 1
}

for ((i=1; i<=shards; i++)); do
  run_shard "$i" &
  pids[i]=$!
done
status=0
for ((i=1; i<=shards; i++)); do
  wait "${pids[i]}" || {
    status=$?
    echo "Browser shard $i/$shards failed (exit $status)" >&2
  }
done
# wf-run.sh collects the preview images from the original workspace.
for previews in "$scratch"/*/test-results/previews; do
  if [[ -d $previews ]]; then
    mkdir -p test-results/previews
    cp -a "$previews/." test-results/previews/
  fi
done
exit "$status"
