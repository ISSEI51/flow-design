#!/usr/bin/env bash
# 一時的な診断（task_8e6d618e85b2、非出荷。main に入れない。正式な設定ではない）。
# run 48263142177（PR #53、head 09aac784、8 区分）の期限超過 8 件の分類報告（timeouts-8/REPORT.md）7 章の限定対照 C1〜C4 を、
# 1 つの runner の中で逐次に実行する。workflow は C1〜C4 を別の job（別の runner）に分ける。
#
# 共通の条件（7 章）:
#   - 候補 09aac784 の preview/（tests と src）、playwright.config.ts、package-lock.json をそのまま使う。
#   - --retries=0。期限（30 s）は変えない。trace の設定は playwright.diag.config.ts（DIAG_TRACE）か CLI の --trace だけで変える。
#   - 2 秒間隔の CPU とメモリの標本（sampler.mjs）と、CPU の型（system.txt、system.json）を記録する。
#   - 各実行（runs/NN-条件/）に report.json、steps.jsonl（step-reporter.mjs）、list.log、argv.txt、生の exit（exit-code）、
#     test-results/（trace.zip など）を残す。test の失敗や実行の異常終了では止まらず、計画したすべての実行を行う。
#   - 00-warmup は対象ではない軽い test（advanced.spec.ts の combobox の名前の確認、trace off）で、Vite の依存の最適化を
#     済ませるために実行する。集計から除く。
#   - 3 worker の条件は「同じ対象の同時 3 反復（--repeat-each=3）」で、正式 lane（他の test と同時の 3 worker）と同じ負荷ではない。
#
# 計画（順番は ABBA など、条件の順序の偏りを減らす並び）:
#   c1-calendar        advanced.spec.ts:76 calendar [desktop][webkit]、1 worker。
#                      off / on-full / on-nosnap を各 2 回、ABCCBA の順（off, full, nosnap, nosnap, full, off）。
#   c2-overlays        overlays.spec.ts:1386 [webkit]、比較用 [webkit-mobile][desktop]。trace on-full。
#                      1 worker を 3 回（project ごと）と、3 worker（--repeat-each=3）を 1 回（project ごと）。順は w1, w3, w1, w1。
#   c3-data-management pages-data-management-screenshots.spec.ts:80 [webkit]。trace on-full。
#                      1 worker を 5 回と 3 worker（--repeat-each=3）を 2 回。順は w1, w1, w3, w1, w1, w3, w1。
#   c4-cumulative      data-browsing.spec.ts:1412 [desktop]、pages-administration-screenshots.spec.ts:37 [webkit]、
#                      pages-authentication-layout.spec.ts:53 [webkit]。3 worker（--repeat-each=3）。
#                      --trace=retain-on-failure / rof-noscreencast / --trace=off を、対象ごとに順をずらして 1 回ずつ（ラテン方格）。
#   c2-local-trial     ローカル（Mac）の試行用。c2 の 1 worker の [webkit] を 1 回だけ（warmup なし）。
#
# 使い方: run.sh <control> <evidence-dir>
#   PREVIEW_TEST_PORT … Vite のポート（既定 5489。正式 lane と同じ）
#   DIAG_RUN_LIMIT_S  … 1 回の実行の上限（秒、既定 300）。timeout コマンドがある環境（Ubuntu）だけで使う
#   DIAG_LIST_ONLY=1  … 選択の確認だけ。各実行の引数に --list を加え、ブラウザーの導入、版の計測、標本を行わない
set -u

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <c1-calendar|c2-overlays|c3-data-management|c4-cumulative|c2-local-trial> <evidence-dir>" >&2
  exit 2
fi
CONTROL=$1
OUT=$2
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
cd "$REPO" || exit 2
CANDIDATE=09aac784ab4cb730ae498ad5e07e4f557ec480bb
case "$CONTROL" in
  c1-calendar | c2-overlays | c4-cumulative) ENGINES=(chromium webkit) ;;
  c3-data-management | c2-local-trial) ENGINES=(webkit) ;;
  *)
    echo "unknown control: $CONTROL" >&2
    exit 2
    ;;
esac
LIMIT=${DIAG_RUN_LIMIT_S:-300}
case "$LIMIT" in '' | *[!0-9]* | 0)
  echo "DIAG_RUN_LIMIT_S は 1 以上の整数（指定された値: $LIMIT）" >&2
  exit 2
  ;;
esac
if [ -e "$OUT/events.jsonl" ]; then
  echo "evidence already exists: $OUT" >&2
  exit 2
fi
mkdir -p "$OUT/runs"
OUT=$(cd "$OUT" && pwd)
export PREVIEW_TEST_PORT=${PREVIEW_TEST_PORT:-5489}
unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS PREVIEW_TRACE_PROFILE DIAG_TRACE DIAG_TRACE_CLI DIAG_CONDITION DIAG_STEPS_FILE
export DIAG_CONTROL=$CONTROL
PW=(node node_modules/playwright/cli.js)
CONFIG="$HERE/playwright.diag.config.ts"
REPORTER="$HERE/step-reporter.mjs"
LIM=()
if command -v timeout > /dev/null 2>&1; then LIM=(timeout -s TERM -k 15s "${LIMIT}s"); fi

now() { node -e 'process.stdout.write(new Date().toISOString())'; }
ev() { printf '%s\n' "$1" >> "$OUT/events.jsonl"; }
listening() {
  if command -v ss > /dev/null 2>&1; then
    ss -ltnH "sport = :$PREVIEW_TEST_PORT" 2> /dev/null | wc -l | tr -d ' '
  else
    lsof -nP -iTCP:"$PREVIEW_TEST_PORT" -sTCP:LISTEN 2> /dev/null | tail -n +2 | wc -l | tr -d ' '
  fi
}

# 版と同一性（SHA、tree、候補との差分）
# shellcheck disable=SC2016 # node -e の JavaScript（テンプレート文字列）で、シェルの展開はしない
HEAD_SHA=$(git rev-parse HEAD) HEAD_TREE=$(git rev-parse 'HEAD^{tree}') HEAD_PARENT=$(git rev-parse 'HEAD^' 2> /dev/null || echo "") \
  CAND_TREE=$(git rev-parse "$CANDIDATE^{tree}" 2> /dev/null || echo "") \
  CAND_PREVIEW=$(git rev-parse "$CANDIDATE:preview" 2> /dev/null || echo "") HEAD_PREVIEW=$(git rev-parse 'HEAD:preview') \
  CHANGED=$(git diff --name-only "$CANDIDATE" HEAD 2> /dev/null || echo "?") DIRTY=$(git status --porcelain --untracked-files=no | wc -l | tr -d ' ') \
  CANDIDATE=$CANDIDATE CONTROL=$CONTROL OUT_FILE="$OUT/identity.json" \
  node -e '
const e = process.env
const changed = e.CHANGED.split("\n").filter(Boolean)
const out = { control: e.CONTROL, head: e.HEAD_SHA, tree: e.HEAD_TREE, parent: e.HEAD_PARENT, candidate: e.CANDIDATE, candidateTree: e.CAND_TREE,
  parentIsCandidate: e.HEAD_PARENT === e.CANDIDATE, previewTree: e.HEAD_PREVIEW, previewTreeIsCandidate: e.HEAD_PREVIEW === e.CAND_PREVIEW,
  changedFromCandidate: changed, trackedChangesInWorktree: Number(e.DIRTY),
  github: { runId: e.GITHUB_RUN_ID ?? null, runAttempt: e.GITHUB_RUN_ATTEMPT ?? null, job: e.GITHUB_JOB ?? null, ref: e.GITHUB_REF ?? null, sha: e.GITHUB_SHA ?? null } }
require("node:fs").writeFileSync(e.OUT_FILE, JSON.stringify(out, null, 1) + "\n")
process.stdout.write(`IDENTITY head=${out.head} tree=${out.tree} parent=${out.parent} parentIsCandidate=${out.parentIsCandidate} previewTreeIsCandidate=${out.previewTreeIsCandidate}\n`)
'

# 実行機の記録（vCPU、CPU の型、kernel、メモリ、仮想化、イメージ、版）
{
  echo "date $(now)"
  echo "control $CONTROL"
  echo "nproc $(nproc 2> /dev/null || sysctl -n hw.ncpu)"
  echo "uname $(uname -srvmo 2> /dev/null || uname -a)"
  if command -v lscpu > /dev/null 2>&1; then lscpu; else sysctl -n machdep.cpu.brand_string; fi
  if [ -r /proc/cpuinfo ]; then grep -m1 -E '^model name' /proc/cpuinfo; grep -m1 -E '^flags' /proc/cpuinfo | wc -w | sed 's/^/cpuinfo.flags.count /'; fi
  if [ -r /proc/meminfo ]; then grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo; else sysctl -n hw.memsize; fi
  for f in sys_vendor product_name; do [ -r "/sys/class/dmi/id/$f" ] && echo "dmi.$f $(cat "/sys/class/dmi/id/$f")"; done
  command -v systemd-detect-virt > /dev/null 2>&1 && echo "virt $(systemd-detect-virt 2> /dev/null)"
  grep -E '^(PRETTY_NAME|VERSION_ID)=' /etc/os-release 2> /dev/null
  echo "ImageOS ${ImageOS:-} ImageVersion ${ImageVersion:-} RUNNER_NAME ${RUNNER_NAME:-} RUNNER_ENVIRONMENT ${RUNNER_ENVIRONMENT:-}"
  echo "node $(node --version)"
  echo "playwright $("${PW[@]}" --version)"
  echo "bash $BASH_VERSION"
  echo "timeout_cmd $(command -v timeout || echo none) limit_s $LIMIT"
  echo "port $PREVIEW_TEST_PORT listening_before $(listening)"
  uptime
} > "$OUT/system.txt" 2>&1
node -e '
const os = require("node:os")
const c = os.cpus()
process.stdout.write(JSON.stringify({ platform: process.platform, release: os.release(), arch: process.arch, cpus: c.length, cpuModels: [...new Set(c.map((x) => x.model))], cpuSpeedsMHz: [...new Set(c.map((x) => x.speed))], totalMemMiB: Math.round(os.totalmem() / 2 ** 20), loadavg: os.loadavg(), node: process.version }) + "\n")
' > "$OUT/system.json"
# shellcheck disable=SC2016 # node -e の JavaScript（テンプレート文字列）で、シェルの展開はしない
echo "SYSTEM $(node -e 'const s=require(process.argv[1]);process.stdout.write(`${s.platform} vCPU=${s.cpus} ${s.cpuModels.join("|")} mem=${s.totalMemMiB}MiB`)' "$OUT/system.json")"

LIST_ONLY=${DIAG_LIST_ONLY:-0}
if [ "$LIST_ONLY" != 0 ] && [ "$LIST_ONLY" != 1 ]; then
  echo "DIAG_LIST_ONLY は 0 か 1（指定された値: $LIST_ONLY）" >&2
  exit 2
fi
ev "{\"phase\":\"plan\",\"time\":\"$(now)\",\"control\":\"$CONTROL\",\"listOnly\":$LIST_ONLY,\"port\":$PREVIEW_TEST_PORT,\"limitS\":$LIMIT}"

# ブラウザーの導入（GitHub Actions だけ。正式 lane と同じコマンド）。ローカルでは導入済みのものを使う
if [ "${GITHUB_ACTIONS:-}" = true ] && [ "$LIST_ONLY" = 0 ]; then
  ev "{\"phase\":\"browser-install-start\",\"time\":\"$(now)\",\"engines\":\"${ENGINES[*]}\"}"
  npx playwright install --with-deps "${ENGINES[@]}"
  code=$?
  ev "{\"phase\":\"browser-install-end\",\"time\":\"$(now)\",\"exit\":$code}"
  if [ "$code" -ne 0 ]; then
    echo "browser installation failed: exit $code" >&2
    exit "$code"
  fi
fi
SAMPLER=
if [ "$LIST_ONLY" = 0 ]; then
  node "$HERE/versions.mjs" "$OUT/versions.json" "${ENGINES[@]}" > "$OUT/versions.log" 2>&1
  echo "versions exit $?" >> "$OUT/system.txt"
  cat "$OUT/versions.log"
  rm -f "$OUT/sampler.stop"
  node "$HERE/sampler.mjs" "$OUT/samples.jsonl" "$OUT/sampler.stop" 2 &
  SAMPLER=$!
fi

# run_one <順番> <条件> <trace: cli-off|cli-rof|on-full|on-nosnap|rof-noscreencast> <workers> <repeat-each> <projects（, 区切り）> <対象> [grep]
run_one() {
  local order=$1 cond=$2 trace=$3 workers=$4 repeat=$5 projects=$6 target=$7 grep=${8:-}
  local id dir code start p
  id=$(printf '%02d-%s' "$order" "$cond")
  dir="$OUT/runs/$id"
  mkdir -p "$dir"
  local args=(test -c "$CONFIG" "$target" "--workers=$workers" "--repeat-each=$repeat" --retries=0
    "--reporter=list,json,$REPORTER" "--output=$dir/test-results")
  for p in ${projects//,/ }; do args+=("--project=$p"); done
  if [ -n "$grep" ]; then args+=(--grep "$grep"); fi
  if [ "$LIST_ONLY" = 1 ]; then args+=(--list); fi
  local envs=(DIAG_CONDITION="$cond" PLAYWRIGHT_JSON_OUTPUT_FILE="$dir/report.json" DIAG_STEPS_FILE="$dir/steps.jsonl")
  case "$trace" in
    cli-off)
      envs+=(DIAG_TRACE=cli DIAG_TRACE_CLI=off)
      args+=(--trace=off)
      ;;
    cli-rof)
      envs+=(DIAG_TRACE=cli DIAG_TRACE_CLI=retain-on-failure)
      args+=(--trace=retain-on-failure)
      ;;
    on-full | on-nosnap | rof-noscreencast) envs+=(DIAG_TRACE="$trace") ;;
    *)
      echo "unknown trace condition: $trace" >&2
      return 2
      ;;
  esac
  printf '%s\n' "${envs[@]}" "--" "${args[@]}" > "$dir/argv.txt"
  start=$(now)
  ev "{\"phase\":\"start\",\"time\":\"$start\",\"run\":\"$id\",\"order\":$order,\"cond\":\"$cond\",\"trace\":\"$trace\",\"workers\":$workers,\"repeat\":$repeat,\"projects\":\"$projects\",\"target\":\"$target\",\"grep\":\"$grep\",\"listeningBefore\":$(listening)}"
  echo "PHASE start $id trace=$trace workers=$workers repeat=$repeat projects=$projects target=$target"
  env "${envs[@]}" ${LIM[@]+"${LIM[@]}"} "${PW[@]}" "${args[@]}" 2>&1 | tee "$dir/list.log"
  code=${PIPESTATUS[0]}
  printf '%s\n' "$code" > "$dir/exit-code"
  local after
  after=$(listening)
  ev "{\"phase\":\"end\",\"time\":\"$(now)\",\"run\":\"$id\",\"exit\":$code,\"listeningAfter\":$after}"
  echo "PHASE end $id exit $code listening_after $after"
  # 打ち切りなどで Vite が残った場合、次の実行が同じポートで起動できない。runner の中に限り、残ったものを止めて記録する
  if [ "$after" != "0" ] && [ "${GITHUB_ACTIONS:-}" = true ] && command -v fuser > /dev/null 2>&1; then
    fuser -k -TERM "$PREVIEW_TEST_PORT/tcp" > /dev/null 2>&1
    ev "{\"phase\":\"leftover-listener-terminated\",\"time\":\"$(now)\",\"run\":\"$id\",\"listeningAfterTerm\":$(listening)}"
  fi
}

WARM="preview/tests/advanced.spec.ts:76"
WARM_GREP="combobox: no horizontal scroll"
CAL="preview/tests/advanced.spec.ts:76"
CAL_GREP="calendar: no horizontal scroll"
OVL="preview/tests/overlays.spec.ts:1386"
DM="preview/tests/pages-data-management-screenshots.spec.ts:80"
DB="preview/tests/data-browsing.spec.ts:1412"
ADM="preview/tests/pages-administration-screenshots.spec.ts:37"
AUTH="preview/tests/pages-authentication-layout.spec.ts:53"

case "$CONTROL" in
  c1-calendar)
    run_one 0 warmup cli-off 1 1 desktop,webkit "$WARM" "$WARM_GREP"
    run_one 1 off-1 cli-off 1 1 desktop,webkit "$CAL" "$CAL_GREP"
    run_one 2 full-1 on-full 1 1 desktop,webkit "$CAL" "$CAL_GREP"
    run_one 3 nosnap-1 on-nosnap 1 1 desktop,webkit "$CAL" "$CAL_GREP"
    run_one 4 nosnap-2 on-nosnap 1 1 desktop,webkit "$CAL" "$CAL_GREP"
    run_one 5 full-2 on-full 1 1 desktop,webkit "$CAL" "$CAL_GREP"
    run_one 6 off-2 cli-off 1 1 desktop,webkit "$CAL" "$CAL_GREP"
    ;;
  c2-overlays)
    run_one 0 warmup cli-off 1 1 desktop,webkit,webkit-mobile "$WARM" "$WARM_GREP"
    n=1
    for round in 1 w3 2 3; do
      for p in webkit webkit-mobile desktop; do
        if [ "$round" = w3 ]; then
          run_one "$n" "w3-$p" on-full 3 3 "$p" "$OVL"
        else
          run_one "$n" "w1-$p-$round" on-full 1 1 "$p" "$OVL"
        fi
        n=$((n + 1))
      done
    done
    ;;
  c3-data-management)
    run_one 0 warmup cli-off 1 1 webkit "$WARM" "$WARM_GREP"
    run_one 1 w1-1 on-full 1 1 webkit "$DM"
    run_one 2 w1-2 on-full 1 1 webkit "$DM"
    run_one 3 w3-1 on-full 3 3 webkit "$DM"
    run_one 4 w1-3 on-full 1 1 webkit "$DM"
    run_one 5 w1-4 on-full 1 1 webkit "$DM"
    run_one 6 w3-2 on-full 3 3 webkit "$DM"
    run_one 7 w1-5 on-full 1 1 webkit "$DM"
    ;;
  c4-cumulative)
    run_one 0 warmup cli-off 1 1 desktop,webkit "$WARM" "$WARM_GREP"
    run_one 1 db-desktop-rof cli-rof 3 3 desktop "$DB"
    run_one 2 db-desktop-noscreencast rof-noscreencast 3 3 desktop "$DB"
    run_one 3 db-desktop-off cli-off 3 3 desktop "$DB"
    run_one 4 admin-webkit-noscreencast rof-noscreencast 3 3 webkit "$ADM"
    run_one 5 admin-webkit-off cli-off 3 3 webkit "$ADM"
    run_one 6 admin-webkit-rof cli-rof 3 3 webkit "$ADM"
    run_one 7 auth-webkit-off cli-off 3 3 webkit "$AUTH"
    run_one 8 auth-webkit-rof cli-rof 3 3 webkit "$AUTH"
    run_one 9 auth-webkit-noscreencast rof-noscreencast 3 3 webkit "$AUTH"
    ;;
  c2-local-trial)
    run_one 1 w1-webkit-1 on-full 1 1 webkit "$OVL"
    ;;
esac

if [ -n "$SAMPLER" ]; then
  touch "$OUT/sampler.stop"
  wait "$SAMPLER"
fi
echo "PHASE done"
exit 0
