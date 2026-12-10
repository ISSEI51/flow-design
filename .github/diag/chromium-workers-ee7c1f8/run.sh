#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。
# Chromium の lane と同じ選択（lane-start が作った selection.txt）を、同じ runner で 2 回実行する。
#   - 1 回目と 2 回目は workers 3 と workers 2。shard が奇数なら 3 → 2、偶数なら 2 → 3（順序の影響を見るため）。
#   - それ以外の条件は scripts/verify/parallel-lane.sh の同じ lane と同じ: project（pages-chromium と components-chromium は
#     desktop と mobile、patterns-chromium-desktop は desktop、patterns-chromium-mobile は mobile）、
#     patterns-chromium-desktop だけ PREVIEW_TRACE_PROFILE=chromium-desktop-noscreencast（CLI の --trace なし）、
#     他の 3 lane は --trace=retain-on-failure、--reporter=list,json、retry なし（設定の既定）、PREVIEW_TEST_PORT=5489、
#     PREVIEW_TEST_FRAME_DELAY_MS と PREVIEW_TEST_TASK_DELAY_MS は外す。
#   - 各回の前に Vite のキャッシュ（node_modules/.vite-test）を消し、Quality の lane と同じく空の状態から始める。
#   - 各回に --global-timeout（PASS_GLOBAL_TIMEOUT_MS）を付ける。job の時間の上限のための安全策で、test ごとの期限は変えない。
#   - 実行中は Quality と同じ lane-heartbeat.mjs（60 秒ごと。cpuBusyPercent、空きメモリ）と、sampler.sh（SAMPLE_SECONDS 秒ごと。
#     /proc/stat の steal を含む内訳、load average、PSI、MemAvailable、cgroup の cpu.stat）を記録する。
#   - 実行の前と後に bench.mjs で CPU の速さの目安を測る。
#   - 開始時に CPU、cgroup、メモリの情報を machine.txt に記録する。
# 終了コード: 証拠を作れなかった場合（引数、選択がない、browser の導入の失敗）だけ 0 以外。test の失敗は回ごとの exit-code に記録する。
#
# 使い方: run.sh <lane-start-dir> <evidence-dir> <lane> <shard>
set -u
if [ "$#" -ne 4 ]; then echo "usage: $0 <lane-start-dir> <evidence-dir> <lane> <shard>" >&2; exit 2; fi
LANE_DIR=$1
OUT=$2
LANE=$3
SHARD=$4
DIR=.github/diag/chromium-workers-ee7c1f8
SAMPLE_SECONDS=10
HEARTBEAT_SECONDS=60
PASS_GLOBAL_TIMEOUT_MS=6000000
TRACE_PROFILE=
case "$LANE" in
  patterns-chromium-desktop) PROJECTS="desktop"; TRACE_PROFILE=chromium-desktop-noscreencast ;;
  patterns-chromium-mobile) PROJECTS="mobile" ;;
  pages-chromium | components-chromium) PROJECTS="desktop mobile" ;;
  *) echo "lane must be one of the four Chromium lanes: $LANE" >&2; exit 2 ;;
esac
case "$SHARD" in
  1|3) ORDER="3 2" ;;
  2|4) ORDER="2 3" ;;
  *) echo "shard must be 1..4: $SHARD" >&2; exit 2 ;;
esac
if [ -n "${PREVIEW_TRACE_PROFILE+x}" ]; then echo "PREVIEW_TRACE_PROFILE is set only by this script; inherited value rejected" >&2; exit 2; fi
if [ ! -s "$LANE_DIR/selection.txt" ] || [ ! -s "$LANE_DIR/runner-info.json" ]; then echo "lane-start did not provide selection.txt and runner-info.json" >&2; exit 2; fi
if [ -e "$OUT/w3" ] || [ -e "$OUT/w2" ]; then echo "output already exists" >&2; exit 2; fi
# Quality の lane の workers（LANES）を記録する。この診断の 2 回の workers は 3 と 2 で固定
QUALITY_WORKERS=$(node scripts/quality/parallel-selection.mjs workers "$LANE") || { echo "LANES workers of $LANE were not read" >&2; exit 2; }
mkdir -p "$OUT" || exit 2
cp "$LANE_DIR/selection.txt" "$LANE_DIR/selection.json" "$LANE_DIR/runner-info.json" "$LANE_DIR/lane-start.json" "$OUT/" || exit 2
printf '%s\n' "$ORDER" > "$OUT/order.txt"
printf 'lane %s\nshard %s\norder %s\nprojects %s\ntrace_profile %s\nquality_workers %s\npass_global_timeout_ms %s\n' \
  "$LANE" "$SHARD" "$ORDER" "$PROJECTS" "${TRACE_PROFILE:-none (--trace=retain-on-failure)}" "$QUALITY_WORKERS" "$PASS_GLOBAL_TIMEOUT_MS" > "$OUT/conditions.txt"
cat "$OUT/conditions.txt"
export PREVIEW_TEST_PORT=5489
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS

event() {
  printf '{"time":"%s","phase":"%s","lane":"%s","shard":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%S.%3NZ')" "$1" "$LANE" "$SHARD" >> "$OUT/events.jsonl"
  printf 'PHASE %s shard%s %s\n' "$LANE" "$SHARD" "$1"
}

cg=$(sed -n 's/^0:://p' /proc/self/cgroup 2>/dev/null | head -n 1)
{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "runner_name ${RUNNER_NAME:-unset} image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null)"
  echo "nproc $(nproc 2>/dev/null)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c
  echo "cpu_mhz:"; grep -E '^cpu MHz' /proc/cpuinfo 2>/dev/null
  echo "lscpu:"; LC_ALL=C lscpu 2>/dev/null
  echo "memory:"; free -m 2>/dev/null
  echo "proc_self_cgroup:"; cat /proc/self/cgroup 2>/dev/null
  p="$cg"
  while :; do
    d="/sys/fs/cgroup${p}"
    echo "cgroup_dir $d"
    for f in cpu.max cpu.weight cpu.stat; do
      if [ -f "$d/$f" ]; then echo "  $f: $(tr '\n' ' ' < "$d/$f")"; else echo "  $f: (absent)"; fi
    done
    [ -z "$p" ] || [ "$p" = "/" ] && break
    p=$(dirname "$p"); [ "$p" = "/" ] && p=""
  done
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

# lane-heartbeat.mjs は <evidence-dir>/raw.log の進み具合も読む（workflow が run.sh の出力をそこへ tee する）
node scripts/verify/lane-heartbeat.mjs "$OUT" "$HEARTBEAT_SECONDS" > /dev/null &
HEARTBEAT_PID=$!
bash "$DIR/sampler.sh" "$OUT/samples.jsonl" "$SAMPLE_SECONDS" &
SAMPLER_PID=$!
stop_samplers() {
  kill "$HEARTBEAT_PID" "$SAMPLER_PID" 2>/dev/null || true
  wait "$HEARTBEAT_PID" 2>/dev/null || true
  wait "$SAMPLER_PID" 2>/dev/null || true
}
trap stop_samplers EXIT

event bench-before-start
node "$DIR/bench.mjs" "$OUT/bench.jsonl" before
event bench-before-end

event browser-install-start
npx playwright install --with-deps chromium
code=$?
event browser-install-end
if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
node scripts/verify/measure-runtime-versions.mjs "$OUT/runtime-versions.json" "$LANE" || echo "runtime-versions.json was not written" >&2
{
  echo "node $(node --version)"
  echo "playwright $(node node_modules/playwright/cli.js --version)"
} > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

for w in $ORDER; do
  pass="$OUT/w$w"
  mkdir -p "$pass"
  rm -rf node_modules/.vite-test
  args=(test -c preview/playwright.config.ts "--test-list=$OUT/selection.txt")
  for project in $PROJECTS; do args+=("--project=$project"); done
  args+=("--workers=$w" "--reporter=list,json" "--output=$pass/test-results" "--global-timeout=$PASS_GLOBAL_TIMEOUT_MS")
  if [ -z "$TRACE_PROFILE" ]; then args+=(--trace=retain-on-failure); fi
  printf 'PREVIEW_TRACE_PROFILE=%s node node_modules/playwright/cli.js %s\n' "${TRACE_PROFILE:-(unset)}" "${args[*]}" > "$pass/command.txt"
  cat "$pass/command.txt"
  event "w$w-start"
  if [ -n "$TRACE_PROFILE" ]; then
    PREVIEW_TRACE_PROFILE=$TRACE_PROFILE PLAYWRIGHT_JSON_OUTPUT_FILE="$pass/report.json" \
      node node_modules/playwright/cli.js "${args[@]}" > "$pass/list.log" 2>&1
  else
    PLAYWRIGHT_JSON_OUTPUT_FILE="$pass/report.json" \
      node node_modules/playwright/cli.js "${args[@]}" > "$pass/list.log" 2>&1
  fi
  c=$?
  event "w$w-end"
  printf '%s\n' "$c" > "$pass/exit-code"
  tail -n 8 "$pass/list.log"
done

event bench-after-start
node "$DIR/bench.mjs" "$OUT/bench.jsonl" after
event bench-after-end
stop_samplers
trap - EXIT

# 回ごとの件数（report.json の stats）を job の summary に出す。判定には使わない。
{
  echo "### ${LANE} shard ${SHARD}（順序: ${ORDER}）"
  echo ""
  echo "CPU: $(grep -m1 -E '^model name' /proc/cpuinfo | cut -d: -f2 | sed 's/^ //')"
  echo ""
  echo "| workers | exit | expected | unexpected | flaky | skipped | duration s |"
  echo "|---:|---:|---:|---:|---:|---:|---:|"
  for w in $ORDER; do
    node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).stats;console.log(`| ${process.argv[2]} | ${process.argv[3]} | ${r.expected} | ${r.unexpected} | ${r.flaky} | ${r.skipped} | ${Math.round(r.duration/1000)} |`)' \
      "$OUT/w$w/report.json" "$w" "$(cat "$OUT/w$w/exit-code")" 2>/dev/null || echo "| $w | $(cat "$OUT/w$w/exit-code" 2>/dev/null) | report.json missing | | | | |"
  done
} > "$OUT/summary.md"
cat "$OUT/summary.md"
exit 0
