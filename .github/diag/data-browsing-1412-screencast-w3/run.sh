#!/usr/bin/env bash
# 一時的な診断（task_a7f9c7da846a、非出荷。main に入れない。正式な設定ではない）。
# data-browsing.spec.ts:1412 [webkit] を、同じ VM で次の順に実行する。
#   0. warmup … 対象ではない軽い test（data-browsing.spec.ts:88 の data-states）。Vite の依存の最適化を済ませる。集計から除く
#   1. w3-full         … 既定の完全な trace（retain-on-failure）。3 worker で同じ対象を同時に 3 反復（1 回だけ）
#   2. w3-noscreencast … 画面のフレーム（screencast）だけを外した trace。3 worker で同時に 3 反復（1 回だけ）
#   3. fail-noscreencast … 意図的な失敗（1 worker、1 回）。同じ test を、既存の負荷の再現 PREVIEW_TEST_FRAME_DELAY_MS
#      （requestAnimationFrame を遅らせる。preview/tests/load-simulation.ts）で 30 s の期限切れにし、
#      screencast なしの条件で、PNG、操作・DOM・ソース、画面のフレーム 0、生の exit 1 が残ることを確かめる
# どの実行も、失敗時の独立したスクリーンショット（only-on-failure）の設定は同じ（playwright.diag.config.ts）。
# test、期限（30 s）、期待値、retries（0）は変えない。条件は環境変数 DIAG_TRACE_SCREENCAST だけで変える。
# 3 worker の条件は「同じ対象の同時 3 反復」で、正式な lane（他の test と同時の 3 worker）と同じ負荷ではない。
#
# 使い方: run.sh <evidence-dir>
#   DIAG_FRAME_DELAY_MS … 意図的な失敗の遅延（既定 400。task_bca0184ce868 の Mac で期限切れを確認した値）
# test の失敗では止まらない。各実行の生の exit を記録し、証跡を check-evidence.mjs で確かめる。
set -u

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <evidence-dir>" >&2
  exit 2
fi
OUT=$1
HERE=$(cd "$(dirname "$0")" && pwd)
DELAY=${DIAG_FRAME_DELAY_MS:-400}
case "$DELAY" in '' | *[!0-9]* | 0)
  echo "DIAG_FRAME_DELAY_MS は 1 以上の整数（指定された値: $DELAY）" >&2
  exit 2
  ;;
esac
if [ -e "$OUT/events.jsonl" ]; then
  echo "evidence already exists: $OUT" >&2
  exit 2
fi
mkdir -p "$OUT/runs"
export PREVIEW_TEST_PORT=${PREVIEW_TEST_PORT:-5489}
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS DIAG_TRACE_SCREENCAST
PW=(node node_modules/playwright/cli.js)
CONFIG="$HERE/playwright.diag.config.ts"
TARGET="preview/tests/data-browsing.spec.ts:1412"

now() { node -e 'process.stdout.write(new Date().toISOString())'; }
ev() { printf '%s\n' "$1" >> "$OUT/events.jsonl"; }
listening() {
  if command -v ss > /dev/null 2>&1; then
    ss -ltnH "sport = :$PREVIEW_TEST_PORT" 2> /dev/null | wc -l | tr -d ' '
  else
    lsof -nP -iTCP:"$PREVIEW_TEST_PORT" -sTCP:LISTEN 2> /dev/null | tail -n +2 | wc -l | tr -d ' '
  fi
}

# 実行機の記録（vCPU、CPU の型、kernel、メモリ、仮想化、apt の mirror、版）
{
  echo "date $(now)"
  echo "frame_delay_ms $DELAY"
  echo "nproc $(nproc 2> /dev/null || sysctl -n hw.ncpu)"
  echo "uname $(uname -srvmo 2> /dev/null || uname -a)"
  if command -v lscpu > /dev/null 2>&1; then lscpu; else sysctl -n machdep.cpu.brand_string; fi
  if [ -r /proc/meminfo ]; then grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo; else sysctl -n hw.memsize; fi
  for f in sys_vendor product_name; do [ -r "/sys/class/dmi/id/$f" ] && echo "dmi.$f $(cat "/sys/class/dmi/id/$f")"; done
  command -v systemd-detect-virt > /dev/null 2>&1 && echo "virt $(systemd-detect-virt 2> /dev/null)"
  grep -h -E '^(URIs:|deb )' /etc/apt/sources.list.d/*.sources /etc/apt/sources.list 2> /dev/null | sort -u
  grep -E '^(PRETTY_NAME|VERSION_ID)=' /etc/os-release 2> /dev/null
  echo "ImageOS ${ImageOS:-} ImageVersion ${ImageVersion:-} RUNNER_NAME ${RUNNER_NAME:-}"
  echo "node $(node --version)"
  echo "playwright $("${PW[@]}" --version)"
  echo "port $PREVIEW_TEST_PORT listening_before $(listening)"
  uptime
} > "$OUT/system.txt" 2>&1
node -e '
const os = require("node:os")
const c = os.cpus()
process.stdout.write(JSON.stringify({ platform: process.platform, release: os.release(), cpus: c.length, cpuModels: [...new Set(c.map((x) => x.model))], cpuSpeedsMHz: [...new Set(c.map((x) => x.speed))], totalMemMiB: Math.round(os.totalmem() / 2 ** 20), loadavg: os.loadavg(), node: process.version }) + "\n")
' > "$OUT/system.json"
# 実際に起動した WebKit の版と、導入済みの Vite と @playwright/test の版（lane と同じ計測）
node scripts/verify/measure-runtime-versions.mjs "$OUT/runtime-versions.json" patterns-webkit > "$OUT/runtime-versions.log" 2>&1
echo "runtime-versions exit $?" >> "$OUT/system.txt"

rm -f "$OUT/sampler.stop"
node "$HERE/sampler.mjs" "$OUT/samples.jsonl" "$OUT/sampler.stop" 2 &
SAMPLER=$!

# run_one <順番> <条件> <screencast: on|off> <workers> <repeat-each> <frame-delay-ms（0 は指定なし）> <expect: any|failure> <対象> [grep]
run_one() {
  local order=$1 cond=$2 screencast=$3 workers=$4 repeat=$5 delay=$6 expect=$7 target=$8 grep=${9:-}
  local id dir code start
  id=$(printf '%02d-%s' "$order" "$cond")
  dir="$OUT/runs/$id"
  mkdir -p "$dir"
  # --trace は渡さない（渡すと設定の trace の上書きが文字列の mode に置き換わる）
  local args=(test -c "$CONFIG" "$target" --project=webkit "--workers=$workers" "--repeat-each=$repeat"
    --retries=0 "--reporter=list,json" "--output=$dir/test-results")
  if [ -n "$grep" ]; then args+=(--grep "$grep"); fi
  local envs=(DIAG_TRACE_SCREENCAST="$screencast" PLAYWRIGHT_JSON_OUTPUT_FILE="$dir/report.json")
  if [ "$delay" != "0" ]; then envs+=(PREVIEW_TEST_FRAME_DELAY_MS="$delay"); fi
  start=$(now)
  ev "{\"phase\":\"start\",\"time\":\"$start\",\"run\":\"$id\",\"order\":$order,\"cond\":\"$cond\",\"screencast\":\"$screencast\",\"workers\":$workers,\"repeat\":$repeat,\"frameDelayMs\":$delay,\"expect\":\"$expect\",\"target\":\"$target\",\"listeningBefore\":$(listening)}"
  echo "PHASE start $id"
  env "${envs[@]}" "${PW[@]}" "${args[@]}" > "$dir/list.log" 2>&1
  code=$?
  printf '%s\n' "$code" > "$dir/exit-code"
  ev "{\"phase\":\"end\",\"time\":\"$(now)\",\"run\":\"$id\",\"exit\":$code,\"listeningAfter\":$(listening)}"
  echo "PHASE end $id exit $code"
  node "$HERE/check-evidence.mjs" "$dir" "$screencast" "$expect"
}

run_one 0 warmup on 1 1 0 any "preview/tests/data-browsing.spec.ts:88" "data-states: one h1"
run_one 1 w3-full on 3 3 0 any "$TARGET"
run_one 2 w3-noscreencast off 3 3 0 any "$TARGET"
run_one 3 fail-noscreencast off 1 1 "$DELAY" failure "$TARGET"

touch "$OUT/sampler.stop"
wait "$SAMPLER"
echo "PHASE done"
exit 0
