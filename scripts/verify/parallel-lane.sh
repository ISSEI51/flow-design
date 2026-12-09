#!/usr/bin/env bash
# Run one CI browser lane. lane-start has already written selection.txt.
# The direct Playwright CLI avoids the npm group's intentionally protected
# selection entry point; the judge verifies this lane against that entry point.
# The caller tees this script's stdout/stderr to raw.log and stores its exit code.
set -u

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <evidence-dir> <lane-id>" >&2
  exit 2
fi
if [ "${GITHUB_ACTIONS:-}" != true ]; then
  echo "parallel-lane.sh runs only in GitHub Actions" >&2
  exit 2
fi

OUT=$1
LANE=$2
case "$LANE" in
  ssr)
    BROWSERS=(chromium webkit)
    PROJECTS=(desktop mobile webkit webkit-mobile)
    ;;
  patterns-chromium-desktop)
    BROWSERS=(chromium)
    PROJECTS=(desktop)
    ;;
  patterns-chromium-mobile)
    BROWSERS=(chromium)
    PROJECTS=(mobile)
    ;;
  pages-chromium | components-chromium)
    BROWSERS=(chromium)
    PROJECTS=(desktop mobile)
    ;;
  patterns-webkit | pages-webkit | components-webkit)
    BROWSERS=(webkit)
    PROJECTS=(webkit webkit-mobile)
    ;;
  *)
    echo "unknown lane: $LANE" >&2
    exit 2
    ;;
esac

if [ ! -s "$OUT/selection.txt" ] || [ ! -s "$OUT/selection.json" ]; then
  echo "lane-start did not provide a nonempty selection: $OUT" >&2
  exit 2
fi
if [ -e "$OUT/report.json" ] || [ -e "$OUT/test-results" ]; then
  echo "lane output already exists: $OUT" >&2
  exit 2
fi
mkdir -p "$OUT"
export PREVIEW_TEST_PORT=5489
export PLAYWRIGHT_JSON_OUTPUT_FILE="$OUT/report.json"
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS

event() {
  printf '{"time":"%s","phase":"%s","laneId":"%s"}\n' \
    "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$1" "$LANE" >> "$OUT/events.jsonl"
  printf 'PHASE %s %s\n' "$LANE" "$1"
}

node scripts/verify/lane-heartbeat.mjs "$OUT" 60 &
HEARTBEAT_PID=$!
stop_heartbeat() {
  kill "$HEARTBEAT_PID" 2>/dev/null || true
  wait "$HEARTBEAT_PID" 2>/dev/null || true
}
trap stop_heartbeat EXIT

event browser-install-start
npx playwright install --with-deps "${BROWSERS[@]}"
code=$?
event browser-install-end
if [ "$code" -ne 0 ]; then
  printf 'browser installation failed: exit %s\n' "$code" >&2
  exit "$code"
fi
node scripts/verify/measure-runtime-versions.mjs "$OUT/runtime-versions.json" "$LANE" || exit $?

args=()
for project in "${PROJECTS[@]}"; do
  args+=("--project=$project")
done
event test-start
node node_modules/playwright/cli.js test -c preview/playwright.config.ts \
  "--test-list=$OUT/selection.txt" \
  "${args[@]}" \
  --workers=3 \
  --reporter=list,json \
  "--output=$OUT/test-results" \
  --trace=retain-on-failure
code=$?
event test-end
exit "$code"
