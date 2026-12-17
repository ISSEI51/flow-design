# Flow Design: 人とエージェントが使う操作の入口
#
#   just              レシピの一覧
#   just test         ブラウザを使わない test（JSON の行を出力する）
#   just ci           GitHub Actions の Quality の job を並列に実行する（JSON の行を出力する。preview は --with-preview の場合だけ）
#
# このリポジトリにはコンテナ、データベース、常駐するサービス、テスト用のデータの投入がないため、
# up、down、reset、seed、logs のレシピは置かない。開発サーバーは npm run preview:dev と npm run site:dev（前面で動く）。
#
# ポートは .env の値を使う（just wt が worktree ごとに書く。.env がなければ各設定の既定値）。
# Playwright を使うレシピは、すべての worktree が共有する排他ロック（scripts/verify/lock.pl、git common directory の
# flow-design-verify.lock）を取ってから実行する。別の clone で実行すると、その clone の .git のロックになり、共有のロックではない。

set shell := ["bash", "-c"]
set dotenv-load := true
set dotenv-filename := ".env"
set dotenv-required := false

# レシピの一覧
default:
    @just --list --unsorted

# ブラウザを使わない test 一式（quality:plan:test、test:tokens、registry:verify と、quality.yml の static のすべての node --test）
test:
    @node scripts/verify/local-ci.mjs --unit-tests

# test を 1 つ実行する（例: just test-one scripts/verify/lock.test.mjs、just test-one preview/tests/x.spec.ts:42 --project desktop）
[positional-arguments]
test-one target *args:
    #!/usr/bin/env bash
    set -euo pipefail
    target=$1
    shift
    case "$target" in
      *.test.mjs)
        exec node --test "$target" "$@"
        ;;
      preview/tests/* | site/tests/*)
        # site の spec は、npm run site:test と site:test:dev と同じく、先に site を build する（ロックの外で）。
        # preview-dev.spec.ts は開発サーバーの設定（site/playwright.dev.config.ts）だけが選ぶ。preview-protocol.spec.ts は
        # 両方の設定が選ぶため、CI（site:test と site:test:dev）と同じく両方で実行する（quality:site は site:build を含む）。
        case "$target" in
          site/tests/preview-dev.spec.ts*) npm run site:build >&2; configs="site/playwright.dev.config.ts" ;;
          site/tests/preview-protocol.spec.ts*) npm run quality:site >&2; configs="site/playwright.config.ts site/playwright.dev.config.ts" ;;
          site/tests/*) npm run quality:site >&2; configs="site/playwright.config.ts" ;;
          *) configs="preview/playwright.config.ts" ;;
        esac
        lock="$(git rev-parse --path-format=absolute --git-common-dir)/flow-design-verify.lock"
        mkdir -p .just
        # 1 回のロックの中で、設定ごとに順に実行し、最初に失敗した設定の終了コードで終わる
        exec /usr/bin/perl scripts/verify/lock.pl "$lock" "${FLOW_VERIFY_LOCK_TIMEOUT:-10800}" .just/lock-events.log -- \
          bash -c 'configs=$1; shift; for config in $configs; do npx playwright test -c "$config" "$@" || exit; done' test-one "$configs" "$target" "$@"
        ;;
      *)
        echo "test-one: give a *.test.mjs file, or a spec under preview/tests/ or site/tests/ (with :line if needed)" >&2
        exit 2
        ;;
    esac

# 型の検査（preview と site。static の job と同じ）
typecheck:
    npm run typecheck
    npm run site:typecheck

# 追跡しているファイルに merge の競合の印がないことを確かめる（このリポジトリに ESLint などの linter はない）
lint:
    npm run quality:source

# Quality の job を並列に実行する（既定は CI と同じ plan が選ぶ job。preview は --with-preview の場合だけで、実行しない job があれば終了コード 3。例: just ci static,registry-install / just ci --dry-run）
[positional-arguments]
ci *args:
    @node scripts/verify/local-ci.mjs "$@"

# この worktree が使うポートを JSON で表示する
port:
    @printf '{"PORT_OFFSET":%s,"PREVIEW_PORT":%s,"PREVIEW_TEST_PORT":%s,"SITE_PORT":%s,"SITE_TEST_PORT":%s,"SITE_DEV_TEST_PORT":%s}\n' "${PORT_OFFSET:-0}" "${PREVIEW_PORT:-5173}" "${PREVIEW_TEST_PORT:-5174}" "${SITE_PORT:-5198}" "${SITE_TEST_PORT:-5200}" "${SITE_DEV_TEST_PORT:-5198}"

# worktree を作る（例: just wt login → ../wt-login、branch wt/login）。PREVIEW_PORT と PREVIEW_TEST_PORT を .env に割り当てる
[positional-arguments]
wt name branch="":
    #!/usr/bin/env bash
    set -euo pipefail
    name=$1
    br=${2:-}
    [ -n "$br" ] || br="wt/$name"
    root=$(git rev-parse --show-toplevel)
    dir="$(dirname "$root")/wt-$name"
    if [ -e "$dir" ]; then echo "wt: already exists: $dir" >&2; exit 1; fi
    # すべての worktree の .env の PORT_OFFSET を集め、空いている最小の 10 の倍数を取る（名前のハッシュは衝突するため使わない）
    used=$(git worktree list --porcelain | sed -n 's/^worktree //p' | while IFS= read -r w; do sed -n 's/^PORT_OFFSET=//p' "$w/.env" 2> /dev/null || true; done)
    off=10
    while printf '%s\n' "$used" | grep -qx "$off"; do off=$((off + 10)); done
    if [ "$off" -gt 390 ]; then echo "wt: no free port offset (at most 39 worktrees)" >&2; exit 1; fi
    if git show-ref --verify --quiet "refs/heads/$br"; then
      git worktree add --quiet "$dir" "$br" >&2
    else
      git worktree add --quiet -b "$br" "$dir" >&2
    fi
    if [ -f "$root/.env" ]; then
      grep -v -E '^(PORT_OFFSET|PREVIEW_PORT|PREVIEW_TEST_PORT)=|^# ---- just wt' "$root/.env" > "$dir/.env" || true
    fi
    # site のポート（5198〜5200）は preview の枠が受け入れる値に決まっているため、割り当てない
    printf '%s\n' "# ---- just wt: この worktree のポート ----" "PORT_OFFSET=$off" "PREVIEW_PORT=$((5173 + off))" "PREVIEW_TEST_PORT=$((5174 + off))" >> "$dir/.env"
    # node_modules は複製する（symlink は Vite が読めない）。macOS は APFS の clonefile、Linux は reflink
    modules=none
    if [ -d "$root/node_modules" ]; then
      if [ "$(uname)" = Darwin ]; then cp -cR "$root/node_modules" "$dir/"; else cp -R --reflink=auto "$root/node_modules" "$dir/"; fi
      modules=copied
    fi
    printf '{"worktree":"%s","branch":"%s","PORT_OFFSET":%s,"PREVIEW_PORT":%s,"PREVIEW_TEST_PORT":%s,"node_modules":"%s"}\n' "$dir" "$br" "$off" "$((5173 + off))" "$((5174 + off))" "$modules"

# just wt で作った worktree を消す（変更や追跡していないファイルがあれば git が拒む。branch は残す）
[positional-arguments]
wt-rm name:
    #!/usr/bin/env bash
    set -euo pipefail
    dir="$(dirname "$(git rev-parse --show-toplevel)")/wt-$1"
    git worktree remove "$dir" >&2
    printf '{"removed":"%s"}\n' "$dir"

# すべての worktree と、その .env のポートを JSON の行で表示する
wt-ls:
    #!/usr/bin/env node
    const { execFileSync } = require("node:child_process")
    const { existsSync, readFileSync } = require("node:fs")
    const blocks = execFileSync("git", ["worktree", "list", "--porcelain"], { encoding: "utf8" }).trim().split("\n\n")
    for (const block of blocks) {
      const field = (name) => block.split("\n").find((line) => line.startsWith(`${name} `))?.slice(name.length + 1) ?? null
      const worktree = field("worktree")
      const env = existsSync(`${worktree}/.env`) ? readFileSync(`${worktree}/.env`, "utf8") : ""
      const port = (name) => Number(new RegExp(`^${name}=(\\d+)$`, "m").exec(env)?.[1] ?? NaN)
      console.log(JSON.stringify({ worktree, branch: field("branch")?.replace(/^refs\/heads\//, "") ?? null, head: field("HEAD"),
        PORT_OFFSET: port("PORT_OFFSET"), PREVIEW_PORT: port("PREVIEW_PORT"), PREVIEW_TEST_PORT: port("PREVIEW_TEST_PORT") }))
    }
