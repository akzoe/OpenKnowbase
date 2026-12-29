#!/usr/bin/env bash
# Executes on wf-ubuntu from a fresh source snapshot. The dependency builder has
# registry access, while the application CI container only has loopback.
set -euo pipefail
root=/home/wf-ubuntu/openknowbase-20261214
[[ $(hostname) == wf-ubuntu && $(id -u) == 1000 && $(pwd -P) == "$root"/run.????????/source ]]
mode=$1
build_runtime() (
  flock 9
  # The image already contains pnpm, node_modules and fonts. Keep explicit
  # deps runs available to populate and verify the host-side build inputs.
  if [[ $mode != deps ]] && docker image inspect "$image" >/dev/null 2>&1; then
    return 0
  fi
  local node='node:24-bookworm@sha256:9a870218441ce75f25e49dff2ab2a8eefd47004b77da810b4b51986adf4cffcc'
  local deps=$root/deps
  mkdir -p "$deps/fonts" "$deps/patches" "$root/tools"
  if [[ ! -f $root/tools/pnpm-11.29.1.tgz ]]; then
    docker run --rm --user node -v "$root/tools:/tools" -w /tools "$node" npm pack --silent pnpm@11.29.1
  fi
  echo "c13adfdbf6ba9addb9714ca4dc9538819d49c16ed3f142ff1d509c259df825378f6884aa6c673b0c67ded5d08e7ca5e052393a4d638f72ef3981472989836c73  $root/tools/pnpm-11.29.1.tgz" | sha512sum -c -
  cp "$root/tools/pnpm-11.29.1.tgz" package.json pnpm-workspace.yaml pnpm-lock.yaml "$deps/"
  cp patches/*.patch "$deps/patches/"
  docker run --rm --user node --cap-drop ALL --security-opt no-new-privileges \
    -e CI=1 -e XDG_CACHE_HOME=/work/cache -w /work -v "$deps:/work" "$node" \
    bash -ec 'tar xzf pnpm-11.29.1.tgz -C /tmp; node /tmp/package/bin/pnpm.mjs install --frozen-lockfile --prefer-offline --store-dir=/work/store'
  cp /usr/share/fonts/opentype/noto/Noto{Sans,Serif}CJK-{Regular,Bold}.ttc "$deps/fonts/"
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    docker build --network none --file Dockerfile.wf --tag "$image" "$deps"
  fi
) 9>"$root/deps.lock"

image="local/openknowbase:$(sha256sum Dockerfile.wf package.json pnpm-workspace.yaml pnpm-lock.yaml patches/*.patch | sha256sum | cut -c1-20)"
build_runtime
echo "Docker runtime $image"
[[ $mode != deps ]] || exit 0
flags=(--user 1000:1000 --init --cap-drop ALL --security-opt no-new-privileges --memory 14g --cpus 6 --shm-size 1g)
if [[ $mode == preview ]]; then
  # Keep a failed start inspectable until the EXIT trap has printed its logs.
  flags+=(--name okb-preview-20261214 --label okb.preview=20261214 -p 127.0.0.1:3451:3451)
else
  flags+=(--network none)
fi
id=$(docker create "${flags[@]}" "$image" bash scripts/wf-check.sh "$mode")
trap 'docker rm -f "$id" >/dev/null 2>&1 || true' EXIT
docker cp -a . "$id:/work/"
if [[ $mode == preview ]]; then
  docker start "$id"
  for ((attempt=0; attempt<180; attempt++)); do
    if curl --max-time 3 -fs http://127.0.0.1:3451/api/health/ready; then
      echo ' Preview ready at Ubuntu 127.0.0.1:3451'
      trap - EXIT
      exit 0
    fi
    [[ $(docker inspect --format '{{.State.Running}}' "$id") == true ]] || break
    sleep 2
  done
  docker logs "$id" >&2
  exit 1
fi
docker start -a "$id" || status=$?
if [[ $mode == ci ]]; then
  mkdir -p ../test-results
  docker cp "$id:/work/test-results/previews" ../test-results/ || echo 'No preview screenshots available' >&2
fi
exit "${status:-0}"
