#!/usr/bin/env bash
# 全件の検品の 1 回分（7 段階）を実行する。GitHub Actions の Quality の preview-full-run1 と preview-full-run2 だけが使う。
#
# 使い方（CI の job の中で）:
#   scripts/verify/full-run-ci.sh <出力先のディレクトリ> <PREVIEW_TEST_PORT> <回の番号（1 か 2）>
#
# 方式:
#   - GitHub-hosted の job には 6 時間の上限がある。全件の検品の 2 回を 1 つの job で続けて実行すると、上限を超える。
#     そのため CI では、1 回目と 2 回目を別の job で実行し、最後の job（preview-full）が、同じ workflow の実行と
#     試行（attempt）の 2 つの記録を合わせて判定する（scripts/quality/preview-full-ci.mjs。
#     docs/web/pages/reference-contract.md の「全件の検品」）。
#   - 段階の一覧（STEPS）、ワーカーの数、各段階のコマンド、ログの集計、行ごとの判定、実行の前の待機、
#     HEAD と作業ツリーの記録は、full-pair.sh と同じコードを使う（full-common.sh、summarize-log.mjs、verdict.mjs）。
#     full-pair.sh と異なるのは、実行する回の数（1 回）と、その回の番号（summary.jsonl と runs.jsonl の run、
#     ログと成果物の名前）だけである。
#   - 段階が失敗しても、7 段階まで続ける。判定は、この回の行（STEPS の数）で行い、fail の場合は終了コード 1 で終わる。
#   - 出力先は空のディレクトリにする（空でなければ開始しない）。排他ロックは full-pair.sh と同じ方式で取る。
#   - ローカルの正式な検品には使わない（ローカルは full-pair.sh。1 回の起動で 2 回）。
#     GITHUB_ACTIONS=true でない環境では開始しない。full-pair.sh の挙動は、環境変数によって変わらない。
#
# 出力: full-pair.sh と同じ形式（summary.jsonl、runs.jsonl、env.json、events.log、verdict.json、run<回>-<段階>.log、
#       results-run<回>-<段階>/）。行と記録は、指定した回の番号だけを持つ。
set -u
if [ $# -ne 3 ]; then
  echo "usage: $0 <output-dir> <PREVIEW_TEST_PORT> <run-index: 1 or 2>" >&2
  exit 2
fi
if [ "${GITHUB_ACTIONS:-}" != true ]; then
  echo "full-run-ci.sh runs only in GitHub Actions; use scripts/verify/full-pair.sh for local verification" >&2
  exit 2
fi
case "$3" in
  1 | 2) ;;
  *)
    echo "run index must be 1 or 2: $3" >&2
    exit 2
    ;;
esac
REPO=$(git rev-parse --show-toplevel) || exit 2
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
if [ -z "${FLOW_VERIFY_LOCK_HELD:-}" ] && [ -d "$1" ] && [ -n "$(ls -A "$1" 2> /dev/null)" ]; then
  echo "output directory is not empty: $1" >&2
  exit 2
fi
mkdir -p "$1"
OUT=$(cd "$1" && pwd)
PORT=$2
RUN=$3

# 排他ロック（この回の全体で 1 回取る。full-pair.sh と同じ）
if [ -z "${FLOW_VERIFY_LOCK_HELD:-}" ]; then
  COMMON=$(cd "$REPO" && cd "$(git rev-parse --git-common-dir)" && pwd) || exit 2
  exec /usr/bin/perl "$SCRIPT_DIR/lock.pl" "$COMMON/flow-design-verify.lock" "${FLOW_VERIFY_LOCK_TIMEOUT:-10800}" \
    "$OUT/events.log" -- /usr/bin/env bash "$SCRIPT_DIR/full-run-ci.sh" "$OUT" "$PORT" "$RUN"
fi

# ロックを取った後にも、前の実行の記録がないことを確かめる（full-pair.sh と同じ）
for f in summary.jsonl runs.jsonl env.json verdict.json; do
  if [ -e "$OUT/$f" ]; then
    echo "output directory already has $f: $OUT" >&2
    exit 2
  fi
done

. "$SCRIPT_DIR/full-common.sh"
prepare_run_env
start_caffeinate
record_env

run_once "$RUN"

# 判定（7 行 = 7 段階 × 1 回）
finish_verdict "$(echo $STEPS | wc -w)"
