#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。起動した commit と対象のファイルを確かめる（verify-source 相当）。
#
# 確かめること:
#   - ref が refs/heads/diag/chromium-workers-ee7c1f8、GITHUB_SHA が HEAD（GitHub Actions のとき）。
#   - HEAD の親は ee7c1f8（PR #53 の head）だけで、その tree は 80369e7a。checkout の fetch-depth は 2 以上にする。
#   - ee7c1f8 と HEAD の差は、この診断の新規のファイルだけ（EXPECTED_CHANGED）。製品のコード、spec、playwright の設定、
#     既存の workflow とスクリプトは変えない。
#   - lane の実行に使う既存のファイル（playwright の設定、lane-start、parallel-lane.sh、runner-info.mjs、lane-heartbeat.mjs など）の
#     blob が ee7c1f8 と同じ。
#   - 追跡しているファイルに変更がない。
#
# 使い方: guard.sh <evidence-dir> <lane> <shard>    （問題が 1 つでもあれば exit 1）
set -u
if [ "$#" -ne 3 ]; then echo "usage: $0 <evidence-dir> <lane> <shard>" >&2; exit 2; fi
OUT=$1
LANE=$2
SHARD=$3
mkdir -p "$OUT" || exit 2
BRANCH=diag/chromium-workers-ee7c1f8
BASE=ee7c1f83a8a68b0311cb06d984e6555f7c26c488
BASE_TREE=80369e7a94055f32cf15941c9f0e69ed59fa1d55
DIR=.github/diag/chromium-workers-ee7c1f8
EXPECTED_CHANGED=$(printf '%s\n' \
  .github/workflows/diag-chromium-workers-ee7c1f8.yml \
  "$DIR/guard.sh" "$DIR/run.sh" "$DIR/sampler.sh" "$DIR/bench.mjs" | LC_ALL=C sort)
SAME_AS_BASE="preview/playwright.config.ts scripts/quality/parallel-full-ci.mjs scripts/quality/parallel-selection.mjs scripts/verify/parallel-lane.sh scripts/verify/runner-info.mjs scripts/verify/lane-heartbeat.mjs scripts/verify/measure-runtime-versions.mjs preview/test-ledger.json package.json package-lock.json .node-version .github/workflows/quality.yml"

REC="$OUT/guard.txt"
: > "$REC"
problems=0
note() { printf '%s\n' "$*" >> "$REC"; }
problem() { problems=$((problems + 1)); printf 'PROBLEM %s\n' "$*" >> "$REC"; }

head=$(git rev-parse HEAD 2>/dev/null) || { problem "HEAD is not available"; head=unknown; }
ref=${GITHUB_REF:-refs/heads/$(git branch --show-current 2>/dev/null)}
note "ref $ref"
note "github_sha ${GITHUB_SHA:-unset}"
note "github_run ${GITHUB_RUN_ID:-unset}/${GITHUB_RUN_ATTEMPT:-unset} job ${GITHUB_JOB:-unset}"
note "head $head"
note "tree $(git rev-parse 'HEAD^{tree}' 2>/dev/null)"
[ "$ref" = "refs/heads/$BRANCH" ] || problem "ref is $ref, expected refs/heads/$BRANCH"
if [ -n "${GITHUB_SHA:-}" ] && [ "$GITHUB_SHA" != "$head" ]; then problem "GITHUB_SHA $GITHUB_SHA differs from HEAD $head"; fi
if [ -n "${GITHUB_ACTIONS:-}" ] && [ -z "${GITHUB_SHA:-}" ]; then problem "GITHUB_SHA is not set in GitHub Actions"; fi

parents=$(git rev-list --parents -n 1 HEAD 2>/dev/null | cut -d' ' -f2-)
note "parents $parents"
[ "$parents" = "$BASE" ] || problem "HEAD parents are '$parents', expected only $BASE"
base_tree=$(git rev-parse --verify -q "$BASE^{tree}" 2>/dev/null)
note "base_tree ${base_tree:-unavailable}"
[ "$base_tree" = "$BASE_TREE" ] || problem "base tree is '${base_tree:-unavailable}', expected $BASE_TREE (fetch-depth must be 2 or more)"

changed=$(git diff --name-only "$BASE" HEAD 2>/dev/null | LC_ALL=C sort)
note "base_vs_head_changed:"; note "$changed"
[ "$changed" = "$EXPECTED_CHANGED" ] || problem "ee7c1f8..HEAD changes differ from the expected files"
added=$(git diff --name-only --diff-filter=A "$BASE" HEAD 2>/dev/null | LC_ALL=C sort)
[ "$added" = "$EXPECTED_CHANGED" ] || problem "every changed file must be newly added; added: $added"
diffcheck=$(git diff --check "$BASE" HEAD 2>&1)
[ -z "$diffcheck" ] || problem "git diff --check reported: $diffcheck"
dirty=$(git status --porcelain --untracked-files=no 2>&1)
[ -z "$dirty" ] || problem "tracked changes in the working tree: $dirty"

for f in $SAME_AS_BASE; do
  a=$(git rev-parse "$BASE:$f" 2>/dev/null)
  b=$(git rev-parse "HEAD:$f" 2>/dev/null)
  note "same_as_base $f $b"
  [ -n "$a" ] && [ "$a" = "$b" ] || problem "$f differs from $BASE ($a vs $b)"
done

case "$LANE" in pages-chromium|components-chromium|patterns-chromium-desktop|patterns-chromium-mobile) ;; *) problem "lane is '$LANE', expected one of the four Chromium lanes" ;; esac
case "$SHARD" in 1|2|3|4) ;; *) problem "shard is '$SHARD', expected 1..4" ;; esac
note "lane $LANE"
note "shard $SHARD"
note "conditions $(git show "HEAD:$DIR/run.sh" 2>/dev/null | grep -E '^(SAMPLE_SECONDS|HEARTBEAT_SECONDS|PASS_GLOBAL_TIMEOUT_MS)=' | tr '\n' ' ')"
for f in $EXPECTED_CHANGED; do
  note "blob $f $(git rev-parse "HEAD:$f" 2>/dev/null || echo missing)"
done
note "workflows $(git ls-tree --name-only HEAD .github/workflows/ 2>/dev/null | tr '\n' ' ')"

note "problems $problems"
cat "$REC"
[ "$problems" -eq 0 ] || exit 1
