#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。
# 実時間の窓の修正候補（HEAD^ = 234efc4。advanced.spec.ts は cb3df2a、data-display.spec.ts は 234efc4 で変更）と、
# 修正前（09aac784 の 2 つの spec の複製 zz-diag-old-*.spec.ts。blob は verify-source.sh で確かめる）を、
# 同じ runner の中で逐次に実行する。
#
# 対象の test（各ファイルの中の 1 件）:
#   advanced     "server search: debounce merges keystrokes; late responses after close or unmount are ignored"
#   data-display "page, sort, filter and search changes; reversed responses; selection kept by id"
#
# 条件（--retries=0、期限 30 s と playwright.config.ts は変えない。trace は CLI の --trace だけで変える）:
#   00-warmup               候補、desktop、advanced だけ、trace off（Vite の依存の最適化。集計から除く）
#   01/04 old-w1-on, 02/03 new-w1-on      2 test × 4 project、1 worker、trace on（ABBA の順）
#   05/08 old-w3-on, 06/07 new-w3-on      2 test × 4 project、3 worker、trace on（ABBA の順）
#   09 old / 10 new webkit-w3-on-r5       CI で失敗した条件（webkit、3 worker、trace on）。2 test × --repeat-each=5
#   11 new / 12 old desktop-w1-on-lag500  desktop、1 worker、trace on。判定の前に実時間の遅延 500 ms（lag.pl）
# 3 worker の条件は「この test だけを 3 worker で実行」で、正式 lane（他の spec と同時の 3 worker）と同じ負荷ではない。
# test の失敗では止めない。条件の実行の失敗（report.json がないなど）は summarize.mjs check が判定する。
#
# 使い方: run.sh <evidence-dir> <trace-dir>
set -u
if [ "$#" -ne 2 ]; then echo "usage: $0 <evidence-dir> <trace-dir>" >&2; exit 2; fi
OUT=$1
TR=$2
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
cd "$REPO" || exit 2
if [ -e "$OUT/runs" ] || [ -e "$TR" ]; then echo "evidence already exists: $OUT $TR" >&2; exit 2; fi
mkdir -p "$OUT/runs" "$TR"
OUT=$(cd "$OUT" && pwd)
TR=$(cd "$TR" && pwd)
export PREVIEW_TEST_PORT=${PREVIEW_TEST_PORT:-5489}
unset PREVIEW_TRACE_PROFILE PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS WINDOW_LAG_MS

NEW_A=preview/tests/advanced.spec.ts
NEW_D=preview/tests/data-display.spec.ts
OLD_A=preview/tests/zz-diag-old-advanced.spec.ts
OLD_D=preview/tests/zz-diag-old-data-display.spec.ts
GREP="server search: debounce merges keystrokes; late responses after close or unmount are ignored|page, sort, filter and search changes; reversed responses; selection kept by id"
ALL4=(--project=desktop --project=mobile --project=webkit --project=webkit-mobile)

{
  echo "head $(git rev-parse HEAD) tree $(git rev-parse 'HEAD^{tree}') parent $(git rev-parse 'HEAD^')"
  echo "uname $(uname -a)"
  echo "nproc $(nproc)"
  grep -m1 -E '^model name' /proc/cpuinfo || true
  grep -E '^(MemTotal|MemAvailable)' /proc/meminfo || true
  echo "node $(node -v) npm $(npm -v)"
  df -h "$RUNNER_TEMP" 2> /dev/null | tail -1 || true
} > "$OUT/system.txt" 2>&1
cat "$OUT/system.txt"
node "$HERE/versions.mjs" "$OUT" || echo "versions.mjs failed" >> "$OUT/system.txt"

restore() { git checkout HEAD -- "$NEW_A" "$NEW_D" "$OLD_A" "$OLD_D"; }
trap restore EXIT

# run <名前> <old|new> <workers> <trace> <lag ms|0> <projects の引数...> [-- 追加の引数...]
run() {
  local name=$1 variant=$2 workers=$3 trace=$4 lag=$5
  shift 5
  local projects=() extra=()
  while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do projects+=("$1"); shift; done
  if [ "$#" -gt 0 ]; then shift; extra=("$@"); fi
  local dir="$OUT/runs/$name" files
  mkdir -p "$dir"
  restore
  if [ "$variant" = old ]; then files=("$OLD_A" "$OLD_D"); else files=("$NEW_A" "$NEW_D"); fi
  if [ "$name" = 00-warmup ]; then files=("$NEW_A"); fi
  if [ "$lag" != 0 ]; then
    perl "$HERE/lag.pl" "${files[0]}" "adv-$variant" > "$dir/lag.txt" 2>&1 || { echo "lag.pl failed" >> "$dir/lag.txt"; echo "1 0" > "$dir/exit"; return; }
    perl "$HERE/lag.pl" "${files[1]}" "dd-$variant" >> "$dir/lag.txt" 2>&1 || { echo "lag.pl failed" >> "$dir/lag.txt"; echo "1 0" > "$dir/exit"; return; }
    export WINDOW_LAG_MS=$lag
  else
    unset WINDOW_LAG_MS
  fi
  {
    echo "variant=$variant workers=$workers trace=$trace lag=$lag projects=${projects[*]} extra=${extra[*]:-}"
    for f in "${files[@]}"; do echo "file $f sha256 $(sha256sum "$f" | cut -c1-64)"; done
  } > "$dir/condition.txt"
  local start code
  start=$(date +%s%3N)
  PLAYWRIGHT_JSON_OUTPUT_NAME="$dir/report.json" FORCE_COLOR=0 \
    timeout -s TERM -k 15s 900s node node_modules/playwright/cli.js test -c preview/playwright.config.ts "${files[@]}" \
    -g "$GREP" "${projects[@]}" --workers="$workers" --retries=0 --trace="$trace" --reporter=list,json \
    --output="$TR/$name" ${extra[@]+"${extra[@]}"} > "$dir/list.log" 2>&1
  code=$?
  printf '%s %s\n' "$code" "$(( $(date +%s%3N) - start ))" > "$dir/exit"
  echo "RUN $name exit=$code wall_ms=$(( $(date +%s%3N) - start ))"
  unset WINDOW_LAG_MS
  restore
}

run 00-warmup new 1 off 0 --project=desktop
run 01-old-w1-on old 1 on 0 "${ALL4[@]}"
run 02-new-w1-on new 1 on 0 "${ALL4[@]}"
run 03-new-w1-on new 1 on 0 "${ALL4[@]}"
run 04-old-w1-on old 1 on 0 "${ALL4[@]}"
run 05-old-w3-on old 3 on 0 "${ALL4[@]}"
run 06-new-w3-on new 3 on 0 "${ALL4[@]}"
run 07-new-w3-on new 3 on 0 "${ALL4[@]}"
run 08-old-w3-on old 3 on 0 "${ALL4[@]}"
run 09-old-webkit-w3-on-r5 old 3 on 0 --project=webkit -- --repeat-each=5
run 10-new-webkit-w3-on-r5 new 3 on 0 --project=webkit -- --repeat-each=5
run 11-new-desktop-w1-on-lag500 new 1 on 500 --project=desktop
run 12-old-desktop-w1-on-lag500 old 1 on 500 --project=desktop
node "$HERE/summarize.mjs" summary "$OUT" > "$OUT/summary.md"
cat "$OUT/summary.md"
du -sh "$TR" > "$OUT/trace-dir-size.txt" 2>&1 || true
exit 0
