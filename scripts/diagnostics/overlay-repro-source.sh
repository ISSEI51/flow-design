#!/usr/bin/env bash
# Branch-only diagnostic for the overlay-opening-order failures of run 48263142177 (PR #53 head 09aac78).
# Source checks only; overlay-repro.mjs runs the tests.
#
#   verify          Check that HEAD is the single diagnostic commit directly on 09aac78, that it only adds the
#                   five diagnostic files, that the committed spec and playwright.config.ts are unchanged, and that
#                   the encoded 021d4bf patch turns the 09aac78 spec into the 021d4bf spec blob.
#   prepare <dir>   Run verify, then write <dir>/fixed.spec.ts, <dir>/candidate.spec.ts and the decoded patch.
#                   <dir> must not exist. The candidate spec is never committed; overlay-repro.mjs places it over
#                   the checkout's spec only for the candidate runs and restores the fixed spec afterwards.
set -euo pipefail

BASE=09aac784ab4cb730ae498ad5e07e4f557ec480bb
BRANCH=diag/overlay-repro-09aac78
REPOSITORY=ISSEI51/flow-design
SPEC=preview/tests/overlay-opening-order.spec.ts
CONFIG=preview/playwright.config.ts
FIXED_SPEC_BLOB=5b7aa3373e6d5268a776296ddce4ce6cda0f78ec
CANDIDATE_SPEC_BLOB=3f7b5efa79bc6941390203fe7b74798338c54d2d
CONFIG_BLOB=87b905b83412b6923124284d5006d30b73431dcf
PATCH_BLOB=ae03588d144ca01f276a50308f9b8e4220753940
ENCODED_PATCH_BLOB=f4030c870a64f0afb7f4c59a4b8d7576d2ab61ea
SELECTION_BLOB=0b1ef4e85b20cd3060d5c5f3ec5d500d96ee44b7
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$SCRIPT_DIR/../.." && pwd)
DIAG=scripts/diagnostics
ENCODED_PATCH="$REPO/$DIAG/overlay-opening-order-021d4bf.patch.b64"
SELECTION="$DIAG/overlay-repro-selection.txt"

fail() {
  printf 'overlay-repro-source: %s\n' "$1" >&2
  exit 1
}

same() {
  [ "$2" = "$3" ] || fail "$1: expected $3, got $2"
}

# Write the 021d4bf spec next to an untouched copy of the committed spec. The directory is outside any git
# repository, so git apply works on the plain files there and cannot touch the checkout.
write_sources() {
  local dir=$1
  local patch="$dir/overlay-opening-order-021d4bf.patch"
  local tree="$dir/apply"
  same "encoded patch blob" "$(git hash-object "$ENCODED_PATCH")" "$ENCODED_PATCH_BLOB"
  node -e 'const fs = require("node:fs")
    const encoded = fs.readFileSync(process.env.ENCODED, "utf8").trim()
    fs.writeFileSync(process.env.DECODED, Buffer.from(encoded, "base64"), { flag: "wx" })' \
    || fail "cannot decode the candidate patch"
  same "decoded patch blob" "$(git hash-object "$patch")" "$PATCH_BLOB"
  same "patch target" "$(git apply --numstat "$patch" | cut -f3)" "$SPEC"
  mkdir -p "$tree/$(dirname "$SPEC")"
  git show "HEAD:$SPEC" > "$dir/fixed.spec.ts"
  cp "$dir/fixed.spec.ts" "$tree/$SPEC"
  if (cd "$tree" && git rev-parse --git-dir > /dev/null 2>&1); then
    fail "candidate preparation directory is inside a git repository: $tree"
  fi
  (cd "$tree" && git apply --check "$patch" && git apply "$patch") || fail "candidate patch does not apply"
  cp "$tree/$SPEC" "$dir/candidate.spec.ts"
  rm -rf "$tree"
  same "fixed spec copy blob" "$(git hash-object "$dir/fixed.spec.ts")" "$FIXED_SPEC_BLOB"
  same "candidate spec blob" "$(git hash-object "$dir/candidate.spec.ts")" "$CANDIDATE_SPEC_BLOB"
}

verify() {
  cd "$REPO"
  same "direct parent" "$(git rev-parse HEAD^)" "$BASE"
  same "parent count" "$(git rev-list --parents -n 1 HEAD | wc -w | tr -d ' ')" 2
  if [ "${GITHUB_ACTIONS:-}" = true ]; then
    same "event" "${GITHUB_EVENT_NAME:-}" push
    same "ref" "${GITHUB_REF:-}" "refs/heads/$BRANCH"
    same "repository" "${GITHUB_REPOSITORY:-}" "$REPOSITORY"
    same "checked-out commit" "$(git rev-parse HEAD)" "${GITHUB_SHA:-}"
  else
    same "local branch" "$(git branch --show-current)" "$BRANCH"
  fi
  local expected
  expected=$(printf '%s\n' \
    .github/workflows/overlay-repro-09aac78.yml \
    "$DIAG/overlay-opening-order-021d4bf.patch.b64" \
    "$DIAG/overlay-repro-selection.txt" \
    "$DIAG/overlay-repro-source.sh" \
    "$DIAG/overlay-repro.mjs")
  same "changed files" "$(git diff --name-only "$BASE" HEAD)" "$expected"
  # Every changed path is an added file: no existing file (product code, spec, config, workflow) is modified.
  same "added files" "$(git diff --name-only --diff-filter=A "$BASE" HEAD)" "$expected"
  same "working tree status" "$(git status --porcelain)" ""
  same "committed spec blob" "$(git rev-parse "HEAD:$SPEC")" "$FIXED_SPEC_BLOB"
  same "checked-out spec blob" "$(git hash-object "$SPEC")" "$FIXED_SPEC_BLOB"
  same "committed config blob" "$(git rev-parse "HEAD:$CONFIG")" "$CONFIG_BLOB"
  same "checked-out config blob" "$(git hash-object "$CONFIG")" "$CONFIG_BLOB"
  same "base spec blob" "$(git rev-parse "$BASE:$SPEC")" "$FIXED_SPEC_BLOB"
  same "base config blob" "$(git rev-parse "$BASE:$CONFIG")" "$CONFIG_BLOB"
  same "selection blob" "$(git hash-object "$SELECTION")" "$SELECTION_BLOB"
  same "selection lines" "$(grep -c . "$SELECTION")" 15
  local scratch
  scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/overlay-repro-verify.XXXXXX")
  ENCODED="$ENCODED_PATCH" DECODED="$scratch/overlay-opening-order-021d4bf.patch" write_sources "$scratch"
  rm -rf "$scratch"
  printf 'source verified: branch=%s head=%s tree=%s base=%s fixed-spec=%s candidate-spec=%s config=%s selection=%s\n' \
    "$BRANCH" "$(git rev-parse HEAD)" "$(git rev-parse 'HEAD^{tree}')" "$BASE" "$FIXED_SPEC_BLOB" \
    "$CANDIDATE_SPEC_BLOB" "$CONFIG_BLOB" "$SELECTION_BLOB"
}

prepare() {
  local dir=$1
  [ ! -e "$dir" ] || fail "output already exists: $dir"
  verify
  mkdir -p "$dir"
  dir=$(cd "$dir" && pwd)
  cd "$REPO"
  ENCODED="$ENCODED_PATCH" DECODED="$dir/overlay-opening-order-021d4bf.patch" write_sources "$dir"
  printf 'sources prepared: %s\n' "$dir"
}

case "${1:-}" in
  verify) [ "$#" -eq 1 ] || fail "usage: $0 verify"; verify ;;
  prepare) [ "$#" -eq 2 ] || fail "usage: $0 prepare <new-dir>"; prepare "$2" ;;
  *) fail "usage: $0 verify | prepare <new-dir>" ;;
esac
