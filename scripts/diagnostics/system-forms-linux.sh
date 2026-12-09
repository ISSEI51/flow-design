#!/usr/bin/env bash
set -euo pipefail

mode=${1:?mode required}
out=${2:?output directory required}
mkdir -p "$out"

parent=5e36b109da22e77007e23afdddcf220953adeb41
branch=diag/system-forms-linux-5e36b10
targets='a component outage that stops operations is shown and announced at once; a slowdown waits for the display delay|double submit sends one request; failure keeps the input; server-side errors show on the field'
projects=(--project=desktop --project=mobile --project=webkit --project=webkit-mobile)

case "$mode" in
  verify-source)
    ref=${GITHUB_REF:-refs/heads/$(git branch --show-current)}
    {
      printf 'ref=%s\n' "$ref"
      printf 'head=%s\n' "$(git rev-parse HEAD)"
      printf 'parent=%s\n' "$(git rev-parse HEAD^)"
      printf 'lockfile_blob=%s\n' "$(git rev-parse HEAD:package-lock.json)"
      printf 'system_states_spec_blob=%s\n' "$(git rev-parse HEAD:preview/tests/system-account-system.spec.ts)"
      printf 'forms_spec_blob=%s\n' "$(git rev-parse HEAD:preview/tests/forms-workflows.spec.ts)"
    } > "$out/source.txt"
    git diff --name-only "$parent" HEAD | sort > "$out/changed-files.txt"
    test "$ref" = "refs/heads/$branch"
    test "$(git rev-parse HEAD^)" = "$parent"
    test "$(git rev-parse HEAD:package-lock.json)" = 4700ec5acfcf68605a17c2953253e6497bd2e0ac
    test "$(git rev-parse HEAD:preview/tests/system-account-system.spec.ts)" = 9078d47fe347831a643730bfffd6829c26351d68
    test "$(git rev-parse HEAD:preview/tests/forms-workflows.spec.ts)" = 6aec7938c93280b7bb4d1b3661b14155bc0f94c4
    test "$(git rev-parse HEAD:preview/playwright.config.ts)" = f86384ce7d9e6cde387264dd8839c117ac6fcd08
    diff -u <(printf '%s\n' '.github/workflows/system-forms-linux-diagnostic.yml' 'scripts/diagnostics/system-forms-linux-review.mjs' 'scripts/diagnostics/system-forms-linux.sh') "$out/changed-files.txt"
    git diff --check "$parent" HEAD
    ;;
  list)
    node scripts/diagnostics/system-forms-linux-review.mjs versions "$out"
    node_modules/.bin/playwright test -c preview/playwright.config.ts --list "${projects[@]}" --grep "$targets" --reporter=json > "$out/list.json"
    node scripts/diagnostics/system-forms-linux-review.mjs list "$out"
    ;;
  run)
    export PLAYWRIGHT_JSON_OUTPUT_FILE="$out/report.json"
    set +e
    node_modules/.bin/playwright test -c preview/playwright.config.ts "${projects[@]}" --grep "$targets" --workers=3 --retries=0 --repeat-each=1 --trace=on --reporter=list,json --output="$out/test-results" > "$out/raw.log" 2>&1
    result=$?
    set -e
    printf '%s\n' "$result" > "$out/raw-exit-code"
    exit "$result"
    ;;
  *)
    echo "unknown mode: $mode" >&2
    exit 2
    ;;
esac
