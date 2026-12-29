#!/usr/bin/env bash
# One fresh GitHub-hosted runner per job. Only dependency setup has network access.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux ]]
deps=${RUNNER_TEMP:?}/okb-deps
image=okb-ci:local

prepare() {
  local node
  node=$(awk '$1 == "FROM" && $4 == "node" {print $2}' Dockerfile.wf)
  [[ $node == node:*@sha256:* ]]
  mkdir -p "$deps/fonts" "$deps/patches"
  cp package.json pnpm-lock.yaml pnpm-workspace.yaml "$deps/"
  cp patches/*.patch "$deps/patches/"
  if [[ ! -f /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc ]]; then
    sudo apt-get update -qq
    sudo apt-get install -y --no-install-recommends fonts-noto-cjk
  fi
  cp /usr/share/fonts/opentype/noto/Noto{Sans,Serif}CJK-{Regular,Bold}.ttc "$deps/fonts/"

  docker run --rm --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    -e HOME=/tmp -e CI=1 -v "$deps:/work" -w /work "$node" bash -euc '
      npm pack --silent pnpm@11.29.1
      echo "c13adfdbf6ba9addb9714ca4dc9538819d49c16ed3f142ff1d509c259df825378f6884aa6c673b0c67ded5d08e7ca5e052393a4d638f72ef3981472989836c73  pnpm-11.29.1.tgz" | sha512sum -c -
      tar xzf pnpm-11.29.1.tgz -C /tmp
      node /tmp/package/bin/pnpm.mjs install --frozen-lockfile --store-dir=/tmp/store
    '
  docker build --network none -f Dockerfile.wf -t "$image" "$deps"
}

check() {
  # Archive only committed CI inputs. Never mount the checkout or pass a runner token.
  git archive HEAD -- .dependency-cruiser.cjs AGENTS.md README.md project-context.md preferences.md \
    src scripts tests public 'patches/*.patch' 'docs/*.md' '*.config.*' vitest.setup.ts wrangler.jsonc \
    tsconfig.json cloudflare-env.d.ts package.json pnpm-lock.yaml pnpm-workspace.yaml Dockerfile.wf |
    docker run --rm -i --init --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges \
      --network none --shm-size 1g --memory 12g --memory-swap 12g --cpus 4 "$image" bash -euc '
        tar -xf -
        start=$(date +%s%N)
        code=0
        bash scripts/wf-check.sh ci || code=$?
        elapsed=$(( ($(date +%s%N) - start) / 1000000 ))
        if (( code == 0 )); then
          for name in home-desktop home-mobile kb-profile; do
            if [[ ! -s test-results/previews/$name.png ]]; then
              echo "Missing or empty preview: $name.png" >&2
              code=1
            fi
          done
        fi
        peak=unavailable
        if read -r bytes 2>/dev/null < /sys/fs/cgroup/memory.peak && [[ $bytes =~ ^[0-9]+$ ]]; then
          peak=$(( bytes / 1048576 ))
        fi
        printf "CI elapsed_ms=%d peak_mib=%s exit=%d\n" "$elapsed" "$peak" "$code"
        exit "$code"
      '
}

case "${1:-}" in
  prepare) prepare ;;
  test) check ;;
  *) exit 2 ;;
esac
