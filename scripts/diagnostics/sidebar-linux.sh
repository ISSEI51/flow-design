#!/usr/bin/env bash
set -euo pipefail

mode=${1:?mode required}
out=${2:?output directory required}
mkdir -p "$out"

parent=8778ab98f88c345d6c32f3b155a2f22f6ec5d5e3
branch=diag/sidebar-linux-8778ab9
target='collapsed items show their name in a tooltip after 700ms'
projects=(--project=desktop --project=webkit)
spec=preview/tests/navigation.spec.ts

case "$mode" in
  verify-source)
    ref=${GITHUB_REF:-refs/heads/$(git branch --show-current)}
    {
      printf 'ref=%s\n' "$ref"
      printf 'head=%s\n' "$(git rev-parse HEAD)"
      printf 'tree=%s\n' "$(git rev-parse HEAD^{tree})"
      printf 'parent=%s\n' "$(git rev-parse HEAD^)"
      printf 'parent_tree=%s\n' "$(git rev-parse HEAD^^{tree})"
      printf 'lockfile_blob=%s\n' "$(git rev-parse HEAD:package-lock.json)"
      printf 'forms_spec_blob=%s\n' "$(git rev-parse HEAD:preview/tests/forms-workflows.spec.ts)"
      printf 'system_states_spec_blob=%s\n' "$(git rev-parse HEAD:preview/tests/system-account-system.spec.ts)"
      printf 'navigation_spec_blob=%s\n' "$(git rev-parse HEAD:preview/tests/navigation.spec.ts)"
      printf 'playwright_config_blob=%s\n' "$(git rev-parse HEAD:preview/playwright.config.ts)"
    } > "$out/source.txt"
    git diff --name-only "$parent" HEAD | sort > "$out/changed-files.txt"
    test "$ref" = "refs/heads/$branch"
    test "$(git rev-parse HEAD^)" = "$parent"
    test "$(git rev-parse HEAD^^{tree})" = 50b0b0a863dd0c91bd7acafc4d9c299f89d6529a
    test "$(git rev-parse HEAD:package-lock.json)" = 4700ec5acfcf68605a17c2953253e6497bd2e0ac
    test "$(git rev-parse HEAD:preview/tests/forms-workflows.spec.ts)" = 6aec7938c93280b7bb4d1b3661b14155bc0f94c4
    test "$(git rev-parse HEAD:preview/tests/system-account-system.spec.ts)" = 9078d47fe347831a643730bfffd6829c26351d68
    test "$(git rev-parse HEAD:preview/tests/navigation.spec.ts)" = ee0342c831a0ecc202a71117563bf3a9d51c3cf9
    test "$(git rev-parse HEAD:preview/playwright.config.ts)" = f86384ce7d9e6cde387264dd8839c117ac6fcd08
    diff -u <(printf '%s\n' '.github/workflows/sidebar-linux-diagnostic.yml' 'scripts/diagnostics/sidebar-linux-review.mjs' 'scripts/diagnostics/sidebar-linux.sh') "$out/changed-files.txt"
    git diff --check "$parent" HEAD
    ;;
  list)
    node scripts/diagnostics/sidebar-linux-review.mjs versions "$out"
    node_modules/.bin/playwright test -c preview/playwright.config.ts "$spec" --list "${projects[@]}" --grep "$target" --reporter=json > "$out/list.json"
    node scripts/diagnostics/sidebar-linux-review.mjs list "$out"
    ;;
  run)
    export PLAYWRIGHT_JSON_OUTPUT_FILE="$out/report.json"
    set +e
    node_modules/.bin/playwright test -c preview/playwright.config.ts "$spec" "${projects[@]}" --grep "$target" --workers=2 --retries=0 --repeat-each=1 --trace=on --reporter=list,json --output="$out/test-results" > "$out/raw.log" 2>&1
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
