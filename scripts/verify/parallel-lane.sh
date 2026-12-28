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
# Only patterns-chromium-desktop, patterns-webkit and pages-webkit-1 to -3 set PREVIEW_TRACE_PROFILE
# (preview/playwright.config.ts), one value per lane name, in both the full (preview-full-lane) and the scoped
# (preview-scoped-lane) matrix: chromium-desktop-noscreencast for the desktop project,
# webkit-desktop-noscreencast for the desktop webkit project. The profiled project drops trace screencast frames
# and saves an only-on-failure PNG; webkit-mobile keeps the full trace. Every other lane passes the CLI
# --trace=retain-on-failure. An inherited value is rejected so that no other lane or caller can change the trace.
if [ -n "${PREVIEW_TRACE_PROFILE+x}" ]; then
  echo "PREVIEW_TRACE_PROFILE is set only by this script for patterns-chromium-desktop, patterns-webkit and pages-webkit-1 to -3; inherited value rejected" >&2
  exit 2
fi
TRACE_PROFILE=
case "$LANE" in
  ssr)
    BROWSERS=(chromium webkit)
    PROJECTS=(desktop mobile webkit webkit-mobile)
    ;;
  patterns-chromium-desktop)
    BROWSERS=(chromium)
    PROJECTS=(desktop)
    TRACE_PROFILE=chromium-desktop-noscreencast
    ;;
  patterns-chromium-mobile)
    BROWSERS=(chromium)
    PROJECTS=(mobile)
    ;;
  pages-chromium-1 | pages-chromium-2 | pages-chromium-3 | components-chromium)
    BROWSERS=(chromium)
    PROJECTS=(desktop mobile)
    ;;
  patterns-webkit | pages-webkit-1 | pages-webkit-2 | pages-webkit-3)
    BROWSERS=(webkit)
    PROJECTS=(webkit webkit-mobile)
    TRACE_PROFILE=webkit-desktop-noscreencast
    ;;
  components-webkit)
    BROWSERS=(webkit)
    PROJECTS=(webkit webkit-mobile)
    ;;
  *)
    echo "unknown lane: $LANE" >&2
    exit 2
    ;;
esac
# The lane's Playwright workers are defined only in LANES (scripts/quality/parallel-selection.mjs): 3 for ssr, 2 for the
# WebKit lanes and the Chromium lanes. lane-start records the same value and the judges check it, in both scopes.
WORKERS=$(node scripts/quality/parallel-selection.mjs workers "$LANE")
code=$?
if [ "$code" -ne 0 ] || ! [[ "$WORKERS" =~ ^[1-9][0-9]*$ ]]; then
  printf 'Playwright workers of lane %s were not read from LANES: exit %s, value "%s"\n' "$LANE" "$code" "$WORKERS" >&2
  exit 2
fi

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
# Remove the apt sources that Playwright's system packages do not come from (packages.microsoft.com): a failing source
# makes apt-get update, and so the install, fail (HTTP 403 in run 48795095397). scripts/verify/apt-sources.mjs
node scripts/verify/apt-sources.mjs prune
code=$?
if [ "$code" -eq 0 ]; then
  # npx playwright install --with-deps, ended when it makes no progress and then repeated once; a repetition adds the
  # events browser-install-timeout and browser-install-retry.
  node scripts/verify/install-browsers.mjs --evidence "$OUT" --lane "$LANE" "${BROWSERS[@]}"
  code=$?
fi
event browser-install-end
if [ "$code" -ne 0 ]; then
  printf 'browser installation failed: exit %s; no test has run\n' "$code" >&2
  exit "$code"
fi
node scripts/verify/measure-runtime-versions.mjs "$OUT/runtime-versions.json" "$LANE" || exit $?

args=()
for project in "${PROJECTS[@]}"; do
  args+=("--project=$project")
done
args+=("--workers=$WORKERS" "--reporter=list,json" "--output=$OUT/test-results")
if [ -n "$TRACE_PROFILE" ]; then
  # The CLI --trace would replace the per-project trace of the config, so it is not passed here.
  export PREVIEW_TRACE_PROFILE=$TRACE_PROFILE
else
  args+=(--trace=retain-on-failure)
fi
# Beside the tests of WebKit: reads the stacks of a web process that is still running after its browser has closed.
# It touches no process of an open browser, and nothing here has an effect on the result (webkit-records.mjs).
WATCH_PID=
if [[ " ${BROWSERS[*]} " == *" webkit "* ]]; then
  node scripts/verify/webkit-records.mjs watch "$OUT" &
  WATCH_PID=$!
fi
event test-start
TEST_START=$(date +%s)
node node_modules/playwright/cli.js test -c preview/playwright.config.ts \
  "--test-list=$OUT/selection.txt" \
  "${args[@]}"
code=$?
event test-end
if [ -n "$WATCH_PID" ]; then
  kill "$WATCH_PID" 2>/dev/null || true
  wait "$WATCH_PID" 2>/dev/null || true
  # Only after a failure: the signals and stacks of the WebKit processes that ended with a core.
  if [ "$code" -ne 0 ]; then
    timeout -k 5 300 node scripts/verify/webkit-records.mjs collect "$OUT" "$TEST_START" || true
  fi
fi
exit "$code"
