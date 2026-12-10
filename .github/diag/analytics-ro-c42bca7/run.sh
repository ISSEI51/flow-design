#!/usr/bin/env bash
# 一時的な診断（非出荷）。1 つの job（shard）の条件:
#   - 対象: preview/tests/pages-analytics-comparison.spec.ts の
#     "an in-progress period is not compared as a change; an unavailable comparison is kept with its reason"（TITLE）。
#     project は webkit と webkit-mobile（同じ起動で両方）。
#   - 修正前（before）: a98e5da の tree（git worktree、npm ci は別に実行）。修正後（after）: この commit の tree（c42bca7 の tree に
#     診断のファイルを加えただけ）。test の本文、page-errors.ts、playwright.config.ts、package-lock.json は 2 つの tree で同じ（guard.sh）。
#   - 1 つの job で、両方の tree を交互に ROUNDS 回ずつ実行する。順序は shard と round で入れ替える（(shard + round) が偶数なら before が先）。
#     各回は --repeat-each=REPEAT（2 project × REPEAT 回）、--workers=3（preview-full の lane と同じ）、--retries=0、trace なし
#     （preview-full の lane と同じ。PREVIEW_TRACE_PROFILE は使わない）。PREVIEW_TEST_PORT=5489。
#     PREVIEW_TEST_FRAME_DELAY_MS と PREVIEW_TEST_TASK_DELAY_MS は外す（full-common.sh と同じ）。
#   - 最初に、各 tree で 1 回ずつ（round 0、repeat 1）実行し、Vite の依存の最適化を済ませる。round 0 は集計から外す（記録は残す）。
#   - runner の名前、image、CPU の型式とコア数、メモリを machine.txt に記録する。各回の前後の load average を events.jsonl に記録する。
#   - 結果は reporter.mjs が results.jsonl に 1 回 1 行で書く。最後に summarize.py が summary.json と summary.md を作る。
# 終了コード: 証拠を作れなかった場合（引数、browser の導入、test の選択の不一致）だけ 0 以外。test の失敗は記録するだけ。
#
# 使い方: run.sh <evidence-dir> <results-dir> <shard> <after-tree> <before-tree>
set -u
if [ "$#" -ne 5 ]; then echo "usage: $0 <evidence-dir> <results-dir> <shard> <after-tree> <before-tree>" >&2; exit 2; fi
OUT=$1
RES=$2
SHARD=$3
AFTER=$4
BEFORE=$5
DIR=$(cd "$(dirname "$0")" && pwd)
ROUNDS=4
REPEAT=25
WORKERS=3
if [ "${GITHUB_ACTIONS:-}" != true ]; then
  # ローカルでの手順の確認だけ（CI では固定の値を使う）
  ROUNDS=${DIAG_ROUNDS:-$ROUNDS}
  REPEAT=${DIAG_REPEAT:-$REPEAT}
fi
TITLE="an in-progress period is not compared as a change; an unavailable comparison is kept with its reason"
SPEC=preview/tests/pages-analytics-comparison.spec.ts
case "$SHARD" in 1|2|3|4|5|6) ;; *) echo "shard must be 1-6: $SHARD" >&2; exit 2 ;; esac
if [ -e "$OUT/results.jsonl" ] || [ -e "$RES" ]; then echo "output already exists" >&2; exit 2; fi
mkdir -p "$OUT/logs" "$RES" || exit 2
export PREVIEW_TEST_PORT=5489
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS PREVIEW_TRACE_PROFILE

loadavg() { cut -d' ' -f1-3 /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null | tr -d '{}' | xargs; }
event() {
  printf '{"time":"%s","shard":%s,"phase":"%s","load":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$SHARD" "$1" "$(loadavg)" >> "$OUT/events.jsonl"
  printf 'PHASE shard%s %s load=%s\n' "$SHARD" "$1" "$(loadavg)"
}

{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "shard $SHARD rounds $ROUNDS repeat $REPEAT workers $WORKERS"
  echo "runner_name ${RUNNER_NAME:-unset}"
  echo "runner_os ${RUNNER_OS:-unset} runner_arch ${RUNNER_ARCH:-unset} runner_environment ${RUNNER_ENVIRONMENT:-unset}"
  echo "image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null || uname -a)"
  echo "nproc $(nproc 2>/dev/null || sysctl -n hw.ncpu)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c || true
  echo "lscpu:"; lscpu 2>/dev/null || true
  echo "memory:"; free -m 2>/dev/null || true
  echo "after $(git -C "$AFTER" rev-parse HEAD) tree $(git -C "$AFTER" rev-parse 'HEAD^{tree}')"
  echo "before $(git -C "$BEFORE" rev-parse HEAD) tree $(git -C "$BEFORE" rev-parse 'HEAD^{tree}')"
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

if [ "${GITHUB_ACTIONS:-}" = true ]; then
  event browser-install-start
  (cd "$AFTER" && npx playwright install --with-deps webkit)
  code=$?
  event browser-install-end
  if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
fi
{
  echo "node $(node --version)"
  for t in "$AFTER" "$BEFORE"; do echo "$t playwright $(cd "$t" && node node_modules/playwright/cli.js --version)"; done
  (cd "$AFTER" && node -e 'const b=require("./node_modules/playwright-core/browsers.json").browsers.find((x)=>x.name==="webkit"); console.log(`webkit revision ${b.revision} browserVersion ${b.browserVersion}`)')
} > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

# 両方の tree で、選ばれる test が project ごとに 1 件であることを確かめる
for side in after before; do
  tree=$AFTER; [ "$side" = before ] && tree=$BEFORE
  (cd "$tree" && node node_modules/playwright/cli.js test -c preview/playwright.config.ts "$SPEC" -g "$TITLE" --project=webkit --project=webkit-mobile --list) > "$OUT/list-$side.txt" 2>&1
  n=$(grep -cE '^\s+\[(webkit|webkit-mobile)\] › ' "$OUT/list-$side.txt")
  if [ "$n" -ne 2 ]; then echo "$side: expected 2 selected tests, got $n" >&2; cat "$OUT/list-$side.txt" >&2; exit 3; fi
done

run_side() { # <side> <round> <repeat>
  local side=$1 round=$2 rep=$3 tree=$AFTER code
  [ "$side" = before ] && tree=$BEFORE
  event "start side=$side round=$round"
  (cd "$tree" && DIAG_OUT="$OUT/results.jsonl" DIAG_SIDE=$side DIAG_ROUND=$round DIAG_SHARD=$SHARD \
    node node_modules/playwright/cli.js test -c preview/playwright.config.ts "$SPEC" -g "$TITLE" --project=webkit --project=webkit-mobile \
    "--repeat-each=$rep" "--workers=$WORKERS" --retries=0 "--reporter=list,$DIR/reporter.mjs" "--output=$RES/$side-r$round") > "$OUT/logs/$side-r$round.log" 2>&1
  code=$?
  event "end side=$side round=$round exit=$code tree=[$(git -C "$tree" status --short | tr '\n' ' ')]"
  find "$RES/$side-r$round" -type f ! -name 'error-context.md' -delete 2>/dev/null
}

run_side before 0 1
run_side after 0 1
for r in $(seq 1 "$ROUNDS"); do
  if [ $(( (SHARD + r) % 2 )) -eq 0 ]; then order="before after"; else order="after before"; fi
  for side in $order; do run_side "$side" "$r" "$REPEAT"; done
done
event done
python3 -I "$DIR/summarize.py" --expect-rounds "$ROUNDS" --expect-repeat "$REPEAT" "$OUT"
exit 0
