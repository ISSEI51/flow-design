#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。task_ea4c4f561c05。
# system-account-onboarding.spec.ts:388 [desktop] の修正（5b309ff）の後に、Quality run 48390005816 の timeout が起きないことを、
# Linux 版の Chromium で確かめる。1 つの job（shard）で、次の 2 種類の phase を交互に実行する。
#   F（fixed）: 修正後の :388（system-account-onboarding.spec.ts、HEAD の tree の blob）。
#   B（before）: 修正前の :388（b9f2682 の blob ae69ab0 から実行時に生成する preview/tests/zz-base-onboarding.spec.ts。commit しない）。
#   - 同じ時間帯で比べるため、F と B を 100 回ずつ 3 巡、交互に実行する（F1 B1 B2 F2 F3 B3。各 --repeat-each=100、--workers=3）。
#     Playwright は 1 回の実行の中では、ファイルごとに反復をまとめて実行するため、1 回の実行に 2 つのファイルを入れない。
#   - trace は b9f2682 の lane patterns-chromium-desktop と同じ CLI の --trace=retain-on-failure（PREVIEW_TRACE_PROFILE は設定しない。
#     b9f2682 の playwright の設定は chromium-desktop-noscreencast を受け付けない）。project desktop、--retries=0。
#   - PREVIEW_TEST_PORT=5489、PREVIEW_TEST_FRAME_DELAY_MS と PREVIEW_TEST_TASK_DELAY_MS は外す（parallel-lane.sh と同じ）。
#   - runner の名前、image、CPU の型式とコア数、メモリを machine.txt に記録する。
# 終了コード: 証拠を作れなかった場合（引数、生成、browser の導入）だけ 0 以外。test の失敗は exit-code に記録する。
#
# 使い方: run.sh <evidence-dir> <results-dir> <shard>
set -u
if [ "$#" -ne 3 ]; then echo "usage: $0 <evidence-dir> <results-dir> <shard>" >&2; exit 2; fi
OUT=$1
RES=$2
SHARD=$3
DIR=.github/diag/onboarding-388-fix-b9f2682
BASE=b9f26826cf06125f41db68395d8ebffb51f6c10a
SPEC=preview/tests/system-account-onboarding.spec.ts
BASE_SPEC=preview/tests/zz-base-onboarding.spec.ts
SPEC_BLOB_BASE=ae69ab00e4d7db810a83566f5e5082e08e523b37
REPEAT=100
ORDER="F1 B1 B2 F2 F3 B3"
WORKERS=3
TRACE=retain-on-failure
case "$SHARD" in 1|2|3) ;; *) echo "shard must be 1, 2 or 3: $SHARD" >&2; exit 2 ;; esac
if [ -n "${PREVIEW_TRACE_PROFILE+x}" ]; then echo "PREVIEW_TRACE_PROFILE must not be set (the lane passes the CLI --trace)" >&2; exit 2; fi
if [ -e "$OUT/F1" ] || [ -e "$RES/F1" ] || [ -e "$BASE_SPEC" ]; then echo "output or $BASE_SPEC already exists" >&2; exit 2; fi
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

# 修正前の spec を b9f2682 の blob から生成する（内容は blob と同じ。ファイル名だけが異なる）
git show "$BASE:$SPEC" > "$BASE_SPEC" || { echo "cannot generate $BASE_SPEC" >&2; exit 2; }
blob=$(git hash-object "$BASE_SPEC")
echo "base_spec $BASE_SPEC blob=$blob expected=$SPEC_BLOB_BASE" | tee "$OUT/base-spec.txt"
[ "$blob" = "$SPEC_BLOB_BASE" ] || { echo "generated $BASE_SPEC differs from the b9f2682 blob" >&2; exit 2; }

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
  # phase <name> <spec>
  local name=$1 spec=$2
  mkdir -p "$OUT/$name"
  local args=(test -c preview/playwright.config.ts --project=desktop --retries=0 --global-timeout=1500000 "--workers=$WORKERS"
    "--trace=$TRACE" "--repeat-each=$REPEAT" "--reporter=list,json" "--output=$RES/$name/test-results" "$spec:388")
  printf 'node node_modules/playwright/cli.js %s\n' "${args[*]}" > "$OUT/$name/command.txt"
  cat "$OUT/$name/command.txt"
  node node_modules/playwright/cli.js "${args[@]}" --list > "$OUT/$name/list.txt" 2>&1
  tail -n 1 "$OUT/$name/list.txt"
  event "$name-start"
  PLAYWRIGHT_JSON_OUTPUT_FILE="$OUT/$name/report.json" node node_modules/playwright/cli.js "${args[@]}" > "$OUT/$name/list.log" 2>&1
  local c=$?
  event "$name-end"
  printf '%s\n' "$c" > "$OUT/$name/exit-code"
  tail -n 6 "$OUT/$name/list.log"
}

for name in $ORDER; do
  case "$name" in
    F*) phase "$name" "$SPEC" ;;
    B*) phase "$name" "$BASE_SPEC" ;;
  esac
done

python3 -I "$DIR/summarize.py" "$OUT" "$SHARD"
exit 0
