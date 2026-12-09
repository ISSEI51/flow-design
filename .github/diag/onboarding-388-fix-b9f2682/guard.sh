#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。task_ea4c4f561c05。起動した commit と対象のファイルを確かめる（verify-source 相当）。
#
# 確かめること:
#   - ref が refs/heads/diag/onboarding-388-fix-b9f2682、GITHUB_SHA が HEAD（GitHub Actions のとき）。
#   - HEAD の親は 24115c6（1 回目の診断の commit）だけ。24115c6 の親は 5b309ff（修正の commit）だけで、その tree は 8c74eea。
#     5b309ff の親は b9f2682（PR #55 の head）だけで、その tree は 865e22a。checkout の fetch-depth は 4 以上にする。
#   - b9f2682 と 5b309ff の差は system-account-onboarding.spec.ts だけ（修正）。
#   - 5b309ff と HEAD の差は、この診断のファイルと診断専用の spec 2 つ（新規）だけ（EXPECTED_CHANGED）。製品のコード、spec、playwright の設定、既存の workflow は変えない。
#   - 対象の spec の blob が、HEAD と 5b309ff で修正後の値、b9f2682 で修正前の値（ae69ab0）。:388 の test の名前が一致する。
#   - 追跡しているファイルに変更がない。
#
# 使い方: guard.sh <evidence-dir> <shard>    （問題が 1 つでもあれば exit 1）
set -u
if [ "$#" -ne 2 ]; then echo "usage: $0 <evidence-dir> <shard>" >&2; exit 2; fi
OUT=$1
SHARD=$2
mkdir -p "$OUT" || exit 2
BRANCH=diag/onboarding-388-fix-b9f2682
PREV=24115c65d059c9f342c1dbb394a6107a312e8d5f
FIX=5b309ff99191ca79360d93940c43b53127337756
FIX_TREE=8c74eea03086ba99083bb4ec8cb43738b9237fdc
BASE=b9f26826cf06125f41db68395d8ebffb51f6c10a
BASE_TREE=865e22a819f386d1a5c3ee30bbab995ae4afd219
DIR=.github/diag/onboarding-388-fix-b9f2682
SPEC=preview/tests/system-account-onboarding.spec.ts
SPEC_BLOB_FIX=968375a37b59111b042198e16a73ac3314c807c7
SPEC_BLOB_BASE=ae69ab00e4d7db810a83566f5e5082e08e523b37
TEST_NAME='test("after all tasks are done: a short completion, closable, not shown again"'
EXPECTED_CHANGED=$(printf '%s\n' \
  .github/workflows/diag-onboarding-388-fix-b9f2682.yml \
  "$DIR/guard.sh" "$DIR/run.sh" "$DIR/summarize.py" \
  preview/tests/zz-regress-onb388.spec.ts preview/tests/zz-diag-onb388-sweep.spec.ts | LC_ALL=C sort)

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
[ "$parents" = "$PREV" ] || problem "HEAD parents are '$parents', expected only $PREV"
prev_parents=$(git rev-list --parents -n 1 "$PREV" 2>/dev/null | cut -d' ' -f2-)
note "prev_parents $prev_parents"
[ "$prev_parents" = "$FIX" ] || problem "24115c6 parents are '$prev_parents', expected only $FIX"
fix_tree=$(git rev-parse --verify -q "$FIX^{tree}" 2>/dev/null)
note "fix_tree ${fix_tree:-unavailable}"
[ "$fix_tree" = "$FIX_TREE" ] || problem "fix tree is '${fix_tree:-unavailable}', expected $FIX_TREE"
fix_parents=$(git rev-list --parents -n 1 "$FIX" 2>/dev/null | cut -d' ' -f2-)
note "fix_parents $fix_parents"
[ "$fix_parents" = "$BASE" ] || problem "fix parents are '$fix_parents', expected only $BASE"
base_tree=$(git rev-parse --verify -q "$BASE^{tree}" 2>/dev/null)
note "base_tree ${base_tree:-unavailable}"
[ "$base_tree" = "$BASE_TREE" ] || problem "base tree is '${base_tree:-unavailable}', expected $BASE_TREE (fetch-depth must be 4 or more)"

fix_changed=$(git diff --name-only "$BASE" "$FIX" 2>/dev/null)
note "base_vs_fix_changed $fix_changed"
[ "$fix_changed" = "$SPEC" ] || problem "b9f2682..5b309ff changes are '$fix_changed', expected only $SPEC"
changed=$(git diff --name-only "$FIX" HEAD 2>/dev/null | LC_ALL=C sort)
note "fix_vs_head_changed:"; note "$changed"
[ "$changed" = "$EXPECTED_CHANGED" ] || problem "5b309ff..HEAD changes differ from the expected files"
added=$(git diff --name-only --diff-filter=A "$FIX" HEAD 2>/dev/null | LC_ALL=C sort)
[ "$added" = "$EXPECTED_CHANGED" ] || problem "every changed file must be newly added; added: $added"
diffcheck=$(git diff --check "$BASE" HEAD 2>&1)
[ -z "$diffcheck" ] || problem "git diff --check reported: $diffcheck"
dirty=$(git status --porcelain --untracked-files=no 2>&1)
[ -z "$dirty" ] || problem "tracked changes in the working tree: $dirty"

for c in HEAD "$FIX" "$BASE"; do
  blob=$(git rev-parse "$c:$SPEC" 2>/dev/null)
  if [ "$c" = "$BASE" ]; then want=$SPEC_BLOB_BASE; else want=$SPEC_BLOB_FIX; fi
  note "spec $c blob=$blob expected=$want"
  [ "$blob" = "$want" ] || problem "$SPEC at $c is $blob, expected $want"
  line388=$(git show "$c:$SPEC" 2>/dev/null | sed -n '388p')
  case "$line388" in
    *"$TEST_NAME"*) ;;
    *) problem "line 388 of $SPEC at $c is not the target test" ;;
  esac
done

case "$SHARD" in 1|2|3) ;; *) problem "shard is '$SHARD', expected 1, 2 or 3" ;; esac
note "shard $SHARD"
note "conditions $(git show "HEAD:$DIR/run.sh" 2>/dev/null | grep -E '^(REPEAT|ORDER|WORKERS|TRACE)=' | tr '\n' ' ')"
for f in $EXPECTED_CHANGED; do
  note "blob $f $(git rev-parse "HEAD:$f" 2>/dev/null || echo missing)"
done
note "workflows $(git ls-tree --name-only HEAD .github/workflows/ 2>/dev/null | tr '\n' ' ')"

note "problems $problems"
cat "$REC"
[ "$problems" -eq 0 ] || exit 1
