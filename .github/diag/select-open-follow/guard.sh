#!/usr/bin/env bash
# 一時的な診断（非出荷）。job を始める前に、commit と条件を確かめる。1 つでも違えば終了コード 1（test を実行しない）。
#   - ref は refs/heads/diag/select-open-follow-3a5db0e、HEAD は GITHUB_SHA。HEAD は 3a5db0e の上の診断の commit（merge なし、3 つまで）で、
#     3a5db0e の tree との違いは、診断のファイル（.github/diag/select-open-follow/ と .github/workflows/diag-select-open-follow.yml）を加えたものだけ。
#   - 製品の Select（registry/components/ui/select.tsx）は 3a5db0e のまま。
#   - 変更前の検品は 3a5db0e の preview/tests/select-closing-anchor.spec.ts、変更後の検品は診断のディレクトリの同じ名前のファイル
#     （手元の P1 の branch の作業ツリーのファイルと同じ blob）。
# 使い方: guard.sh <evidence-dir> <project>
set -u
OUT=$1
PROJECT=$2
BASE=3a5db0e8801a237af2d5a3618e337c52624359b9
BASE_TREE=0ab624254b249b06b941f5ec237deeff4c94d17e
REF=refs/heads/diag/select-open-follow-3a5db0e
DIR=.github/diag/select-open-follow
SELECT_BLOB=e61e40c60717ccc74651cfd9b8db6dea0f9a5a79
OLD_SPEC_BLOB=793252dd5a7d3d192eb317a7682e0c3667ed6442
NEW_SPEC_BLOB=b61b547fea9a02e0ad5d5c69e0ed2abfcc00f7d0
mkdir -p "$OUT" || exit 1
fail() { echo "guard: $*" | tee -a "$OUT/guard.txt" >&2; exit 1; }
ok() { echo "ok: $*" | tee -a "$OUT/guard.txt"; }
case "$PROJECT" in webkit|webkit-mobile) ok "project $PROJECT" ;; *) fail "unknown project: $PROJECT" ;; esac
[ "${GITHUB_REF:-}" = "$REF" ] || fail "ref ${GITHUB_REF:-unset}"
ok "ref $REF"
head=$(git rev-parse HEAD) || fail "no HEAD"
[ "$head" = "${GITHUB_SHA:-}" ] || fail "HEAD $head != GITHUB_SHA ${GITHUB_SHA:-unset}"
ok "HEAD $head"
chain=$(git rev-list --first-parent --parents "$BASE..HEAD") || fail "rev-list"
n=$(printf '%s\n' "$chain" | grep -c .)
[ "$n" -ge 1 ] && [ "$n" -le 3 ] || fail "diagnostic commits on 3a5db0e: $n"
printf '%s\n' "$chain" | awk 'NF != 2 {exit 1}' || fail "merge commit in the chain"
[ "$(printf '%s\n' "$chain" | tail -1 | cut -d' ' -f2)" = "$BASE" ] || fail "the first diagnostic commit's parent is not 3a5db0e"
[ "$(git rev-parse "$BASE^{tree}")" = "$BASE_TREE" ] || fail "3a5db0e tree"
ok "chain of $n diagnostic commit(s) on $BASE (tree $BASE_TREE)"
changed=$(git diff --name-status "$BASE" HEAD)
bad=$(printf '%s\n' "$changed" | grep -vE '^A	(\.github/diag/select-open-follow/[^/]+|\.github/workflows/diag-select-open-follow\.yml)$' || true)
[ -z "$bad" ] || fail "unexpected changes: $bad"
ok "diagnostic files only: $(printf '%s\n' "$changed" | tr '\n' ' ')"
[ "$(git rev-parse HEAD:registry/components/ui/select.tsx)" = "$SELECT_BLOB" ] || fail "select.tsx blob"
[ "$(git rev-parse HEAD:preview/tests/select-closing-anchor.spec.ts)" = "$OLD_SPEC_BLOB" ] || fail "old spec blob"
[ "$(git hash-object "$DIR/select-closing-anchor.spec.ts")" = "$NEW_SPEC_BLOB" ] || fail "new spec blob"
ok "select.tsx $SELECT_BLOB; old spec $OLD_SPEC_BLOB (3a5db0e); new spec $NEW_SPEC_BLOB ($DIR)"
