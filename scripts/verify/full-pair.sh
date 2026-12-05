#!/usr/bin/env bash
# 全件検品を 2 回続けて実行し、結果を機械で読める形（summary.jsonl、env.json）で残す。
#
# 使い方（検品する worktree の中で）:
#   scripts/verify/full-pair.sh <出力先のディレクトリ> <PREVIEW_TEST_PORT>
#   例: scripts/verify/full-pair.sh /tmp/verify-$(git rev-parse --short HEAD) 5342
#   Node.js の版を変えるときは、PATH の先頭にその版の bin を置いて呼ぶ（env.json に記録される）。
#
# 方式:
#   - 1 回 = typecheck → preview:build → test:tokens → test:ssr → test:patterns → test:pages → test:components
#     （段階の一覧は、scripts/verify/full-common.sh の STEPS。test:pages は Pages の検品で、preview/tests/pages-*.spec.ts を実行する。
#     test:components はすべての spec を実行するため、test:ssr、test:patterns、test:pages の検品を含む）
#   - 段階の一覧、各段階のコマンド、ログの集計、判定は、full-common.sh と verdict.mjs にあり、CI の 1 回分の入口
#     （full-run-ci.sh。GitHub Actions の Quality だけが使う）と共有する。このスクリプトの使い方と出力は変わらない
#   - Playwright は 3 ワーカー。PREVIEW_TEST_PORT は worktree ごとに分ける。開始前にポートが空いていることを確かめる
#   - 排他ロック：同じリポジトリのすべての worktree が共有するロック（git common directory の
#     flow-design-verify.lock）を、2 回の実行の全体で持つ。取得は scripts/verify/lock.pl（flock(2)）。
#     ほかの worktree の full-pair.sh が実行中なら、終わるまで待つ（上限は FLOW_VERIFY_LOCK_TIMEOUT 秒。既定 3 時間）。
#     協調的なロックのため、このスクリプトを使わない検品は止められない。その分は下の「ほかの Playwright」の待機で補う
#   - 各回の前に、電源の接続（macOS の AC Power）と、ほかの worktree の Playwright の実行がないことを確かめる。
#     条件を満たすまで 20 秒ごとに待つ（ほかのプロセスは終了しない。ほかのリポジトリの検品も止めない）
#   - スリープの防止：macOS では caffeinate -i -s -w <このプロセス> を起動する（-s は電源の接続中だけ有効）
#   - 実行の前後の HEAD と作業ツリーの変更の有無を記録する（検品中に編集していないことの確認）
#   - Vite の標準出力は、playwright.config.ts の webServer.stdout: "pipe" で各段階のログに残る。
#     HMR の更新、再読み込み、依存の再最適化の件数を summary.jsonl に記録する
#   - SSR の検品が起動する Vite（middlewareMode）は、WebSocket を起動しない（ws: false。preview/tests/ssr-server.ts）。
#     キャッシュは spec と project ごとに分ける
#   - 検品の開発サーバーのキャッシュは node_modules/.vite-test（手動の preview:dev の node_modules/.vite と分ける）
#
# 出力:
#   <出力先>/summary.jsonl  1 段階 1 行（run、step、exit、開始・終了の時刻、秒、head、detail）
#                           detail は scripts/verify/summarize-log.mjs の出力（counts、pageErrors、pointerGuard、vite、anomalies）
#   <出力先>/env.json       OS、Node.js、npm、Vite、Playwright、ブラウザの版、ワーカーの数、ポート
#   <出力先>/events.log     ロックの取得・解放、各回の開始・終了（HEAD、変更の有無、負荷、電源）、待機の理由
#   <出力先>/run<回>-<段階>.log  各段階の出力
#
#   <出力先>/verdict.json   判定（pass か fail と、その理由）。fail の場合、このスクリプトは終了コード 1 で終わる
#
# 判定: summary.jsonl の 14 行（7 段階 × 2 回）がすべて exit 0 で、counts に failed、flaky、interrupted、didNotRun がなく、Playwright の段階は
#       passed が 1 件以上、pageErrors の unexplained と consoleProduct が 0、vite（HMR の更新、再読み込み、依存の再最適化）と
#       anomalies がすべて 0、各回の終了で same-head=yes かつ dirty=0 であること。
# 出力先は空のディレクトリにする（前回の記録が残っていると、判定を取り違えるため。空でなければ開始しない）。
set -u
if [ $# -ne 2 ]; then
  echo "usage: $0 <output-dir> <PREVIEW_TEST_PORT>" >&2
  exit 2
fi
REPO=$(git rev-parse --show-toplevel) || exit 2
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
if [ -z "${FLOW_VERIFY_LOCK_HELD:-}" ] && [ -d "$1" ] && [ -n "$(ls -A "$1" 2> /dev/null)" ]; then
  echo "output directory is not empty: $1" >&2
  exit 2
fi
mkdir -p "$1"
OUT=$(cd "$1" && pwd)
PORT=$2

# 排他ロック（2 回の実行の全体で 1 回取る）
if [ -z "${FLOW_VERIFY_LOCK_HELD:-}" ]; then
  COMMON=$(cd "$REPO" && cd "$(git rev-parse --git-common-dir)" && pwd) || exit 2
  exec /usr/bin/perl "$SCRIPT_DIR/lock.pl" "$COMMON/flow-design-verify.lock" "${FLOW_VERIFY_LOCK_TIMEOUT:-10800}" \
    "$OUT/events.log" -- /usr/bin/env bash "$SCRIPT_DIR/full-pair.sh" "$OUT" "$PORT"
fi

# ロックを取った後にも、前の実行の記録がないことを確かめる（空の同じ出力先で 2 つを同時に始めた場合、
# 待っていた側はここで止まる）。ロックの取得の記録（events.log）だけは、この時点で既にある
for f in summary.jsonl runs.jsonl env.json verdict.json; do
  if [ -e "$OUT/$f" ]; then
    echo "output directory already has $f: $OUT" >&2
    exit 2
  fi
done

# 段階の一覧（STEPS）、各段階のコマンド、集計、判定は full-common.sh（CI の 1 回分の入口と共有する）
. "$SCRIPT_DIR/full-common.sh"
prepare_run_env
start_caffeinate
record_env

for r in 1 2; do
  run_once "$r"
done

# 判定（14 行 = 7 段階 × 2 回）
finish_verdict "$(($(echo $STEPS | wc -w) * 2))"
