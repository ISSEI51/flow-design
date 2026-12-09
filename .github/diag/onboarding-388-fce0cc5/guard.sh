#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。起動した commit、対象のファイルを確かめる（verify-source 相当）。
#
# 確かめること:
#   - ref が refs/heads/diag/onboarding-388-fce0cc5、GITHUB_SHA が HEAD（GitHub Actions のとき）。
#   - HEAD の親は fce0cc5（PR #53 の head）だけで、その tree は a73a314a。checkout の fetch-depth は 2 以上にする。
#   - fce0cc5 と HEAD の差は、この診断のファイルと preview/tests/zz-diag-onb388.spec.ts（新規）だけ（EXPECTED_CHANGED）。
#     製品のコード、既存の spec、playwright の設定、既存の workflow は変えない。
#   - 対象の spec（system-account-onboarding.spec.ts）の blob が fce0cc5 と同じで、:388 の test の名前が一致する。
#   - 追跡しているファイルに変更がない。
#
# 使い方: guard.sh <evidence-dir> <shard>    （問題が 1 つでもあれば exit 1）
set -u
if [ "$#" -ne 2 ]; then echo "usage: $0 <evidence-dir> <shard>" >&2; exit 2; fi
OUT=$1
SHARD=$2
mkdir -p "$OUT" || exit 2
BRANCH=diag/onboarding-388-fce0cc5
BASE=fce0cc538f1ca12479c9bbc6da6dd5eed0812528
BASE_TREE=a73a314acd6eadf509a6aa41ca1c066292e93736
DIR=.github/diag/onboarding-388-fce0cc5
SPEC=preview/tests/system-account-onboarding.spec.ts
SPEC_BLOB=ae69ab00e4d7db810a83566f5e5082e08e523b37
EXPECTED_CHANGED=$(printf '%s\n' \
  .github/workflows/diag-onboarding-388-fce0cc5.yml \
  "$DIR/guard.sh" "$DIR/run.sh" "$DIR/summarize.py" \
  preview/tests/zz-diag-onb388.spec.ts | LC_ALL=C sort)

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
[ "$changed" = "$EXPECTED_CHANGED" ] || problem "fce0cc5..HEAD changes differ from the expected files"
added=$(git diff --name-only --diff-filter=A "$BASE" HEAD 2>/dev/null | LC_ALL=C sort)
[ "$added" = "$EXPECTED_CHANGED" ] || problem "every changed file must be newly added; added: $added"
diffcheck=$(git diff --check "$BASE" HEAD 2>&1)
[ -z "$diffcheck" ] || problem "git diff --check reported: $diffcheck"
dirty=$(git status --porcelain --untracked-files=no 2>&1)
[ -z "$dirty" ] || problem "tracked changes in the working tree: $dirty"

blob=$(git rev-parse "HEAD:$SPEC" 2>/dev/null)
note "spec $SPEC blob=$blob expected=$SPEC_BLOB"
[ "$blob" = "$SPEC_BLOB" ] || problem "$SPEC blob is $blob, expected $SPEC_BLOB"
line388=$(git show "HEAD:$SPEC" 2>/dev/null | sed -n '388p')
note "spec_line_388 $line388"
case "$line388" in
  *'test("after all tasks are done: a short completion, closable, not shown again"'*) ;;
  *) problem "line 388 of $SPEC is not the target test" ;;
esac

case "$SHARD" in 1|2|3) ;; *) problem "shard is '$SHARD', expected 1, 2 or 3" ;; esac
note "shard $SHARD"
note "conditions $(git show "HEAD:$DIR/run.sh" 2>/dev/null | grep -E '^(TRACE_PROFILE|G_REPEAT|O_REPEAT|S_REPEAT|LATENCIES)=' | tr '\n' ' ')"
for f in .github/workflows/diag-onboarding-388-fce0cc5.yml "$DIR/guard.sh" "$DIR/run.sh" "$DIR/summarize.py" preview/tests/zz-diag-onb388.spec.ts; do
  note "blob $f $(git rev-parse "HEAD:$f" 2>/dev/null || echo missing)"
done
note "workflows $(git ls-tree --name-only HEAD .github/workflows/ 2>/dev/null | tr '\n' ' ')"

note "problems $problems"
cat "$REC"
[ "$problems" -eq 0 ] || exit 1
