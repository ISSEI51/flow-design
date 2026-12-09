#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。
# 時計 helper の修正候補（HEAD^ = 577dd71）と修正前（fec6fe8 の 4 spec の複製。遅延の hook の待ちは 0）を、
# 同じ runner の中で逐次に実行する。対象は 15 テスト（navigation 1、drill-down 3、System States 9、data-display 2）。
#
# 条件（すべて --retries=0、--trace=on、期限と playwright.config.ts は変えない）:
#   00-warmup                 候補、desktop、workers 1、trace off。Vite の依存の最適化のためで、集計から除く。
#   01-orig-w1 / 02-cand-w1   適用される全 project（指定なし = desktop、mobile、webkit、webkit-mobile の 42 件）、workers 1
#   03-cand-w3 / 04-orig-w3   同、workers 3（ABBA の順）
#   05-orig-delay1500         desktop の 15 件、workers 1、CLOCK_DELAY_MS=1500（修正前の複製。ページの Date.now() を読んだ後に待つ）
#   06-cand-delay1500         desktop の 15 件、workers 1、CLOCK_DELAY_MS=1500（候補の複製。固定の目標の pauseAt の前に待つ）
# 修正前と候補の複製（specs/）は実行の間だけ preview/tests/ に置き、終了時に消す。
# 各実行の終了コードは記録するだけで、この script の終了コードには使わない（失敗の判定は summarize.mjs の報告で行う）。
#
# 使い方: run.sh <evidence-dir> <trace-dir>
set -u
if [ "$#" -ne 2 ]; then echo "usage: $0 <evidence-dir> <trace-dir>" >&2; exit 2; fi
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
cd "$REPO" || exit 2
mkdir -p "$1/runs" "$2" || exit 2
OUT=$(cd "$1" && pwd)
TR=$(cd "$2" && pwd)
T=preview/tests
export PREVIEW_TEST_PORT=${PREVIEW_TEST_PORT:-5491}
unset PREVIEW_TRACE_PROFILE

{
  echo "head $(git rev-parse HEAD) tree $(git rev-parse 'HEAD^{tree}')"
  echo "candidate $(git rev-parse 'HEAD^') base $(git rev-parse 'HEAD~5')"
  echo "uname $(uname -a)"
  echo "nproc $(nproc)"
  grep -m1 -E '^model name' /proc/cpuinfo || true
  grep -E '^(MemTotal|MemAvailable)' /proc/meminfo || true
  echo "node $(node -v) npm $(npm -v)"
} > "$OUT/system.txt" 2>&1
cat "$OUT/system.txt"

npx playwright install --with-deps chromium webkit || { echo "browser installation failed" >&2; exit 3; }
node -e 'for (const p of ["@playwright/test", "playwright-core", "vite"]) console.log(p + " " + require(p + "/package.json").version)' >> "$OUT/system.txt"

COPIES=""
cleanup() { for f in $COPIES; do rm -f "$f"; done; }
trap cleanup EXIT
for f in "$HERE"/specs/*.diag.spec.ts; do
  dest=$T/$(basename "$f")
  if [ -e "$dest" ]; then echo "$dest already exists" >&2; exit 2; fi
  cp "$f" "$dest" || exit 2
  COPIES="$COPIES $dest"
  printf '%s %s\n' "$(sha256sum "$dest" | cut -c1-64)" "$dest" >> "$OUT/copies.txt"
done

# 対象の行（test の宣言の行）。修正前は fec6fe8 の複製、候補は 577dd71 の spec、遅延の対照の候補は 577dd71 の複製
ORIG="$T/navigation.orig.diag.spec.ts:238 $T/pages-analytics-drill-down.orig.diag.spec.ts:95 $T/pages-analytics-drill-down.orig.diag.spec.ts:119 $T/pages-analytics-drill-down.orig.diag.spec.ts:145 $T/system-account-system.orig.diag.spec.ts:200 $T/system-account-system.orig.diag.spec.ts:232 $T/system-account-system.orig.diag.spec.ts:282 $T/system-account-system.orig.diag.spec.ts:422 $T/system-account-system.orig.diag.spec.ts:441 $T/system-account-system.orig.diag.spec.ts:567 $T/system-account-system.orig.diag.spec.ts:602 $T/system-account-system.orig.diag.spec.ts:643 $T/system-account-system.orig.diag.spec.ts:757 $T/data-display.orig.diag.spec.ts:792 $T/data-display.orig.diag.spec.ts:842"
CAND="$T/navigation.spec.ts:232 $T/pages-analytics-drill-down.spec.ts:106 $T/pages-analytics-drill-down.spec.ts:130 $T/pages-analytics-drill-down.spec.ts:156 $T/system-account-system.spec.ts:207 $T/system-account-system.spec.ts:237 $T/system-account-system.spec.ts:285 $T/system-account-system.spec.ts:425 $T/system-account-system.spec.ts:442 $T/system-account-system.spec.ts:566 $T/system-account-system.spec.ts:601 $T/system-account-system.spec.ts:642 $T/system-account-system.spec.ts:756 $T/data-display.spec.ts:792 $T/data-display.spec.ts:843"
CAND_DIAG="$T/navigation.cand.diag.spec.ts:232 $T/pages-analytics-drill-down.cand.diag.spec.ts:106 $T/pages-analytics-drill-down.cand.diag.spec.ts:131 $T/pages-analytics-drill-down.cand.diag.spec.ts:159 $T/system-account-system.cand.diag.spec.ts:208 $T/system-account-system.cand.diag.spec.ts:239 $T/system-account-system.cand.diag.spec.ts:287 $T/system-account-system.cand.diag.spec.ts:429 $T/system-account-system.cand.diag.spec.ts:446 $T/system-account-system.cand.diag.spec.ts:570 $T/system-account-system.cand.diag.spec.ts:606 $T/system-account-system.cand.diag.spec.ts:648 $T/system-account-system.cand.diag.spec.ts:763 $T/data-display.cand.diag.spec.ts:792 $T/data-display.cand.diag.spec.ts:844"

run() { # run <名前> <variant> <workers> <trace> <delay-ms> <selectors> [追加の引数...]
  local name=$1 variant=$2 workers=$3 trace=$4 delay=$5 sel=$6
  shift 6
  local dir="$OUT/runs/$name" start code
  mkdir -p "$dir"
  printf 'variant=%s workers=%s trace=%s delay_ms=%s retries=0 extra=%s\nselectors=%s\n' "$variant" "$workers" "$trace" "$delay" "$*" "$sel" > "$dir/condition.txt"
  # 選んだテストの件数（--list）。実行の前に記録する
  # shellcheck disable=SC2086
  FORCE_COLOR=0 node node_modules/playwright/cli.js test -c preview/playwright.config.ts $sel "$@" --list > "$dir/list-tests.txt" 2>&1
  start=$(date +%s%3N)
  # shellcheck disable=SC2086
  CLOCK_DELAY_MS=$delay PLAYWRIGHT_JSON_OUTPUT_FILE="$dir/report.json" FORCE_COLOR=0 \
    timeout -s TERM -k 15s 1200s node node_modules/playwright/cli.js test -c preview/playwright.config.ts $sel "$@" \
    --workers="$workers" --retries=0 --trace="$trace" --reporter=list,json --output="$TR/$name/test-results" \
    > "$dir/list.log" 2>&1
  code=$?
  printf '%s %s\n' "$code" "$(( $(date +%s%3N) - start ))" > "$dir/exit"
  echo "RUN $name exit=$code wall_ms=$(( $(date +%s%3N) - start )) $(grep -E '^Total:' "$dir/list-tests.txt")"
}

run 00-warmup cand 1 off 0 "$CAND" --project=desktop
run 01-orig-w1 orig 1 on 0 "$ORIG"
run 02-cand-w1 cand 1 on 0 "$CAND"
run 03-cand-w3 cand 3 on 0 "$CAND"
run 04-orig-w3 orig 3 on 0 "$ORIG"
run 05-orig-delay1500 orig 1 on 1500 "$ORIG" --project=desktop
run 06-cand-delay1500 cand-diag 1 on 1500 "$CAND_DIAG" --project=desktop

# trace の一覧（sha256、bytes、ZIP の検査）。trace は別の artifact に置く
find "$TR" -name trace.zip | sort | while read -r z; do
  printf '%s %s %s %s\n' "$(sha256sum "$z" | cut -c1-64)" "$(stat -c %s "$z")" "$(unzip -tq "$z" > /dev/null 2>&1 && echo zip-ok || echo zip-bad)" "${z#"$TR"/}"
done > "$OUT/traces.txt"
node "$HERE/summarize.mjs" "$OUT" > "$OUT/summary.md"
cat "$OUT/summary.md"
