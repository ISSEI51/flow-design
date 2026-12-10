#!/usr/bin/env bash
# 一時的な診断（非出荷）。2 回目の診断（run 48453504149 の結果を受けた、経路の記録）。1 つの job（shard）の条件:
#   - 対象と 2 つの tree は run.sh と同じ（修正前 a98e5da、修正後 c42bca7 の tree + 診断のファイル）。
#   - 両方の tree に、同じ内容の preview/tests/ro-diag.ts を置き、pages-analytics-comparison.spec.ts に次の 2 行を加える
#     （test の本文と、ほかの hook は変えない。加えた後の差分が 2 行の追加だけであることを確かめる）:
#       import { installRoDiag } from "./ro-diag"   （import { collectPageErrors } from "./page-errors" の次の行）
#       installRoDiag(test)                        （collectPageErrors(test) の次の行）
#   - ROUNDS=2、REPEAT=20、webkit と webkit-mobile、--workers=3、--retries=0、trace なし。順序は run.sh と同じ規則で入れ替える。
#   - 最初に各 tree で 1 回ずつ（round 0）実行し、集計から外す。
# 使い方: run2.sh <evidence-dir> <results-dir> <shard> <after-tree> <before-tree>
set -u
if [ "$#" -ne 5 ]; then echo "usage: $0 <evidence-dir> <results-dir> <shard> <after-tree> <before-tree>" >&2; exit 2; fi
OUT=$1
RES=$2
SHARD=$3
AFTER=$4
BEFORE=$5
DIR=$(cd "$(dirname "$0")" && pwd)
ROUNDS=2
REPEAT=20
WORKERS=3
if [ "${GITHUB_ACTIONS:-}" != true ]; then
  ROUNDS=${DIAG_ROUNDS:-$ROUNDS}
  REPEAT=${DIAG_REPEAT:-$REPEAT}
fi
TITLE="an in-progress period is not compared as a change; an unavailable comparison is kept with its reason"
SPEC=preview/tests/pages-analytics-comparison.spec.ts
case "$SHARD" in 1|2|3) ;; *) echo "shard must be 1-3: $SHARD" >&2; exit 2 ;; esac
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
  echo "run2 shard $SHARD rounds $ROUNDS repeat $REPEAT workers $WORKERS"
  echo "runner_name ${RUNNER_NAME:-unset}"
  echo "image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null || uname -a)"
  echo "nproc $(nproc 2>/dev/null || sysctl -n hw.ncpu)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c || true
  echo "memory:"; free -m 2>/dev/null || true
  echo "after $(git -C "$AFTER" rev-parse HEAD)"
  echo "before $(git -C "$BEFORE" rev-parse HEAD)"
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

# 2 つの tree に同じ記録の部品を置く
for tree in "$AFTER" "$BEFORE"; do
  cp "$DIR/ro-diag.ts" "$tree/preview/tests/ro-diag.ts" || exit 3
  f="$tree/$SPEC"
  [ "$(grep -cxF 'import { collectPageErrors } from "./page-errors"' "$f")" = 1 ] || { echo "import line not unique in $f" >&2; exit 3; }
  [ "$(grep -cxF 'collectPageErrors(test)' "$f")" = 1 ] || { echo "collectPageErrors(test) not unique in $f" >&2; exit 3; }
  awk '{print} $0=="import { collectPageErrors } from \"./page-errors\"" {print "import { installRoDiag } from \"./ro-diag\""} $0=="collectPageErrors(test)" {print "installRoDiag(test)"}' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
  stat=$(git -C "$tree" diff --numstat -- "$SPEC")
  [ "$stat" = "2	0	$SPEC" ] || { echo "unexpected spec diff in $tree: $stat" >&2; exit 3; }
  git -C "$tree" diff -- "$SPEC" > "$OUT/spec-patch-$(basename "$tree").diff"
done
cmp -s "$AFTER/preview/tests/ro-diag.ts" "$BEFORE/preview/tests/ro-diag.ts" || { echo "ro-diag.ts differs" >&2; exit 3; }

if [ "${GITHUB_ACTIONS:-}" = true ]; then
  event browser-install-start
  (cd "$AFTER" && npx playwright install --with-deps webkit)
  code=$?
  event browser-install-end
  if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
fi
(cd "$AFTER" && node -e 'const b=require("./node_modules/playwright-core/browsers.json").browsers.find((x)=>x.name==="webkit"); console.log(`node ${process.version} webkit revision ${b.revision} browserVersion ${b.browserVersion}`)') > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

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
# 記録の部品を外し、2 つの tree を元に戻す
for tree in "$AFTER" "$BEFORE"; do
  git -C "$tree" checkout -- "$SPEC" && rm -f "$tree/preview/tests/ro-diag.ts"
done
event "restored after=[$(git -C "$AFTER" status --short | tr '\n' ' ')] before=[$(git -C "$BEFORE" status --short | tr '\n' ' ')]"
python3 -I "$DIR/summarize.py" --expect-rounds "$ROUNDS" --expect-repeat "$REPEAT" "$OUT"
exit 0
