#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。
# lane pages-webkit と同じ選択（lane-start が作った selection.txt、558 test）を、同じ host で 2 回実行する。
#   - 1 回目と 2 回目は workers 3 と workers 2。shard が奇数なら 3 → 2、偶数なら 2 → 3（順序の影響を打ち消すため）。
#   - それ以外の条件は scripts/verify/parallel-lane.sh の pages-webkit と同じ: project webkit と webkit-mobile、
#     PREVIEW_TRACE_PROFILE=webkit-desktop-noscreencast（CLI の --trace なし）、--reporter=list,json、retry なし（設定の既定）、
#     PREVIEW_TEST_PORT=5489、PREVIEW_TEST_FRAME_DELAY_MS と PREVIEW_TEST_TASK_DELAY_MS は外す。
#   - 各回の前に Vite のキャッシュ（node_modules/.vite-test）を消し、Quality の lane と同じく空の状態から始める。
#   - 各回に --global-timeout（PASS_GLOBAL_TIMEOUT_MS）を付ける。job の時間の上限のための安全策で、test ごとの期限は変えない。
#   - 実行中は sampler.sh が SAMPLE_SECONDS 秒ごとに /proc/stat（steal を含む）、load average、PSI、cgroup の cpu.stat を記録する。
#   - 実行の前と後に bench.mjs で CPU の速さの目安を測る。
#   - 開始時に CPU、cgroup（実際の cgroup の cpu.max と cpu.stat）、メモリの情報を machine.txt に記録する。
# 終了コード: 証拠を作れなかった場合（引数、選択がない、browser の導入の失敗）だけ 0 以外。test の失敗は回ごとの exit-code に記録する。
#
# 使い方: run.sh <lane-start-dir> <evidence-dir> <shard>
set -u
if [ "$#" -ne 3 ]; then echo "usage: $0 <lane-start-dir> <evidence-dir> <shard>" >&2; exit 2; fi
LANE_DIR=$1
OUT=$2
SHARD=$3
DIR=.github/diag/runner-env-workers-fce0cc5
LANE=pages-webkit
PROJECTS="webkit webkit-mobile"
TRACE_PROFILE=webkit-desktop-noscreencast
SAMPLE_SECONDS=10
PASS_GLOBAL_TIMEOUT_MS=4500000
case "$SHARD" in
  1|3|5) ORDER="3 2" ;;
  2|4|6) ORDER="2 3" ;;
  *) echo "shard must be 1..6: $SHARD" >&2; exit 2 ;;
esac
if [ -n "${PREVIEW_TRACE_PROFILE+x}" ]; then echo "PREVIEW_TRACE_PROFILE is set only by this script; inherited value rejected" >&2; exit 2; fi
if [ ! -s "$LANE_DIR/selection.txt" ] || [ ! -s "$LANE_DIR/runner-info.json" ]; then echo "lane-start did not provide selection.txt and runner-info.json" >&2; exit 2; fi
if [ -e "$OUT/w3" ] || [ -e "$OUT/w2" ]; then echo "output already exists" >&2; exit 2; fi
mkdir -p "$OUT" || exit 2
cp "$LANE_DIR/selection.txt" "$LANE_DIR/selection.json" "$LANE_DIR/runner-info.json" "$LANE_DIR/lane-start.json" "$OUT/" || exit 2
printf '%s\n' "$ORDER" > "$OUT/order.txt"
export PREVIEW_TEST_PORT=5489
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS

event() {
  printf '{"time":"%s","phase":"%s","shard":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%S.%3NZ')" "$1" "$SHARD" >> "$OUT/events.jsonl"
  printf 'PHASE shard%s %s\n' "$SHARD" "$1"
}

cg=$(sed -n 's/^0:://p' /proc/self/cgroup 2>/dev/null | head -n 1)
{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "runner_name ${RUNNER_NAME:-unset} image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null)"
  echo "nproc $(nproc 2>/dev/null)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c
  echo "cpu_mhz:"; grep -E '^cpu MHz' /proc/cpuinfo 2>/dev/null
  echo "cpu_flags_first: $(grep -m1 -E '^flags' /proc/cpuinfo 2>/dev/null | cut -d: -f2)"
  echo "lscpu:"; LC_ALL=C lscpu 2>/dev/null
  echo "memory:"; free -m 2>/dev/null
  echo "proc_self_cgroup:"; cat /proc/self/cgroup 2>/dev/null
  echo "cgroup_mount: $(grep cgroup /proc/mounts 2>/dev/null | tr '\n' ' ')"
  echo "root_cgroup_files: $(ls /sys/fs/cgroup 2>/dev/null | tr '\n' ' ')"
  # cpu.max は cgroup v2 の root には存在しない。実際の cgroup と、その祖先の cpu.max、cpu.weight、cpu.stat を記録する。
  p="$cg"
  while :; do
    d="/sys/fs/cgroup${p}"
    echo "cgroup_dir $d"
    for f in cpu.max cpu.weight cpu.stat cgroup.controllers; do
      if [ -f "$d/$f" ]; then echo "  $f: $(tr '\n' ' ' < "$d/$f")"; else echo "  $f: (absent)"; fi
    done
    [ -z "$p" ] || [ "$p" = "/" ] && break
    p=$(dirname "$p"); [ "$p" = "/" ] && p=""
  done
  echo "pressure_files: $(ls /proc/pressure 2>/dev/null | tr '\n' ' ')"
  for f in /home/runner/actions-runner/cached/*/.setup_info /home/runner/actions-runner/.setup_info; do
    [ -f "$f" ] && { echo "setup_info $f:"; cat "$f"; echo; }
  done
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

bash "$DIR/sampler.sh" "$OUT/samples.jsonl" "$SAMPLE_SECONDS" &
SAMPLER_PID=$!
stop_sampler() { kill "$SAMPLER_PID" 2>/dev/null || true; wait "$SAMPLER_PID" 2>/dev/null || true; }
trap stop_sampler EXIT

event bench-before-start
node "$DIR/bench.mjs" "$OUT/bench.jsonl" before
event bench-before-end

event browser-install-start
npx playwright install --with-deps webkit
code=$?
event browser-install-end
if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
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
  printf 'PREVIEW_TRACE_PROFILE=%s node node_modules/playwright/cli.js %s\n' "$TRACE_PROFILE" "${args[*]}" > "$pass/command.txt"
  cat "$pass/command.txt"
  event "w$w-start"
  PREVIEW_TRACE_PROFILE=$TRACE_PROFILE PLAYWRIGHT_JSON_OUTPUT_FILE="$pass/report.json" \
    node node_modules/playwright/cli.js "${args[@]}" > "$pass/list.log" 2>&1
  c=$?
  event "w$w-end"
  printf '%s\n' "$c" > "$pass/exit-code"
  tail -n 8 "$pass/list.log"
done

event bench-after-start
node "$DIR/bench.mjs" "$OUT/bench.jsonl" after
event bench-after-end
stop_sampler
trap - EXIT

# 回ごとの件数（report.json の stats）を job の summary に出す。判定には使わない。
{
  echo "### $LANE shard $SHARD（順序: $ORDER）"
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
