#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。起動した commit、対象のファイル、job の条件を確かめる（verify-source 相当）。
#
# 確かめること:
#   - ref が refs/heads/diag/import-processing-linux-520179a、GITHUB_SHA が HEAD（GitHub Actions のとき）。
#   - HEAD の親は 520179a（PR #55 の head）だけで、その tree は c08019b3。checkout の fetch-depth は 2 以上にする。
#   - 520179a と HEAD の差は、この診断のファイルと registry/pages/workflows/import.tsx だけ（EXPECTED_CHANGED）。
#     spec、playwright の設定、preview の readFile、既存の workflow は変えない。
#   - import.tsx は、"[fd-diag]" を含む行を除くと 520179a の blob と 1 byte も違わず、その行の数は 8。
#     520179a の import.tsx に "[fd-diag]" を含む行はない。
#   - 対象の spec で setInputFiles を使う test は、行 205 484 499 576 603 632 660 の 7 つで、run.sh の LINES と一致する。
#   - shard は 1〜3 のどれか。run.sh の条件（REPEAT、WORKERS、PROJECT、TRACE_PROFILE、LINES）を記録する。
#     3 つの job は同じ commit の同じ run.sh を使うため、shard の番号以外の条件は同じになる。
#   - 追跡しているファイルに変更がない。
#
# 使い方: guard.sh <evidence-dir> <shard>    （問題が 1 つでもあれば exit 1）
# macOS の bash 3.2 でも動くように書く（連想配列を使わない）。
set -u
if [ "$#" -ne 2 ]; then echo "usage: $0 <evidence-dir> <shard>" >&2; exit 2; fi
OUT=$1
SHARD=$2
mkdir -p "$OUT" || exit 2
BRANCH=diag/import-processing-linux-520179a
BASE=520179a9a18be47f6445751f5210d243e8547ad8
BASE_TREE=c08019b309ec6267fc892867e65a8b969952b3d5
DIR=.github/diag/import-processing-520179a
TARGET=registry/pages/workflows/import.tsx
MARKER='[fd-diag]'
MARKERS_EXPECTED=8
SPEC=preview/tests/pages-workflows-import.spec.ts
LINES_EXPECTED="205 484 499 576 603 632 660"
EXPECTED_CHANGED=$(printf '%s\n' \
  .github/workflows/diag-import-processing-520179a.yml \
  "$DIR/guard.sh" "$DIR/run.sh" "$DIR/console.py" "$DIR/summarize.py" \
  "$TARGET" | LC_ALL=C sort)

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
note "shallow $(git rev-parse --is-shallow-repository 2>/dev/null)"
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
[ "$changed" = "$EXPECTED_CHANGED" ] || problem "520179a..HEAD changes differ from the expected files"
diffcheck=$(git diff --check "$BASE" HEAD 2>&1)
[ -z "$diffcheck" ] || problem "git diff --check reported: $diffcheck"
dirty=$(git status --porcelain --untracked-files=no 2>&1)
[ -z "$dirty" ] || problem "tracked changes in the working tree: $dirty"

tmp=$(mktemp -d) || exit 2
trap 'rm -rf "$tmp"' EXIT
if git show "HEAD:$TARGET" > "$tmp/head" 2>/dev/null && git show "$BASE:$TARGET" > "$tmp/base" 2>/dev/null; then
  grep -v -F "$MARKER" "$tmp/head" > "$tmp/stripped"
  markers=$(grep -c -F "$MARKER" "$tmp/head")
  base_markers=$(grep -c -F "$MARKER" "$tmp/base")
  if cmp -s "$tmp/stripped" "$tmp/base"; then same=yes; else same=no; fi
  note "target $TARGET head_blob=$(git rev-parse "HEAD:$TARGET") base_blob=$(git rev-parse "$BASE:$TARGET") marker_lines=$markers expected=$MARKERS_EXPECTED base_marker_lines=$base_markers equal_without_marker_lines=$same"
  [ "$same" = yes ] || problem "$TARGET without the marker lines differs from $BASE:$TARGET"
  [ "$markers" = "$MARKERS_EXPECTED" ] || problem "$TARGET has $markers marker lines, expected $MARKERS_EXPECTED"
  [ "$base_markers" = 0 ] || problem "$BASE:$TARGET already has $base_markers marker lines"
else
  problem "$TARGET is not available at HEAD or $BASE"
fi

# setInputFiles を使う test の行（test( で始まる行から次の test( の行の前までに setInputFiles がある test）
lines=$(git show "HEAD:$SPEC" 2>/dev/null | awk '
  /^[ \t]*test(\.[a-z]+)?\(/ { if (cur && has) printf "%s ", cur; cur = NR; has = 0 }
  /setInputFiles/ { has = 1 }
  END { if (cur && has) printf "%s ", cur }' | sed 's/ $//')
note "spec $SPEC blob=$(git rev-parse "HEAD:$SPEC" 2>/dev/null) setInputFiles_tests=$lines"
[ "$lines" = "$LINES_EXPECTED" ] || problem "setInputFiles tests are at '$lines', expected '$LINES_EXPECTED'"

case "$SHARD" in 1|2|3) ;; *) problem "shard is '$SHARD', expected 1, 2 or 3" ;; esac
note "shard $SHARD"
run_lines=$(git show "HEAD:$DIR/run.sh" 2>/dev/null | grep -E '^(REPEAT|WORKERS|PROJECT|TRACE_PROFILE|GLOBAL_TIMEOUT_MS|LINES)=' | tr '\n' ' ' | sed 's/ $//')
note "conditions $run_lines"
run_set=$(git show "HEAD:$DIR/run.sh" 2>/dev/null | sed -n 's/^LINES="\(.*\)"$/\1/p')
[ "$run_set" = "$LINES_EXPECTED" ] || problem "run.sh LINES is '$run_set', expected '$LINES_EXPECTED'"
for f in .github/workflows/diag-import-processing-520179a.yml "$DIR/guard.sh" "$DIR/run.sh" "$DIR/console.py" "$DIR/summarize.py"; do
  note "blob $f $(git rev-parse "HEAD:$f" 2>/dev/null || echo missing)"
done
note "workflows $(git ls-tree --name-only HEAD .github/workflows/ 2>/dev/null | tr '\n' ' ')"

note "problems $problems"
cat "$REC"
[ "$problems" -eq 0 ] || exit 1
