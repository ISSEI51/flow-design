#!/usr/bin/env bash
# Dedicated, branch-only diagnostic. Run only the two desktop Select cases.
set -euo pipefail

FIXED=f31518da7c7a094805f7007b921cfb7fefa121fe
FIXED_SPEC_BLOB=5b7aa3373e6d5268a776296ddce4ce6cda0f78ec
CANDIDATE_SPEC_BLOB=3f7b5efa79bc6941390203fe7b74798338c54d2d
PATCH_BLOB=ae03588d144ca01f276a50308f9b8e4220753940
ENCODED_PATCH_BLOB=f4030c870a64f0afb7f4c59a4b8d7576d2ab61ea
BRANCH=diag/overlay-linux-48242269197
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$SCRIPT_DIR/../.." && pwd)
ENCODED_PATCH="$SCRIPT_DIR/overlay-opening-order-021d4bf.patch.b64"
SPEC=preview/tests/overlay-opening-order.spec.ts
OUT=${OVERLAY_DIAGNOSTIC_OUT:-${RUNNER_TEMP:-/private/tmp}/overlay-linux-control}
PATCH="$OUT/overlay-opening-order-021d4bf.patch"

decode_patch() {
  mkdir -p "$OUT"
  test "$(git hash-object "$ENCODED_PATCH")" = "$ENCODED_PATCH_BLOB"
  node -e 'const fs=require("node:fs"); const encoded=fs.readFileSync(process.argv[1],"utf8").trim(); fs.writeFileSync(process.argv[2],Buffer.from(encoded,"base64"))' \
    "$ENCODED_PATCH" "$PATCH"
  test "$(git hash-object "$PATCH")" = "$PATCH_BLOB"
}

verify_source() {
  cd "$REPO"
  decode_patch
  test "$(git rev-parse HEAD^)" = "$FIXED"
  test "$(git rev-list --count "$FIXED"..HEAD)" = 1
  if [ "${GITHUB_ACTIONS:-}" = true ]; then
    test "${GITHUB_EVENT_NAME:-}" = push
    test "${GITHUB_REF:-}" = "refs/heads/$BRANCH"
    test "${GITHUB_REPOSITORY:-}" = ISSEI51/flow-design
    test "${GITHUB_SHA:-}" = "$(git rev-parse HEAD)"
  else
    test "$(git branch --show-current)" = "$BRANCH"
  fi
  local actual expected
  actual=$(git diff --name-only "$FIXED" HEAD)
  expected=$(printf '%s\n' \
    .github/workflows/overlay-linux-diagnostic.yml \
    scripts/diagnostics/overlay-linux-control.sh \
    scripts/diagnostics/overlay-linux-review.mjs \
    scripts/diagnostics/overlay-opening-order-021d4bf.patch.b64)
  test "$actual" = "$expected"
  test -z "$(git status --porcelain)"
  test "$(git rev-parse "HEAD:$SPEC")" = "$FIXED_SPEC_BLOB"
  test "$(git hash-object "$SPEC")" = "$FIXED_SPEC_BLOB"
  test "$(git apply --numstat "$PATCH" | cut -f3)" = "$SPEC"
  git apply --check "$PATCH"
  printf 'source verified: branch=%s head=%s parent=%s fixed-spec=%s patch=%s\n' \
    "$BRANCH" "$(git rev-parse HEAD)" "$FIXED" "$FIXED_SPEC_BLOB" "$PATCH_BLOB"
}

check_port() {
  node -e 'const net=require("node:net"); const server=net.createServer(); server.once("error", e => { console.error(e.message); process.exitCode=2 }); server.listen(Number(process.argv[1]), "127.0.0.1", () => server.close())' "$1"
}

record_versions() {
  node -e '
    const fs = require("node:fs")
    const os = require("node:os")
    const { chromium, webkit } = require("@playwright/test")
    ;(async () => {
      const versions = {}
      for (const [name, type] of [["chromium", chromium], ["webkit", webkit]]) {
        const browser = await type.launch()
        try { versions[name] = browser.version() } finally { await browser.close() }
      }
      const osRelease = fs.readFileSync("/etc/os-release", "utf8")
      const ubuntuVersion = osRelease.match(/^VERSION_ID="?([^"\n]+)"?$/m)?.[1] ?? null
      fs.writeFileSync(process.argv[1], JSON.stringify({
        time: new Date().toISOString(), os: os.platform(), release: os.release(), ubuntuVersion,
        node: process.version, nodeLts: process.release.lts ?? null,
        playwright: require("@playwright/test/package.json").version,
        vite: require("vite/package.json").version, browserVersions: versions,
      }, null, 2) + "\n", { flag: "wx" })
    })().catch(error => { console.error(error); process.exitCode = 1 })
  ' "$OUT/versions.json"
}

run_group() {
  local name=$1 source=$2 port=$3 selection=$4
  local dest="$OUT/$name"
  mkdir -p "$dest"
  cd "$source"
  export PREVIEW_TEST_PORT=$port
  export PLAYWRIGHT_JSON_OUTPUT_FILE="$dest/report.json"
  node node_modules/playwright/cli.js test -c preview/playwright.config.ts \
    preview/tests/overlay-opening-order.spec.ts \
    --project=desktop --project=webkit --workers=1 --grep="$selection" --list \
    > "$dest/selection.txt"
  grep -q '^Total: 4 tests in 1 file$' "$dest/selection.txt"
  local exit_code=0
  timeout -s TERM -k 15s 4m node node_modules/playwright/cli.js test \
    -c preview/playwright.config.ts preview/tests/overlay-opening-order.spec.ts \
    --project=desktop --project=webkit --workers=1 --grep="$selection" \
    --reporter=list,json --trace=on --output="$dest/test-results" \
    > "$dest/raw.log" 2>&1 || exit_code=$?
  printf '%s\n' "$exit_code" > "$dest/exit-code"
  printf '%s exit=%s\n' "$name" "$exit_code"
}

run_diagnostic() {
  test "${GITHUB_ACTIONS:-}" = true
  verify_source
  test "$(node -p 'process.version')" = v26.14.0
  test "$(node -p 'require("@playwright/test/package.json").version')" = 1.65.1
  check_port 5490
  check_port 5491
  mkdir -p "$OUT"
  printf '%s\n' "$(git rev-parse HEAD)" > "$OUT/diagnostic-head"
  printf '%s\n' "$FIXED" > "$OUT/fixed-head"
  record_versions

  # Keep the isolated source and node_modules outside the uploaded evidence.
  local candidate="${RUNNER_TEMP}/overlay-linux-candidate-source"
  mkdir -p "$candidate"
  git archive "$FIXED" | tar -x -C "$candidate"
  test "$(git hash-object "$candidate/$SPEC")" = "$FIXED_SPEC_BLOB"
  (cd "$candidate" && git apply --check "$PATCH" && git apply "$PATCH")
  test "$(git hash-object "$candidate/$SPEC")" = "$CANDIDATE_SPEC_BLOB"
  printf '%s\n' "$CANDIDATE_SPEC_BLOB" > "$OUT/candidate-spec-blob"
  cp -a "$REPO/node_modules" "$candidate/node_modules"
  unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS

  local original='(?<!Multi )Select inside a (Dialog|Popover)$'
  local controls='Dialog scale is near its endpoint before Select opens$|Popover scale reaches endpoint before Select opens$'
  run_group fixed "$REPO" 5490 "$original"
  run_group candidate "$candidate" 5491 "$original"
  run_group endpoint-controls "$candidate" 5491 "$controls"
}

case "${1:-}" in
  verify-source) verify_source ;;
  run) run_diagnostic ;;
  *) printf 'usage: %s verify-source|run\n' "$0" >&2; exit 2 ;;
esac
