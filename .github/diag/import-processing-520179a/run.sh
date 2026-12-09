#!/usr/bin/env bash
# 一時的な診断（非出荷）。1 つの job（shard）の条件:
#   - 対象: preview/tests/pages-workflows-import.spec.ts の setInputFiles を使う 7 test（LINES）、project は webkit だけ。
#   - --repeat-each=72（7 × 72 = 504 回）、--workers=3、--retries=0。3 つの shard は同じ条件で、合計 1,512 回。
#   - trace は正式 lane pages-webkit と同じ: PREVIEW_TRACE_PROFILE=webkit-desktop-noscreencast（webkit project は
#     retain-on-failure、snapshots あり、screencast なし、失敗時の PNG）。CLI の --trace は渡さない。
#     失敗した回だけ trace が残る。trace には console の記録（"[fd-diag]" の行を含む）が入る。
#   - PREVIEW_TEST_PORT=5489、PREVIEW_TEST_FRAME_DELAY_MS と PREVIEW_TEST_TASK_DELAY_MS は外す（parallel-lane.sh と同じ）。
#   - --global-timeout は 38 分（runner 1 台あたり 40 分程度に収める安全の上限。届いた場合は残りが実行されず、summary に出る）。
#   - runner の名前、image、CPU の型式とコア数、メモリを machine.txt に記録する。
#   - 終わった後、失敗した test の trace から console を failed-console.txt に書き出し、summary.json と summary.md を作る。
# 終了コード: 証拠を作れなかった場合（引数、browser の導入）だけ 0 以外。test の失敗は playwright-exit-code に記録する。
#
# 使い方: run.sh <evidence-dir> <results-dir> <shard>
set -u
if [ "$#" -ne 3 ]; then echo "usage: $0 <evidence-dir> <results-dir> <shard>" >&2; exit 2; fi
OUT=$1
RES=$2
SHARD=$3
DIR=.github/diag/import-processing-520179a
REPEAT=72
WORKERS=3
PROJECT=webkit
TRACE_PROFILE=webkit-desktop-noscreencast
GLOBAL_TIMEOUT_MS=2280000
LINES="205 484 499 576 603 632 660"
SPEC=preview/tests/pages-workflows-import.spec.ts
case "$SHARD" in 1|2|3) ;; *) echo "shard must be 1, 2 or 3: $SHARD" >&2; exit 2 ;; esac
if [ -n "${PREVIEW_TRACE_PROFILE+x}" ]; then echo "PREVIEW_TRACE_PROFILE is set only by this script; inherited value rejected" >&2; exit 2; fi
if [ -e "$OUT/report.json" ] || [ -e "$RES/test-results" ]; then echo "output already exists" >&2; exit 2; fi
mkdir -p "$OUT" "$RES" || exit 2
export PREVIEW_TEST_PORT=5489
export PLAYWRIGHT_JSON_OUTPUT_FILE="$OUT/report.json"
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS

event() {
  printf '{"time":"%s","phase":"%s","shard":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$1" "$SHARD" >> "$OUT/events.jsonl"
  printf 'PHASE shard%s %s\n' "$SHARD" "$1"
}

{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "runner_name ${RUNNER_NAME:-unset}"
  echo "runner_os ${RUNNER_OS:-unset} runner_arch ${RUNNER_ARCH:-unset} runner_environment ${RUNNER_ENVIRONMENT:-unset}"
  echo "image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null)"
  echo "nproc $(nproc 2>/dev/null)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c
  echo "lscpu:"; lscpu 2>/dev/null
  echo "memory:"; free -m 2>/dev/null
  echo "disk:"; df -h / 2>/dev/null
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

node scripts/verify/lane-heartbeat.mjs "$OUT" 60 &
HEARTBEAT_PID=$!
stop_heartbeat() { kill "$HEARTBEAT_PID" 2>/dev/null || true; wait "$HEARTBEAT_PID" 2>/dev/null || true; }
trap stop_heartbeat EXIT

event browser-install-start
npx playwright install --with-deps webkit
code=$?
event browser-install-end
if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
{
  echo "node $(node --version)"
  echo "playwright $(node node_modules/playwright/cli.js --version)"
  node -e 'const b=require("./node_modules/playwright-core/browsers.json").browsers.find((x)=>x.name==="webkit"); console.log(`webkit revision ${b.revision} browserVersion ${b.browserVersion}`)'
} > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

tests=()
for n in $LINES; do tests+=("$SPEC:$n"); done
export PREVIEW_TRACE_PROFILE=$TRACE_PROFILE
args=(test -c preview/playwright.config.ts "--project=$PROJECT" "--workers=$WORKERS" --retries=0 "--repeat-each=$REPEAT"
  "--global-timeout=$GLOBAL_TIMEOUT_MS" "--reporter=list,json" "--output=$RES/test-results" "${tests[@]}")
printf 'PREVIEW_TRACE_PROFILE=%s PREVIEW_TEST_PORT=%s node node_modules/playwright/cli.js %s\n' "$PREVIEW_TRACE_PROFILE" "$PREVIEW_TEST_PORT" "${args[*]}" > "$OUT/command.txt"
cat "$OUT/command.txt"
event test-start
node node_modules/playwright/cli.js "${args[@]}"
code=$?
event test-end
printf '%s\n' "$code" > "$OUT/playwright-exit-code"
echo "playwright exit code $code"

python3 -I "$DIR/console.py" "$RES/test-results" > "$OUT/failed-console.txt" 2>&1
python3 -I "$DIR/summarize.py" "$OUT" "$SHARD"
exit 0
