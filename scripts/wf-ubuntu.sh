#!/usr/bin/env bash
# Mac entry point. Build and test only in Docker on the verified Ubuntu host.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:-ci}
case "$mode" in
  deps|check|ci|worker|preview|logs|stop|tunnel|login) ;;
  *) echo 'Usage: bash scripts/wf-ubuntu.sh [deps|check|ci|worker|preview|logs|stop|tunnel|login]' >&2; exit 2 ;;
esac

options=(-o BatchMode=yes -o PreferredAuthentications=publickey -o ConnectionAttempts=1
  -o ConnectTimeout=16 -o StrictHostKeyChecking=yes -o ForwardAgent=no)
remote() { /usr/bin/ssh -S none "${options[@]}" wf-ubuntu "$@"; }
config=$(/usr/bin/ssh -T -G wf-ubuntu | awk '/^(hostname|port|user|identityfile|hostkeyalias|hostkeyalgorithms|proxyusefdpass) / {print}')
if [[ $config != $'user wf-ubuntu\nhostname wf-ubuntu-node\nport 22\nproxyusefdpass yes\nhostkeyalgorithms ssh-ed25519\nhostkeyalias wf-ubuntu-node\nidentityfile ~/.ssh/wf-ubuntu' ]]; then
  echo 'Unexpected SSH configuration for wf-ubuntu' >&2; exit 1
fi
identity=$(remote 'whoami && hostname')
[[ $identity == $'wf-ubuntu\nwf-ubuntu' ]] || { echo 'Unexpected SSH host or user' >&2; exit 1; }

case "$mode" in
  login)
    [[ -t 1 ]] || { echo 'Use an interactive terminal to view the preview login' >&2; exit 1; }
    remote 'docker exec okb-preview-20261214 head -n 1 /home/okb/preview-login'
    exit ;;
  tunnel)
    remote 'curl -fsS http://127.0.0.1:3451/api/health/ready'
    exec /usr/bin/ssh -S none "${options[@]}" -N -o ExitOnForwardFailure=yes \
      -L 127.0.0.1:3451:127.0.0.1:3451 wf-ubuntu ;;
  logs|stop)
    remote "set -e; id=\$(docker inspect --type container --format '{{if eq (index .Config.Labels \"okb.preview\") \"20261214\"}}{{.Id}}{{end}}' okb-preview-20261214); test -n \"\$id\"; docker $mode \"\$id\"; if [ '$mode' = stop ]; then docker rm \"\$id\"; fi"
    exit ;;
esac

# Only project sources and manifests are build inputs. Git also lists removed
# tracked paths, so check existence and exclude symlinks before archiving.
mkdir -p tmp
source_tmp="$(pwd -P)/tmp"
[[ ! -L "$source_tmp" ]] || { echo 'Refusing linked tmp directory' >&2; exit 1; }
archive=$(mktemp "$source_tmp/okb-source.XXXXXXXX")
trap '[[ $archive == "$source_tmp"/okb-source.???????? ]] && rm -f -- "$archive"' EXIT
git ls-files -z --cached --others --exclude-standard | while IFS= read -r -d '' file; do
  [[ -f "$file" && ! -L "$file" ]] || continue
  if [[ $file == .dependency-cruiser.cjs ]]; then
    printf './%s\0' "$file"
    continue
  fi
  case "/$file" in
    */.*|*/node_modules/*|*/test-results/*|*/coverage/*|*.env|*.env.*|*.pem|*.key|*.p12|*.pfx|*.tsbuildinfo|*/credentials*|*/secrets*) continue ;;
  esac
  case "$file" in
    src/*|public/*|scripts/*|tests/*|patches/*.patch|*.config.*|vitest.setup.ts|wrangler.jsonc|tsconfig.json|cloudflare-env.d.ts|package.json|pnpm-lock.yaml|pnpm-workspace.yaml|Dockerfile.wf|AGENTS.md|README.md|project-context.md|preferences.md|docs/*.md)
      printf './%s\0' "$file" ;;
  esac
done | COPYFILE_DISABLE=1 tar --no-xattrs -czf "$archive" --null -T -
digest=$(shasum -a 256 "$archive" | cut -d' ' -f1)
echo "Source SHA-256 $digest"

root=/home/wf-ubuntu/openknowbase-20261214
run=$(remote "set -e; umask 077; mkdir -p '$root'; test \"\$(realpath '$root')\" = '$root'; mktemp -d '$root/run.XXXXXXXX'")
[[ $run == "$root"/run.???????? ]] || exit 1
echo "Ubuntu workspace $run"
/usr/bin/scp -S /usr/bin/ssh -o ControlPath=none "${options[@]}" "$archive" "wf-ubuntu:$run/source.tgz"
remote "set -e; cd '$run'; echo '$digest  source.tgz' | sha256sum -c -; mkdir source; tar xzf source.tgz -C source; cd source; bash scripts/wf-run.sh $mode"
