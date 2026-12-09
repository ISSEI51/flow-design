#!/usr/bin/env bash
# 一時的な診断（非出荷。main に入れない。正式な設定ではない）。起動した commit と対象のファイルの内容を確かめる（verify-source 相当）。
#
# 確かめること:
#   - ref が refs/heads/diag/clock-helper-ubuntu-577dd71、GITHUB_SHA が HEAD（GitHub Actions のとき）。
#   - HEAD の親は 577dd71（時計 helper の修正候補）だけで、その tree は 1b8a6f17。
#   - HEAD~5 が fec6fe8（修正前、PR #55 head）で、fec6fe8 と 577dd71 の差は対象の 4 spec だけ。
#     これを読むために、checkout の fetch-depth は 6（HEAD と 5 代前の fec6fe8 まで）以上にする。
#   - 577dd71 と HEAD の差は、この診断のファイル（EXPECTED_CHANGED）だけ。製品コード、spec、既存の workflow は変えない。
#   - specs/ の複製は、元の spec（orig は fec6fe8、cand は 577dd71）に遅延の hook の行（HOOK）を加えただけ。
#     hook の行を除くと元の blob と 1 byte も違わず、hook の行数は決めた数と一致する。
#   - 追跡しているファイルに変更がない。
#
# 使い方: guard.sh <evidence-dir>    （問題が 1 つでもあれば exit 1）
# macOS の bash 3.2 でも動くように書く（連想配列を使わない）。
set -u
if [ "$#" -ne 1 ]; then echo "usage: $0 <evidence-dir>" >&2; exit 2; fi
OUT=$1
mkdir -p "$OUT" || exit 2
BRANCH=diag/clock-helper-ubuntu-577dd71
CAND=577dd7154b3de5cbd5ff5fee31691dbeca88bdd7
CAND_TREE=1b8a6f176b91cbb4bbe6d1d320e615002da3bfb1
BASE=fec6fe866806261f884587127f4671a9640212f4
BASE_TREE=4bbf2c529dd29b1b541ec3dd7f1332a36358bde2
DIR=.github/diag/clock-helper-577dd71
HOOK='await new Promise<void>((r) => setTimeout(r, Number(process.env.CLOCK_DELAY_MS ?? "0")))'
SPECS="navigation pages-analytics-drill-down system-account-system data-display"
EXPECTED_CHANGED=$(printf '%s\n' \
  .github/workflows/diag-clock-helper-577dd71.yml \
  "$DIR/guard.sh" "$DIR/run.sh" "$DIR/summarize.mjs" \
  "$DIR/specs/navigation.orig.diag.spec.ts" "$DIR/specs/navigation.cand.diag.spec.ts" \
  "$DIR/specs/pages-analytics-drill-down.orig.diag.spec.ts" "$DIR/specs/pages-analytics-drill-down.cand.diag.spec.ts" \
  "$DIR/specs/system-account-system.orig.diag.spec.ts" "$DIR/specs/system-account-system.cand.diag.spec.ts" \
  "$DIR/specs/data-display.orig.diag.spec.ts" "$DIR/specs/data-display.cand.diag.spec.ts" | LC_ALL=C sort)
EXPECTED_BASE_DIFF=$(printf '%s\n' preview/tests/data-display.spec.ts preview/tests/navigation.spec.ts \
  preview/tests/pages-analytics-drill-down.spec.ts preview/tests/system-account-system.spec.ts | LC_ALL=C sort)
# hook の行数（spec と variant ごと）
hooks_expected() {
  case "$1:$2" in
    navigation:orig) echo 1 ;; navigation:cand) echo 2 ;;
    pages-analytics-drill-down:orig) echo 1 ;; pages-analytics-drill-down:cand) echo 4 ;;
    system-account-system:orig) echo 1 ;; system-account-system:cand) echo 8 ;;
    data-display:orig) echo 2 ;; data-display:cand) echo 2 ;;
    *) echo x ;;
  esac
}

REC="$OUT/guard.txt"
: > "$REC"
problems=0
note() { printf '%s\n' "$*" >> "$REC"; }
problem() { problems=$((problems + 1)); printf 'PROBLEM %s\n' "$*" >> "$REC"; }

head=$(git rev-parse HEAD 2>/dev/null) || { problem "HEAD is not available"; head=unknown; }
ref=${GITHUB_REF:-refs/heads/$(git branch --show-current 2>/dev/null)}
note "ref $ref"
note "github_sha ${GITHUB_SHA:-unset}"
note "head $head"
note "tree $(git rev-parse 'HEAD^{tree}' 2>/dev/null)"
note "shallow $(git rev-parse --is-shallow-repository 2>/dev/null)"
[ "$ref" = "refs/heads/$BRANCH" ] || problem "ref is $ref, expected refs/heads/$BRANCH"
if [ -n "${GITHUB_SHA:-}" ] && [ "$GITHUB_SHA" != "$head" ]; then problem "GITHUB_SHA $GITHUB_SHA differs from HEAD $head"; fi

parents=$(git rev-list --parents -n 1 HEAD 2>/dev/null | cut -d' ' -f2-)
note "parents $parents"
[ "$parents" = "$CAND" ] || problem "HEAD parents are '$parents', expected only $CAND"
cand_tree=$(git rev-parse --verify -q "$CAND^{tree}" 2>/dev/null)
note "candidate_tree ${cand_tree:-unavailable}"
[ "$cand_tree" = "$CAND_TREE" ] || problem "candidate tree is '${cand_tree:-unavailable}', expected $CAND_TREE"

base_at=$(git rev-parse --verify -q 'HEAD~5' 2>/dev/null)
base_tree=$(git rev-parse --verify -q "$BASE^{tree}" 2>/dev/null)
note "head~5 ${base_at:-unavailable}"
note "base_tree ${base_tree:-unavailable}"
[ "$base_at" = "$BASE" ] || problem "HEAD~5 is '${base_at:-unavailable}', expected $BASE (fetch-depth must be 6 or more)"
[ "$base_tree" = "$BASE_TREE" ] || problem "base tree is '${base_tree:-unavailable}', expected $BASE_TREE"
base_diff=$(git diff --name-only "$BASE" "$CAND" 2>/dev/null | LC_ALL=C sort)
note "base_vs_candidate_changed:"; note "$base_diff"
[ "$base_diff" = "$EXPECTED_BASE_DIFF" ] || problem "fec6fe8..577dd71 changes differ from the 4 target specs"

changed=$(git diff --name-only "$CAND" HEAD 2>/dev/null | LC_ALL=C sort)
note "candidate_vs_head_changed:"; note "$changed"
[ "$changed" = "$EXPECTED_CHANGED" ] || problem "577dd71..HEAD changes differ from the diagnostic files"
diffcheck=$(git diff --check "$CAND" HEAD 2>&1)
[ -z "$diffcheck" ] || problem "git diff --check reported: $diffcheck"
dirty=$(git status --porcelain --untracked-files=no 2>&1)
[ -z "$dirty" ] || problem "tracked changes in the working tree: $dirty"

tmp=$(mktemp -d) || exit 2
trap 'rm -rf "$tmp"' EXIT
for s in $SPECS; do
  spec=preview/tests/$s.spec.ts
  hb=$(git rev-parse --verify -q "HEAD:$spec" 2>/dev/null); cb=$(git rev-parse --verify -q "$CAND:$spec" 2>/dev/null)
  note "blob $spec head=${hb:-missing} candidate=${cb:-missing}"
  { [ -n "$hb" ] && [ "$hb" = "$cb" ]; } || problem "$spec at HEAD differs from 577dd71"
  for v in orig cand; do
    if [ "$v" = orig ]; then src=$BASE; else src=$CAND; fi
    copy=$DIR/specs/$s.$v.diag.spec.ts
    if ! git show "HEAD:$copy" > "$tmp/copy" 2>/dev/null; then problem "$copy is missing at HEAD"; continue; fi
    if ! git show "$src:$spec" > "$tmp/src" 2>/dev/null; then problem "$src:$spec is not available"; continue; fi
    # hook の行: 先頭の空白を除くと HOOK と完全に一致する行。CLOCK_DELAY_MS を含む他の行があれば問題とする
    awk -v hook="$HOOK" '{ t = $0; sub(/^[ \t]+/, "", t); if (t == hook) next; print }' "$tmp/copy" > "$tmp/stripped"
    hooks=$(awk -v hook="$HOOK" '{ t = $0; sub(/^[ \t]+/, "", t); if (t == hook) n++ } END { print n + 0 }' "$tmp/copy")
    other=$(grep -c 'CLOCK_DELAY_MS' "$tmp/stripped")
    want=$(hooks_expected "$s" "$v")
    if cmp -s "$tmp/stripped" "$tmp/src"; then same=yes; else same=no; fi
    note "copy $copy blob=$(git rev-parse "HEAD:$copy") source=$src:$spec hooks=$hooks expected_hooks=$want other_delay_lines=$other equal_without_hooks=$same"
    [ "$same" = yes ] || problem "$copy without the hook lines differs from $src:$spec"
    [ "$hooks" = "$want" ] || problem "$copy has $hooks hook lines, expected $want"
    [ "$other" = 0 ] || problem "$copy has $other other lines with CLOCK_DELAY_MS"
  done
done

note "problems $problems"
cat "$REC"
[ "$problems" -eq 0 ] || exit 1
