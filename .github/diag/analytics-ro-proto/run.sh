#!/usr/bin/env bash
# 一時的な診断（非出荷）。1 つの job（shard）の条件:
#   - 対象: preview/tests/pages-analytics-comparison.spec.ts の
#     "an in-progress period is not compared as a change; an unavailable comparison is kept with its reason"（TITLE）。
#     project は webkit と webkit-mobile（同じ起動で両方）。
#   - 3 つの tree: base（この commit の tree。c42bca7 に診断のファイルを加えただけ）、p1（base に p1.patch を当てた tree。Select）、
#     p2（base に p2.patch を当てた tree。比較の画面の見出し）。検品のファイルと設定は 3 つで同じ（guard.sh）。
#   - 1 つの job で、3 つの tree を交互に ROUNDS 回ずつ実行する。順序は (shard + round) mod 3 で回す。
#     各回は --repeat-each=REPEAT（2 project × REPEAT 回）、--workers=3（preview-full の lane と同じ）、--retries=0、trace なし。
#     PREVIEW_TEST_PORT=5489。PREVIEW_TEST_FRAME_DELAY_MS と PREVIEW_TEST_TASK_DELAY_MS は外す（full-common.sh と同じ）。
#   - 最初に、各 tree で 1 回ずつ（round 0、repeat 1）実行し、Vite の依存の最適化を済ませる。round 0 は集計から外す（記録は残す）。
#   - CPU の型番などを machine.txt に、各回の前後の load average を events.jsonl に記録する。
# 終了コード: 証拠を作れなかった場合（引数、browser の導入、test の選択の不一致）だけ 0 以外。test の失敗は記録するだけ。
# 使い方: run.sh <evidence-dir> <results-dir> <shard> <base-tree> <p1-tree> <p2-tree>
set -u
if [ "$#" -ne 6 ]; then echo "usage: $0 <evidence-dir> <results-dir> <shard> <base-tree> <p1-tree> <p2-tree>" >&2; exit 2; fi
OUT=$1; RES=$2; SHARD=$3; BASE_T=$4; P1_T=$5; P2_T=$6
DIR=$(cd "$(dirname "$0")" && pwd)
ROUNDS=2
REPEAT=25
WORKERS=3
if [ "${GITHUB_ACTIONS:-}" != true ]; then
  ROUNDS=${DIAG_ROUNDS:-$ROUNDS}
  REPEAT=${DIAG_REPEAT:-$REPEAT}
fi
TITLE="an in-progress period is not compared as a change; an unavailable comparison is kept with its reason"
SPEC=preview/tests/pages-analytics-comparison.spec.ts
SIDES=(base p1 p2)
case "$SHARD" in 1|2|3|4|5|6) ;; *) echo "shard must be 1-6: $SHARD" >&2; exit 2 ;; esac
if [ -e "$OUT/results.jsonl" ] || [ -e "$RES" ]; then echo "output already exists" >&2; exit 2; fi
mkdir -p "$OUT/logs" "$RES" || exit 2
export PREVIEW_TEST_PORT=5489
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS PREVIEW_TRACE_PROFILE
tree_of() { case "$1" in base) echo "$BASE_T" ;; p1) echo "$P1_T" ;; p2) echo "$P2_T" ;; esac; }

loadavg() { cut -d' ' -f1-3 /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null | tr -d '{}' | xargs; }
event() {
  printf '{"time":"%s","shard":%s,"phase":"%s","load":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$SHARD" "$1" "$(loadavg)" >> "$OUT/events.jsonl"
  printf 'PHASE shard%s %s load=%s\n' "$SHARD" "$1" "$(loadavg)"
}

{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "shard $SHARD rounds $ROUNDS repeat $REPEAT workers $WORKERS"
  echo "runner_name ${RUNNER_NAME:-unset}"
  echo "image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null || uname -a)"
  echo "nproc $(nproc 2>/dev/null || sysctl -n hw.ncpu)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c || true
  echo "memory:"; free -m 2>/dev/null || true
  for s in "${SIDES[@]}"; do t=$(tree_of "$s"); echo "$s $t HEAD $(git -C "$t" rev-parse HEAD) status [$(git -C "$t" status --short | tr '\n' ' ')]"; done
  for s in p1 p2; do t=$(tree_of "$s"); echo "$s diff against base: $(git -C "$t" diff --numstat | tr '\n' ' ')"; done
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

if [ "${GITHUB_ACTIONS:-}" = true ]; then
  event browser-install-start
  (cd "$BASE_T" && npx playwright install --with-deps webkit)
  code=$?
  event browser-install-end
  if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
fi
{
  echo "node $(node --version)"
  for s in "${SIDES[@]}"; do t=$(tree_of "$s"); echo "$s playwright $(cd "$t" && node node_modules/playwright/cli.js --version)"; done
} > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

for s in "${SIDES[@]}"; do
  t=$(tree_of "$s")
  (cd "$t" && node node_modules/playwright/cli.js test -c preview/playwright.config.ts "$SPEC" -g "$TITLE" --project=webkit --project=webkit-mobile --list) > "$OUT/list-$s.txt" 2>&1
  n=$(grep -cE '^\s+\[(webkit|webkit-mobile)\] › ' "$OUT/list-$s.txt")
  if [ "$n" -ne 2 ]; then echo "$s: expected 2 selected tests, got $n" >&2; cat "$OUT/list-$s.txt" >&2; exit 3; fi
done

run_side() { # <side> <round> <repeat>
  local side=$1 round=$2 rep=$3 tree code
  tree=$(tree_of "$side")
  event "start side=$side round=$round"
  (cd "$tree" && DIAG_OUT="$OUT/results.jsonl" DIAG_SIDE=$side DIAG_ROUND=$round DIAG_SHARD=$SHARD \
    node node_modules/playwright/cli.js test -c preview/playwright.config.ts "$SPEC" -g "$TITLE" --project=webkit --project=webkit-mobile \
    "--repeat-each=$rep" "--workers=$WORKERS" --retries=0 "--reporter=list,$DIR/reporter.mjs" "--output=$RES/$side-r$round") > "$OUT/logs/$side-r$round.log" 2>&1
  code=$?
  event "end side=$side round=$round exit=$code"
  find "$RES/$side-r$round" -type f ! -name 'error-context.md' -delete 2>/dev/null
}

for s in "${SIDES[@]}"; do run_side "$s" 0 1; done
for r in $(seq 1 "$ROUNDS"); do
  k=$(( (SHARD + r) % 3 ))
  order=("${SIDES[@]:$k}" "${SIDES[@]:0:$k}")
  for s in "${order[@]}"; do run_side "$s" "$r" "$REPEAT"; done
done
event done
python3 -I "$DIR/summarize.py" --expect-rounds "$ROUNDS" --expect-repeat "$REPEAT" "$OUT"
exit 0
