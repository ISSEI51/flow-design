#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない）。
# data-browsing.spec.ts:1412 [webkit] を、同じ VM で trace（off / retain-on-failure）× worker（1 / 3）の 4 条件で比べる。
# - trace off は診断のための対照だけで、正式な検品の設定の提案ではない。
# - 3 worker は、同じ対象の同時 3 反復（--workers=3 --repeat-each=3）で再現する。集計では 1 worker と分けて示す。
# - 順序の偏りを減らすため、ABCD DCBA の順で各条件を 2 回実行する。最初に、対象ではない軽い test で Vite を温める（集計から除く）。
# - 製品、spec、設定、期限、retry は変えない（Playwright の CLI の引数だけで条件を変える）。
# 使い方: run.sh <evidence-dir>。test の失敗では止まらない。各実行の生の exit code を記録する。
set -u

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <evidence-dir>" >&2
  exit 2
fi
OUT=$1
HERE=$(cd "$(dirname "$0")" && pwd)
if [ -e "$OUT/events.jsonl" ]; then
  echo "evidence already exists: $OUT" >&2
  exit 2
fi
mkdir -p "$OUT/runs"
export PREVIEW_TEST_PORT=${PREVIEW_TEST_PORT:-5489}
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS
PW="node node_modules/playwright/cli.js"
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
  echo "playwright $($PW --version)"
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

# run_one <順番> <条件> <workers> <repeat-each> <trace> <対象> [grep]
run_one() {
  local order=$1 cond=$2 workers=$3 repeat=$4 trace=$5 target=$6 grep=${7:-}
  local id dir code start
  id=$(printf '%02d-%s' "$order" "$cond")
  dir="$OUT/runs/$id"
  mkdir -p "$dir"
  local args=(test -c preview/playwright.config.ts "$target" --project=webkit "--workers=$workers" "--repeat-each=$repeat"
    --retries=0 "--reporter=list,json" "--output=$dir/test-results" "--trace=$trace")
  if [ -n "$grep" ]; then args+=(--grep "$grep"); fi
  start=$(now)
  ev "{\"phase\":\"start\",\"time\":\"$start\",\"run\":\"$id\",\"order\":$order,\"cond\":\"$cond\",\"workers\":$workers,\"repeat\":$repeat,\"trace\":\"$trace\",\"target\":\"$target\",\"listeningBefore\":$(listening)}"
  echo "PHASE start $id"
  PLAYWRIGHT_JSON_OUTPUT_FILE="$dir/report.json" $PW "${args[@]}" > "$dir/list.log" 2>&1
  code=$?
  printf '%s\n' "$code" > "$dir/exit-code"
  ev "{\"phase\":\"end\",\"time\":\"$(now)\",\"run\":\"$id\",\"exit\":$code,\"listeningAfter\":$(listening)}"
  echo "PHASE end $id exit $code"
}

run_one 0 warmup 1 1 off "preview/tests/data-browsing.spec.ts:88" "data-states: one h1"
run_one 1 w1-off 1 1 off "$TARGET"
run_one 2 w1-rof 1 1 retain-on-failure "$TARGET"
run_one 3 w3-off 3 3 off "$TARGET"
run_one 4 w3-rof 3 3 retain-on-failure "$TARGET"
run_one 5 w3-rof 3 3 retain-on-failure "$TARGET"
run_one 6 w3-off 3 3 off "$TARGET"
run_one 7 w1-rof 1 1 retain-on-failure "$TARGET"
run_one 8 w1-off 1 1 off "$TARGET"

touch "$OUT/sampler.stop"
wait "$SAMPLER"
echo "PHASE done"
exit 0
