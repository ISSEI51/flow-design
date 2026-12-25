# local-ci が扱う quality.yml の key

`just ci`（`scripts/verify/local-ci.mjs`）は、`.github/workflows/quality.yml` の各 key を次の 3 つのどれかで扱う。

- `run`: 手元で、CI と同じ意味で適用する。
- `compare`: `local-ci.mjs` の決まった値と比べるか、その行を digest に入れて比べる。違えば、何も実行せずに終了コード 2 で終わる。
- `stop`: その key があれば、何も実行せずに終了コード 2 で終わる。

どれにも当たらない key（受け入れて、適用も比較もしない key）はない。`*` の行は、表にないすべての key（GitHub が今後加える key を含む）である。`scripts/verify/local-ci.test.mjs` の test が、この表を読み、次のことを確かめる。

- 表が、GitHub の workflow の構文の文書（github/docs の `content/actions/reference/workflows-and-actions/workflow-syntax.md`、commit 51b65b01、2026-12-16）が挙げるすべての key と `*` を持つこと。この後に GitHub が加える key は `*` の行で扱われる（手順を実行する job では止まり、代わる job では `REPLACED_JOBS_DIGEST` で止まる）。
- quality.yml が使うすべての key が表にあり、その列が `stop` でないこと。
- `local-ci.mjs` の規則（`TOP_LEVEL_KEYS`、`STEP_JOB_KEYS`、`RUN_STEP_KEYS`、`SKIPPED_STEP_KEYS`、`SKIPPED_ACTION_WITH`）が受け入れる key が、表の `run` か `compare` の key と一致すること。
- 各行のとおりに動くこと: `stop` の key を quality.yml に加えると止まる。`compare` の key の値を変えると止まる。`run` の key は適用される。

job の列の区分:

- 手順を実行する job: static、registry-install、site-browser、skills-package、skills-fixtures（`LOCAL_JOBS` の mode が steps）。手元は quality.yml のその job の `run:` を実行する。
- 代わる job: plan、preview-scoped-lane、preview-scoped、preview-full-reuse、preview-full-lane、preview-full-run1、preview-full-review、preview-full、quality-summary（`REPLACED_JOBS`）。手元は quality.yml の手順を実行せず、`scripts/quality/plan.mjs`、`scripts/verify/full-pair.sh`、手元の summary が代わる。これらの job のすべての行（空行、行末の空白、YAML の注釈だけの行を除く）は `REPLACED_JOBS_DIGEST` に入る。

digest の更新の手順は、`local-ci.mjs` のそれぞれの値の上の注釈にある。

## workflow（最上位の key）

| key | local-ci | 内容 |
| --- | --- | --- |
| `name` | compare | `WORKFLOW_SETTINGS_DIGEST`（最上位の name:、on:、permissions:、concurrency: の行と、その入れ子の行） |
| `run-name` | stop | `TOP_LEVEL_KEYS` にない |
| `on` | compare | `WORKFLOW_SETTINGS_DIGEST`（pull_request、push の branches などの入れ子の行を含む） |
| `permissions` | compare | `WORKFLOW_SETTINGS_DIGEST`。自分の permissions: がない job（手順を実行する 5 つの job など）に適用される |
| `env` | stop | すべての手順の環境を変えるため |
| `defaults` | stop | すべての run: の shell と working-directory を変えるため |
| `concurrency` | compare | `WORKFLOW_SETTINGS_DIGEST` |
| `cache-mode` | stop | すべての job の Actions の cache の restore と save の権限を変えるため（許されない操作は、失敗にならずに行われない） |
| `jobs` | run | 下の job の表と手順の表 |
| `*` | stop | 同じ key の 2 回目、jobs: の外のブロックの文字列（`\|` と `>`）と tab の字下げも止める |

## job（`jobs.<job_id>` の key）

| key | 手順を実行する job | 代わる job | 内容 |
| --- | --- | --- | --- |
| `name` | stop | compare | 手順を実行する job では、check の名前（main の ruleset が必須にする check を含む）を変えるため |
| `permissions` | compare | compare | 手順を実行する job では `STEP_JOBS_SETUP_DIGEST`（その key と入れ子の行）。手元は適用しない |
| `needs` | compare | compare | 手順を実行する job では `STEP_JOBS_SETUP_DIGEST`。手元は needs: を待たず、選んだ job を同時に始める |
| `if` | compare | compare | `LOCAL_JOBS` の conditions と完全に比べる（手順を実行する 4 つの job と、preview-scoped-lane、preview-full-reuse、preview-full-lane）。static は if: がないことを比べる |
| `runs-on` | compare | compare | 手順を実行する job では `STEP_JOBS_SETUP_DIGEST`。手元は macOS で実行する（下の「環境の違い」） |
| `snapshot` | stop | compare | |
| `environment` | stop | compare | |
| `concurrency` | stop | compare | |
| `cache-mode` | stop | compare | 手順を実行する job では、setup-node の `cache: npm` の restore と save の権限を変えるため |
| `outputs` | stop | compare | plan の outputs: は、`PLAN_OUTPUTS` とも完全に比べる |
| `env` | stop | compare | |
| `defaults` | stop | compare | |
| `steps` | run | compare | 手順を実行する job では、下の手順の表のとおりに実行する。代わる job の手順は実行しない |
| `timeout-minutes` | compare | compare | 手順を実行する job では `STEP_JOBS_SETUP_DIGEST`。手元は適用しない |
| `strategy` | stop | compare | matrix:、fail-fast:、max-parallel: を含む |
| `continue-on-error` | stop | compare | |
| `container` | stop | compare | |
| `services` | stop | compare | |
| `uses` | stop | compare | 再利用する workflow |
| `with` | stop | compare | 再利用する workflow の入力 |
| `secrets` | stop | compare | 再利用する workflow の secret |
| `*` | stop | compare | 同じ job の 2 回目、同じ key の 2 回目、job の key の値のブロックの文字列と複数行の値は、どちらの job でも止める |

## step（`jobs.<job_id>.steps[*]` の key）

手順を実行する job の手順は、`uses:` のない手順（実行する手順）と、`uses:` のある手順（飛ばす手順）に分かれる。

| key | 実行する手順 | 飛ばす手順 | 代わる job の手順 | 内容 |
| --- | --- | --- | --- | --- |
| `id` | stop | stop | compare | 手順を実行する job では、id: を読む式も job の outputs: も止まるため、使い道がない |
| `if` | stop | compare | compare | 飛ばす手順では upload-artifact の `always()` だけを認め（`SKIPPED_STEP_KEYS`）、その行は `SKIPPED_STEPS_DIGEST` に入る |
| `name` | run | compare | compare | 実行する手順では、手元の記録（job.log、steps.jsonl）の手順の名前にする。`${{` を含む名前は止める（CI は式を評価する）。飛ばす手順では `SKIPPED_STEPS_DIGEST` |
| `uses` | stop | compare | compare | 飛ばす手順: action は `SKIPPED_ACTIONS`（actions/checkout、actions/setup-node、actions/upload-artifact）だけを認める。版（`@<sha>`）は `SKIPPED_STEPS_DIGEST`。位置と数は `STEP_JOB_PREPARATION`（checkout は 1 番目、setup-node は 2 番目、upload-artifact は job に 1 つ）。実行する手順に uses: を加えると、run: のある action の手順として止まる |
| `run` | run | stop | compare | bash で実行する。`${{ runner.temp }}` 以外の式と、`\|` 以外のブロックの文字列は止める。全体が `npm ci` か `npm ci --ignore-scripts` の手順は、決まった値と比べて飛ばし（3 番目の手順だけ。name: と run: のほかの key は止める。行は `SKIPPED_STEPS_DIGEST`）、`node scripts/verify/apt-sources.mjs prune` は Linux 以外で飛ばす |
| `working-directory` | stop | stop | compare | |
| `shell` | run | stop | compare | 指定なしは `bash -e`、`bash` は `bash --noprofile --norc -eo pipefail`（GitHub と同じ）。ほかの shell は止める |
| `with` | stop | compare | compare | 飛ばす手順では、下の with の表 |
| `env` | run | stop | compare | 手順の環境に加える。`${{ runner.temp }}` は job の記録の runner-temp/ に置き換え、ほかの式は止める。引用符のない値は GitHub の runner と同じ文字列にする（下の「YAML の書き方」。`3.10` は `3.1`） |
| `continue-on-error` | stop | stop | compare | |
| `timeout-minutes` | stop | stop | compare | 手元で適用できないため |
| `background` | stop | stop | compare | 手順を非同期に実行し、その終わりを待たずに次の手順を始める |
| `wait` | stop | stop | compare | 背景の手順の終わりを待つ手順 |
| `wait-all` | stop | stop | compare | すべての背景の手順の終わりを待つ手順 |
| `cancel` | stop | stop | compare | 背景の手順を止める手順 |
| `parallel` | stop | stop | compare | 入れ子の手順を同時に実行し、すべての終わりを待つ手順（入れ子の手順の行は、YAML の書き方でも止まる） |
| `*` | stop | stop | compare | 同じ key の 2 回目も止める |

## with（手順を実行する job の、飛ばす action の `with:` の key）

| action | key | local-ci | 内容 |
| --- | --- | --- | --- |
| `actions/checkout` | `ref` | compare | `${{ github.sha }}` だけ（`SKIPPED_ACTION_WITH`） |
| `actions/checkout` | `fetch-depth` | compare | `0` だけ。行の追加と削除は `SKIPPED_STEPS_DIGEST` で止まる。fetch-depth: 0 のない checkout では、CI は 1 つの commit だけを持つ（下の「環境の違い」） |
| `actions/checkout` | `persist-credentials` | compare | `false` だけ |
| `actions/checkout` | `*` | stop | path、clean、repository、token、submodules、lfs、sparse-checkout など |
| `actions/setup-node` | `node-version-file` | compare | `.node-version` だけ。手元は、このスクリプトの node と PATH の node を .node-version と比べる |
| `actions/setup-node` | `node-version` | stop | |
| `actions/setup-node` | `cache` | compare | `npm` だけ |
| `actions/setup-node` | `cache-dependency-path` | compare | `SKIPPED_STEPS_DIGEST` |
| `actions/setup-node` | `*` | stop | |
| `actions/upload-artifact` | `name` | compare | `<job>-${{ github.run_id }}` だけ（`STEP_JOB_PREPARATION`。同じ run で同じ name を 2 回 upload すると、2 回目が失敗する） |
| `actions/upload-artifact` | `path` | compare | `SKIPPED_STEPS_DIGEST`。手元は、checkout の中の path を job の記録の artifacts/ に写す |
| `actions/upload-artifact` | `if-no-files-found` | compare | `ignore` か `warn` だけ（`error` は、file がなければ CI だけが失敗する） |
| `actions/upload-artifact` | `retention-days` | compare | `SKIPPED_STEPS_DIGEST` |
| `actions/upload-artifact` | `*` | stop | overwrite、include-hidden-files、compression-level など |

## YAML の書き方

`parseWorkflow` は、quality.yml が使う YAML の書き方だけを読む。次の書き方は、行番号を付けて止める（GitHub と local-ci で意味が変わるか、digest の行から区別できないため）。

- tab の字下げ、job（2 文字）、job の key（4 文字）、手順（6 文字の `- `、8 文字の key、10 文字の with: と env: の key）に合わない字下げ。
- 同じ job、同じ key の 2 回目。値のある key の続きの行（複数行の値）。
- job の key の値と、その入れ子の行のブロックの文字列（`|` と `>`）。手順の値の `|` 以外のブロックの文字列と、最初の行より浅いブロックの行。
- anchor（`&`）、alias（`*`）、tag（`!`）、merge key（`<<:`）、複雑な key（`? `）。
- 手順の値の flow の `[]` と `{}`、予約された文字で始まる値、`: ` を含む値、escape のある `""`、閉じない引用符。
- 引用符のない手順の値のうち、GitHub の runner と同じ文字列を確実に求められない数: 有効数字が 15 桁を超える数、指数表記になる大きさの数（0 でなく絶対値が 0.0001 未満、または 1e15 以上）、`-0`、8 桁を超えるか Int32 を超える `0x` の 16 進、11 桁を超えるか Int32 を超える `0o` の 8 進、`.inf`、`.nan`。

引用符のない手順の値のうち、YAML 1.2 の core schema で null、bool、数になるものは、GitHub の runner と同じ文字列にする（runner は型の付いた値として読み、文字列が要る key では、null を空の文字列、bool を `true` か `false`、数を double の `ToString("G15")` にする。actions/runner の `YamlObjectReader.cs` と `TemplateReader.cs`）。例: `env:` の `X_VERSION: 3.10` は、CI でも手元でも `3.1` になる。`1.0` は `1`、`010` は `10`、`1e3` は `1000`、`0x10` は `16`、`0o10` は `8`、`~` と `null` は空の文字列、`True` は `true`。書いたとおりの文字列を渡すには、引用符で囲む（`X_VERSION: "3.10"`）。

## 環境の違い（local-ci は止めない）

key ではなく、手元と CI の実行の環境の違いである。

- 検品する commit: `pull_request` の CI は、branch と main の merge commit（`refs/pull/<番号>/merge`）を検品する。local-ci は HEAD を検品する。merge で衝突しない main の変更と合わさって、CI だけが失敗しうる。CI と同じ merge の内容を手元で検品するには、`git fetch origin main` で origin/main を GitHub の main に合わせ、別の worktree で HEAD に origin/main を merge した commit を作り、そこで `just ci` を実行する（例: `git worktree add --detach <dir> HEAD`、`git -C <dir> merge --no-edit origin/main`、`cd <dir> && just ci`）。
- OS: 手順は手元の macOS で実行し、CI は Ubuntu 24.04 で実行する。例: 大文字と小文字を区別しない file system（file 名と大文字と小文字だけが違う import は、手元だけが通る）、BSD の `sed`、`date`、`find` などの tool、PATH の `bash` の版（macOS の `/bin/bash` は 3.2）。macOS では `node scripts/verify/install-browsers.mjs chromium`（`npx playwright install --with-deps chromium` を実行する）を quality.yml のとおりに実行し、`node scripts/verify/apt-sources.mjs prune` は飛ばす。
- 履歴: fetch-depth: 0 のない checkout（static、registry-install、site-browser、skills-fixtures）では、CI は 1 つの commit だけを持つ。手元の checkout（`git worktree add --detach`）はすべての履歴を持つため、履歴を読む手順は CI だけで失敗しうる。
- 確定していない変更: 手元は HEAD だけを検品し、作業ツリーの確定していない変更を含まない（記録の dirty に件数を出す）。
- 順序: CI は registry-install と site-browser を static の成功の後に始める。手元は同時に始める。
- 環境変数: 手元の手順の環境は、呼び出した shell の環境（`just` が `set dotenv-load` で読む `.env` の値と、`TZ` を含む）に、`CI=true` と `RUNNER_TEMP` を加えたものである。local-ci は `GITHUB_ACTIONS` などの `GITHUB_*` と、`RUNNER_TEMP` 以外の `RUNNER_*` を設定しない（呼び出した shell や `.env` にあれば、そのまま渡る）。CI の runner では `GITHUB_ACTIONS=true` などが設定され、時間帯は runner のもの（Ubuntu の image では UTC。推測）である。これらを読むようにスクリプトを変えると、手元と CI で結果が変わりうる。
- upload-artifact の file 名: upload-artifact は、`"`、`:`、`<`、`>`、`|`、`*`、`?`、CR、LF を含む file の path を拒み、その手順と job が失敗する（actions/toolkit の `path-and-artifact-name-validation.ts` からの推測）。手元は file 名を確かめずに checkout の中の path を写し、`${{ runner.temp }}` の下の path は job の記録の runner-temp/ に残す。スクリプトがこれらの文字を含む file 名（例: 時刻の `T06:00:00Z`）を upload する path に書くと、CI だけが失敗しうる。
- 時間: job と手順の timeout-minutes: は手元で適用しない（job の値は `STEP_JOBS_SETUP_DIGEST` で比べ、手順の timeout-minutes: は止める）。
- preview: 手元は `LANES` の lane と GitHub の判定の代わりに `full-pair.sh` を実行する（`local-ci.mjs` の先頭）。
