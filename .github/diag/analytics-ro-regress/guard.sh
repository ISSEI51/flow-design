#!/usr/bin/env bash
# 一時的な診断（非出荷）。job を始める前に、commit と条件を確かめる。1 つでも違えば終了コード 1（test を実行しない）。
#   - ref は refs/heads/diag/analytics-ro-regress-c42bca7、HEAD は GITHUB_SHA。HEAD は c42bca7 の上の診断の commit（merge なし、3 つまで）で、
#     c42bca7 の tree との違いは、診断のファイル（.github/diag/analytics-ro-regress/ と .github/workflows/diag-analytics-ro-regress.yml）を加えたものだけ。
#   - 案の patch（p1.patch、p2.patch）は製品のファイルを 1 つずつ変えるだけで、c42bca7 に当てた結果のファイルが、手元の試作の branch の
#     ファイルと同じ（blob の hash が一致する）。
#   - 回帰の検品のファイル（select-closing-anchor.spec.ts、pages-analytics-comparison.spec.ts）が、手元の試作の branch のファイルと同じ。
# 使い方: guard.sh <evidence-dir> <job>
set -u
OUT=$1
JOB=$2
BASE=c42bca7cf610609c2d355116d70824955a5679d7
BASE_TREE=38d89f1a4a7b89922995d99c7da75449c909e713
REF=refs/heads/diag/analytics-ro-regress-c42bca7
DIR=.github/diag/analytics-ro-regress
P1_FILE=registry/components/ui/select.tsx
P1_BASE_BLOB=f5d7fe55a1ab506a5a9e8bb26daf0950b437ab33
P1_BLOB=e0fcd97501ca1aa83bc1f6ec2b1bf91ac960fb78
P2_FILE=registry/pages/analytics/comparison-report.tsx
P2_BASE_BLOB=883a67299baf229ee2cefdcd84ddc103a02077f4
P2_BLOB=dc22f638265d258a67d1c17d559c4663d6b848ad
mkdir -p "$OUT" || exit 1
fail() { echo "guard: $*" | tee -a "$OUT/guard.txt" >&2; exit 1; }
ok() { echo "ok: $*" | tee -a "$OUT/guard.txt"; }
case "$JOB" in regress|base-select|p1-select|base-analytics|p1-analytics|p2-analytics) ok "job $JOB" ;; *) fail "unknown job: $JOB" ;; esac
[ "${GITHUB_REF:-}" = "$REF" ] || fail "ref ${GITHUB_REF:-unset}"
ok "ref $REF"
head=$(git rev-parse HEAD) || fail "no HEAD"
[ "$head" = "${GITHUB_SHA:-}" ] || fail "HEAD $head != GITHUB_SHA ${GITHUB_SHA:-unset}"
ok "HEAD $head"
chain=$(git rev-list --first-parent --parents "$BASE..HEAD") || fail "rev-list"
n=$(printf '%s\n' "$chain" | grep -c .)
[ "$n" -ge 1 ] && [ "$n" -le 3 ] || fail "diagnostic commits on c42bca7: $n"
printf '%s\n' "$chain" | awk 'NF != 2 {exit 1}' || fail "merge commit in the chain"
[ "$(printf '%s\n' "$chain" | tail -1 | cut -d' ' -f2)" = "$BASE" ] || fail "the first diagnostic commit's parent is not c42bca7"
[ "$(git rev-parse "$BASE^{tree}")" = "$BASE_TREE" ] || fail "c42bca7 tree"
ok "chain of $n diagnostic commit(s) on $BASE (tree $BASE_TREE)"
changed=$(git diff --name-status "$BASE" HEAD)
bad=$(printf '%s\n' "$changed" | grep -vE '^A	(\.github/diag/analytics-ro-regress/[^/]+|\.github/workflows/diag-analytics-ro-regress\.yml)$' || true)
[ -z "$bad" ] || fail "unexpected changes: $bad"
ok "diagnostic files only: $(printf '%s\n' "$changed" | tr '\n' ' ')"
check_patch() { # <patch> <file> <base-blob> <blob>
  local patch files work
  patch="$(pwd)/$DIR/$1"
  files=$(git apply --numstat "$patch" | cut -f3)
  [ "$files" = "$2" ] || fail "$1 changes $files (expected $2)"
  [ "$(git rev-parse "$BASE:$2")" = "$3" ] || fail "$2 in c42bca7 is not $3"
  # c42bca7 のファイルに当てた結果の blob を、作業ツリーを変えずに一時のディレクトリで計算する
  work=$(mktemp -d)
  mkdir -p "$work/$(dirname "$2")"
  git show "$BASE:$2" > "$work/$2"
  (cd "$work" && git apply -p1 "$patch") || fail "$1 does not apply to c42bca7"
  [ "$(git hash-object "$work/$2")" = "$4" ] || fail "$1 result blob $(git hash-object "$work/$2") != $4"
  rm -rf "$work"
  ok "$1: only $2, $3 -> $4"
}
check_patch p1.patch "$P1_FILE" "$P1_BASE_BLOB" "$P1_BLOB"
check_patch p2.patch "$P2_FILE" "$P2_BASE_BLOB" "$P2_BLOB"
[ "$(git hash-object "$DIR/select-closing-anchor.spec.ts")" = f4b57c84f7a72fa74c623b6820d5c3ef6fb5ed2c ] || fail "select-closing-anchor.spec.ts blob"
[ "$(git hash-object "$DIR/pages-analytics-comparison.spec.ts")" = b18ab1cb6e880b797f7e4e5f7329fa000b117c4b ] || fail "pages-analytics-comparison.spec.ts blob"
[ "$(git rev-parse "$BASE:preview/tests/pages-analytics-comparison.spec.ts")" = 00280d0cddf541ccd04d3b3d0400671087ab140d ] || fail "c42bca7 comparison spec blob"
ok "regression test files: select-closing-anchor.spec.ts f4b57c84 (new), pages-analytics-comparison.spec.ts 00280d0c -> b18ab1cb"
