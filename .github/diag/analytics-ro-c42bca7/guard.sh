#!/usr/bin/env bash
# 一時的な診断（非出荷）。job を始める前に、commit と条件を確かめる。1 つでも違えば終了コード 1（test を実行しない）。
#   - ref は refs/heads/diag/analytics-ro-linux-c42bca7、HEAD は GITHUB_SHA。HEAD は c42bca7 の上の診断の commit（merge なし、3 つまで）で、
#     c42bca7 の tree との違いは診断のファイル（.github/diag/analytics-ro-c42bca7/ と .github/workflows/diag-analytics-ro-c42bca7.yml）を加えたものだけ。
#   - 修正前 a98e5da から c42bca7 までの違いは、この PR の 7 つのファイルだけ（製品のコードは registry/patterns の 2 つ）。
#   - package.json、package-lock.json、.node-version、preview/playwright.config.ts、preview/vite.config.ts、preview/tests/page-errors.ts は
#     2 つの tree で同じ。対象の test の本文（test( の行から次の test( の前まで）も同じ。
# 使い方: guard.sh <evidence-dir> <shard>
set -u
OUT=$1
SHARD=$2
AFTER_PARENT=c42bca7cf610609c2d355116d70824955a5679d7
AFTER_TREE=38d89f1a4a7b89922995d99c7da75449c909e713
BEFORE=a98e5dabe458a3e9b1834e27940b1623ac60222a
BEFORE_TREE=a613f4c851f4d7aba3fd5b1deead17cc093c0d2e
REF=refs/heads/diag/analytics-ro-linux-c42bca7
SPEC=preview/tests/pages-analytics-comparison.spec.ts
TITLE="an in-progress period is not compared as a change; an unavailable comparison is kept with its reason"
mkdir -p "$OUT" || exit 1
fail() { echo "guard: $*" | tee -a "$OUT/guard.txt" >&2; exit 1; }
ok() { echo "ok: $*" | tee -a "$OUT/guard.txt"; }
case "$SHARD" in 1|2|3|4|5|6) ok "shard $SHARD" ;; *) fail "shard must be 1-6: $SHARD" ;; esac
[ "${GITHUB_REF:-}" = "$REF" ] || fail "ref ${GITHUB_REF:-unset}"
ok "ref $REF"
head=$(git rev-parse HEAD) || fail "no HEAD"
[ "$head" = "${GITHUB_SHA:-}" ] || fail "HEAD $head != GITHUB_SHA ${GITHUB_SHA:-unset}"
ok "HEAD $head"
# HEAD から c42bca7 までは、merge のない 1 本の列で、診断の commit だけ（3 つまで）
chain=$(git rev-list --first-parent --parents "$AFTER_PARENT..HEAD") || fail "rev-list"
n=$(printf '%s\n' "$chain" | grep -c .)
[ "$n" -ge 1 ] && [ "$n" -le 3 ] || fail "diagnostic commits on c42bca7: $n"
printf '%s\n' "$chain" | awk 'NF != 2 {exit 1}' || fail "merge commit in the chain"
[ "$(printf '%s\n' "$chain" | tail -1 | cut -d' ' -f2)" = "$AFTER_PARENT" ] || fail "the first diagnostic commit's parent is not c42bca7"
git merge-base --is-ancestor "$AFTER_PARENT" HEAD || fail "c42bca7 is not an ancestor"
[ "$(git rev-parse "$AFTER_PARENT^{tree}")" = "$AFTER_TREE" ] || fail "c42bca7 tree"
[ "$(git rev-parse "$BEFORE^{tree}")" = "$BEFORE_TREE" ] || fail "a98e5da tree"
ok "chain of $n diagnostic commit(s) on $AFTER_PARENT, trees $AFTER_TREE / $BEFORE_TREE"
changed=$(git diff --name-status "$AFTER_PARENT" HEAD)
bad=$(printf '%s\n' "$changed" | grep -vE '^A	(\.github/diag/analytics-ro-c42bca7/[^/]+|\.github/workflows/diag-analytics-ro-c42bca7\.yml)$' || true)
[ -z "$bad" ] || fail "unexpected changes: $bad"
ok "diagnostic files only: $(printf '%s\n' "$changed" | tr '\n' ' ')"
expected="docs/web/patterns/analysis-filters.md
preview/tests/data-analysis-granularity.spec.ts
preview/tests/intl-calls.ts
preview/tests/pages-analytics-comparison.spec.ts
preview/tests/pages-analytics-overview.spec.ts
registry/patterns/analysis-period.ts
registry/patterns/analysis-time.ts"
[ "$(git diff --name-only "$BEFORE" "$AFTER_PARENT")" = "$expected" ] || fail "a98e5da..c42bca7 changes differ: $(git diff --name-only "$BEFORE" "$AFTER_PARENT" | tr '\n' ' ')"
ok "a98e5da..c42bca7: $(printf '%s' "$expected" | tr '\n' ' ')"
for f in package.json package-lock.json .node-version preview/playwright.config.ts preview/vite.config.ts preview/tests/page-errors.ts; do
  [ "$(git rev-parse "$BEFORE:$f")" = "$(git rev-parse "$AFTER_PARENT:$f")" ] || fail "$f differs"
done
ok "same package files, configs and page-errors.ts"
block() { git show "$1:$SPEC" | awk -v t="  test(\"$TITLE\"" 'index($0, t) == 1 {p = 1} p && /^  test\(/ && index($0, t) != 1 {exit} p'; }
b=$(block "$BEFORE" | git hash-object --stdin)
a=$(block "$AFTER_PARENT" | git hash-object --stdin)
n=$(block "$AFTER_PARENT" | wc -l)
[ "$a" = "$b" ] && [ "$n" -gt 10 ] || fail "test body differs or not found ($a / $b, $n lines)"
ok "test body identical ($a, $n lines)"
