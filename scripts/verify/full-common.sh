# 全件の検品の共通部分。full-pair.sh（ローカルの正式な検品。1 回の起動で 2 回）と、
# full-run-ci.sh（GitHub Actions の Quality だけが使う 1 回分の入口）が source して使う。
#
# 段階の一覧（STEPS）、ワーカーの数、各段階のコマンド、ログの集計（summarize-log.mjs）、判定（verdict.mjs）、
# 実行の前の待機、実行環境と HEAD・作業ツリーの記録は、ここだけに書く（CI 用の別の写しを作らない）。
#
# 前提：source する側が、ロックを取った後に OUT（出力先の絶対パス）、PORT、REPO、SCRIPT_DIR を設定する。
# このファイルは関数と定数を定義するだけで、source した時点では何も実行しない。

WORKERS=3
# 1 回の実行の段階。Playwright の段階（test:ssr 以降）は、3 ワーカーで、回と段階ごとの出力先に成果物を分ける
STEPS="typecheck preview:build test:tokens test:ssr test:patterns test:pages test:components"

# 検品の環境を整える（ポート、負荷の再現の無効化、リポジトリのルートへの移動）
prepare_run_env() {
  export PREVIEW_TEST_PORT=$PORT
  # 負荷の再現（preview/tests/load-simulation.ts）は、全件の検品では使わない。呼び出したシェルに残っていても無効にする
  unset PREVIEW_TEST_FRAME_DELAY_MS PREVIEW_TEST_TASK_DELAY_MS
  cd "$REPO" || exit 2
}

log() { printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$OUT/events.log"; }
is_macos() { [ "$(uname -s)" = Darwin ]; }

# スリープの防止（このスクリプトの終了で caffeinate も終わる）
start_caffeinate() {
  if is_macos && command -v caffeinate > /dev/null; then
    caffeinate -i -s -w $$ &
    log "caffeinate started pid=$!"
  fi
}

# ほかの worktree の Playwright の実行（この worktree の node_modules から起動したものを除く。
# worktree が本体のリポジトリの下にある構成でも、ほかの worktree の実行を検出する）
others() { ps -axo pid=,command= | grep -E "playwright(\.js)? test" | grep -v grep | grep -v "$REPO/node_modules/" ; }
dirty() { git status --porcelain | grep -v '^?? node_modules$' | wc -l | tr -d ' '; }
power() { if is_macos; then pmset -g batt | head -1 | sed "s/Now drawing from //"; else echo n/a; fi; }
on_ac() { if is_macos; then pmset -g batt | head -1 | grep -q "AC Power"; else return 0; fi; }
port_busy() { lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t > /dev/null 2>&1; }
wait_ready() {
  local quiet=0
  while :; do
    local ac=1 busy=0 portbusy=0
    on_ac || ac=0
    [ -n "$(others)" ] && busy=1
    port_busy && portbusy=1
    if [ $ac = 1 ] && [ $busy = 0 ] && [ $portbusy = 0 ]; then
      quiet=$((quiet + 1))
      [ $quiet -ge 3 ] && return
    else
      quiet=0
      log "waiting: ac=$ac other-playwright=$busy port-busy=$portbusy $(others | awk '{print $1, $3}' | tr '\n' ';')"
    fi
    sleep 20
  done
}

# 実行環境の記録
record_env() {
  browsers=$(node -e '
    const { chromium, webkit } = require("@playwright/test");
    (async () => {
      const out = {};
      for (const [n, t] of [["chromium", chromium], ["webkit", webkit]]) {
        try { const b = await t.launch(); out[n] = b.version(); await b.close() } catch (e) { out[n] = "error: " + e.message.split("\n")[0] }
      }
      process.stdout.write(JSON.stringify(out));
    })()' 2> /dev/null || echo '{}')
  # JSON は node で作る（値のエスケープ）。node の配布区分（process.release.lts。LTS でない版は null）も記録する
  OS_TEXT=$(if is_macos; then echo "macOS $(sw_vers -productVersion) ($(uname -sr))"; else uname -sr; fi) \
    BROWSERS="$browsers" WORKERS=$WORKERS PORT=$PORT node -e '
      const { execSync } = require("node:child_process");
      const sh = (c) => { try { return execSync(c, { encoding: "utf8" }).trim() } catch { return null } };
      let browsers = {}; try { browsers = JSON.parse(process.env.BROWSERS) } catch {}
      const out = {
        os: process.env.OS_TEXT, arch: process.arch, cpus: require("node:os").cpus().length,
        node: process.version, nodeLts: process.release.lts ?? null, nodePath: process.execPath,
        npm: sh("npm -v"), vite: require("vite/package.json").version, playwright: require("@playwright/test/package.json").version,
        browsers, workers: Number(process.env.WORKERS), port: Number(process.env.PORT),
      };
      process.stdout.write(JSON.stringify(out) + "\n");' > "$OUT/env.json"
  log "env $(cat "$OUT/env.json")"
}

# 1 回の実行（7 段階）。段階が失敗しても、次の段階へ進む。summary.jsonl に 1 段階 1 行、runs.jsonl にこの回の 1 行を書く
run_once() {
  local r=$1
  wait_ready
  head=$(git rev-parse HEAD)
  log "run $r start head=$head dirty=$(dirty) load=$(sysctl -n vm.loadavg 2> /dev/null || cat /proc/loadavg 2> /dev/null) power=$(power)"
  for step in $STEPS; do
    s=${step//:/_}
    start=$(date +%s)
    started=$(date '+%FT%T%z')
    case $step in
      test:ssr | test:patterns | test:pages | test:components)
        npm run "$step" -- --workers=$WORKERS --output="$OUT/results-run$r-$s" > "$OUT/run$r-$s.log" 2>&1 ;;
      *)
        npm run "$step" > "$OUT/run$r-$s.log" 2>&1 ;;
    esac
    code=$?
    detail=$(node "$SCRIPT_DIR/summarize-log.mjs" "$OUT/run$r-$s.log" 2> /dev/null || echo '{}')
    printf '{"run":%d,"step":"%s","exit":%d,"started":"%s","ended":"%s","seconds":%d,"head":"%s","detail":%s}\n' \
      "$r" "$step" "$code" "$started" "$(date '+%FT%T%z')" "$(($(date +%s) - start))" "$(git rev-parse --short HEAD)" "$detail" >> "$OUT/summary.jsonl"
  done
  after=$(git rev-parse HEAD)
  log "run $r end head=$after dirty=$(dirty) same-head=$([ "$head" = "$after" ] && echo yes || echo no) power=$(power)"
  printf '{"run":%d,"sameHead":%s,"dirty":%d}\n' "$r" "$([ "$head" = "$after" ] && echo true || echo false)" "$(dirty)" >> "$OUT/runs.jsonl"
}

# 判定（verdict.mjs）。<期待する行数> は STEPS の数 × 実行した回の数。verdict.json を書き、その終了コードで終わる
finish_verdict() {
  node "$SCRIPT_DIR/verdict.mjs" "$OUT" "$1"
  code=$?
  # verdict.json がなければ、node の終了コードが 0 でも不合格にする（判定の記録がない合格を作らない）
  if [ $code = 0 ] && [ ! -s "$OUT/verdict.json" ]; then code=1; fi
  log "verdict exit=$code $(cat "$OUT/verdict.json" 2> /dev/null)"
  exit $code
}
