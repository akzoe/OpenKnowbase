#!/usr/bin/env bash
# Re-run the auth-lock model. Buggy+session must violate; the other three must pass.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
JAR="${TLA2TOOLS:-/tmp/tlaplus/tla2tools.jar}"

if [[ ! -f "$JAR" ]]; then
  mkdir -p "$(dirname "$JAR")"
  curl -fsSL -o "$JAR" \
    https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar
fi

tlc() {
  local module="$1"
  local cfg="$2"
  local out="$3"
  java -XX:+UseParallelGC -Xmx512m -jar "$JAR" -workers 1 -nowarning \
    -metadir "/tmp/tlc-auth-lock-$$-$cfg" -config "$ROOT/$cfg" \
    "$ROOT/$module" >"$ROOT/$out" 2>&1 || true
}

cleanup() {
  rm -rf "$ROOT/states" "$ROOT"/*_TTrace_* /tmp/tlc-auth-lock-"$$"-*
}
trap cleanup EXIT

tlc AuthLock.tla AuthLockBuggy.cfg tlc-buggy.txt
tlc AuthLock.tla AuthLockCorrect.cfg tlc-correct.txt
tlc AuthLock.tla AuthLockNoSession.cfg tlc-nosession.txt
tlc SequentialPrefix.tla SequentialPrefix.cfg tlc-prefix.txt

fail=0
grep -q "Invariant AttemptsMatch is violated" "$ROOT/tlc-buggy.txt" || fail=1
grep -q "Model checking completed. No error has been found." "$ROOT/tlc-correct.txt" || fail=1
grep -q "Model checking completed. No error has been found." "$ROOT/tlc-nosession.txt" || fail=1
grep -q "Model checking completed. No error has been found." "$ROOT/tlc-prefix.txt" || fail=1

if [[ "$fail" -ne 0 ]]; then
  echo "TLC results did not match the expected bug / proofs" >&2
  exit 1
fi

echo "TLC: buggy+session violates AttemptsMatch; correct, no-session, and prefix hold."
