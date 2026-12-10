#!/usr/bin/env bash
# 一時的な診断（非出荷）。Linux の runner で、試作の回帰の検品と既存の検品を、c42bca7（base）と 2 つの案（p1、p2）で実行する。
#   tree: base = この commit（c42bca7 に診断のファイルを加えただけ）、p1 = base + p1.patch（Select）、p2 = base + p2.patch（比較の画面の見出し）。
#   job:
#     regress        … 回帰の検品を base と案で交互に 2 回ずつ。select-closing-anchor.spec.ts（base と p1）、
#                      pages-analytics-comparison.spec.ts の "keeps the shown result's header"（base と p2）。4 project、repeat 10。
#     base-select / p1-select       … Select を使う既存の検品（下の SELECT）。p1 は select-closing-anchor.spec.ts を加える。
#     base-analytics / p1-analytics / p2-analytics … analytics の既存の検品（下の ANALYTICS）。p2 は比較の検品に新しい test を加えたファイル。
#   4 project（desktop、mobile、webkit、webkit-mobile）、workers 3、retries 0、trace なし。PREVIEW_TEST_PORT=5489。
#   node_modules は workspace の 1 つを symbolic link で共有し、実行ごとに Vite の依存の最適化の cache（node_modules/.vite-test）を消す。
# 終了コード: 証拠を作れなかった場合だけ 0 以外。test の失敗は記録するだけ。
# 使い方: run.sh <evidence-dir> <job> <workspace>
set -u
if [ "$#" -ne 3 ]; then echo "usage: $0 <evidence-dir> <job> <workspace>" >&2; exit 2; fi
OUT=$1; JOB=$2; WS=$3
DIR=$(cd "$(dirname "$0")" && pwd)
ROOT=$(dirname "$OUT")
mkdir -p "$OUT/logs" "$ROOT/trees" || exit 2
export PREVIEW_TEST_PORT=5489
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS PREVIEW_TRACE_PROFILE
PROJECTS=(--project=desktop --project=mobile --project=webkit --project=webkit-mobile)
HOLD="keeps the shown result's header"
SELECT_BASE="tests/forms.spec.ts tests/overlays.spec.ts tests/advanced.spec.ts tests/overlay-opening-order.spec.ts tests/patterns-integration-overlays-mobile.spec.ts tests/data-browsing.spec.ts"
ANALYTICS="tests/data-analysis-granularity.spec.ts tests/data-analysis-logic.spec.ts tests/data-analysis.spec.ts tests/pages-analytics-comparison.spec.ts tests/pages-analytics-drill-down.spec.ts tests/pages-analytics-logic.spec.ts tests/pages-analytics-overview.spec.ts tests/pages-analytics-screenshots.spec.ts tests/pages-analytics-ssr.spec.ts tests/pages-dashboard-strategic.spec.ts tests/patterns-integration-analysis.spec.ts tests/ssr-data-analysis.spec.ts"

loadavg() { cut -d' ' -f1-3 /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null | tr -d '{}' | xargs; }
event() {
  printf '{"time":"%s","job":"%s","phase":"%s","load":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$JOB" "$1" "$(loadavg)" >> "$OUT/events.jsonl"
  printf 'PHASE %s %s load=%s\n' "$JOB" "$1" "$(loadavg)"
}
# tree <side> <tests...>: c42bca7 の tree を作り、案の patch を当て、検品のファイルを置く
tree() {
  local side=$1; shift
  local t="$ROOT/trees/$side"
  if [ ! -d "$t" ]; then
    git -C "$WS" worktree add --detach "$t" HEAD > /dev/null || return 1
    if [ "$side" != base ]; then git -C "$t" apply "$DIR/$side.patch" || return 1; fi
    ln -s "$WS/node_modules" "$t/node_modules" || return 1
  fi
  for f in "$@"; do cp "$DIR/$f" "$t/preview/tests/$f" || return 1; done
  echo "$t"
}
# pw <label> <tree> <grep or -> <repeat> <specs...>
pw() {
  local label=$1 t=$2 g=$3 rep=$4; shift 4
  local args=(test -c preview/playwright.config.ts "$@" "${PROJECTS[@]}" "--repeat-each=$rep" --workers=3 --retries=0 --reporter=list,json "--output=$ROOT/results/$label")
  [ "$g" != - ] && args+=(-g "$g")
  rm -rf "$WS/node_modules/.vite-test"
  event "start $label tree=[$(git -C "$t" status --short | tr '\n' ' ')]"
  (cd "$t" && PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/$label.json" node node_modules/playwright/cli.js "${args[@]}") > "$OUT/logs/$label.log" 2>&1
  local code=$?
  event "end $label exit=$code"
  find "$ROOT/results/$label" -type f ! -name 'error-context.md' -delete 2>/dev/null
}

{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "job $JOB"
  echo "runner_name ${RUNNER_NAME:-unset}"
  echo "image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null || uname -a)"
  echo "nproc $(nproc 2>/dev/null || sysctl -n hw.ncpu)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c || true
  echo "memory:"; free -m 2>/dev/null || true
  echo "HEAD $(git -C "$WS" rev-parse HEAD)"
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

if [ "${GITHUB_ACTIONS:-}" = true ]; then
  event browser-install-start
  (cd "$WS" && npx playwright install --with-deps chromium webkit)
  code=$?
  event browser-install-end
  if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
fi
{ echo "node $(node --version)"; echo "playwright $(cd "$WS" && node node_modules/playwright/cli.js --version)"; } > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

case "$JOB" in
  regress)
    tb=$(tree base select-closing-anchor.spec.ts pages-analytics-comparison.spec.ts) || exit 4
    t1=$(tree p1 select-closing-anchor.spec.ts) || exit 4
    t2=$(tree p2 pages-analytics-comparison.spec.ts) || exit 4
    for r in 1 2; do
      if [ "$r" = 1 ]; then order="base p1"; else order="p1 base"; fi
      for s in $order; do t=$tb; [ "$s" = p1 ] && t=$t1; pw "$s-p1test-r$r" "$t" - 10 tests/select-closing-anchor.spec.ts; done
      if [ "$r" = 1 ]; then order="base p2"; else order="p2 base"; fi
      for s in $order; do t=$tb; [ "$s" = p2 ] && t=$t2; pw "$s-p2test-r$r" "$t" "$HOLD" 10 tests/pages-analytics-comparison.spec.ts; done
    done
    ;;
  base-select) t=$(tree base) || exit 4; pw "$JOB" "$t" - 1 $SELECT_BASE ;;
  p1-select) t=$(tree p1 select-closing-anchor.spec.ts) || exit 4; pw "$JOB" "$t" - 1 $SELECT_BASE tests/select-closing-anchor.spec.ts ;;
  base-analytics) t=$(tree base) || exit 4; pw "$JOB" "$t" - 1 $ANALYTICS ;;
  p1-analytics) t=$(tree p1) || exit 4; pw "$JOB" "$t" - 1 $ANALYTICS ;;
  p2-analytics) t=$(tree p2 pages-analytics-comparison.spec.ts) || exit 4; pw "$JOB" "$t" - 1 $ANALYTICS ;;
  *) echo "unknown job $JOB" >&2; exit 2 ;;
esac
for t in "$ROOT"/trees/*; do echo "$(basename "$t") diff: $(git -C "$t" status --short | tr '\n' ' ')"; done >> "$OUT/machine.txt"
event done
python3 -I "$DIR/summarize.py" "$OUT"
exit 0
