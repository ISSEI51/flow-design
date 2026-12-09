#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。
# advanced.spec.ts:76「all advanced pages」（9 画面、calendar を含む）の名前の照合の修正候補（HEAD^ = 90f347a2）と、
# 修正前（09aac784 の preview/tests/advanced.spec.ts）を、同じ runner で逐次に実行して所要時間を比べる。
#
# 条件:
#   - 4 project（desktop、mobile、webkit、webkit-mobile）、--retries=0、期限（30 s）と playwright.config.ts は変えない。
#   - trace は CLI の --trace だけで変える（on = 完全な trace、off）。
#   - 順は ABBA: w1-on（old, new, new, old）、w3-on（old, new, new, old）、w1-off（old, new）。
#   - 修正前の spec は git show 09aac784:preview/tests/advanced.spec.ts で一時的に置き換え、各実行の後に HEAD の内容へ戻す。
#   - 00-warmup（修正後、combobox だけ、trace off）は Vite の依存の最適化のためで、集計から除く。
#   - 3 worker は「この 36 test だけを 3 worker で実行」で、正式 lane（他の spec と同時の 3 worker）と同じ負荷ではない。
#
# 使い方: run.sh <evidence-dir>
set -u
if [ "$#" -ne 1 ]; then echo "usage: $0 <evidence-dir>" >&2; exit 2; fi
OUT=$1
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
cd "$REPO" || exit 2
BASE=09aac784ab4cb730ae498ad5e07e4f557ec480bb
SPEC=preview/tests/advanced.spec.ts
if [ -e "$OUT/runs" ]; then echo "evidence already exists: $OUT" >&2; exit 2; fi
mkdir -p "$OUT/runs"
OUT=$(cd "$OUT" && pwd)
export PREVIEW_TEST_PORT=${PREVIEW_TEST_PORT:-5489}
unset PREVIEW_TRACE_PROFILE
PROJECTS=(--project=desktop --project=mobile --project=webkit --project=webkit-mobile)

{
  echo "head $(git rev-parse HEAD) tree $(git rev-parse 'HEAD^{tree}')"
  echo "fix $(git rev-parse 'HEAD^') base $(git rev-parse 'HEAD^^')"
  echo "fix-vs-base changed: $(git diff --name-only "$BASE" 'HEAD^' | tr '\n' ' ')"
  echo "uname $(uname -a)"
  echo "nproc $(nproc)"
  grep -m1 -E '^model name' /proc/cpuinfo || true
  grep -E '^(MemTotal|MemAvailable)' /proc/meminfo || true
  cat /sys/class/dmi/id/sys_vendor /sys/class/dmi/id/product_name 2> /dev/null || true
  echo "node $(node -v) npm $(npm -v)"
} > "$OUT/system.txt" 2>&1
cat "$OUT/system.txt"

npx playwright install --with-deps chromium webkit || { echo "browser installation failed" >&2; exit 3; }
node -e 'console.log("@playwright/test " + require("@playwright/test/package.json").version)' >> "$OUT/system.txt"

restore() { git checkout HEAD -- "$SPEC"; }
trap restore EXIT

run() { # run <名前> <old|new> <workers> <trace> [追加の引数...]
  local name=$1 variant=$2 workers=$3 trace=$4
  shift 4
  local dir="$OUT/runs/$name"
  mkdir -p "$dir"
  if [ "$variant" = old ]; then git show "$BASE:$SPEC" > "$SPEC"; else restore; fi
  printf 'variant=%s workers=%s trace=%s spec_sha256=%s\n' "$variant" "$workers" "$trace" "$(sha256sum "$SPEC" | cut -c1-64)" > "$dir/condition.txt"
  local start code
  start=$(date +%s%3N)
  PLAYWRIGHT_JSON_OUTPUT_NAME="$dir/report.json" FORCE_COLOR=0 \
    timeout -s TERM -k 15s 900s node node_modules/playwright/cli.js test -c preview/playwright.config.ts "$SPEC" \
    "${PROJECTS[@]}" --workers="$workers" --retries=0 --trace="$trace" --reporter=list,json --output="$dir/test-results" "$@" \
    > "$dir/list.log" 2>&1
  code=$?
  printf '%s %s\n' "$code" "$(( $(date +%s%3N) - start ))" > "$dir/exit"
  echo "RUN $name exit=$code"
  restore
}

run 00-warmup new 1 off -g "all advanced pages combobox"
n=0
for spec in old-w1-on new-w1-on new-w1-on old-w1-on old-w3-on new-w3-on new-w3-on old-w3-on old-w1-off new-w1-off; do
  n=$((n + 1))
  variant=${spec%%-*}; rest=${spec#*-}; workers=${rest%%-*}; workers=${workers#w}; trace=${rest#*-}
  run "$(printf %02d "$n")-$spec" "$variant" "$workers" "$trace" -g "all advanced pages"
done
node "$HERE/summarize.mjs" "$OUT" > "$OUT/summary.md"
cat "$OUT/summary.md"
