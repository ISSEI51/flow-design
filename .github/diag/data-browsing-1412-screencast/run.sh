#!/usr/bin/env bash
# 一時的な診断（task_bca0184ce868、非出荷。main に入れない。正式な設定ではない）。
# data-browsing.spec.ts:1412 [webkit] を、同じ VM・1 worker で、trace の 2 つの条件で比べる。
#   trace-full        … 既定の完全な trace（retain-on-failure）。対照
#   trace-noscreencast … 画面のフレーム（screencast）だけを外す。DOM のスナップショット、操作、ソースは残す
# どちらも、失敗時の独立したスクリーンショット（only-on-failure）を加える（playwright.diag.config.ts）。
# test、期限（30 s）、期待値、retries（0）は変えない。条件は環境変数 DIAG_TRACE_SCREENCAST だけで変える。
#
# 使い方: run.sh <evidence-dir>
#   DIAG_PLAN=compare（既定） … warmup の後、full、noscreencast、noscreencast、full（ABBA。各 2 回）
#   DIAG_PLAN=synthetic       … 合成の失敗。warmup の後、同じ test を PREVIEW_TEST_FRAME_DELAY_MS（既存の負荷の再現。
#                               requestAnimationFrame を遅らせる）で期限切れにし、full と noscreencast で証跡を確かめる（各 1 回）。
#                               遅延は DIAG_FRAME_DELAY_MS（既定 150）。比較の測定ではない
# test の失敗では止まらない。各実行の生の exit を記録し、証跡を check-evidence.mjs で確かめる。
set -u

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <evidence-dir>" >&2
  exit 2
fi
OUT=$1
HERE=$(cd "$(dirname "$0")" && pwd)
PLAN=${DIAG_PLAN:-compare}
case "$PLAN" in compare | synthetic) ;; *)
  echo "DIAG_PLAN は compare か synthetic（指定された値: $PLAN）" >&2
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
  echo "plan $PLAN"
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

# run_one <順番> <条件> <screencast: on|off> <frame-delay-ms（0 は指定なし）> <対象> [grep]
run_one() {
  local order=$1 cond=$2 screencast=$3 delay=$4 target=$5 grep=${6:-}
  local id dir code start
  id=$(printf '%02d-%s' "$order" "$cond")
  dir="$OUT/runs/$id"
  mkdir -p "$dir"
  # --trace は渡さない（渡すと設定の trace の上書きが文字列の mode に置き換わる）
  local args=(test -c "$CONFIG" "$target" --project=webkit --workers=1 --repeat-each=1
    --retries=0 "--reporter=list,json" "--output=$dir/test-results")
  if [ -n "$grep" ]; then args+=(--grep "$grep"); fi
  local envs=(DIAG_TRACE_SCREENCAST="$screencast" PLAYWRIGHT_JSON_OUTPUT_FILE="$dir/report.json")
  if [ "$delay" != "0" ]; then envs+=(PREVIEW_TEST_FRAME_DELAY_MS="$delay"); fi
  start=$(now)
  ev "{\"phase\":\"start\",\"time\":\"$start\",\"run\":\"$id\",\"order\":$order,\"cond\":\"$cond\",\"screencast\":\"$screencast\",\"frameDelayMs\":$delay,\"workers\":1,\"target\":\"$target\",\"listeningBefore\":$(listening)}"
  echo "PHASE start $id"
  env "${envs[@]}" "${PW[@]}" "${args[@]}" > "$dir/list.log" 2>&1
  code=$?
  printf '%s\n' "$code" > "$dir/exit-code"
  ev "{\"phase\":\"end\",\"time\":\"$(now)\",\"run\":\"$id\",\"exit\":$code,\"listeningAfter\":$(listening)}"
  echo "PHASE end $id exit $code"
  node "$HERE/check-evidence.mjs" "$dir" "$screencast"
}

# warmup: 対象ではない軽い test で Vite の依存の最適化を済ませる（集計から除く）
run_one 0 warmup on 0 "preview/tests/data-browsing.spec.ts:88" "data-states: one h1"
if [ "$PLAN" = compare ]; then
  run_one 1 trace-full on 0 "$TARGET"
  run_one 2 trace-noscreencast off 0 "$TARGET"
  run_one 3 trace-noscreencast off 0 "$TARGET"
  run_one 4 trace-full on 0 "$TARGET"
else
  DELAY=${DIAG_FRAME_DELAY_MS:-150}
  run_one 1 synthetic-full on "$DELAY" "$TARGET"
  run_one 2 synthetic-noscreencast off "$DELAY" "$TARGET"
fi

touch "$OUT/sampler.stop"
wait "$SAMPLER"
echo "PHASE done"
exit 0
