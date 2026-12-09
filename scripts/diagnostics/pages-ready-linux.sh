#!/usr/bin/env bash
# Run two original Pages initial-ready cases without changing their assertions.
set -euo pipefail

FIXED=f31518da7c7a094805f7007b921cfb7fefa121fe
BRANCH=diag/pages-ready-linux-48242269197
SPEC=preview/tests/pages-analytics-overview.spec.ts
SPEC_BLOB=9be8b0f1a94f86a612786acde1ac7b2389eaca9c
PROBE_BLOB=70ba4e6400d38ff136c1f23748c94d8556c23426
READ_BLOB=168af3a37a96a1b9edbda47628d084aa900cce54
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$SCRIPT_DIR/../.." && pwd)
OUT=${PAGES_READY_DIAGNOSTIC_OUT:-${RUNNER_TEMP:-/private/tmp}/pages-ready-linux}

verify_source() {
  cd "$REPO"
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
    .github/workflows/pages-ready-linux-diagnostic.yml \
    scripts/diagnostics/pages-ready-linux-review.mjs \
    scripts/diagnostics/pages-ready-linux.sh)
  test "$actual" = "$expected"
  test -z "$(git status --porcelain)"
  test "$(git rev-parse "HEAD:$SPEC")" = "$SPEC_BLOB"
  test "$(git hash-object "$SPEC")" = "$SPEC_BLOB"
  test "$(git rev-parse HEAD:preview/tests/analytics-ready-failure-probe.ts)" = "$PROBE_BLOB"
  test "$(git rev-parse HEAD:preview/tests/analytics-open-diagnostic.ts)" = "$READ_BLOB"
  printf 'source verified: branch=%s head=%s fixed=%s spec=%s probe=%s read=%s\n' \
    "$BRANCH" "$(git rev-parse HEAD)" "$FIXED" "$SPEC_BLOB" "$PROBE_BLOB" "$READ_BLOB"
}

check_port() {
  node -e 'const net=require("node:net"); const s=net.createServer(); s.once("error",e=>{console.error(e.message);process.exitCode=2}); s.listen(Number(process.argv[1]),"127.0.0.1",()=>s.close())' "$1"
}

record_versions() {
  node -e '
    const fs = require("node:fs")
    const os = require("node:os")
    const { webkit } = require("@playwright/test")
    ;(async () => {
      const browser = await webkit.launch()
      let browserVersion
      try { browserVersion = browser.version() } finally { await browser.close() }
      const osRelease = fs.readFileSync("/etc/os-release", "utf8")
      const ubuntuVersion = osRelease.match(/^VERSION_ID="?([^"\n]+)"?$/m)?.[1] ?? null
      fs.writeFileSync(process.argv[1], JSON.stringify({
        time: new Date().toISOString(), os: os.platform(), release: os.release(), ubuntuVersion,
        node: process.version, nodeLts: process.release.lts ?? null,
        playwright: require("@playwright/test/package.json").version,
        vite: require("vite/package.json").version, webkit: browserVersion,
      }, null, 2) + "\n", { flag: "wx" })
    })().catch(error => { console.error(error); process.exitCode = 1 })
  ' "$OUT/versions.json"
}

run_case() {
  local name=$1 title=$2
  local dest="$OUT/$name"
  mkdir -p "$dest"
  export PREVIEW_TEST_PORT=5492
  export PLAYWRIGHT_JSON_OUTPUT_FILE="$dest/report.json"
  node node_modules/playwright/cli.js test -c preview/playwright.config.ts "$SPEC" \
    --project=webkit --workers=1 --grep="$title" --list > "$dest/selection.txt"
  grep -q '^Total: 1 test in 1 file$' "$dest/selection.txt"
  local exit_code=0
  timeout -s TERM -k 10s 90s node node_modules/playwright/cli.js test \
    -c preview/playwright.config.ts "$SPEC" --project=webkit --workers=1 \
    --grep="$title" --reporter=list,json --trace=on \
    --output="$dest/test-results" > "$dest/raw.log" 2>&1 || exit_code=$?
  printf '%s\n' "$exit_code" > "$dest/exit-code"
  printf '%s exit=%s\n' "$name" "$exit_code"
}

run_diagnostic() {
  test "${GITHUB_ACTIONS:-}" = true
  verify_source
  test "$(node -p 'process.version')" = v26.14.0
  test "$(node -p 'require("@playwright/test/package.json").version')" = 1.65.1
  check_port 5492
  mkdir -p "$OUT"
  printf '%s\n' "$(git rev-parse HEAD)" > "$OUT/diagnostic-head"
  printf '%s\n' "$FIXED" > "$OUT/fixed-head"
  printf '%s\n' "$SPEC_BLOB" > "$OUT/spec-blob"
  record_versions
  run_case entry-restriction "the entry of the page shows a restriction as a warning; unverified permissions hide the selected owner's name"
  run_case overview-163 "A → B → A: delayed responses from earlier visits never replace the latest values"
}

case "${1:-}" in
  verify-source) verify_source ;;
  run) run_diagnostic ;;
  *) printf 'usage: %s verify-source|run\n' "$0" >&2; exit 2 ;;
esac
