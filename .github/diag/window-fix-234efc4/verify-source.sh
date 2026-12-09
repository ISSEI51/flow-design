#!/usr/bin/env bash
# 一時的な診断の guard（非出荷。main に入れない。正式な設定ではない）。
# 起動した commit、候補の commit の列、修正前の spec の複製、診断の変更の範囲を、git の object だけで確かめる。
#
# 前提: actions/checkout の fetch-depth: 4 で、次の 4 commit を取得する。
#   HEAD（この診断の commit）→ 234efc4（候補 2: data-display）→ cb3df2a（候補 1: advanced）→ 09aac784（修正前）
# fetch-depth が 3 以下では 09aac784 の object がなく、この guard は失敗する。
#
# 使い方: verify-source.sh <evidence-dir>   （<evidence-dir>/source.txt に記録する。問題があれば終了コード 1）
set -u
if [ "$#" -ne 1 ]; then echo "usage: $0 <evidence-dir>" >&2; exit 2; fi
OUT=$1
mkdir -p "$OUT"

BRANCH=diag/window-fix-ubuntu-234efc4
PARENT=234efc4c3608c92c24530b7e8d350729fd5f87a4
PARENT_TREE=75af3f93fd924f240930ba6a2e874e22786b47d2
FIX1=cb3df2a4c65e0ec6d76c522a79dc609546e80875
FIX1_TREE=6c3cec64bd48b11a2949b2119dad8eacce0b8148
BASE=09aac784ab4cb730ae498ad5e07e4f557ec480bb
NEW_A=preview/tests/advanced.spec.ts
NEW_D=preview/tests/data-display.spec.ts
OLD_A=preview/tests/zz-diag-old-advanced.spec.ts
OLD_D=preview/tests/zz-diag-old-data-display.spec.ts
# blob（候補は 234efc4、修正前は 09aac784 の spec）
NEW_A_BLOB=b645e96460b5924921272d624cfc536f092858ea
NEW_D_BLOB=7a52269a7cb3fb181959d82ec091f59e80f4f7ff
OLD_A_BLOB=43668ef2bf4fb7113de13fa9f5b6cb40ee3a5599
OLD_D_BLOB=76dc09a53e73b6ac9d2eb0be9bd667061234dec2
DIAG_FILES=(
  .github/diag/window-fix-234efc4/lag.pl
  .github/diag/window-fix-234efc4/run.sh
  .github/diag/window-fix-234efc4/summarize.mjs
  .github/diag/window-fix-234efc4/verify-source.sh
  .github/diag/window-fix-234efc4/versions.mjs
  .github/workflows/diag-window-fix-234efc4.yml
  "$OLD_A"
  "$OLD_D"
)

problems=()
p() { problems+=("$1"); }
g() { git "$@" 2> /dev/null; }
lines() { printf '%s\n' "$@" | sort; }

head=$(g rev-parse HEAD)
ref=${GITHUB_REF:-refs/heads/$(g branch --show-current)}
[ "$ref" = "refs/heads/$BRANCH" ] || p "ref is $ref, expected refs/heads/$BRANCH"
if [ -n "${GITHUB_SHA:-}" ] && [ "$GITHUB_SHA" != "$head" ]; then p "GITHUB_SHA $GITHUB_SHA differs from HEAD $head"; fi

# commit の列と tree
parents=$(g rev-list --parents -n 1 HEAD | cut -s -d' ' -f2-)
[ "$parents" = "$PARENT" ] || p "HEAD parents are '$parents', expected only $PARENT"
[ "$(g rev-parse "$PARENT^{tree}")" = "$PARENT_TREE" ] || p "tree of $PARENT is not $PARENT_TREE (or the commit is not available)"
[ "$(g rev-list --parents -n 1 "$PARENT" | cut -s -d' ' -f2-)" = "$FIX1" ] || p "parent of $PARENT is not only $FIX1 (or not available)"
[ "$(g rev-parse "$FIX1^{tree}")" = "$FIX1_TREE" ] || p "tree of $FIX1 is not $FIX1_TREE (or the commit is not available)"
[ "$(g rev-list --parents -n 1 "$FIX1" | cut -s -d' ' -f2-)" = "$BASE" ] || p "parent of $FIX1 is not only $BASE (or not available)"
[ "$(g cat-file -t "$BASE")" = commit ] || p "base $BASE is not available (fetch-depth must reach it)"

# 候補の変更：09aac784 → cb3df2a は advanced.spec.ts だけ、cb3df2a → 234efc4 は data-display.spec.ts だけ
d1=$(g diff --name-only "$BASE" "$FIX1")
d2=$(g diff --name-only "$FIX1" "$PARENT")
[ "$d1" = "$NEW_A" ] || p "files changed by $FIX1: '$d1', expected $NEW_A"
[ "$d2" = "$NEW_D" ] || p "files changed by $PARENT: '$d2', expected $NEW_D"

# 診断の変更：234efc4 → HEAD は診断のファイルだけ（追加）。09aac784 → HEAD は 2 つの spec と診断のファイルだけ
changed=$(g diff --name-only "$PARENT" HEAD | sort)
[ "$changed" = "$(lines "${DIAG_FILES[@]}")" ] || p "files changed by HEAD differ from the diagnostic files: $(echo $changed)"
added=$(g diff --name-only --diff-filter=A "$PARENT" HEAD | sort)
[ "$added" = "$changed" ] || p "HEAD modifies or deletes files of $PARENT"
fromBase=$(g diff --name-only "$BASE" HEAD | sort)
[ "$fromBase" = "$(lines "${DIAG_FILES[@]}" "$NEW_A" "$NEW_D")" ] || p "files changed from $BASE differ: $(echo $fromBase)"
check=$(g diff --check "$PARENT" HEAD)
[ -z "$check" ] || p "git diff --check reported whitespace problems"

# blob：候補の spec、修正前の複製（09aac784 の blob と同じ内容）
blob() { g rev-parse "$1:$2"; }
[ "$(blob HEAD "$NEW_A")" = "$NEW_A_BLOB" ] || p "$NEW_A blob is $(blob HEAD "$NEW_A"), expected $NEW_A_BLOB"
[ "$(blob HEAD "$NEW_D")" = "$NEW_D_BLOB" ] || p "$NEW_D blob is $(blob HEAD "$NEW_D"), expected $NEW_D_BLOB"
[ "$(blob HEAD "$OLD_A")" = "$OLD_A_BLOB" ] || p "$OLD_A blob is $(blob HEAD "$OLD_A"), expected $OLD_A_BLOB"
[ "$(blob HEAD "$OLD_D")" = "$OLD_D_BLOB" ] || p "$OLD_D blob is $(blob HEAD "$OLD_D"), expected $OLD_D_BLOB"
[ "$(blob "$BASE" "$NEW_A")" = "$OLD_A_BLOB" ] || p "$BASE:$NEW_A is not $OLD_A_BLOB"
[ "$(blob "$BASE" "$NEW_D")" = "$OLD_D_BLOB" ] || p "$BASE:$NEW_D is not $OLD_D_BLOB"

# 作業ツリー：追跡しているファイルに変更がない
dirty=$(g status --porcelain --untracked-files=no)
[ -z "$dirty" ] || p "working tree has tracked changes: $(echo $dirty)"

{
  echo "ref $ref"
  echo "github_sha ${GITHUB_SHA:-}"
  echo "head $head tree $(g rev-parse 'HEAD^{tree}')"
  echo "parents $parents"
  echo "parent $PARENT tree $(g rev-parse "$PARENT^{tree}")"
  echo "fix1 $FIX1 tree $(g rev-parse "$FIX1^{tree}")"
  echo "base $BASE type $(g cat-file -t "$BASE")"
  echo "shallow $(g rev-parse --is-shallow-repository) commits $(g rev-list --count HEAD)"
  echo "changed-from-parent: $(echo $changed)"
  echo "changed-from-base: $(echo $fromBase)"
  for f in "$NEW_A" "$NEW_D" "$OLD_A" "$OLD_D"; do echo "blob $f $(blob HEAD "$f")"; done
  echo "problems ${#problems[@]}"
  for x in ${problems[@]+"${problems[@]}"}; do echo "problem: $x"; done
} > "$OUT/source.txt"
cat "$OUT/source.txt"
[ "${#problems[@]}" -eq 0 ] || exit 1
