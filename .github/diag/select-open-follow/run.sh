#!/usr/bin/env bash
# 一時的な診断（非出荷）。Linux の runner で、select-closing-anchor.spec.ts の test 2 と 3（"follows the trigger"）を、変更前（old）と
# 変更後（new）で交互に繰り返し実行する。
#   tree: old = この commit（3a5db0e に診断のファイルを加えただけ）、new = old と同じ commit に、診断のディレクトリの spec を置いたもの。
#   2 round。round 1 は old → new、round 2 は new → old。各 repeat 50（test 2 と 3 が各 50 回）。1 project、workers 3、retries 0、trace なし。
#   PREVIEW_TEST_PORT=5489。node_modules は workspace の 1 つを symbolic link で共有し、実行ごとに Vite の依存の最適化の cache を消す。
# 終了コード: 証拠を作れなかった場合だけ 0 以外。test の失敗は記録するだけ。
# 使い方: run.sh <evidence-dir> <project> <workspace>
set -u
if [ "$#" -ne 3 ]; then echo "usage: $0 <evidence-dir> <project> <workspace>" >&2; exit 2; fi
OUT=$1; PROJECT=$2; WS=$3
DIR=$(cd "$(dirname "$0")" && pwd)
ROOT=$(dirname "$OUT")
mkdir -p "$OUT/logs" "$ROOT/trees" || exit 2
export PREVIEW_TEST_PORT=5489
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS PREVIEW_TRACE_PROFILE
GREP="follows the trigger"
SPEC=tests/select-closing-anchor.spec.ts

loadavg() { cut -d' ' -f1-3 /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null | tr -d '{}' | xargs; }
event() {
  printf '{"time":"%s","project":"%s","phase":"%s","load":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$PROJECT" "$1" "$(loadavg)" >> "$OUT/events.jsonl"
  printf 'PHASE %s %s load=%s\n' "$PROJECT" "$1" "$(loadavg)"
}
# tree <side>: 3a5db0e の tree を作る。new は診断のディレクトリの spec を置く
tree() {
  local side=$1
  local t="$ROOT/trees/$side"
  if [ ! -d "$t" ]; then
    git -C "$WS" worktree add --detach "$t" HEAD > /dev/null || return 1
    ln -s "$WS/node_modules" "$t/node_modules" || return 1
    if [ "$side" = new ]; then cp "$DIR/select-closing-anchor.spec.ts" "$t/preview/tests/select-closing-anchor.spec.ts" || return 1; fi
  fi
  echo "$t"
}
# pw <label> <tree> <repeat>
pw() {
  local label=$1 t=$2 rep=$3
  local args=(test -c preview/playwright.config.ts "$SPEC" "--project=$PROJECT" -g "$GREP" "--repeat-each=$rep" --workers=3 --retries=0 --reporter=list,json "--output=$ROOT/results/$label")
  rm -rf "$WS/node_modules/.vite-test"
  event "start $label spec=$(git hash-object "$t/preview/$SPEC") tree=[$(git -C "$t" status --short | tr '\n' ' ')]"
  (cd "$t" && PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/$label.json" node node_modules/playwright/cli.js "${args[@]}") > "$OUT/logs/$label.log" 2>&1
  local code=$?
  event "end $label exit=$code"
  find "$ROOT/results/$label" -type f ! -name 'error-context.md' -delete 2>/dev/null
}

{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "project $PROJECT"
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
  (cd "$WS" && npx playwright install --with-deps webkit)
  code=$?
  event browser-install-end
  if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
fi
{ echo "node $(node --version)"; echo "playwright $(cd "$WS" && node node_modules/playwright/cli.js --version)"; } > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

told=$(tree old) || exit 4
tnew=$(tree new) || exit 4
for r in 1 2; do
  if [ "$r" = 1 ]; then order="old new"; else order="new old"; fi
  for s in $order; do t=$told; [ "$s" = new ] && t=$tnew; pw "$s-r$r" "$t" 50; done
done
for t in "$ROOT"/trees/*; do echo "$(basename "$t") diff: $(git -C "$t" status --short | tr '\n' ' ')"; done >> "$OUT/machine.txt"
event done
python3 -I "$DIR/summarize.py" "$OUT"
exit 0
