#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。task_23e4e1212343。
# system-account-onboarding.spec.ts:388 [desktop] の timeout（Quality run 48390005816、lane patterns-chromium-desktop）の
# 仕組みを、Linux 版の Chromium で確かめる。1 つの job（shard）で、次の 3 つの phase を順に実行する。
#   G（geometry）: preview/tests/zz-diag-onb388.spec.ts の geometry。取り込みの後の Checklist の再取得（results）を保留して、
#     「メンバーの画面へ」の位置を再取得の前後で測る。再取得の後の配置で、前の配置の中心（Playwright の roundPoint と同じ丸め）と
#     ボタンの下端の前後の点を page.mouse.click し、elementsFromPoint の判定と実際のイベントの target を記録する。
#     --repeat-each=5、--workers=1、--trace=off。
#   O（original）: 変更していない system-account-onboarding.spec.ts:388 を project desktop で --repeat-each=300、--workers=3。
#     trace は lane patterns-chromium-desktop と同じ PREVIEW_TRACE_PROFILE=chromium-desktop-noscreencast（CLI の --trace なし）。
#   S（sweep）: zz-diag-onb388.spec.ts の sweep。:389〜:396 と同じ手順で、取り込みの後の results の応答の時間だけを
#     DIAG_RESULTS_LATENCIES（40〜120 ms、4 ms 刻み）で変える。--repeat-each=10、--workers=3、trace は O と同じ。
#     fill の待ちは 5 s で打ち切り、画面が移らなかった回を失敗として数える。
#   - PREVIEW_TEST_PORT=5489、PREVIEW_TEST_FRAME_DELAY_MS と PREVIEW_TEST_TASK_DELAY_MS は外す（parallel-lane.sh と同じ）。--retries=0。
#   - runner の名前、image、CPU の型式とコア数、メモリを machine.txt に記録する。
# 終了コード: 証拠を作れなかった場合（引数、browser の導入）だけ 0 以外。test の失敗は phase ごとの exit-code に記録する。
#
# 使い方: run.sh <evidence-dir> <results-dir> <shard>
set -u
if [ "$#" -ne 3 ]; then echo "usage: $0 <evidence-dir> <results-dir> <shard>" >&2; exit 2; fi
OUT=$1
RES=$2
SHARD=$3
DIR=.github/diag/onboarding-388-fce0cc5
SPEC=preview/tests/system-account-onboarding.spec.ts
DIAG=preview/tests/zz-diag-onb388.spec.ts
TRACE_PROFILE=chromium-desktop-noscreencast
G_REPEAT=5
O_REPEAT=300
S_REPEAT=10
LATENCIES=40,44,48,52,56,60,64,68,72,76,80,84,88,92,96,100,104,108,112,116,120
case "$SHARD" in 1|2|3) ;; *) echo "shard must be 1, 2 or 3: $SHARD" >&2; exit 2 ;; esac
if [ -n "${PREVIEW_TRACE_PROFILE+x}" ]; then echo "PREVIEW_TRACE_PROFILE is set only by this script; inherited value rejected" >&2; exit 2; fi
if [ -e "$OUT/G" ] || [ -e "$RES/G" ]; then echo "output already exists" >&2; exit 2; fi
mkdir -p "$OUT" "$RES" || exit 2
export PREVIEW_TEST_PORT=5489
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS

event() {
  printf '{"time":"%s","phase":"%s","shard":"%s"}\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$1" "$SHARD" >> "$OUT/events.jsonl"
  printf 'PHASE shard%s %s\n' "$SHARD" "$1"
}

{
  echo "date $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "runner_name ${RUNNER_NAME:-unset}"
  echo "runner_os ${RUNNER_OS:-unset} runner_arch ${RUNNER_ARCH:-unset} runner_environment ${RUNNER_ENVIRONMENT:-unset}"
  echo "image_os ${ImageOS:-unset} image_version ${ImageVersion:-unset}"
  echo "uname $(uname -srvmo 2>/dev/null)"
  echo "nproc $(nproc 2>/dev/null)"
  echo "cpu_models:"; grep -E '^model name' /proc/cpuinfo 2>/dev/null | sort | uniq -c
  echo "lscpu:"; lscpu 2>/dev/null
  echo "memory:"; free -m 2>/dev/null
  for f in /home/runner/actions-runner/cached/*/.setup_info /home/runner/actions-runner/.setup_info; do
    [ -f "$f" ] && { echo "setup_info $f:"; cat "$f"; }
  done
} > "$OUT/machine.txt" 2>&1
cat "$OUT/machine.txt"

event browser-install-start
npx playwright install --with-deps chromium
code=$?
event browser-install-end
if [ "$code" -ne 0 ]; then echo "browser installation failed: exit $code" >&2; exit "$code"; fi
{
  echo "node $(node --version)"
  echo "playwright $(node node_modules/playwright/cli.js --version)"
} > "$OUT/versions.txt" 2>&1
cat "$OUT/versions.txt"

phase() {
  # phase <name> <global-timeout-ms> <env...> -- <playwright args...>
  local name=$1 gto=$2; shift 2
  local envs=()
  while [ "$1" != "--" ]; do envs+=("$1"); shift; done
  shift
  mkdir -p "$OUT/$name"
  local args=(test -c preview/playwright.config.ts --project=desktop --retries=0 "--global-timeout=$gto"
    "--reporter=list,json" "--output=$RES/$name/test-results" "$@")
  printf '%s node node_modules/playwright/cli.js %s\n' "${envs[*]}" "${args[*]}" > "$OUT/$name/command.txt"
  cat "$OUT/$name/command.txt"
  event "$name-start"
  env "${envs[@]}" PLAYWRIGHT_JSON_OUTPUT_FILE="$OUT/$name/report.json" node node_modules/playwright/cli.js "${args[@]}" > "$OUT/$name/list.log" 2>&1
  local c=$?
  event "$name-end"
  printf '%s\n' "$c" > "$OUT/$name/exit-code"
  grep -E '^DIAG-' "$OUT/$name/list.log" > "$OUT/$name/diag-lines.txt" || true
  tail -n 5 "$OUT/$name/list.log"
}

phase G 300000 PREVIEW_TEST_PORT=5489 -- --workers=1 --trace=off "--repeat-each=$G_REPEAT" -g "geometry" "$DIAG"
phase O 1500000 "PREVIEW_TRACE_PROFILE=$TRACE_PROFILE" -- --workers=3 "--repeat-each=$O_REPEAT" "$SPEC:388"
phase S 900000 "PREVIEW_TRACE_PROFILE=$TRACE_PROFILE" "DIAG_RESULTS_LATENCIES=$LATENCIES" -- --workers=3 "--repeat-each=$S_REPEAT" -g "sweep" "$DIAG"

python3 -I "$DIR/summarize.py" "$OUT" "$SHARD"
exit 0
