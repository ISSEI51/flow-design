# CI 検品の対象、証跡、失敗時の調査

この文書は Quality workflow の検品対象と証跡の読み方を定める。リポジトリ共通の[検品規約と検品失敗への対応](../web/pages/reference-contract.md#全件の検品)を適用する。正式判定の実行条件と成果物の形式は、統合された workflow と判定スクリプトの内容で決まる。この文書と違う場合は、workflow と判定スクリプトに従う。原因が不明な失敗を解消する目的で正式全件を繰り返さない。

## 台帳と実行 ID

`preview/test-ledger.json` は Preview の109個の spec ファイルにそれぞれ1つの所有区分を割り当てる。所有区分はこのファイルだけで決める。実行 ID は Playwright が現在の checkout で列挙した **project・specファイル・完全なタイトル階層**の組で定義する。行番号は診断情報であり、IDには含めない。同じタイトルでも project またはファイルが違えば別のIDとなる。

| 区分 | spec数 | `main` `ff695ff` と PR #59 の head `c42bca7` を取り込んだ tree でのID数 | 主な対象 |
| --- | ---: | ---: | --- |
| Components | 16 | 1782 | Componentとその統合、共通の操作補助 |
| Patterns | 35 | 3216 | 5領域のPatternと横断統合 |
| Pages | 41 | 1948 | Reference PagesとReference Application |
| SSR | 17 | 200 | Component、Pattern、Pageのサーバー描画とhydration |
| **和集合** | **109** | **7146** | 各IDは1区分だけに属する |

基準SHA `a98e5dabe458a3e9b1834e27940b1623ac60222a` では、旧4コマンドの `--list` は延べ12402 IDだった。`test:components` が他の全specを再選択し、SSRもPatterns/Pagesと交差していたため、固有7014 IDに対する重複実行は5388 IDだった。新しい4区分の選択は旧全件の和集合とID単位で一致する。基準原票、project別・spec別の件数、比較プログラムは Item 27 の検品記録に保存する。

`webkit` と `webkit-mobile` は `@webkit` 付きだけを config の `grep` で選択する。一方、projectや画面幅に応じた `test.skip(...)` は `--list` に含まれた後、実行時にskipとなり得る。**列挙数はテスト本体の実行数でも成功数でもない。** 期待値、skip、retry、timeout、project構成は範囲分割によって変更しない。既存specの `test.setTimeout(...)` による実行中のtimeout変更は、config・CLIのtimeout変更とは分けて判定する。

### 台帳の監査

```sh
node scripts/quality/preview-test-ledger.mjs check --output <新しい出力先>/preview-ledger-check.json
node scripts/quality/preview-test-ledger.mjs snapshot --output <新しい出力先>/preview-ledger-snapshot.json
```

`check` は全件の `--list` と4区分それぞれの `--test-list --list` を比較し、漏れ、重複、未分類spec、台帳にあるspecの消失、解析できないIDを失敗にする。テストが0件の新しいspecもファイル一覧から検出する。既知spec内の新規テストは所有区分に含まれる。追加・削除・所有区分の変化は、基点と候補のsnapshotを別々に保存して次で比較する。

```sh
node scripts/quality/preview-test-ledger.mjs diff <基点のsnapshot.json> <候補のsnapshot.json>
```

`diff` は差があれば終了コード1でIDを列挙する。差が意図した変更でも、比較結果と理由をレビューに残す。件数だけの一致をID一致の代わりにしない。

## 変更範囲の判定

Qualityのplan jobは `node scripts/quality/plan.mjs --event <event> --head <github.sha> --pr-head <PRのhead SHA> --before <pushのbefore>` で変更範囲を決める。`pull_request` では、checkoutしたmerge commit（`github.sha`）の第1親（merge commitを作った時点のbase branchのtip）から merge commit までを範囲にする。第2親がeventのPRのhead SHAと一致することを確かめる。eventの `pull_request.base.sha` は使わない（base branchが進んだ後も古いtipのまま残ることがあり、run 48326783209 では09aac78のままだった）。`push` では、mainへのpushの以前のQualityのrunのうち、planが選んだjobが結論（successかfailure）まで実行された最も新しいrunのhead SHA（基点）から `github.sha` までを範囲にし、基点が `github.sha` の祖先であることを確かめる（下の段落）。範囲を決められない場合（headが40桁のcommit SHAでない、headがcloneにない、`pull_request` でheadが親を2つ持つmerge commitでない、PRのhead SHAがないか40桁のSHAでない、第2親がPRのheadと違う、第1親がcloneにない（shallow fetch）、pushの基点を決められない（下の段落）、基点がcloneにない、基点が祖先でない、`pull_request` と `push` 以外のevent）は、すべての検品を選び（`full=true`、全区分、`base_sha` は空）、理由をJSONの `range.reason` とwarningの注釈（`Quality plan selects every check`）に出す。`skills` と `skills_fixtures` は、checkoutしたcommit（`HEAD`。skillsの2つのjobも同じ `github.sha` をcheckoutする）が追跡するすべてのfileを変更したfileとみなして、範囲を決めた場合と同じ規則（`scripts/quality/plan.mjs` の `SKILLS_AREAS` と `classifySkills`）で決める。`skills-package` は `skills/flow-design/` か `docs/agent-skills/` の下のfileか `site/content/agent-skills.json` を、`skills-fixtures` は `docs/agent-skills/fixtures/` の下のfileを、1つでも追跡していれば選ぶ。そのため、領域のfileがあり、jobが使うfileだけを削除または改名したcommitでは、jobが実行されて失敗する。領域のfileを1つも追跡していない場合だけ、そのjobを選ばず（mainには `skills/` と `docs/agent-skills/` がなく、範囲を決められなかったrun 50188000567では、2つのjobが最初の手順で失敗した）、jobと理由をJSONの `unselectedJobs`、`GITHUB_OUTPUT` の `unselected_jobs`（JSON配列）、warningの注釈の本文（`Not selected, because they have no file to check: <job> (<理由>)`）に出し、`quality-summary` がverdictに記録する（下の段落）。作業ツリーのfileは見ない。`plan.test.mjs` は、quality.ymlのskillsの2つのjobの行に書かれたpathが、それぞれの領域の中にあることを確かめる。対象は、slashを含むpath、拡張子（`.` と英字で始まり、英数字、`_`、`-` が続く）のあるfile名と `.` で始まるfile名（repositoryの最上位のものを含む）、pathの値をとるkey（`cache-dependency-path`、`node-version-file`、`working-directory`、`path`）の値、コマンドの作業directoryの引数（`cd`、`pushd`、`--prefix`、`--cwd`、`-C` の値。`cd fixture` のようなslashのない名前を含む）、npmのcommandの `--workspace` と `-w` の値（directoryとして読む。package名で指定したworkspaceは領域のpathにならず、testは失敗する）、jobの中で代入したshellの変数を通したpathである。領域の外は、どのtreeにもある `.node-version`（setup-node）と、`skills-fixtures` の `scripts/verify/check-skill-fixtures.mjs` だけである。checkoutの `ref: ${{ github.sha }}` 以外の `${{ }}` の式、jobの `if: needs.plan.outputs.<出力> == 'true'` 以外の `if:`、複数行のpathの値、jobが代入していない変数があると、testは失敗する（作るpathを確かめられないため）。コマンドがpathを書かずに読むfile（npmが作業directoryの `package.json` を読む、scriptが自分の入力を読むなど）と、上の引数以外に書いた拡張子のない名前（`cat LICENSE` など）は確かめない。範囲を決めた場合は、変更したfileで選び、`unselected_jobs` は `[]` である。基点がcloneにない場合の理由は、cloneがshallowでなければ「fetchしたrefのどれからも到達できない（force pushの後など）」、shallowまたは判定できなければ「fetch depthとforce pushのどちらが原因か区別できない」と書く。ローカルでの比較には `node scripts/quality/plan.mjs <base-sha> [head]`（`<base>...<head>` の差分）も使える。どちらも `git diff --no-renames` の旧pathと新pathを対象にする。JSONと `GITHUB_OUTPUT` の `full`、`preview`、`site`、`registry`、`preview_groups`、`scoped_lanes`、`skills`、`skills_fixtures`、`unselected_jobs` を出力する。`preview_groups` は `Components,Patterns,Pages,SSR` の順に並ぶカンマ区切りである。複数の変更は必要な区分の和集合として扱う。`scoped_lanes` は `full=false` かつ `preview=true` のとき、`preview_groups` の各区分に属する全件の lane をすべて、全件の matrix と同じ順序で並べたJSON配列であり、それ以外は `[]` である（Components は `components-chromium`、`components-webkit`、Patterns は `patterns-chromium-desktop`、`patterns-chromium-mobile`、`patterns-webkit`、Pages は `pages-chromium-1`〜`pages-chromium-3`、`pages-webkit-1`〜`pages-webkit-3`、SSR は `ssr`）。区分の一部だけの lane は作らない。

mainへのpushの基点は `scripts/quality/plan-base.mjs` が決める。`github.event.before`（pushの前のmainのtip）は使わず、JSONに記録だけする。Qualityのconcurrency groupはmainにpendingのrunを1つしか持たず、新しいpushのrunがqueueに入ると、pendingのrunはjobが始まる前に取り消される。beforeから範囲を決めると、取り消されたrunのpushの範囲はどのrunでも検品されない（2026-12-17、8aa77592のrun 50083051873はjobなしで取り消され、ec5ee0d2のrun 50089008835はbeforeの8aa77592から範囲を決めたため、5d4710d2..8aa77592の15ファイルはどのrunの範囲にも入らなかった）。plan stepは `GITHUB_TOKEN`（plan jobの `actions: read`）で、現在のrunのworkflowのmainへのpushのrunを新しい順に100件読み、現在のrunより小さいrun番号のものを新しい順に調べる。完了していないrun（queued、waiting、in progress。実行中の再実行のattemptを含む）は数えない。完了したrunは、最新のattemptの `quality-summary-<run>-<attempt>` artifact（artifact IDとZIPのSHA-256を確かめる）の `verdict.json` が、そのrun、attempt、head SHAのものであり、`selectedJobsConcluded: true` を記録している場合だけ数える。artifactのないrun（jobが始まる前に取り消されたrun、quality-summaryの前に止まったrun）と、`selectedJobsConcluded: false` のrun（planが選んだjobに、失敗したjobに依存してskippedになったjobやcancelledのjobがあるrun）は数えず、その範囲は次のrunの範囲に入る。選んだjobがすべてsuccessかfailureで終わったrunは、failureでも数える。`needs` の結果は、testを実行して失敗したjobと、testを始める前に失敗したjob（準備のstepの失敗など）を区別しないため、後者のfailureも数える。そのrunの範囲は、そのrunを再実行した場合にだけ再び検品され、次のpushの範囲には入らない。最初に数えるrunのhead SHAを基点にし、基点がcloneにあり `github.sha` の祖先であることを確かめる。基点を決められない場合はすべての検品を選び、理由を `range.reason` とwarningの注釈に出す。tokenがない場合、APIのURL（`GITHUB_API_URL`。ない場合は `https://api.github.com` を使う）が `https://api.github.com` でない場合（testのloopbackのstubを除く）、repositoryが `ISSEI51/flow-design` でない場合、run IDがないか正の整数でない場合、GitHubの要求が失敗するか（4xx、または再試行の後も5xxかネットワークの誤り。各回は30秒で打ち切る。下の「GitHubのAPIとartifactの取得の再試行」）不正な値を返す場合、現在のrunがpushしたcommitのmainへのpushのrunでない場合、完了したrunのsummaryのartifactの保存期限（7日）が過ぎている、重複している、検証に失敗する、verdictのrun、attempt、SHAがrunと一致しない、verdictに `selectedJobsConcluded` がない（この規則より前のsummary）場合、100件の中に数えるrunがない場合である。planのJSONの `range.push` に、`before`、基点のrun（`baseRun`: ID、番号、attempt、head SHA、status、conclusion）、数えなかったより新しいrunとその理由（`passedOver`）を記録する。基点を決めた場合は、同じ内容を `Quality plan base` のnoticeの注釈に出す。

`quality-summary` のverdictは、planの出力から求めた「このrunで実行するjob」の一覧（`selectedJobs`。`plan`、`static`、出力がtrueの区分のjob、全件では `preview-full-reuse`、再利用しない場合の全laneと `preview-full-run1`、review可能なraw失敗の `preview-full-review`、`preview-full`）と、そのすべてがsuccessかfailureで終わったか（`selectedJobsConcluded`）を記録する。範囲を決められなかったrunでplanが選ばなかったskillsのjobと理由（planの出力 `unselected_jobs`）は `unselectedJobs` に記録する（それ以外のrunでは `[]`）。`NEEDS_JSON` が不正な場合と、planの出力が不正な場合（値がtrueかfalseでない、`full` なのに区分が欠ける、`date_only` の条件に合わない、`scoped_lanes` が区分と一致しない、`unselected_jobs` がない、JSONとして読めない、JSON配列でない、要素がobjectでない、要素のkeyが `job` と `reason` の2つちょうどでない（欠けている、またはほかのkeyがある）、`job` がskillsの2つのjob（`skills-package`、`skills-fixtures`）のどちらでもない（文字列でない値と、`toString` などObjectのprototypeの名前を含む）、同じjobを2回含む、`reason` が文字列でないか空、jobの出力（`skills` か `skills_fixtures`）が `false` でない、`full` でないのに空でない）は `selectedJobsConcluded` をfalseにし、`unselectedJobs` は `[]` にする。

表の「site」は、サイトのブラウザ試験（`site-browser`）を実行することを表す。サイトのbuildとブラウザを使わない検査は、`static` がどの変更でも実行する。

| 変更範囲 | Preview の区分 | Preview以外の検品 |
| --- | --- | --- |
| 登録済みの個別spec | そのspecの所有区分 | static |
| `registry/patterns/`、`registry/pages/` | 全区分 | static、配布（`registry-install`）、site |
| `preview/src/` の `pages/`、`data/`、`reference/pages/`、`ssr/` | 全区分 | static、site |
| `docs/web/components/`、`patterns/`、`pages/` の通常文書 | 対応する区分 | site |
| specがファイルとして読む文書（`docs/web/glass.md`。`glass.spec.ts` が部品の表を読む） | そのspecの区分（Components） | site |
| 既知のsite表示、content、画像、siteテスト | なし | site、static |
| 既知の `skills/flow-design/` 本文と `docs/agent-skills/` | なし | Skillsパッケージ検査、fixtureを含む場合は専用検証。`site/content/agent-skills.json` はsiteも対象 |
| Preview・Registryの共通基盤、siteのPreview/Registry配布契約、主lockfile、CI/検品コード、未知path | 全区分、`full=true` | 既存の関連検品を省略しない |

製品のPatternとPage、Previewの画面・データ・検品用の画面を変えると、4つの区分をすべて選ぶ。台帳の区分はspecの主題で決まり、specが開くファイルとは一致しないためである（例：Componentsの `closing-layer.spec.ts` はOperational Dashboardを開く）。サイトもこれらを表示するため、サイトのブラウザ試験も選ぶ（Galleryと文書の枠はPreviewの画面を読み込み、枠のCSSは `preview/src/` と `registry/` の全ファイルのclass名から作る）。この変更だけでは `full=false` のままで、`preview-scoped` が全laneを実行する。上の表の「全区分、`full=true`」の範囲は変わらない。

`plan.test.mjs` は、各specが開く画面とimportするファイルを `scripts/quality/preview-spec-sources.mjs` で読み、そのファイルの変更がspecの区分を選ばない場合に失敗する。画面が見つからないspecも失敗にする。画面を開かないspecは、理由を付けて `SPECS_WITHOUT_PAGE` に登録する。計画の対象にしないファイルは、理由を付けて `SPEC_EXCEPTIONS` に登録する。specが読む `preview/` と `registry/` の外のファイルは、`plan.mjs` の `documentsReadBySpecs` に登録する。同じ方法で、`site/src/` と `site/tests/` が `preview/` と `registry/` から読み込むファイルの変更がサイトを選ばない場合にも失敗する。

文字列から読むため、次のものは検出しない。

- specが複数の部分から作るIDやファイル名（例：`join(root, "docs", "web", "x.md")`）
- 見つかった画面と同じspecにある、見つからない画面や、変数だけで渡すアドレス（`page.goto(address)`）
- 検品用の画面が `import.meta.glob` か `new URL(…, import.meta.url)` で読むファイル

siteの表示実装を変えただけならPreviewのブラウザ試験を選ばない。ただし `site/src/preview-contract.ts`、`site/scripts/postbuild.mjs` などPreviewやRegistry配布の契約に触れる変更は全区分を選ぶ。CI/workflowや検品判定を変えたPRは、そのPRにsite専用変更も含まれていても `full=true` である。未登録specは台帳監査で失敗し、所属を明示するまで通さない。計画の失敗や分類不能を対象外として扱わない。

## 正式の実行と判定

Qualityは静的検品を1回実行し、対象に応じてPreviewの排他的な区分とbrowser projectを実行する。Previewの正式な対象はSSRの4 projectと、Components・Patterns・PagesそれぞれのChromium系2 project（`desktop`、`mobile`）およびWebKit系2 project（`webkit`、`webkit-mobile`）である。Patterns Chromiumは`desktop`と`mobile`を別runnerに分け、Pages ChromiumとPages WebKitは、それぞれspec file単位で番号の付いたlane（`pages-chromium-<n>`、`pages-webkit-<n>`）に分ける。laneの一覧は `scripts/quality/parallel-selection.mjs` の `LANES` だけで定義し、`quality.yml` のmatrixがこれと一致することをunit testが確かめる。各laneのPlaywright workersは、`ssr`を3、他のWebKitとChromiumのlaneを2とする。site-browserとregistry-installはそれぞれ独立した検品である。

workersの値は `scripts/quality/parallel-selection.mjs` の `LANES` の `workers` だけで定義する。`lane-start` は記録の `command.workers` にこの値を書き、`scripts/verify/parallel-lane.sh` は `node scripts/quality/parallel-selection.mjs workers <lane>` で読んだ値を `--workers` に渡す（読めない場合はbrowserの導入の前に終了コード2で終わる）。判定器（`aggregate`、`judge`、`scoped-judge`）は、laneの原票の `report.json` の `config.workers` と `config.argv` の `--workers`、`lane-start.json` と `lane-end.json` の `command.workers` をlaneの値と照合し、違う値の原票（`ssr` の2、他のlaneの3を含む）を判定の失敗とする。判定器が呼ぶsame-projectの列挙（`listLaneCheckout`）は原票を読まない。現在のcheckoutでPlaywrightの `--list` をlaneの値の `--workers` で実行し、その `--list` の出力について、終了コードが0であること、JSONであること、`stats.unexpected` が0であること、`config.version` が判定器のcheckoutの `@playwright/test` の版であること、`config.workers` がlaneの値であること、`config.projects` が全projectであること、`config.filteredProjects` がlaneのprojectであること、`config.argv` が列挙に渡した引数と同じであること、`errors` が空でsuiteの構造が正しいことを確かめる。どれかが違う場合は例外になり、判定は `decision: "error"` の失敗になる。変更範囲限定の検品（`preview-scoped-lane`）も同じ `parallel-lane.sh` と同じ照合を使うため、同じ名前のlaneは全件と同じworkersで実行する。workersの数は、1つのrunnerの中で同時に動くtestの数だけを変える。testのIDと選択、期待値、timeout（projectの30秒とtestごとの値）、retry（0）、skip、project、traceは変えない。

WebKitの当時の3 lane（`pages-webkit` は分ける前の1 lane）を先に2にした根拠（2026-12-10）は次の測定である。いずれもGitHub-hosted runner（`ubuntu-24.04`、4 vCPU）での値である。

- 事実: 既存のQuality run（`runner-info.json` のある4 run、ない2 runの計48 lane）では、同じtestの所要の比の中央値が、Xeon 6975P-C（AWS）に対してEPYC 7763（Azure）で1.44–1.46だった（`pages-webkit` 1.464、`components-webkit` の逆の比 1.44、`patterns-chromium-mobile` と `pages-chromium` 1.461）。laneの中で最も速いrunに対する所要の比が1.3以上のlaneは48 laneのうち13件で、すべてAzureのrunnerだった。CPUの型番、provider、regionは選べない。
- 事実: `pages-webkit` laneは、その比が1.46のrunnerに当たった2回（run 48352859081、48410076678、workers 3）で24件と21件が失敗した（timeoutを11件と8件含む）。比が1.00–1.02のrunnerに当たった3回（run 48373273440、48390005816、48434818013）では0–1件だった。比が1.15のrunner（EPYC 9V74）に当たったrun 48426530062では2件がtimeoutした。
- 事実: 診断run 48424381619（branch `diag/runner-env-workers-fce0cc5`、fce0cc5に診断用の5 file（`.github/diag/runner-env-workers-fce0cc5/` の4 fileと `.github/workflows/diag-runner-env-workers-fce0cc5.yml`）だけを加えたcommit 9288f21、6 runner）で、`pages-webkit` の全選択（558 test）を同じrunnerでworkers 3と2の両方で実行した。runnerのCPUはEPYC 9V45、Xeon 6975P-C（2台）、Xeon Platinum 8573C、EPYC 9V74（2台）で、上の比は1.02–1.16だった。workers 2では、testごとの所要が同じrunnerのworkers 3の0.702–0.723倍（中央値）、laneの所要は3.4–6.7%長くなった。12回の実行のいずれも失敗は0件だった。期限の67%を超えたpassedのtestは、workers 3で11–21件、workers 2で2–4件だった。stealは0–0.09%、cgroupのCPUの上限はなく、throttlingは0回だった。
- 事実: workers 2を採用した後のQuality run 48450755697（4907a8e）では、`components-webkit` laneがAMD EPYC 7763（Azure westus3）のrunnerに当たった。testごとの所要の比（このrun ÷ 比べるrun。両方でpassedのtestだけを比べた）の中央値は、同じ型番のworkers 3のrun 48390005816（EPYC 7763、Azure eastus）に対して0.681（p10 0.603、p90 0.953、716 test）、Xeon 6975P-Cのworkers 3のrun 48426530062（AWS us-west-2）に対して0.989（p10 0.856、p90 1.217、717 test）だった。この2つのrunと run 48450755697 の `preview/` の違いは `playwright.config.ts` のコメントだけである。laneのjobは2,126秒で、run 48450755697の最も長いjobになった。Playwrightの報告のlaneの所要は2,033秒で、run 48390005816（EPYC 7763、workers 3）の2,020秒と同程度、run 48426530062（Xeon 6975P-C、workers 3）の1,465秒の1.39倍だった。laneの失敗は5件（timeoutは1件）で、run 48390005816のこのlaneでは11件（timeoutは4件）だった。
- 事実: 同じrun 48450755697の `pages-webkit` laneはEPYC 9V45（Azure centralus）のrunnerに当たった。testごとの所要の比の中央値は、診断run 48424381619の同じ型番・同じregionのrunnerのworkers 3に対して0.730（p10 0.662、p90 0.824、537 test）だった。`patterns-webkit` laneもEPYC 9V45のrunnerに当たった。上の既存の6 runの `patterns-webkit` laneのうち、CPUの型番の記録（`runner-info.json`）がある4 lane（Xeon Platinum 8573C、Xeon Platinum 8370C、EPYC 9V74の2回）に、この型番はない。型番の記録がない2 lane（run 48352859081、48373273440の `patterns-webkit` lane）は、job logによればどちらもAWS（us-west-2）のrunnerだった。診断run 48424381619は `patterns-webkit` を実行していない。
- 推測: EPYC 7763のrunnerでのworkers 2のtestの所要は、Xeon 6975P-Cのworkers 3の約1.01–1.06倍になる（上の1.44–1.464と0.702–0.723の積で1.011–1.058。丸めた1.44–1.46と0.70–0.72の積では1.008–1.051）。この推測は上の `components-webkit` の実測（0.989）より前に立てたもので、実測と分けて残す（下限は、積の計算の誤りを1.02から1.01に直した）。理由は次の2つである。2026-12-10T09:04Zの時点で、実測は1 laneの1回だけで、`patterns-webkit` と `pages-webkit` はEPYC 7763でworkers 2を実行していない。また、同じ型番・同じworkers 3のChromiumのlaneどうしでも、比べるrunの組によって中央値は0.921–0.998だった（run 48450755697の `components-chromium` と `patterns-chromium-desktop`、Xeon 6975P-C）。このため、1回の0.989と推測の範囲の2–7%の差は、runの組による違いと区別できない。

残る危険は次のとおりである。

- 2026-12-10T09:04Zの時点で、遅いrunner（上の比が1.3以上、EPYC 7763を含む）でのworkers 2の実測は、`components-webkit` の1回（run 48450755697、EPYC 7763）だけである。`patterns-webkit` と `pages-webkit` では、同じ時点で、遅いrunnerでのworkers 2はまだ実測していない（診断run 48424381619は `pages-webkit` だけを実行し、その6 runnerの上の比は1.02–1.16だった。`patterns-webkit` は実行していない。run 48450755697では、この2 laneともEPYC 9V45のrunnerに当たった）。
- workers 2のlaneが遅いrunnerに当たると、そのlaneがrunの最も長いjobになることがある。run 48450755697では `components-webkit`（EPYC 7763）のjobが2,126秒で、他のlaneより長かった。
- 上の比が1.5を超えるrunnerがある可能性がある。Chromiumの1 test（`system-account-onboarding.spec.ts:388 [desktop]`、workers 3で300回反復）では、EPYC 7763とXeon Platinum 8370CのrunnerがXeon 6975P-Cの1.61–1.62倍だった。この比のrunnerでは、workers 2でもtestの所要がXeon 6975P-Cのworkers 3の約1.13–1.17倍になる（推測）。比が1.15のrunnerのworkers 3で2件がtimeoutした条件（run 48426530062）と同じ程度である。
- 同じrunnerの中でworkers 3と2を比べたのは `pages-webkit` だけである（診断run）。`components-webkit` と `pages-webkit` は、run 48450755697で、同じ型番の別のrunnerのworkers 3と比べた。`patterns-webkit` は、上の既存の6 runの `patterns-webkit` laneのうち型番の記録がある4 laneに同じ型番（EPYC 9V45）がないため、workers 2の効果を比べていない。
- `ssr` はworkers 3のままで、遅いrunnerでの失敗の危険は変わらない。Chromiumのlaneは、この段落を書いた時点（2026-12-10）ではworkers 3だった。EPYC 7763のrunnerに当たったrun 48434818013（PR #55のhead b5de971）の `patterns-chromium-mobile` では2件が失敗した。`data-analysis.spec.ts:1184 [mobile]` は30秒のtimeout、`system-account-app.spec.ts:288 [mobile]` は `expect.poll` の5秒の待機の後に期待値1に対して2を受け取った失敗である。`data-analysis.spec.ts` はPR #55で変更されたfileであり、このrunの結果だけでは、timeoutの原因がhostの遅さかtestの変更かを区別できない。Chromiumのlaneは2026-12-11にworkers 2に変えた（下の段落）。
- 1つのrunnerの中のCPUの競合が減るため、強い負荷の下でだけ現れる時間に依存した不具合は見つかりにくくなる可能性がある（推測）。workers 3でも、その負荷はrunnerの割り当てによって偶然に生じるだけで、検品の条件として決めたものではない。

Chromiumの5 laneを2にし、`pages-chromium` を2つのrunnerに分けた根拠（2026-12-11）は次の測定と計算である。いずれもGitHub-hosted runner（`ubuntu-24.04`、4 vCPU）での値である。

- 事実: 診断run 48627620836（branch `diag/chromium-workers-ee7c1f8`、ee7c1f8に診断用のfileだけを加えたcommit 3fa979d）で、当時のChromiumの4 lane（`components-chromium`、`pages-chromium`、`patterns-chromium-desktop`、`patterns-chromium-mobile`）を各4 job、計16 jobで実行した。各jobは、同じrunnerの上で、laneの全選択をworkers 3とworkers 2で1回ずつ実行した。両方の回でpassedだったtestは17,448組である。
- 事実: testごとの所要の比 r（workers 2の所要 ÷ workers 3の所要）の中央値は、`components-chromium` 0.731、`pages-chromium` 0.739、`patterns-chromium-desktop` 0.730、`patterns-chromium-mobile` 0.694だった。所要で重みを付けた比（S2/S3）はlaneごとに0.730、0.743、0.748、0.711、jobごとの最大はそれぞれ0.753、0.752、0.760、0.730だった。1回の実行の時間の比（T2/T3）はjobごとに1.043–1.163だった。
- 事実: 失敗した実行は、workers 3で35 / 17,512、workers 2で8 / 17,512だった（laneごとに、`components-chromium` 27と5、`pages-chromium` 3と3、`patterns-chromium-desktop` 2と0、`patterns-chromium-mobile` 3と0）。workers 2の8件のうち7件は、同じjobのworkers 3でも同じtestが失敗していた。workers 2だけで失敗したのは1件（`pages-administration-members.spec.ts:496 [desktop]`、Xeon 6975P-C）だった。
- 推測（計算）: Qualityの14 run（現在の構成の5 run 48450755697、48515486266、48550954854、48576827780、48604521668を含む）の各testの所要に、上のS2/S3と、同じjobで測った並列の効率の変化（laneごとの中央値 −0.023〜+0.031）を当てて、この構成でのrunの所要を計算した。最大は、laneのS2/S3を使うと2,745秒（45.8分、run 48352859081、最長のjobは `pages-webkit`）、laneごとに最大のjobのS2/S3を使うと2,769秒（46.2分、run 48263142177、最長のjobは `patterns-chromium-desktop`）で、14 runすべてで53分以内だった。現在の構成の5 runの実測は2,425–3,157秒、計算は2,094–2,644秒である。run 48263142177と48317807164では、Azureの遅いhostに当たった `patterns-chromium-desktop` が最長になり、計算が実測を291–299秒上回る。Chromiumをworkers 2にして `pages-chromium` を分けない場合の計算の最大は3,428–3,464秒（57.1–57.7分）で、14 runのうち5 runが53分を超える。

`pages-chromium-<n>` の分け方は、spec file単位の固定の表（`scripts/quality/parallel-selection.mjs` の `PAGES_CHROMIUM_SHARDS`）である。1つのspec fileの `desktop` と `mobile` のtestは同じshardに入る。現在の表（3つのpart、2026-12-24）の作り方は、下の `pages-webkit-<n>` の表と同じである。最初の表（2つのpart、2026-12-11）は、診断run 48627620836の `pages-chromium` の4 jobで測ったworkers 2のspec fileごとの所要の平均を重みにし、重みの和をshard 1が2,151.7秒、shard 2が2,153.5秒にそろえたものだった。表にないspec file（後から加えたfile）は、file名のSHA-256の先頭1 byteをpartの数で割った余りに1を加えた番号のpartに入る（`pagesChromiumLaneOf`）。Pagesの区分のSSRのfile（`pages-*-ssr.spec.ts`）は `ssr` laneに入り、表には含めない。表のfileの集合は、台帳（`preview/test-ledger.json`）のPages区分から `-ssr.spec.ts` のfileを除いた集合と一致させる。Pagesのspec fileを加えるPR、名前を変えるPR、消すPRは、同じPRで表も更新する（加えたfileは、表に加える前に `pagesChromiumLaneOf` がその名前に返すshard、名前を変えたfileは前の名前のshardに入れ、消したfileは表から除く）。unit test（`scripts/quality/parallel-chromium-lanes.test.mjs`）が、この一致を確かめる。どちらの決め方もfile名だけで決まるため、同じcheckoutからは同じ分け方になる。`lane-start` の選択（`selectionFromListings`）は、Pagesの区分のChromiumの各IDを1つのshardだけに入れ、全shardの和集合は分ける前の `pages-chromium` の選択と同じになる。どれかのshardが空になる列挙は `lane partition is incomplete` で失敗する。全laneのtestの数の和が全件の列挙のtestの数と違う場合と、全件の列挙にあってどの区分の列挙にもないtestがある場合も、同じ `lane partition is incomplete` で失敗する（`lanePartitionProblem`）。どのlaneにも入らないtest、または2つのlaneに入ったtestがあると、和が変わる。比べるのは数だけなので、両方が同じ数だけある場合は和が変わらない。

2つに分けた時点（2026-12-11）の各shardの所要の見込みは次のとおりである。

- 事実: 診断run 48627620836の `pages-chromium` の4 jobで、shardごとのworkers 2のtestの所要の和の比（shard 2 ÷ shard 1）は0.990–1.006だった。Qualityの14 runの `pages-chromium` のworkers 3の所要で同じ比を求めると1.002–1.020だった。分ける前の `pages-chromium` のjobの実測は1,708–2,828秒だった。
- 推測（計算）: 診断runの4 jobで、shardの所要の和をjobごとの並列の効率で割ったtestの部分の時間は、shard 1が1,027–1,175秒、shard 2が1,021–1,181秒である。Qualityの14 runで計算したjobの時間（checkout、依存の導入、browserの導入を含む）は、laneのS2/S3を使うとshard 1が956–1,590秒、shard 2が972–1,605秒、最大のjobのS2/S3を使うとshard 1が967–1,608秒、shard 2が983–1,623秒である。

`pages-webkit` を `pages-webkit-1`、`pages-webkit-2`、`pages-webkit-3` に分けた根拠（2026-12-24）は次の測定と計算である。測定は、2026-12-23と2026-12-24に終わった全件の15 runの `pages-webkit` lane（workers 2）の `report.json`、`heartbeat.jsonl`、`runner-info.json`、`events.jsonl` と、同じrunの他のlaneの同じfileから求めた。

- 事実: Playwrightの実行の時間は55.4–108.1分だった。最短はrun 51503027039（1,384 test、EPYC 9V45）、最長はrun 51562416516（1,776 test、1,712件を実行、64件がskipped、EPYC 7763）である。再試行は0件だった。
- 事実: 2つのworkerが同時にtestを実行していた時間は、実行の時間の96–99%だった。1つのworkerだけが実行していた時間は0.9–2.4分だった。
- 事実: 1分ごとのCPUの使用率の中央値はrunごとに88–93%、使用中のmemoryの最大は5.2–5.7 GB（全体16.8 GB）だった。
- 事実: 両方のrunにある同じtestの所要の比の中央値は、run 51535371515（EPYC 9V45）を1として、EPYC 9V45で0.96–1.09、Xeon 6975P-Cで0.98–1.01、EPYC 9V74で1.14–1.15、EPYC 7763で1.43–1.45、Xeon Platinum 8370Cで1.42だった。
- 計算: run 51562416516とrun 51503027039の実行の時間の比1.95は、同じtestの所要の比1.48（runnerの違い）と、runnerの違いを除いた実行の時間の比1.32（testの増加）の積である。増加は、主に `pages-temporary-reason.spec.ts`、`pages-access-recheck-return.spec.ts`、`pages-access-recheck.spec.ts` の3 fileの追加による。
- 推測: 同じtestの所要の違いの原因はCPUの型番である。同じ型番のrunの比が近いことに基づく。同じ型番の中の違い（EPYC 9V45の0.96–1.09）の原因は調べていない。
- 判断: workersを3にする案は採らない。memoryには余裕があるが、workers 2でCPUの使用率の中央値が既に88–93%である。上の診断run 48424381619では、workers 3にしてもlaneの所要は約3–6%しか短くならず、testごとの所要は約1.4倍になった。
- 計算: 分ける数ごとの1つのpartのjobの所要は、EPYC 7763の速さ（比1.43）で、2つなら約55分、3つなら約41分（下の表での計算）、4つなら約29分（等分した場合）である。jobの外の時間（`plan` と `static` の約3分、`preview-full-run1`、`preview-full`、`quality-summary` の約4分）を加えると、2つではEPYC 7763に当たったrunが60分を超える。4つでは、他のlaneの方が長いためrunの所要は3つの場合より短くならず、runnerを1つ多く使う。このため3つにした。
- 計算: `pages-webkit` だけを分けた場合、runの所要を決めるのは `pages-chromium-1` と `pages-chromium-2` である。現在のtestでのjobの所要は、EPYC 7763の速さで約61分と約60分になる。このため、同じ日に `pages-chromium` も2つから3つに分けた。分けた後の `pages-chromium-1`〜`-3` のjobの所要の計算は、EPYC 7763の速さで約40分、測った129 laneの速さの中央値（1.13）で約32分である。`pages-webkit-1`〜`-3` は約40–41分と約32–33分である。
- 計算: runの全体の所要は次の表のとおりである。各laneの速さは、測った129 laneの比（0.97–1.60）から無作為に選び、20,000回計算した。同時に始まる2本のrunは、同時実行の上限を20 jobとし、先に作られたrunのjobから順にrunnerを割り当てるとした。

| 構成 | 1本のrunだけ: 中央値 / 90パーセンタイル / 60分以内の割合 | 同時に始まる2本のrun（両方が終わるまで）: 中央値 / 90パーセンタイル / 60分以内の割合 |
| --- | --- | --- |
| 分ける前（`pages-webkit` 1、`pages-chromium` 2） | 92分 / 115分 / 0% | 106分 / 117分 / 0% |
| `pages-webkit` 3、`pages-chromium` 2 | 64分 / 69分 / 40% | 70分 / 81分 / 1% |
| `pages-webkit` 3、`pages-chromium` 3（現在） | 57分 / 60分 / 92% | 76分 / 86分 / 0% |

- 計算: 同時に始まる2本のrunでは、現在の構成は28 jobになり、8 jobがrunnerを待つ。先に作られたrunは1本だけの場合と同じ（中央値57分、60分以内が92%）で、後のrunが遅くなる。2本目が30分遅れて始まる場合、2本目の中央値は58分、60分以内の割合は81%である。
- 計算: 3つずつに分けた後にrunの所要を決めるのは、`components-webkit`、`patterns-webkit`、`patterns-chromium-desktop` である（EPYC 7763の速さでどれも約51分）。
- 実測（12 laneの全件のrun 2本。2026-12-25。所要は `run_started_at` から `preview-full` のjobの終わりまで）: 2本だけの値であり、所要は割り当てられたrunnerの速さで変わる。2本とも1件のtestの失敗で不合格になった。

| run | head | 所要 | Pagesの6 laneのjob | 最も長いlaneのjob | 失敗した1件のtestと原因 |
| --- | --- | ---: | ---: | --- | --- |
| 51713230618 | 55f469f6 | 55.2分 | 27.3–40.2分 | `components-chromium` 48.2分 | `data-display.spec.ts` [mobile] の右から左の表示での区切りの操作のtestが、30秒の期限を超えた（30.6秒、EPYC 7763）。traceではすべての確認が合格していた。1つのtestの操作が多く、遅いrunnerで期限に収まらなかった。このtestを2つに分けた |
| 51721393762 | d58f830d | 57.2分 | 28.0–40.9分 | `patterns-chromium-desktop` 49.6分 | `pages-access-recheck.spec.ts:453` [webkit]（「a control that the reader chose during the check keeps the focus」）で、確認の間に見出しへフォーカスが移らなかった。Reference Appの枠は、自分の権限の取得が終わるまで画面を `inert` にする。testがその前に検索の欄へ `focus()` を実行したため、欄はフォーカスを受けていなかった。testが、枠の `inert` がなくなるまで待つようにした |

- 測っていないこと: 同時に始まる2本のrunの所要。

`pages-webkit-1`〜`pages-webkit-3` の分け方は、`pages-chromium` と同じく、spec file単位の固定の表（`scripts/quality/parallel-selection.mjs` の `PAGES_WEBKIT_SHARDS`）である。1つのspec fileの `webkit` と `webkit-mobile` のtestは同じpartに入る。重みは、run 51503027039、51535371515、51556289521、51562416516、51569448648のtestごとの所要を、上の比で割ってから平均し、fileごとに足した値である。重みの大きいfileから順に、その時点で重みの和が最も小さいpartへ入れた。その後、Playwrightがfileを実行する順（project、file名の順。1つのfileの1つのprojectのtestは1つのworkerが続けて実行する。`mode: "parallel"` の `pages-access-recheck-return.spec.ts` だけは1 testずつ割り当てる）を2つのworkerで再現する計算をし、最も長いpartを最も短くする2 fileの交換か1 fileの移動を、短縮が0.05分未満になるまで行った（3回）。重みの和をそろえるだけでは足りない。長いfileが最後に始まると、もう1つのworkerが実行するtestがなくなるためである（交換の前の表では、part 1の最後の約8分がこの状態になる計算だった）。再現の計算は、分ける前の `pages-webkit`、`pages-chromium-1`、`pages-chromium-2` の15 laneの実測と0.5分以内で一致した。交換の後の計算の実行の時間は、Xeon 6975P-Cの速さで27.1分、26.5分、27.1分である。fileは各13件である。最も大きいfile（`pages-temporary-reason.spec.ts` と `pages-loading-layout.spec.ts`）は1つのpartの約3分の1なので、spec fileは分割しない。測定の後に加わった12 test（`pages-access-recheck.spec.ts`）は、そのfileの平均で数えた。表にないspec fileは、file名のSHA-256の先頭1 byteを3で割った余りに1を加えた番号のpartに入る（`pagesWebkitLaneOf`）。表のfileの集合は、台帳のPages区分から `-ssr.spec.ts` のfileを除き、本文に `@webkit` を含むfileだけにした集合と一致させる。`@webkit` のtestを持つPagesのspec fileを加えるPR、名前を変えるPR、消すPRは、同じPRで `PAGES_WEBKIT_SHARDS` も更新する。unit test（`scripts/quality/parallel-webkit-lanes.test.mjs`）が、この一致と、欠けたpart、余分なpart、重複したpart、分ける前の `pages-webkit` laneを判定器が拒むことを確かめる。testのIDと選択、期待値、timeout、retry、workers、traceは変えない。

jobの数と同時実行は次のとおりである（GitHub Actionsのjobの依存からの計算）。

- 全件のrun（`full=true`）のjobは、`LANES` の各laneの `preview-full-run1 (<lane>)` と、`plan`、`static`、`registry-install`、`site-browser`、`preview-full-reuse`、`preview-full-run1`、`preview-full`、`quality-summary` の8件である。前の全件の結果を再利用するrunでは、全laneと `preview-full-run1` がskippedになり、残りの7件だけを実行する。raw失敗のreviewが可能な場合の `preview-full-review`、planが選んだ場合の `skills-package` と `skills-fixtures` がこれに加わる。
- 同時に動くjobの最大は、laneの数に `site-browser` と `registry-install` の2件を加えた数である。`skills-package` と `skills-fixtures` は `plan` だけを待つため、`static` より長く動いた場合はlaneと重なり、さらに2件増える。laneが12だった2026-12-24の時点では、1本のrunで14件（最大16件）、同時に始まる2本のrunで28件である。
- accountのplanはFreeである（2026-12-11の時点）。GitHub-hosted runnerのstandard runnerの同時実行の上限は、Freeではaccountの全repositoryのjobの合計で20 jobである。1本の全件のrunは上限に達しない。2本の全件のrunが同時に始まって28件になると、8件のjobがqueuedで待ち、動いているjobのどれかが終わるまで始まらない（計算。2本のrunには短いjobが6件ある: `ssr` が約5分、`registry-install` が約3–5分、`site-browser` が約13–15分、各2件）。laneを増やすと、1本のrunは短くなるが、同時に動くrunの待ちは増える。他のrepositoryのjobも同じ上限に数える。

測っていないことは次のとおりである（2026-12-14に、下の実測で更新した）。

- PR #55のtestでのworkers 2の失敗率。診断runのtestはee7c1f8のもので、PR #55の変更を含まない。上の失敗の数はee7c1f8のtestの値である。率を求めるための反復は行わない（原因が不明な失敗を解消する目的で正式全件を繰り返さないため）。PR #53のmerge（ced20d7b、2026-12-11T11:56Z）以降の全件のrunは、PR #55のtestをworkers 2で実行しており、その失敗は下の「失敗と限定再現」で1件ずつ調べる。残る危険: 低い頻度で失敗するtestは、全件のrunの失敗として現れるまで見つからない。

分けた前の測定と計算の記録（2026-12-11）は次のとおりである。

- 分けた時点では、EPYC 7763のrunnerでの `pages-chromium` のworkers 2の所要を測っていなかった。診断runの `pages-chromium` の4 jobはEPYC 9V74とXeon 6975P-Cに当たった。Qualityで最長だった `pages-chromium` のjob（2,828秒、run 48604521668）はEPYC 7763だった。EPYC 7763での他のlaneのr（`components-chromium` 0.722、`patterns-chromium-mobile` 0.691）は、同じlaneの他のCPUの値を超えなかった（事実）。EPYC 7763での `pages-chromium` のrが0.8でも、計算の最大は2,846秒（47.4分）である（推測）。

分けた後のQualityの全件のrunでの所要（2026-12-14に測定）は次のとおりである。2026-12-07以降に作成されたrunの最新のattemptで、2026-12-14T05:07:36Z（この記録を加えた603d439のcommitの時刻）までに終わり、successだったlaneのjobの開始から終了までの時間を、GitHubのjobのAPIから求めた。CPUは各laneの `runner-info.json` の値である。

- 事実: `pages-chromium-1` は8 jobで1,027–1,264秒だった（Xeon 6975P-C 4 job、EPYC 9V74 3 job、EPYC 9V45 1 job）。
- 事実: `pages-chromium-2` は9 jobで1,057–1,529秒だった（Xeon 6975P-C 4 job、EPYC 7763 2 job、Xeon Platinum 8573C、EPYC 9V74、EPYC 9V45 各1 job）。EPYC 7763の2 jobは1,500秒（run 49190892273）と1,529秒（run 48754040873）で、9 jobの中で最も長かった。
- 事実: 上の時刻の後に終わったrun 49216543993の `pages-chromium-1`（job 151409873359、EPYC 9V45、2026-12-14T05:24:15Zに終了）は993秒で、上の8 jobの最小（1,027秒）より短かった。
- 事実: EPYC 7763での `pages-chromium-1` は、変更範囲限定のrun 49215379183（PR #68）の `preview-scoped (pages-chromium-1)` のjob 151405405611で1,518秒だった（Playwrightの実行1,427秒、557 testが合格、125 testがskipped）。変更範囲限定のlaneは、全件の同じlaneと同じ選択（682 test）、workers 2、traceで実行する。上の8 jobには全件のrunのjobだけを数えたため、このjobは含まない。
- どれも、上の計算（shard 1は956–1,608秒、shard 2は972–1,623秒）の範囲の中である。

traceは、次のlaneの各1 projectだけを従来と変える。`patterns-chromium-desktop` laneの `desktop` project（desktop Chromium）、`patterns-webkit` laneとすべての `pages-webkit-<n>` laneの `webkit` project（desktop WebKit）である。`scripts/verify/parallel-lane.sh` はこれらのlaneに限って `PREVIEW_TRACE_PROFILE` を設定し（`patterns-chromium-desktop` は `chromium-desktop-noscreencast`、`patterns-webkit` と `pages-webkit-<n>` は `webkit-desktop-noscreencast`）、CLIの `--trace` を渡さない（CLIの `--trace` はprojectごとのtraceを文字列のmodeで置き換えるため）。`preview/playwright.config.ts` は値ごとに対象のprojectを1つだけ決め、そのprojectのtraceから画面フレーム（screencast）を外し、`retain-on-failure`、操作、DOMのスナップショット、ソース、添付を残し、失敗時の独立したPNG（`screenshot: "only-on-failure"`）を保存する。同じlaneの `webkit-mobile`、他のlane、Previewのlane以外のjob、ローカル実行は従来の完全なtrace（`--trace=retain-on-failure`）のままとする。profileはlaneの名前に対応し、全件と変更範囲限定の別を問わない。変更範囲限定の検品（`preview-scoped-lane`）も同じ `parallel-lane.sh` を使うため、`patterns-chromium-desktop`、`patterns-webkit`、`pages-webkit-<n>` laneは全件の同じ名前のlaneと同じprofileで実行し、判定器も同じ値で照合する。configは未知の値（空文字を含む）で読み込みに失敗し、`parallel-lane.sh` は呼び出し側から引き継いだ値を拒否する。判定はlaneごとに、記録の `command.trace`、`report.json` の `config.argv`（これらのlaneは `--trace` を含まず、他のlaneは `--trace=retain-on-failure` で終わる）と `config.metadata.previewTraceProfile`（これらのlaneだけに存在し、laneに対応する固定の値と一致する。別のlaneの値は拒否する）を照合する。テストID、timeout、workers、選択、期待値、retry、skipはこの設定で変えない。根拠はUbuntuでの限定実験だけである。fce0cc5の時点の `data-browsing.spec.ts:1412 [webkit]`（幅ごとに分割する前の1 test。run 48255405963は1 workerで各条件2回、run 48257265630は3 workerの同時3反復を各条件1回）では、画面フレームなしの合格は28.02–28.59秒で、30秒の期限までの余裕は2秒未満（1.41–1.98秒）だった。run 48279724570では、run 48263142177で期限を超えた fce0cc5の時点の `data-browsing.spec.ts:1412 [desktop]`（幅ごとに分割する前の1 test）、`pages-administration-screenshots.spec.ts:37 [webkit]`、`pages-authentication-layout.spec.ts:53 [webkit]` を、3 workerの同時3反復で各条件1回実行した。30秒までの残りは、完全なtraceで2.7–4.4秒、画面フレームなしで6.2–12.2秒だった。いずれも同じtestの同時実行であり、正式laneの負荷（別のtestと同時）とは異なる。profileは09aac78で `patterns-webkit` laneに採用し、f748dcbで3 laneに広げた。2026-12-10T09:04Zの時点で、checkoutがf748dcbを含むQualityの全件のrunは9件（48317807164、48326783209、48352859081、48373273440、48390005816、48410076678、48426530062、48434818013、48450755697）で、どれも3 laneをprofileで実行した（各laneの記録の `command.trace`）。これらのrunの `report.json` にはprofileでの各testの所要が残るが、laneの全件の選択を同じrunnerでprofileと完全なtraceの両方で実行して比べたrunはない（上の限定実験で比べたのは1–3 testである）。WebKitの3 laneをworkers 2で実行したQualityの全件のrun（`patterns-webkit` と `pages-webkit` はprofileを使う）は、同じ時点でrun 48450755697の1件だけである。画面フレームを外したprojectの失敗では、traceに画面の時系列が残らない。失敗の時点の画面は独立したPNG 1枚で、途中の画面の変化はDOMのスナップショットからだけ確認できる。

完全なtraceの所要（2026-12-14に測定）は次のとおりである。診断のrun 49218919972（branch `diag/trace-overhead-71450a7`。71450a7に診断のworkflowだけを加えたもので、mergeしない）の2つのjobが、それぞれ1つのrunnerで `pages-chromium-1` laneの選択（`lane-start` が作った `selection.txt`、projectは `desktop` と `mobile`、workers 2）を、完全なtrace（`--trace=retain-on-failure`）と `--trace=off` で1回ずつ続けて実行した。順序はjobごとに逆にした。`parallel-lane.sh` は使わず、`node node_modules/playwright/cli.js test` を同じ選択、project、workersで直接実行した。時間は、各実行の開始から終了までである。

| job | CPU | 1回目 | 2回目 |
| --- | --- | ---: | ---: |
| off→on | Xeon Platinum 8370C | off 975秒 | 完全なtrace 1,435秒 |
| on→off | EPYC 7763 | 完全なtrace 1,429秒 | off 973秒 |

- 事実: 4回とも終了コード0で、557 testが合格し、125 testがskippedだった。失敗はなく、残ったtraceもなかった（`test-results` は4回とも296 KB）。
- 事実: 実行の時間の比（off/完全なtrace）は、2 jobとも0.68だった。両方のmodeで合格した557 testの所要の合計の比は0.675と0.678だった。testごとの比は、中央値0.680と0.683、10パーセンタイル0.552と0.555、90パーセンタイル0.845と0.828で、testごとに異なる。パーセンタイルは、557 testの比を小さい順に並べ、0から数えた順位 p×556 を四捨五入した位置の値である（所要が0 msのtestは除く規則だが、該当は0件）。線形補間では、10パーセンタイルは0.551と0.554、90パーセンタイルは0.847と0.829になる。
- 事実: 順序を逆にした2つのjobで、同じmodeの時間の差は2–6秒だった。2つのjobはCPUが異なる（Xeon Platinum 8370CとEPYC 7763）ため、この差は順序の影響とCPUの影響を分けていない。
- 計算: この選択では、完全なtraceで実行の時間が約1.47倍（1,435/975、1,429/973）になる。
- 事実: 診断のjobの実行以外のstep（checkout、`npm ci`、browserの導入、`lane-start`、upload）は、jobの時間（2,500秒と2,493秒）から2回の実行の時間を引いて、90秒と91秒だった。EPYC 7763でのQualityの `pages-chromium-1` のjobは、上の変更範囲限定のjob 151405405611で1,518秒だった。そのPlaywrightの実行（1,427秒）は、この診断のEPYC 7763の完全なtraceの実行（1,429秒）と2秒違う。Xeon Platinum 8370CでのQualityの `pages-chromium-1` のjobは測っていない。
- traceは変えない。理由: 完全なtraceは、失敗の時点までの操作、DOMのスナップショット、画面の時系列を残す失敗の証跡であり、`--trace=off` では失敗したtestのtraceが残らない。失敗したtestを再実行してtraceを取る方式は、retry 0の規則と合わず、最初の失敗のtraceも残らない。
- 所有者の判断が必要な選択肢: (a) 他のChromiumのlaneのprojectにも、画面フレームのないprofile（`chromium-desktop-noscreencast` と同じ方式）を使う。完全なtraceに対する短縮の量はこの選択では測っていない（所有者が(a)を選んでいないため）。失敗のtraceから画面の時系列がなくなる。(b) laneの選択を分ける数を増やす。runnerの数とjobの同時実行の数が増える。

WebKitの期限（30秒）に近い2つのtestを2026-12-19に記録し、2026-12-21に所有者の判断で分けた。分ける前の `button.spec.ts:250`（buttonVariants on `<a>` › keyboard focus and navigation）は `components-webkit` laneの `webkit` projectで完全なtraceで、`pages-authentication-layout.spec.ts:53`（screenshots › capture）は `pages-webkit` laneの `webkit` projectで画面フレームのないtraceで実行していた。分けた後のtestも、同じlaneで同じtraceで実行する。所要は各laneの `report.json` の結果の `duration`、CPUは `runner-info.json` の値である。次の3つの「事実」は、分ける前のtestの値である。

- 事実（Item 36の最終報告）: WebKitのlaneをworkers 3で実行した全件のrun 10件（2026-12-09〜12-10）では、`button.spec.ts:250` [webkit] が6 run、`pages-authentication-layout.spec.ts:53` [webkit] が4 runで期限を超えた。workers 2で実行した全件のrun 12件（2026-12-10〜12-11）では、2つのtestとも失敗は0件だった。合格の最大は、前者が28,098ミリ秒（期限の94%、run 48730528889、EPYC 7763）、後者が26,148ミリ秒（87%、run 48793556411、EPYC 7763）だった。後者は、EPYC 7763の3 runで85–87%、Xeon 6975P-CとEPYC 9V45の6 runで60–65%だった。
- 事実: v0.1.1の後の4 run（48795095397、49190892273、49198518588のattempt 1、49211033534。2026-12-11〜12-14）では、`button.spec.ts:250` [webkit] が15,097–25,745ミリ秒（50–86%）、`pages-authentication-layout.spec.ts:53` [webkit] が16,928–23,884ミリ秒（56–80%。最大は79.6%）だった。2つのlaneで期限の80%以上で合格した結果は、`button.spec.ts:250` [webkit] の1件（86%、Xeon Platinum 8573C）だけだった。この8 jobはEPYC 7763に当たっていない。
- 事実: 2026-12-17T08:01Zから2026-12-18T17:50Zに作られたmainへのpushのQualityのrunのうち、全件の `components-webkit` と `pages-webkit` のlaneのartifactがある25 run（50006038772〜50353783778）では、2つのtestは25 runとも合格した。`button.spec.ts:250` [webkit] は9,791–21,971ミリ秒（33–73%）だった（2026-12-14までのrunより短い原因は調べていない。この25 runの間、`button.spec.ts` は2026-12-09T18:10Zのcommit 6992b50cから変わっていなかった）。`pages-authentication-layout.spec.ts:53` [webkit] は17,475–26,517ミリ秒（58–88%）で、80%以上は4 run（EPYC 7763の3 runで85–88%、Xeon Platinum 8573Cの1 runで83%）だった。この2つのlaneで、ほかに期限の80%以上で合格したtestはなかった。
- 所有者の判断（2026-12-21）: 記録の時点の3つの選択肢のうち、(a) `button.spec.ts:250` を、リンクの直前の要素から始めるtestと、先頭からの到達を確かめるtestに分ける案と、(b) `pages-authentication-layout.spec.ts:53` を画面の流れごとのtestに分ける案を選んだ。(c) `components-webkit` laneの `webkit` projectにも `webkit-desktop-noscreencast` を使う案は選ばず、期限（30秒）も延ばさない。workers、trace、laneも変えていない。
- (a) `button.spec.ts` の1 testを2 testにした。「keyboard focus and navigation from the element before the link」は、リンクの直前のフォーカスできる要素（「面の上の補助操作」のOutlineのbutton、`outline-on-muted`）にfocusを置き、Tab（WebKitではOption+Tab）を1回押して、リンクにfocusが移ること、focus ringの太さ（2px）と色（`--ring`）、Enterで `#/button?from=link` に移ることを確かめる。2つの間にフォーカスできる要素が加わると、1回では届かず、このtestが失敗する。「keyboard: Tab from the top of the page reaches the link」は、分ける前と同じく、ページの先頭から押してリンクにfocusが届くことを確かめる。押す回数の上限と、押すたびの確かめ方は分ける前と同じである。focus ringとEnterは、前のtestだけが確かめる。
- (b) `pages-authentication-layout.spec.ts` の1 testを、画面の流れごとの4 test（「capture: Sign In …」「capture: Sign Up …」「capture: Account Recovery …」「capture: Initial Setup …」）にした。各testの操作、断言、撮影するfileは、分ける前の対応する部分と同じで、順序も同じである。分ける前も、流れごとに `openAuth` で文書を読み込み直して始めていた。模擬のバックエンドは状態を保存しないため、流れの間で引き継ぐ状態はなかった。
- testのIDが変わったため、上の値とは同じIDで比べられない。台帳はspec file単位のため変わらない。Playwrightの列挙は8,954から8,970 IDになった（Components 2,042から2,046、Pages 2,676から2,688）。laneでは、`components-chromium` と `components-webkit` が2 IDずつ、`pages-chromium-1` と `pages-webkit` が6 IDずつ増えた。
- 事実（ローカル、2026-12-21、macOS、Apple M1、共有ロックの中）: 分ける前のtest（同じ内容の複製）と分けた後のtestを、同じPlaywrightの実行で、各laneと同じtraceとworkers 2で、各5回実行した。すべて合格した。`webkit` projectの所要の範囲（期限に対する最大の割合）は、分ける前の `button.spec.ts:250` が3,045–3,502ミリ秒（12%）、「from the element before the link」が1,529–2,056ミリ秒（7%）、「Tab from the top of the page reaches the link」が2,325–3,288ミリ秒（11%）だった。分ける前の `pages-authentication-layout.spec.ts:53` が9,650–10,096ミリ秒（34%）、Sign Inが2,636–3,084ミリ秒（10%）、Sign Upが2,839–2,936ミリ秒（10%）、Account Recoveryが2,403–2,520ミリ秒（8%）、Initial Setupが3,615–3,759ミリ秒（13%）だった。ローカルの中央値は、上のCIの値の範囲に対して、分ける前の `button.spec.ts:250` で0.11–0.32倍、`pages-authentication-layout.spec.ts:53` で0.37–0.58倍である。
- 事実（CI、PR #130のQuality run 50725380982、head a80de12b、2026-12-21）: 分けた後の6 testは、4 projectとも合格した。`webkit` projectの所要は、`components-webkit`（Xeon 6975P-C）で「from the element before the link」が9,165ミリ秒（31%）、「Tab from the top of the page reaches the link」が12,679ミリ秒（42%）、`pages-webkit`（EPYC 9V45）でSign Inが4,616ミリ秒（15%）、Sign Upが5,142ミリ秒（17%）、Account Recoveryが4,641ミリ秒（15%）、Initial Setupが6,615ミリ秒（22%）だった。上の25 runのうち同じCPUのrunでは、分ける前の `button.spec.ts:250` [webkit]（Xeon 6975P-C、9 run）が11,803–21,971ミリ秒（中央値16,184ミリ秒）、`pages-authentication-layout.spec.ts:53` [webkit]（EPYC 9V45、3 run）が17,475–19,432ミリ秒だった。
- 事実: 上の25 runのすべてで、分ける前の `button.spec.ts:250` [webkit] は、`components-webkit` laneの2つのworkerの一方の最初のtestだった（`button.spec.ts` で `@webkit` の付いたtestは、このtestだけだった）。もう一方のworkerの最初のtest（`advanced.spec.ts:98` [webkit]）は3,208–9,602ミリ秒だった。run 50725380982では、最初のtestになった「from the element before the link」[webkit] が9,165ミリ秒、もう一方のworkerの最初のtest（`advanced.spec.ts:98` の combobox）が9,306ミリ秒で、そのworkerの次の同じ形のtest（multi-select）は2,837ミリ秒だった。laneの途中で始まった `webkit-mobile` のworkerの最初のtestだった「from the element before the link」[webkit-mobile] は2,702ミリ秒だった。
- 推測: laneの始めの最初のtestには、browserの起動とVite（Previewの開発サーバー）の最初の読み込みの所要が含まれる。分ける前の `button.spec.ts:250` [webkit] の所要にはこの分が含まれていた。分けた後は「from the element before the link」[webkit] がこの分を含み、「Tab from the top of the page reaches the link」[webkit] は含まない。画面の流れごとのtestの最大（Initial Setup）は、EPYC 9V45で分ける前の0.34–0.38倍だった。同じ比であれば、分ける前の最大（26,517ミリ秒、88%、EPYC 7763）のrunnerでも約10秒（約34%）になる。
- 残る危険: 「Tab from the top of the page reaches the link」[webkit] は、分ける前と同じ回数を押す。run 50725380982では42%で、同じCPUの分ける前の中央値の0.78倍だった（1 runの値）。分ける前の最大（28,098ミリ秒、94%）を記録したEPYC 7763のrunnerでの値は、まだ測っていない。Previewの上部の一覧の項目が増えると、押す回数と所要も増える。「from the element before the link」[webkit] は、laneの始めの所要を含む（このrunで31%）。どちらかが期限を超えると、`components-webkit` laneと全件のrunが失敗する。
- 変更（2026-12-25）: 期限（30秒）に近いtestのうち2種類で、device pixel ratioを1にした。(1) `pages-loading-layout.spec.ts` の「a region's error is shown while a region above loads…」の幅1280px以上の5つのcase（`webkit-mobile` だけ。元は3）。(2) `button.spec.ts` の「Tab from the top of the page reaches the link」（`webkit` だけ。元は2）。ほかのcaseとprojectの値、trace、期限、期待値、確認の項目、testのIDは変えていない。
- 事実（CI、変更の前）: (1) のうちStrategic Dashboardのcaseは、run 51713230618のEPYC 7763で28.3秒だった。(2) の所要は8.8–22.6秒で、最長はrun 51421397674のXeon Platinum 8573Cだった。(2) の所要は、CPUの種類に対応せずにrunごとに変わる。その理由は分かっていない。
- 事実（ローカル、2026-12-25、CIと同じPlaywrightのLinuxのimage、Apple M1の上のamd64のエミュレーション、完全なtrace、workers 2）: 変更の前と後の所要は、(1) の5つのcaseが40.8–63.2秒と10.7–19.5秒（各2回）、(2) が71.5秒・82.5秒と14.1秒・14.3秒である。変更の前の設定でtraceの画面フレームだけを除くと、(1) のStrategic Dashboardのcaseの中央値は52.7秒から18.2秒に、(2) の中央値は84.8秒から10.5秒になった。エミュレーションの所要は、CIの所要の予測には使えない。
- 推測: CIでも、所要の主な原因は、traceの画面フレームの記録と、高いdevice pixel ratioでの描画である。原因を測ったのは上のエミュレーションのLinuxのimageだけで、合格したCIのtestのtraceは残らないため、CIでは確かめていない。
- 確認の範囲の変化: (1) の5つのcaseは、`webkit-mobile` では、小数の幅の境界線の丸め（WebKitは境界線の幅をdevice pixelの整数に丸める）から生じる高さの不具合を見つけなくなった。0.5pxの境界線の不具合は `webkit`（ratio 2）の同じcaseが見つけ、現在の製品（`registry/` と `preview/`）には小数の幅の境界線はない。
- 残る危険: 変更の後のCIの所要は、まだ測っていない。

正式判定は `scripts/quality/parallel-full-ci.mjs` の `lane-start`、`lane-end`、`aggregate`、`judge` が担当する。`lane-start` は現在のcheckoutで台帳とPlaywright JSON列挙を再計算し、全laneの `selection.json` とPlaywright `--test-list` 用の `selection.txt` を生成する。各IDがちょうど1回だけ対応し、欠落・重複・余分なID・別projectのIDを許容しない。`aggregate` と `judge` は、laneごとの照合に加えて、全laneの保存した `selection.json` を合わせたものが判定するcheckoutの分割とちょうど一致することを確かめる（`fullCoverageProblems`）。2つのlaneが保存した同じID（たとえば `pages-chromium-1` と `pages-chromium-2` の両方にあるID）、どのlaneも保存していないID、分割の外のID、`selection.json` のないlaneは判定の失敗とする。jobの成功表示だけで判定せず、laneの元の終了コード、実行結果、skip、retry、flaky、中断、ログと証跡の完全性を確認する。生の失敗結果は保存したまま、失敗の評価は別の経路で行う。

skipの条件は、ブラウザーを使わずに先に確かめる（`npm run quality:skips`、`scripts/quality/check-skips.mjs`）。`static` のjobと `just ci` が、ほかの手順と同じくworkflowから実行する。このscriptは、`playwright test --list` の全てのtestについて、`preview/tests` の各 `test.skip(条件, "理由")` の条件の値を、正式判定と同じparser（`parallel-skip-source.mjs`）に尋ねる。parserが値を決められない条件が1つでもあれば失敗する。使える条件は、`isMobile`、`browserName`、および `desktop`、`mobile`、`webkit`、`chromium` のproject名との比較とその組み合わせである。別の書き方の条件では、意図のとおりにskipしたtestを正式判定が受け入れず、全laneが終わった後にrunが失敗する（run 52042172429、2026-12-27、9件のskip）。

- 実行時の値で決まる条件は、`RUN_CONDITIONS` にfile、条件、理由を登録する。これらの条件はCIでは偽で、testは実行される。CIで真になった場合は、正式判定がそのskipを拒む。一致するskipのない登録は、この確認の失敗とする。
- 正式判定が受け入れるのは `test.skip(条件, "理由")` だけである。別の名前で呼ぶskipとfixme（`testInfo` の別名、`const { skip } = test`、`test as it`、`base.extend` で作ったtest、`preview/tests` の補助のfileの中の別名、呼び出さない参照）は、この確認の失敗とする。
- この確認が見ないもの: testがskipの前にannotationを加えるか、実行中に条件の値が列挙の時点から変わるか、`preview/tests` の外のfileの中のskip、名前を実行中に決めるskip（`test[name]()`）、`{ skip }` という名前の引数でskipの関数を受け取るtest fileの関数。これらは正式判定だけが見る。

実行時のannotationは次のとおりに判定する。testが実行中に加えるannotation（`test.info().annotations.push(...)` など）は、Playwrightの `--list` の選択には含まれない。判定器（`inspectLane`）は、列挙のannotationが実行結果のannotationの先頭に同じ順序のまま残っていることを確かめ、それより後に加わったannotationは、`scripts/quality/parallel-full-ci.mjs` の `RUNTIME_DIAGNOSTICS` に登録したtypeで、そのtypeのtestが書く形のdescriptionである場合だけ受け入れる（typeは文字列の完全一致で照合する）。登録していないtype、登録したtypeでも形の違うdescription、列挙のannotationの変更・削除・並べ替えは、`test annotations changed` で判定の失敗とする。skipとfixmeは、この登録ではなく実行時のskipの出所の確認で判定する。`preview/tests` に実行時のannotationのtypeを加えるPRは、同じPRで `RUNTIME_DIAGNOSTICS` にそのtypeを登録し、そのtestが書くdescriptionだけを受け入れることをunit testで確かめる。staticのjobが実行するunit test（`scripts/quality/parallel-full-ci.test.mjs` の「every runtime annotation type that preview/tests appends is registered」）は、`preview/tests` と `preview/playwright.config.ts` のsourceから `.annotations` への追加を集める。登録のないtypeがある場合と、typeを文字列のliteralまでたどれない場合（literal、`const`、条件式、同じfileの関数の引数で、その関数をexportせず、呼び出しにだけ使い、そのすべての呼び出しがliteralを渡す場合以外）は失敗するので、`.annotations` への `push` と `unshift` で加えるtypeの登録の漏れは、browserのlaneの前に止まる。このunit testは、`.annotations` を経由しない加え方（`const { annotations } = test.info()`、`test.info()["annotations"]`）、Playwrightが実行時に加えるannotation（`test.slow()`、`test.fail()`）、同じ名前の別の変数（blockの中の `let`、分割代入の引数、`catch` の引数）を指すtypeの名前を確かめない。これらで加えた登録のないtypeは、全件のrunの判定で `test annotations changed` になる。登録しないままでは、testがすべて合格しても全件のrunは判定で失敗する。run 48730528889（2026-12-11、PR #53のhead ba3e37f）では、PR #59の `intl-calls` とPR #60の `select-open`、`select-reopened`、`select-closing` の20件が、この理由で判定の失敗になった。

正式判定の入力と結果は、同一のQuality workflow、run ID、attempt、`github.sha`、checkout SHA/tree、lane識別子に結び付ける。PRの `head_sha` と検品したmerge refの `github.sha` は別のSHAになり得るため、後者を実際のcheckoutと照合する。PRのrunでは、merge commit（`github.sha`）が2つの親を持つcommitであり、第2親がPRのhead SHA、treeがcheckoutのtreeと一致することを確かめる。照合時点のPRのheadがrunのeventのheadと違う場合は受け入れない。PRの照合時点の `merge_commit_sha` との一致は求めない（GitHubがmerge commitを作り直した場合の段落を参照）。第1親はPRの `base.sha` と比べない（base branchが進んだ後も古いtipのまま残ることがあり、run 48326783209 では `base.sha` が09aac78、第1親が1a28c90だった）。代わりに、GitHubの `GET /git/ref/heads/<base.ref>` と `GET /compare/<older>...<newer>` で、`base.sha` が第1親の祖先または同一であり、第1親が照合時点のbase branchのtipの祖先または同一であることを確かめる。`base.ref` が英数字、`.`、`_`、`-`、`/` 以外の文字、`..`、`.` で始まる部分のいずれかを含む場合は、API のパスに入れず、判定をエラーにする。判定に必要なartifact、job、結果がskip・cancel・欠落・重複・破損している場合や、別run/attempt/SHAから持ち込まれた場合は成功にしない（例外は、下の「全件の結果の再利用」の条件をすべて満たし、`preview-full-reuse` が証明を残した場合だけである）。判定スクリプトが出すraw outcomeと最終verdictを区別して保管する。

### browserの導入

`npx playwright install --with-deps` は `scripts/verify/install-browsers.mjs` だけが実行する（下の「導入の制限時間」）。その前に、`node scripts/verify/apt-sources.mjs prune` が、Ubuntu archive以外のapt sourceを `/etc/apt/sources.list.d.unused/` へ移す。全laneと変更範囲限定のlaneでは `scripts/verify/parallel-lane.sh` が `browser-install-start` と `browser-install-end` の間で実行し、`registry-install` と `site-browser` では導入の直前のstepで実行する。

- 事実: GitHubの `ubuntu-24.04` のimageは、Ubuntu archive（`mirror+file:/etc/apt/apt-mirrors.txt`）と `packages.microsoft.com` の2つのsourceを持つ。`apt-get update` は1つのsourceの失敗で終了コード100になり、導入が失敗する。`packages.microsoft.com` のHTTP 403で、run 48795095397（2026-12-11）の `pages-chromium-1` と、run 49198518588（2026-12-14、v0.1.1の公開のpush）のattempt 1の `registry-install` が失敗した。
- 事実: run 48793556411、49190892273、49198518588（attempt 1）の33 jobのlogでは、`apt-get` が取得したpackageはすべてUbuntu archiveのhost（`azure.archive.ubuntu.com`、`us-east-1.ec2.archive.ubuntu.com`、`us-west-2.ec2.archive.ubuntu.com`）からで、`packages.microsoft.com` から取得したのは索引（`InRelease` と3つの `Packages`）だけだった（32 job、各4件。残る1 jobは403で失敗した `registry-install`）。
- scriptは、すべてのURIがUbuntu archive（mirror listのfile、または `archive`、`security`、`ports` の `ubuntu.com` のhost）である `sources.list.d` のfileを残し、他のURIを1つでも含むfileを移す。`/etc/apt/sources.list` は変えない。Ubuntu archiveのURIが1つも残らない場合は移さずに終了コード1で終わり、laneはbrowserの導入の失敗（`browser installation failed: exit 1`）になる。残したfileと移したfileとURIを、job logに1行のJSONで出す。`/etc/apt` がない環境（macOS）では何も変えない。URIのschemeとhostは大文字と小文字を区別せずに比べ、pathは区別する。deb822形式（`.sources`）では、空白かtabで始まる行を前のfieldの続きとして読み、aptが無効にするstanza（`Enabled` の値が、大文字と小文字を区別せずに `no`、`false`、`without`、`off`、`disable` のどれか、または整数の0。aptの `StringToBool` が偽にする値）のURIは数えない（aptが読まないため）。workflowの中でbrowserを導入するstepは、`node scripts/verify/install-browsers.mjs` を使い、同じjobの中でその前にこのscriptを実行する（`apt-sources.test.mjs` が `.github/workflows/` のすべてのfileで、1行の `run:` と `run: |` のblockの両方を確かめる。scriptの実行は、1行の `run:` の値か `run:` のblockの行として数え、YAMLとshellのcomment、`name:` などの他のkeyの中の文字列は数えない）。
- 残る危険: Ubuntu archive自体の失敗や遅さは防げない（進行が止まった導入だけは、下の「導入の制限時間」で終了する）。run 48793556411の `pages-webkit` では、Ubuntu archiveからのpackageの取得が「Fetched 138 MB in 7min 41s (300 kB/s)」で、導入に497.5秒かかった。

#### 導入の制限時間

`node scripts/verify/install-browsers.mjs [--evidence <dir> --lane <lane>] <browser>...` が、進行しない導入を180秒で終了し、1回だけ繰り返す。`parallel-lane.sh`、`registry-install`、`site-browser` が使う。

- 事実: run 51531649604（2026-12-24）の `components-webkit` では、`apt-get update` の最後の出力が08:08:45 UTCで、10:51 UTCにrunを取り消すまで導入が終わらなかった。testは1件も始まっていない。この間、`heartbeat.jsonl` のCPUの使用率は約0.2%、diskの使用量の変化は最大2.1 MBだった。止まった原因は分かっていない。aptの既定の `Acquire::http::Timeout`（30秒）は、この停止を終わらせなかった。
- 測定: 2026-12-22から2026-12-24の54 runの、成功した導入534件。所要（秒）は次のとおりである。

| browser | 件数 | 中央値 | 95% | 最大 |
| --- | --- | --- | --- | --- |
| chromium | 290 | 22.5 | 41.8 | 303.5 |
| webkit | 143 | 39.4 | 91.4 | 2239.7 |
| chromiumとwebkit | 101 | 46.4 | 952.3 | 3260.6 |

- 全体の所要と出力の間隔は、制限に使わない。Ubuntu archiveからの取得が遅いrunでは、成功した導入が3260.6秒かかり、出力のない時間が664.7秒続いた（aptはpackageの取得の開始時にだけ行を出す）。どちらを短く制限しても、成功する導入を終了させる。
- 進行の条件は、導入の出力か、取得先のdirectory（`/var/lib/apt/lists`、`/var/cache/apt/archives`、Playwrightの `playwright-download-*`）のbyte数の変化である。10秒ごとに調べる。byte数を読めない場合は、そのことをlogに1行出し、読めるまでは出力だけを進行とする。180秒は、Ubuntu 24.04のapt 2.8.4が既定の設定で、応答しないserverをあきらめて `Ign` の行を出すまでの時間の最大（containerでの測定。接続を受けて何も返さないserverで61秒、接続できないaddressで31秒）の約3倍で、534件でpackageの取得以外に出力のなかった時間の最大（7.1秒）より長い。
- 終了は、導入のすべての子processへのSIGTERMと、15秒後のSIGKILLで行う。aptは `sudo` の下でrootとして動くため、signalも `sudo` で送る（`timeout` をrunnerのuserで実行しても、rootのprocessにはsignalを送れない）。終了の前に、processの一覧（pid、親、状態、経過時間、command）と、取得先のdirectoryの最後のbyte数をlogに出す（次に止まったときに、止まった箇所を調べるため。引数はbrowser名、aptのpackage名、pathだけで、secretを含まない）。見つけたprocessのどれかが残る場合は繰り返さない。見つけたprocessが1つも残らない場合は `dpkg --configure -a` の後に繰り返す（aptとdpkgのlockはprocessの終了でkernelが解放する）。processは親をたどって見つけるため、調べる前に親が終わったprocessは見つからない。
- 繰り返すのは、この終了の後だけである。errorで終わった導入は繰り返さず、その終了コードを返す。2回とも進行しない場合は終了コード124で、導入が原因でtestを実行していないことをlogに出す。
- 証跡: laneの `events.jsonl` に `browser-install-timeout`（`attempt` は終了した回）と `browser-install-retry`（`attempt` は始める回）を加え、`raw.log` に同じphaseの行を出す。判定器（`laneEvents`）は、4つのphaseの並びか、`browser-install-start` の直後にこの2つが1回ずつある並びだけを受け入れる。`full-reuse.mjs` は判定の結果だけを読み、eventsを読まない。
- 残る危険: 少しずつでも進行する導入には制限がなく、jobの制限時間だけが適用される。

browserの導入をcacheしない。上の33 jobで、Playwrightのbrowserの取得（最初の `Downloading` から最後の `downloaded to` まで）は1 jobあたり3.2–11.9秒で、導入の全体は13.2–53.2秒（上の497.5秒の1 jobを除く）だった。残りはaptのpackageの更新と導入である。browserのcacheで減るのは取得の部分だけで、aptのpackageは減らない。cacheの復元にも時間がかかる（測っていない。cacheで減る時間は多くても取得の3.2–11.9秒であり、cacheしないと決めたため、復元の時間は判断を変えない）。時間は、各jobのlogの `PHASE <lane> browser-install-start` と `browser-install-end`（`registry-install` と `site-browser` ではstepの境界）の時刻から求めた。

### Registryの導入の検品（registry-install）

`registry-install`（`scripts/quality/install-candidate.mjs`）は、公式サイトのGet Startedに書いた導入の手順を実行する。手順は、Get Startedのページ（日本語と英語）の番号付きの一覧（`<ol class="docs-steps">`）のcode blockから読む（`scripts/quality/install-steps.mjs`。site の `install-docs.spec.ts` も同じ関数で読む）。2つの言語の手順が違う場合、手順が4つでない場合、手順の形（1：`npx shadcn@<manifestのcli> init … -n <名前> …` と `cd <名前>`、2：`npx shadcn@<cli> registry add "@<namespace>=https://…/{name}.json"`、3：`npx shadcn@<cli> add @<namespace>/<item>`、4：global CSS）が違う場合は、手順を実行する前に失敗する。

候補の検品（`QUALITY_INSTALL_MODE=candidate`。PRと `main` のpushのrequired check。手順はjobが `npm run site:build` でbuildしたページから読む）：

- 新しいプロジェクト：手順1から3を1つのshell（`docs-steps.sh`）で表示のとおりに実行し、手順4のCSSを `src/index.css` に書く。手順2のRegistryのURLだけを、公開前の候補を配る手元のserverのURLに置き換える。
- 手順1から3と既存のプロジェクトの `shadcn init` が読む外部の入力のうち、次の3つを `scripts/quality/shadcn-pin/` の1組の記録（`pin.json` と、応答ごとの `<SHA-256>.body`）で固定する。3つは同じ記録の操作で書き、同じPRで一緒に更新する。
  - template：手順1が写すshadcnのtemplateの、upstream（`https://github.com/shadcn-ui/ui.git`）のcommitと、そのcommitの `templates/` のtree（`template.tree`。`git rev-parse <commit>:templates`）。jobはそのcommitをcloneし、`templates/` を `SHADCN_TEMPLATE_DIR` で渡す。shadcn CLI 4.23.1は、`SHADCN_TEMPLATE_DIR` がない場合、実行の時点の既定のbranchをcloneする。
  - `https://ui.shadcn.com` の応答：shadcn CLI 4.23.1は、initの応答（`/init?…`。導入する依存に `shadcn@latest` を含む）、style、color、item（`/r/…`）を `REGISTRY_URL`（既定は `https://ui.shadcn.com/r`）から読む。jobは `REGISTRY_URL` を手元のserverの `/shadcn/r` にし、記録した応答（status、Content-Type、body）を返す。記録にない要求にはHTTP 404を返し、jobは失敗する（`ui.shadcn.com requests without a recorded copy`）。
  - npmの `before`（`npm_config_before`）：記録の時刻。npmは、versionの範囲とdist-tag（`latest` など）を、この時刻より前に公開されたversionに解決する。templateの `package.json` の依存はversionの範囲で、lockfileはない。
- 固定しないもの：npmのpackageの文書とtarballは、実行の時点のnpmの登録（`https://registry.npmjs.org`）から取得する。解決したversionが登録から取り消される（unpublish）と、jobは失敗する。`npx shadcn@4.23.1`、`npm create vite@9.4.0`、`create-next-app@16.5.0` のpackageも同じである。`before` の時刻より後に公開されたversionを必要とする変更（たとえば、アイテムの依存を新しいversionに上げる変更）では、npmが解決できずjobが失敗する。その場合は記録を更新する。Next.jsのプロジェクトの `npm run build`（`next build`）は、`create-next-app@16.5.0` が作る `app/layout.tsx` が `next/font/google` から読み込むfont（GeistとGeist Mono）のCSS（`https://fonts.googleapis.com/css2?…`）と、そのCSSが示すfont fileを、実行の時点のGoogle Fontsから取得する。next 16.5.0は、production buildで取得に失敗すると例外を投げるため、Google Fontsに接続できない場合はjobが失敗する。jobはfontのbyteを確かめない。
- `pin.json` は、templateが完全なcommitであること、`templates/` のtreeが完全なSHAであること、npmの `before` とtemplateを読んだ時刻が記録の時刻より後でないこと、記録の時刻が未来でないこと、応答があること、各bodyのSHA-256がfile名と同じであること、3つのプロジェクトのshadcnのversionがあることを、手順を実行する前に確かめ、違えば失敗する。templateをcloneした後、そのcommitのcommitterの時刻が、記録がtemplateを読んだ時刻（`templateRead`）より後なら失敗する（commitだけを後のcommitに変えた記録を止める）。また、cloneした `templates/` のtreeが記録した `template.tree` と違えば失敗する（commitだけを、`templates/` の違う前または後のcommitに変えた記録を止める）。commitとtreeを一緒に変えた記録は検出せず、記録の更新のreviewで確かめる。jobの環境に `SHADCN_TEMPLATE_DIR`、`SHADCN_GITHUB_URL`、`REGISTRY_URL`、`npm_config_before`、`NPM_CONFIG_BEFORE` のどれかがあれば失敗する。
- 3つのプロジェクトの `shadcn`、`vite`、`tailwindcss`、`react`、`typescript` の導入されたversionを、`pin.json` の `installed`（記録の時に導入されたversion）と比べる。shadcnが違えば失敗する（initの応答は `shadcn@latest` を導入するため、違いは応答かnpmの解決が記録と違うことを示す）。他の違いは失敗にせず、job summaryの表と1行に出す。
- 記録の更新：手元で `QUALITY_SHADCN_RECORD=1 npm run quality:install-candidate` を実行する（GitHub Actionsの中では失敗する）。upstreamの `HEAD` を `git ls-remote` で読み、その後の時刻を記録の時刻とnpmの `before` にし、CLIが読んだ `https://ui.shadcn.com` の応答を中継して記録し、そのcommitをcloneした `templates/` のtreeと導入されたversionを記録して、`scripts/quality/shadcn-pin/` を書き直す。記録の間に同じ要求の応答が変わると失敗する。更新は書き直した1組を含むPRで行い、そのPRのjobとreviewを経る。
- 既存のViteのプロジェクト（`npm create vite@9.4.0`、Tailwind CSS 4.3.5、`shadcn init -t vite`）と、既存のNext.jsのプロジェクト（`create-next-app@16.5.0` の `--no-src-dir`、`shadcn init -t next`）：手順2と3を実行し（`vite-steps.sh`、`next-steps.sh`）、手順4の既存のプロジェクトの指示（shadcnが生成した `:root`、`.dark`、`@theme inline` を削除し、`theme.css` をglobal CSSからの相対pathで `@import` する）を `src/index.css` と `app/globals.css` に適用する。3つのblockのどれかがない場合は失敗する。
- `theme.css` のpath：手順4の文は、Next.jsの `app/globals.css` からの `theme.css` のpathを示す。jobはこのpathをページから読み（日本語と英語が同じでなければ失敗する）、`docs/web/registry-gallery/get-started.md` の手順4の文のpathと比べ、Next.jsのプロジェクトでCLIが `theme.css` を置いた場所への `app/globals.css` からの相対path（`path.relative`）と比べて、そのpathで `app/globals.css` に `@import` する。新しいプロジェクトと既存のViteのプロジェクトでは、手順4のCSSの `theme.css` のpathを、`src/index.css` からの相対pathと比べる。どれかが違えば失敗する。
- 手順4のCSSに `@import "shadcn/tailwind.css";` がない場合は、手順を実行する前に失敗する。このfileはshadcnのvariant（`data-checked:` などの9個）、keyframe、utilityを定義する。ない場合もbuildは失敗せず、Tailwindの組み込みの `data-checked:`（`[data-checked]` だけに一致する）が使われる。
- 3つのプロジェクトで、86のアイテムを追加し、fileの置き場所（`src/` のないプロジェクトでは `src/` を除いたpath）、`THIRD_PARTY_NOTICES.md` のbyte、npmのtarballの出所とSRI、`npm run build`、browserでの操作を確かめる（Next.jsは、serverのHTMLとJavaScriptを止めたDOMも確かめる）。
- `plan` は、`registry/`、`site/scripts/postbuild.mjs` に加えて、手順の元の `site/content/pages.json` と、手順をHTMLにする `site/src/docs.tsx`、手順4のpathを比べる `docs/web/registry-gallery/get-started.md` の変更でも `registry-install` を実行する。

公開の後の検品（`QUALITY_INSTALL_MODE=published`。公開の後に手で実行する。`docs/web/registry-gallery/release-preparation.md`）：手順を公開のページ（`https://issei51.github.io/flow-design/<locale>/docs/get-started/`）から読み、手順1を表示のとおりに、その時点のupstreamのtemplateで実行する。手順1の前と後に `git ls-remote` でupstreamの `HEAD` のcommitと時刻を記録する（`versions.json` の `template`。前と後が同じなら、そのcommitがtemplateのcommitである）。Next.jsのプロジェクトは、手順2のURLを版を固定したURL（`/r/<版>/{name}.json`）に置き換えて登録する。`https://ui.shadcn.com` の応答とnpmの解決は実行の時点のもので、記録は使わない。導入された5つのpackageのversionを `versions.json` の `projects` とjob summaryに残し、記録との違いを出す（失敗にはしない）。

artifact `registry-install-<run>` には、各commandのlog、3つのshellのscript、読んだGet Startedのページ（`get-started-<locale>.html`）、`versions.json`（templateのcommit、ページのSHA-256、手順、各段階の秒数、3つのプロジェクトの5つのpackageのversion、記録の組の時刻と `https://ui.shadcn.com` の要求の数）、各プロジェクトの `package.json`、`package-lock.json`、`components.json`（`projects/<docs|vite|next>/`）、browserのscreenshotを残す。

### 通常の証跡保存

各laneは成功時も失敗時も、run ID・attempt・lane識別子付きのartifactとして `selection.json`、`selection.txt`、`lane-start.json`、`lane-end.json`、`events.jsonl`、`heartbeat.jsonl`、`runtime-versions.json`、`raw.log`、`log-summary.json`、`run-exit-code`、`report.json`、WebKitのtestが失敗した場合の `webkit-records/`（[失敗と限定再現](#失敗と限定再現)）とPlaywrightの `test-results/` を保存する。`runtime-versions.json` はbrowser導入後に実際に起動したChromium/WebKitの版と導入済みPlaywright/Viteの版を記録する。`runner-info.json` は `lane-start` の最初（browser導入とtestの前）に取得したrunnerの実行環境で、CPUの型式（`lscpu`、`/proc/cpuinfo`、Nodeの `os.cpus()` の順）、論理CPU数と `nproc`、cgroupのCPU上限（`/sys/fs/cgroup/cpu.max`）、メモリ量（`/proc/meminfo`）、OS（`/etc/os-release`、kernel）、runnerの名前・OS・arch・image（`RUNNER_*`、`ImageOS`、`ImageVersion`）、DMIのvendorと製品名（`/sys/class/dmi/id`）、hostのproviderとregionを記録する。providerとregionは、runnerがjob logの冒頭に出す「Runner Image Provisioner」の `Cloud` と `Region` を、runnerのroot（`bin/Runner.Worker` の上のdirectory）の `.setup_info` から読む。GitHub-hosted runnerでは、Quality run 48390005816、48410076678、48426530062、48434818013、48450755697の各8 lane（当時の構成。計40 lane）で、このファイルからproviderとregionを読めた。読めない項目は `null` にし、`errors` に項目名と理由を残す。取得と書き込みの失敗で `lane-start` は失敗しない。環境変数は名前を指定して読み、全体は保存しない。後段の `aggregate` と `judge` は同一attemptのGitHub artifact ID、digest、取得したZIPの実バイトを照合してから展開する。uploadの失敗、必要ファイルの欠落、digest不一致、実測版と固定依存・browser metadataの不一致は判定の失敗とする。

- 対象のcheckout SHA/tree、前後のclean状態、workflow/run/attempt、job/lane、project、workers、コマンド、開始・終了時刻と元の終了コード。
- Playwrightの列挙と選択、機械可読の実行結果、標準出力と標準エラーの生ログ、判定に使ったID集合。consoleへの表示とファイルへの保存を両立し、ログ保存のために元の終了コードを変えない。
- Node.js、npm、Playwright、Vite、Chromium/WebKit、runner imageの版、lockfile、台帳、config等の入力digest。artifactのファイルdigest、GitHub artifact ID/digest、取得したZIPのdigest。
- 失敗時に生成されたtrace、screenshot、個別診断。存在しなかったものは欠落として記録し、生成されたことにしない。無進捗とjobのtimeoutを区別するため、最後のテスト進捗時刻とrunnerの診断を保存する。

### GitHubのAPIとartifactの取得の再試行

`scripts/quality/github-artifact.mjs` の `githubRequest` は、GitHubのREST APIへの1つの要求を、HTTP 5xxとネットワークの誤りのときに、2秒と8秒の間隔で2回まで再試行する（合計3回）。ネットワークの誤りは、fetchが `TypeError` の `fetch failed` か `terminated` に `cause.code` を付けて報告する誤り（接続の拒否や切断、DNSの名前解決の失敗、TLSの失敗、bodyの途中の切断、undiciのheadersの待ち時間とbodyの受信の間隔の上限（各300秒）の超過）と、各回の制限時間の超過である。再試行ごとに、要求、誤り、何回目か、待つ時間をstderrに1行出す（`GitHub request <要求> failed with <誤り>; retry <n> of 2 in <ms> ms`）。制限時間の超過は、headersが届く前なら `no response within <ms> ms`、headersが届いた後でbodyが終わらなければ `no complete response body within <ms> ms (the headers arrived)` と書く。4xxなどほかのstatus、完全なbodyの不正なJSON、不正なURLは再試行しない。3回目も5xxの場合は呼び出し元がそのstatusで失敗し、ネットワークの誤りの場合は `failed after 3 attempts` の誤りになる。再試行は同じ要求を繰り返すだけで、確かめる内容（artifactのID、名前、大きさ、ZIPのSHA-256、run、attempt、SHA）は変えない。

各回は、bodyの読み取りを含めて制限時間で打ち切る。既定は、APIの読み取りが30秒（`REQUEST_TIMEOUT_MS`。GitHubは処理に10秒を超えるREST APIの要求を打ち切る）、artifactのZIPの取得（APIのredirectの先のstorageからの取得を含む）が90秒に一覧の大きさ1,000 byteあたり1 msを足した時間（1 MBあたり1秒。`downloadTimeoutMs`）である。応答のない要求は、APIの読み取りでは30秒×3回と待ち10秒の100秒、ZIPの取得では280秒と大きさ1 MBあたり3秒（2026-12-18のrun 50216255887で最大のlane artifact 2.4 MBでは約287秒）で失敗する。制限時間は、再試行によって応答のない要求の失敗までの時間が長くならないように置く。制限時間がなければ、各回はundiciのheadersの待ち時間（300秒）で終わり、3回で約15分になる（再試行のなかったPR #116の前は300秒）。呼び出し元が期限（`deadline`）を渡した場合は、各回を期限で打ち切り、期限を過ぎる再試行はせず、`RequestDeadlineError` で終わる。

- artifactのZIPの取得（`verifiedArtifact`）。`preview-full` の判定器、`preview-full-run1` の集約、`preview-scoped` の判定器、`preview-full-reuse` の検索と判定器、date-onlyの確認と判定器、plan stepの基点の判定が使う。date-onlyでは、APIのredirectの先（storage）への要求にtokenを送らず、同じ制限時間で打ち切る（`release-date-integration-fixture.mjs` の `artifactFetchWithoutCredentialForward`）。
- `scripts/quality/parallel-full-ci.mjs` の `aggregate`、`judge`、`scoped-judge` のAPIの読み取り（`getJson`）。
- `scripts/quality/full-reuse.mjs` の `search` と `judge` のAPIの読み取り（`getJson`）と、検索の前後の残りの要求の数の読み取り（`GET /rate_limit`。読めなければ不明として扱う）。検索では、再試行の1回を要求の上限（150件）の1件として数え、検索のすべての要求を検索の開始から240秒で打ち切る（下の「全件の結果の再利用」）。
- date-onlyの確認（plan job）と判定器（`preview-full`）のAPIの読み取り（`scripts/quality/release-date-integration-fixture.mjs` の `githubGet`。redirectは誤りにする）。
- plan stepの基点の判定のAPIの読み取り（`scripts/quality/plan-base.mjs` の `githubGet`）。plan stepでは、artifactの取得も各回を30秒で打ち切る。

`scripts/quality/preview-full-ci.mjs` の判定器（`judge`）のAPIの読み取り（`get`）は再試行しない。このcommandはどのworkflowも実行しない（Qualityが実行する判定器は `parallel-full-ci.mjs judge`、`full-reuse.mjs judge`、`date-only-ci.mjs judge` である）。

### 変更範囲限定の検品（preview-scoped）

`full=false` で `preview=true` のPRでは、`preview-scoped-lane`（表示名 `preview-scoped (<lane>)`）が `scoped_lanes` のlaneだけを並列の別runnerで実行する。stepsは `preview-full-lane` と同一で、異なるのはjob名、証跡ディレクトリ（`$RUNNER_TEMP/preview-scoped-<lane>`）、artifact名（`preview-scoped-<run>-<attempt>-<lane>`）だけである。`lane-start` は全件と同じ列挙と分割から選択を作るため、各laneの `selection.json` と `selection.txt` は同じcheckoutの全件時の同じlaneと一致する。project、workers、trace、`--test-list`、証跡ファイルも全件のlaneと同じである。

既存のcheck名 `preview-scoped` のjobは `parallel-full-ci.mjs scoped-judge` を実行し、ブラウザを起動せずに次を照合する。いずれかが成り立たなければ `verdict.json`（artifact `preview-scoped-<run>-<attempt>-verdict`）に理由を記録して失敗する。

- `plan` の `scoped_lanes` が `preview_groups` の区分に属するlaneの一覧と一致する。
- 同じattemptの `preview-scoped (<lane>)` jobとartifactが計画したlaneと過不足なく1件ずつある（余分なlane、欠けたlane、同じlaneの重複、skippedのmatrixは失敗）。
- 各laneの原票を全件のlaneと同じ `inspectLane` で検査する（選択と実行のID、same-project列挙、終了コード、skip、retry、flaky、ログ、実測版、job名と証跡パス）。
- 実行したlaneの `selection.json` の和集合が、計画した区分のnpm scriptによる列挙と一致し、各IDが1回だけ現れる。
- テストの失敗が1件でもあれば失敗する（変更範囲限定の検品に保護reviewの経路はない）。

`quality-summary` は、変更範囲限定の検品では `preview-scoped-lane` と `preview-scoped` のsuccessに加えて、`plan` の `scoped_lanes`、`preview-scoped` の出力 `lanes`（判定器が原票の検査を行ったlane。合否を問わない。判定器が例外で中断したときは `[]`）、`preview_groups` から求めたlaneの一覧の3つが一致することを要求する。それ以外の範囲では両jobのskippedと `scoped_lanes=[]` を要求する。全件の `preview-full-lane`、`preview-full-run1`、`preview-full-review`、`preview-full` の条件と判定は変更しない。

変更範囲限定の検品を再実行するときは、GitHub Actionsの「Re-run all jobs」を使う。判定器は、自分と同じattemptのjob一覧（`/actions/runs/<run>/attempts/<attempt>/jobs`）にある `preview-scoped (<lane>)` jobと、同じattempt番号の名前のartifact（`preview-scoped-<run>-<attempt>-<lane>`）だけを照合する。「Re-run failed jobs」では、前のattemptで成功したlaneのjobは再実行されない。そのため、そのlaneについては、新しいattemptの名前のartifactがない、またはlane jobの照合でattemptが一致しない（job一覧にそのlaneのjobがない場合を含む）。どちらの場合も判定器は例外で中断し、`verdict.json` に `decision: "error"` を記録して失敗する。GitHubが「Re-run failed jobs」のattemptのjob一覧に再実行しなかったjobをどう載せるかによって、どちらの照合で中断するかは変わるが、失敗になることは変わらない。この挙動はコードから判断したもので、GitHub上では確認していない。

PRのrunの途中でbase branchが進むと、GitHubはPRのmerge commit（`merge_commit_sha`）を新しいtipの上に作り直す（作り直す時点は確認していない）。PRがbase branchと衝突するようになると `merge_commit_sha` は `null` になる。runの再実行は元のeventと同じ `GITHUB_SHA` を使い、判定のjobは `ref: ${{ github.sha }}` でcheckoutするので、判定器が照合するのは作り直される前のmerge commitである。`preview-scoped`、`preview-full-run1`、`preview-full` は、runの `github.sha` がPRの照合時点の `merge_commit_sha` と違っても（`null` を含む）、上の段落のほかの照合がすべて通れば、そのrunのmerge commitを受け入れる（`preview-full-ci.mjs` の `checkoutIdentity`）。判定の記録（`verdict.json`、`raw-verdict.json`）の `pullRequestMerge` には、検品したmerge commit（`mergeCommit`）、そのtree（`tree`）、第1親（`testedBase`）、第2親（`head`）、判定器が読んだ時点のPRの `base.sha`（`prBase`。runの `pull_requests` は読んだ時点で計算されるため、eventの時点のbaseとは限らない）、照合時点の `merge_commit_sha`（`currentMergeCommit`。40桁のSHAでなければ `null`）、`superseded` を記録する。main pushのrunでは `null` で、判定器が例外で中断した記録にはこのfieldがない。`superseded: true` は、検品したmerge commitがPRの現在のmerge commitであることを判定器が確かめられなかったことを示す（`merge_commit_sha` が違う場合と、`null` の場合。GitHubがmerge commitを計算している間の一時的な `null` を含む）。`superseded: true` の結果は、同じtreeのrunにだけ再利用する（下の「全件の結果の再利用」）。保護されたEnvironmentの審査の経路（`parallel-review.mjs` の `parallelReviewProblems`）は照合時点の `merge_commit_sha` との一致を求めるため、`superseded` のrunの失敗は審査で合格にならない。

`aggregate` は全laneの原票を検査し、`raw-verdict.json` に `schemaVersion: 2`、`decision: "raw"`、`verdict`、`reviewEligible`、`failedTests`、`lanes`、run ID・attempt・SHA・tree、`pullRequestMerge` を記録する。`aggregate`、`judge`、`scoped-judge` は、laneごとの `runner-info.json` の値（CPUの型式、論理CPU数、`nproc`、メモリ量、provider、region、runnerの名前、image）を `runnerEnvironments.lanes` に並べ、laneの間で2つ以上の値がある項目を `runnerEnvironments.differs`、値のないlaneを `runnerEnvironments.unknown` に記録し、同じ一覧を表にしてjob summaryに出す。表の「not captured」列は記録のあるlaneの `errors` の項目名、「record problems」列はlaneの `problems` で、記録のあるlaneの形式の不一致もここに出る。job summaryへの追記に失敗した場合はその旨を出力し、終了コードと判定は変えない。この一覧は合否の判定に使わない（`usedForVerdict: false`）。`runner-info.json` の欠落、JSONでない内容、形式の不一致は一覧の `problems` に記録し、判定の理由にはしない。`judge` は再取得した原票とGitHubのjob・承認記録を評価し、`verdict.json` に `decision: "raw-pass"`、`"evaluated-failures"`、`"raw-invalid"`、`"review-rejected"` または `"error"` を記録する。`rawOutcome` と最終 `verdict` は別の値であり得る。再実行のartifactは新しいattemptの証跡である。古いattemptのファイルを新しいattemptへ混ぜない。token、認証header、cookie、全環境変数、機密を含むtraceを無確認でartifactに載せない。

### 全件の結果の再利用（preview-full-reuse）

2026-12-14の所有者の規則により、内容と検品の条件が同一であることを証明できるcommitでは、全件の全laneを実行せず、前に受理された全件の結果を再利用する。再利用には同一である証拠が必要であり、振る舞いを変え得るものはもう一度検品し、検品の範囲は減らさない。

`plan` が `full=true` を選び、`date_only` でない場合、job `preview-full-reuse` が `static` と並行して元（source）を探す（`scripts/quality/full-reuse.mjs` の `search`、`builds`、`decide`）。出力 `reuse` が `true` の場合は、全lane、`preview-full-run1`、`preview-full-review` がskippedになり、`preview-full` が再利用を判定する（`full-reuse.mjs judge`、`decision: "reused-full"`）。再利用するのは全件の全laneだけで、`static`、`site-browser`、`registry-install`、`skills-package`、`skills-fixtures`、`preview-scoped` は毎回実行する。Pagesの公開の条件（`publication-gate.mjs`）は変わらない。

元にするのは、次をすべて満たすQualityのrunである。検索は、30日以内（GitHubがrunの再実行を受け付ける期間）に作成されたrunを一覧し、そのうち最後の状態の変化（`updated_at`）が7日以内（artifactの保存期間）のrunを新しい順に最大30件調べ、最初に満たしたrunを元にする。

- このrepositoryの `.github/workflows/quality.yml` のrunで、forkのPRではない。このrunが `main` へのpushなら、元は `main` へのpushのrunに限る。このrunがPRのrunなら、PRのrunも元にできる（下の信頼の境界）。
- 状態がcompletedで、最新のattemptの `preview-full` jobがsuccessである。
- その判定（artifact `preview-full-<run>-<attempt>-verdict`。GitHubのartifact IDとZIPのSHA-256で認証する）が `verdict: "pass"`、`decision: "raw-pass"` で、全laneのすべてのtestが合格している。`evaluated-failures` と `reused-full` は元にしない。
- 判定が記録する全laneのartifact（`preview-full-<run>-<attempt>-<lane>`）が、元のrunのartifactの一覧に1件ずつ、判定と同じIDとdigestで、保存期限の内にある。
- 判定のattemptより後のattemptに、laneかraw集約（`raw-verdict`）のartifactがない。そのattemptの判定が削除された場合に、前のattemptの合格を使わないためである。
- 判定の `pullRequestMerge` が、PRのrunでは `null` でなく、pushのrunでは `null` か記録なしである。
- 判定のartifactの保存期限が、検索の時刻から6時間以上先である。

比べるものは次のとおりである。1つでも一致しなければ再利用しない。

| 比べるもの | same-tree | release-metadata |
| --- | --- | --- |
| Git tree（製品のコード、試験、lockfile、Playwrightのconfig、台帳、workflow、CIのscript） | 元の判定のtreeとこのrunのtreeが同じobject ID | 違うpathが `registry/releases/manifest.json` と `registry/releases/v<版>-release-notes.md` だけ（`git ls-tree -r` とGitHubの `GET /git/trees/<tree>?recursive=1` の、path、mode、object IDを比べる） |
| 判定のcommit | `GET /commits/<sha>` のtreeが判定のtree。pushではrunのhead、PRではrunのheadを第2親とするmerge commit | 同じ |
| 元のtreeの再構成 | 不要 | このrunのtreeの違うpathを元のblob（`git hash-object` でobject IDを確かめる）に置き換えたtreeが、元のtreeと同じobject ID |
| laneの入力の参照の検査 | 不要 | laneが実行するか読むfile（`PREVIEW_INPUT_PATHSPECS`）に、releaseのpathを指す文字列（`RELEASE_REFERENCE_PATTERN`）が0件 |
| Previewのproduction build | 不要 | このrunのtreeと元のblobを書き戻した作業treeで、fileごとのSHA-256の一覧が一致 |
| runner image | 元の全laneの `ImageVersion` が1つで、このrunの `preview-full-reuse` のrunnerと同じ | 同じ |
| 作り直されたPRのmerge commit（判定の `pullRequestMerge.superseded` が `true`） | 再利用する | 再利用しない |

staticの `full-reuse.test.mjs` は、このrepositoryのlaneの入力で参照の検査の件数が0件であることを確かめる。laneの入力にreleaseのpathを指す文字列を加える変更は、staticで失敗する。

次の場合は再利用せず、全laneを実行する。

- このrunのattemptが2以上である（「Re-run all jobs」を含む）。
- 元の条件か比べるもののどれかが成り立たず、元が見つからない。
- 元の判定のlaneの一覧が、このcheckoutの `LANES` と違う。laneの分け方を変える前の判定（例: 2026-12-24より前の9 lane）は、変えた後のcheckoutでは元にならない（`sourceVerdictProblems` の `verdict lanes are not the lanes of LANES`）。`quality.yml` と `scripts/quality/` のfileはrelease metadataではないため、変える前のtreeと変えた後のtreeは `different` になり、treeの比較でも再利用しない。したがって、分け方を変える変更を含む最初の全件のrunは、必ず全laneを実行する。逆に、変える前のcheckoutのrunは、変えた後の判定を元にしない。
- 元の判定のartifactの作成の時刻より後に状態が変わったrun（元のrun自身を含み、このrunを除く）が、同じlaneの入力（同じtree、またはrelease metadataだけが違うtree）で合格以外の結果を報告している。合格以外は、失敗したtest、`evaluated-failures`、`raw-invalid`、`error` である。結果は各runの最新の `preview-full` の判定、最新のraw集約（判定がない、読めない、合格でなくtreeがない、またはraw集約より古い場合）、最新の `preview-scoped` の判定で読む。合格しなかった再利用の判定（`reused-full`）はlaneを実行していないため数えない。treeが分からない記録（記録にtreeのないPRのrun）は止める。ただし、取り消され、同じeventとbranchのより新しいrunで置き換えられたrunは止めない。一覧にある記録を取得できない、またはJSONとして読めない場合も止める。
- 検索がGitHubのAPIの誤り（再試行の後も5xxかネットワークの誤り、または4xx。上の「GitHubのAPIとartifactの取得の再試行」）、runの一覧の不足（2回読んでも `total_count` に届かない）、artifactの一覧の不足（1つのrunで100件を超える）、要求の上限（1回の検索で150件。同じGETは1回だけ送り、artifactのdownloadと、GETとdownloadの再試行の1回ずつも1件として数える）、検索の時間の上限（`SEARCH_TIME_LIMIT_MS`、240秒）で止まる。時間の上限は検索のすべての要求（`GET /rate_limit` を含む）の期限で、応答のない要求があっても、検索のstep（6分）の制限時間より2分以上前に検索が終わり、`search.json` を書き、判断のstepとproofのuploadが実行される。`full-reuse.test.mjs` は、この2分の差をquality.ymlのstepの制限時間と比べる。検索の前に `GET /rate_limit` で読んだ残りが300件未満の場合は、他のrunの判定器の要求を残すため検索しない。
- `preview-full-reuse` のstepが失敗するか、制限時間（検索6分、`npm ci` 5分、buildの比較5分、判断2分、proofのupload 2分）で終わる。各stepとjobは `continue-on-error` で、全laneを省くのは、jobがsuccessで出力 `reuse` が `true` の場合だけである。全laneは `static` と `preview-full-reuse` の両方を待つため、`preview-full-reuse` が `static` より長い場合はその差だけ開始が遅れる（上限はjobの制限時間25分から `static` の所要を引いた時間）。

`preview-full` の判定器は、このattemptのproof（artifact `preview-reuse-<run>-<attempt>-proof`）をartifact IDとZIPのSHA-256で認証し、proofのrun、attempt、SHA、treeが現在のcheckoutと一致することを確かめる。次に、proofに記録した元のattempt（`GET /actions/runs/<run>/attempts/<attempt>`）で、元の条件（判定のartifactの保存期限は、過ぎていないことだけを求める）と比べるものをもう一度確かめ、proofの値と一致することを求める。元の判定のartifactの作成の時刻より後に状態が変わったrunの確認も、検索とは別の150件の要求の上限で、もう一度行う。release-metadataでは、元のtreeの再構成と参照の検査ももう一度行い、buildの比較は認証したproofの値を使う。どれかが成り立たなければ `verdict: "fail"` を記録し、`preview-full` は失敗する。合格の場合は、元のrunとattempt、判定のartifact、全lane、比較、image、確認したrunの数（`afterSource`）、proofの検索の内容を `verdict.json` とjob summaryに記録する。`quality-summary` は、再利用したrunでは全lane、`preview-full-run1`、`preview-full-review` のskippedと `preview-full` のsuccessを求め、`preview-full-reuse` の出力 `source_run` と `source_attempt`（元のrunと、その判定のattempt）を `fullResultSource` に記録する。

再利用の判定器が失敗した場合の回復は、「Re-run all jobs」である。attempt 2以降は再利用しないため、全laneを実行する。判定器の失敗の理由とjob summaryは、この回復の方法で終わる。「Re-run failed jobs」は `preview-full` だけを同じproofで再実行して同じ判定を繰り返し、原因がなくなっていれば（APIの一時的な誤りなど）合格し、続いていれば（同じ入力の合格以外の結果、要求の上限、元の判定の保存期限切れなど）同じく失敗する。

比べないものは次の4つで、判定の `conditions.notCompared` にも記録する。aptのpackageの版とrunnerのhardwareは、1つのrunのlaneの間でも異なり、全laneを実行する場合もそろえていない。再利用した結果は、このrunより最大7日前の実行の結果である。

- `playwright install --with-deps` が入れるaptのpackageの版
- runの日時
- runnerのCPU、メモリ、region
- release-metadataの場合、Viteのdev serverだけが実行するcodeと、laneのcodeが計算したpathやdirectoryの一覧で読むfile。laneはdev serverを検品し、buildの比較はproduction buildだけを比べる。これらを調べるのは参照の検査（文字列の検索）だけである。

信頼の境界は次のとおりである。

- `main` へのpushの元は、GitHubがrunの記録に持つhead（`head_sha`）が判定のcommitと一致することで、元のrunが検品したcommitに結び付く。
- PRのrunの元は、元のrunの判定のartifactにだけ結び付く。GitHubのrunの記録はPRのheadを持つが、runが検品したmerge commitを持たないためである。照合するのは、GitHubが発行した判定とlaneのartifactのIDとdigest、判定のcommitがrunのheadを第2親とするcommitであること、そのcommitのtreeが判定のtreeであること（`GET /commits`）である。このrepositoryのbranchでworkflowを変えたPRのrunは、任意のtreeについて合格の判定をuploadでき、そのtreeとrunのheadを親に持つcommitをpushできる。これを行えるのは、このrepositoryへの書き込みの権限を持つ人だけである（forkのPRのrunは元にしない）。そのため、`main` へのpushのrunはPRのrunを元にしない。
- artifactの削除には、repositoryのActionsへの書き込みの権限が要る。後のattemptの判定だけが削除された場合は、そのattemptのlaneかraw集約のartifactで検出する。後のattemptのartifactがすべて削除された場合は検出しない。

日付だけの変更の継承（`date-only-ci.mjs`）の基点は従来の1 runnerの記録（artifact `preview-full-<run>-<attempt>-run1`）を求めるため、全laneのrunも再利用したrunも基点にならない。測定の値（検索の要求の数、所要、runの数）と変更の経緯は、PR #68の本文に記録する。

### 失敗と限定再現

失敗したIDと原ログを先に固定する。失敗位置、期待値、実際値、到達済みと未到達の操作を記録し、製品コード・試験コード・環境のどこに原因があるかを調べる。環境由来と判断するときも条件と影響範囲を実測する。原因不明のまま全件を再実行して成功を待たない。製品または試験を修正した場合は新しいSHAの候補として検品する。

原因が分からないまま受け入れている失敗は、Linux WebKitのweb processの異常終了（1〜4件目）と停止（5件目）である（2026-12-29に更新）。すべてPlaywright 1.65.1の `webkit-2388` で起きた。

| run、lane | test | 最後の操作 | 応答がない時間 |
| --- | --- | --- | --- |
| 50229050497、`components-webkit` | `data-display.spec.ts:951` [webkit-mobile] | 見出しのcheckboxのclick | 約28秒 |
| 51057343085、`pages-webkit` | `pages-analytics-comparison.spec.ts:241` [webkit] | Selectの選択肢「今月」のclick | 約27秒 |
| 52174630833、`pages-webkit-1` | `pages-app-flows.spec.ts:563` [webkit] | Sidebarのlink「業務の状況」のclick | 約25秒 |
| 52213742626、`pages-webkit-3` | `pages-analytics-overview.spec.ts:993` [webkit] | 業務データの変更の後、失敗の表示を待つ間 | 約35秒 |
| 52482557781、`patterns-webkit` | `press-origin.spec.ts:781` [webkit-mobile] | 止めていた応答を返すevaluate | 約24秒 |

- 事実: 5件とも、testの開始から約5〜7秒後に応答が止まり、testが期限（30秒）を超えた。"Target crashed" の文字列は、`raw.log` にない場合と、traceにもない場合（run 52213742626）がある。同じlaneの他のtestはすべて合格した。
- 事実（4件目の記録）: ゴミ集めの補助thread（`HeapHelper`）がアドレス `0xd0` を読み、signal 11で終わった。位置は `libWPEWebKit` の `+0x121c487` である。main threadはJavaScriptの実行中だった。応答がない時間は、`systemd-coredump` がcoreを保存する時間を含む。
- 事実（5件目の記録）: 異常終了ではない。0.7秒離れた2回のstackとCPU時間（8.9秒）が同じで、すべてのthreadが待っていた。main threadはゴミ集めの終わりを待ち、JavaScriptのframeはない。補助threadの1つは、4件目が終わった命令 `+0x121c487` の呼び出しから入り（stackでは戻り先の `+0x121c48c`）、メモリのblockのlockを待っていた（`+0x120ee41`）。lockを解放できるthreadは見つからず、解放されない理由は分からない。
- 事実: 2026-12-14から2026-12-28T01:40Zまでに結果が出たWebKitのlane（`ssr` を除く）は1,102件で、異常終了は3件（約367件に1件）だった。4件目と5件目はその後のrunである。
- 推測: 機械語から、4件目では、ゴミ集めが、すでに解放したか、初期化していないobjectをたどったと考える。5件目も同じ誤りで説明できるが、同じ原因かは証明していない。WebKitの不具合で、画面のcodeの無限loopではないと考える。故意に起こした無限loopは "Target crashed" にならず（14件中0件）、signalで終わらせたweb processはなった（12件すべて。4回のrunの合計で、最後は52209525723）。1〜3件目にはsignalとstackがなく、同じ原因かは分からない。
- 事実（再現の試み）: `webkit-2388` で、ゴミ集めの回数、対象、解放の時期を変える設定（`JSC_*`）を渡し、失敗したtestとそのfile、画面を開き直し続けるpage、objectを作り続けるpageを、CIの5回のrun（約18分のjobが19件。うち4件は遅くなりすぎてtestの大半が失敗）で繰り返したが、異常終了は1件も起きなかった。手元のLinux containerでは、画面を開き直すpageだけを約8分実行し、同じ結果だった。通常の割合も低いため、これらの設定で起きないとは言えず、設定の変更で防げるかは比べていない。
- 1.66.1（`webkit-2413`）で減るかは分からない。公開されたsourceでは、objectに印を付けるときに今もblockのlockを取る。`webkit-2388` には、event listenerの一覧をlockなしで消す不具合（`EventListenerMap::clearEntriesForTearDown`）があり、`webkit-2413` では直っている（WebKitのcommit a86bff3c00）。5件目の補助threadはlistenerを調べる処理の中で止まっていたが、この不具合が原因だという証拠はない。2026-12-29に、listenerを持つobjectを作って捨て続けるpageを両方の版で約17分ずつ実行したが（Linux container、arm64）、異常終了も停止も起きなかった。CIと同じx86-64では調べていない。
- 残る危険: どのWebKitのtestでも起こりうる。起きたlaneと全件のrunは失敗する。

次に起きたときは、"Target crashed" の文字列だけで探さず、laneのartifactの `webkit-records/records.json` の `cores` を見る（`scripts/verify/webkit-records.mjs`。WebKitのlaneでtestが失敗した場合だけ作り、laneの結果は変えない）。

| 記録 | 意味 |
| --- | --- |
| `cores` にweb processがあり、同じ時刻の `kernel` に `WatchDogQueue` の行がない | web processが異常終了した。`signal` がその種類である。`<pid>.txt` の最初のTIDが、signalを受けたthreadである。signal 11、`kernel` の `HeapHelper`（thread名）、`+0x121c487` がそろえば、4件目と同じ位置である（原因は違う場合がある） |
| `<pid>.live.txt` がある | browserを閉じた後もweb processが動き続けていた。`cpuSeconds` が2回の `SAMPLE` の間に経過時間と同じだけ増えていれば処理が終わらない状態、増えていなければ待ったままの状態である。`+0x121c48c` と `+0x120ee41` が同じthreadにあれば、5件目と同じ位置である |
| main thread（TIDがpidと同じ）のstackに、moduleのないframeか `+0x33d88c3` のframeがあり、他のthreadにはmoduleがある | `#0` にmoduleがなければ、JavaScriptのcode自体の実行中である。`#1` 以降だけなら、JavaScriptがWebKitを呼び出した（WebKitの中で待っている場合もある）。`libWPEWebKit` の `+0x33d88c3`（`webkit-2388`）のframeもJavaScriptの印である。`#0` にlibraryではないfileの名前が付くと、印はこれだけになる。stackが256 frameで切れると残らない。どのthreadにもmoduleがなければcoreが不完全で、この行は使えない。`<pid>.txt` では、異常終了したのは最初のTIDのthreadで、それがmain threadでなければ、main threadのstackは同じ時に動いていた処理だけを示す |
| `signal` が5で、同じ時刻の `kernel` に `WatchDogQueue … trap int3` がある | 異常終了ではない。browserを閉じて10秒後も動いているweb processを、WebKitが自分で終わらせた。`<pid>.live.txt` を読む |
| `kernel` に `oom-kill` か `killed process` がある | メモリの不足でkernelが終わらせた |
| `cores`、`live`、`kernel` がすべて空 | どちらも起きていないか、SIGKILLで終わった（coreは残らない）。`errors` に収集の失敗がないことを確かめる |

- `libWPEWebKit` には関数名がない。位置（`+0x…`）は、build IDが同じrunの間だけで比べられる。上の値は `webkit-2388`（build ID `88638421…`）のもので、`webkit-2413` では使えない。もう一度起きたら、位置と記録をリポジトリの所有者に渡す。リポジトリの所有者が、WebKitかPlaywrightへの報告を判断する。
- 上限: coreの読み取りは最初の3件、動いているprocessは最初の3件、stackは1回100 KB、全体で300秒。`records.json` はcoreを読む前にも書くため、300秒で打ち切られてもsignalとkernelのlogは残る（この場合 `seconds` がない）。coreはメモリと環境変数を含むため、stackを読んだ後に消し、artifactに入れない。
- rootは、`elfutils`（0.5 MB）の導入と、動いているprocessのstackの読み取り（`ptrace_scope` が1のため）だけに使う。読むのは、browserが終わって親がpid 1になり、1秒以上残るprocessだけである。runnerが別の親を割り当てた場合、`<pid>.live.txt` は作られない。
- 費用（run 52209525723）: 合格したlaneでは、監視のCPU時間が128秒で0.38秒、収集は0秒、fileは増えない。失敗したlaneでは、coreが2件で45.6秒と62 KB、無限loopが3件で0.1秒と217 KBである。

限定再現では、失敗した project と完全なIDを指定した一時的なPlaywright `--test-list` を使う。形式は `[project] › <spec>.spec.ts › <describe> › <title>` で、必要なタイトル階層をすべて書く。共有ロックと空きポートを確認し、出力先を新しく作ってから、次の形で実行する。

```sh
PREVIEW_TEST_PORT=<空きポート> PLAYWRIGHT_JSON_OUTPUT_FILE=<出力先>/report.json \
  node node_modules/playwright/cli.js test -c preview/playwright.config.ts \
  --test-list=<一時選択ファイル> --project=<失敗したproject> --workers=<laneのworkers> \
  --reporter=list,json --output=<出力先>/test-results --trace=retain-on-failure
```

`<laneのworkers>` は失敗したlaneの値（`ssr` は3、他のlaneは2。`LANES` の `workers`）である。`patterns-chromium-desktop` laneの `desktop` projectの失敗を同じtraceの条件で再現するときは `PREVIEW_TRACE_PROFILE=chromium-desktop-noscreencast` を、`patterns-webkit` laneと `pages-webkit-<n>` laneの `webkit` projectのときは `PREVIEW_TRACE_PROFILE=webkit-desktop-noscreencast` を加え、`--trace=retain-on-failure` を外す。

候補のSHA、`.node-version` と実Node/Playwright/browser、config、worker数、環境変数、出力先を記録し、元のtimeout、retry、skip、期待値を保持する。限定実行の結果は原因調査の証拠であり、元の正式lane結果やverdictを置き換えない。

保護Environment `linux-full-failure-review` を使った個別評価は、[失敗記録の規約](linux-failure-review.md)に従う。必須レビュアーとして作成・実行に関与しないUserを登録し、self-reviewと管理者bypassを禁止する。承認は当該run/attempt、失敗ID、原因・製品影響、原票digestに対して行い、過去の承認を移植しない。Environment未設定、証拠不足、重大な製品問題、原因未確定の失敗は承認で成功に変えない。

承認コメントは `scripts/quality/parallel-review.mjs` が検証するJSONで、`schema: 2`、`repository`、`workflow`、`runId`、`attempt`、`sha`、`tree`、全laneの `rawArtifacts`（lane、GitHub artifact ID、digest）、全laneの `laneJobIds`、`aggregateJobId`、`reviewJobId`、全失敗を列挙した `failures` のみを含める。各失敗には判定が記録したhashの `id` と、`classification`、20文字以上の `cause` と `impact`、同じリポジトリの `evidence` リンク、条件に応じた `productProof` または `knownIssue` を含める。許容分類は `ci-environment`、`test-definition`、`minor-product` に限る。後二者にはそれぞれ独立した製品正常性の根拠、または同じリポジトリの既知Issueが必要である。コメントの形式と原票の照合に失敗した承認は正式成功にしない。

2026-12-09の所有者向け読取記録では、このEnvironmentには必須レビュアーが登録されておらず、管理者bypassが許可されていた。この状態で個別承認の経路は成立しない。リポジトリ所有者が独立したUserのアクセスと必須レビュアー登録、self-review禁止、bypass無効を設定し、判定前に保護ルールを再読取する。判定コードは承認者の権限APIが `read`、`write`、`admin` のいずれかを返すことを要求するが、この個人所有リポジトリへのcollaborator招待は実際には書き込み権限を付与するため、招待先と権限を所有者が確認する。GitHubのjob成功表示を独立した人の承認とみなさない。

## 証跡の再利用と旧全件反復の終了

同一SHAだけでは証跡の再利用を認めない。全件の全laneの結果の再利用は、上の「全件の結果の再利用（preview-full-reuse）」の条件で、元のrun/attemptに結び付いた認証済みの判定と、treeの比較、release metadataの場合の再構成・参照の検査・生成物の比較を記録した場合だけ行う。treeが同じであれば、ソース、lockfile、Playwright/config、台帳と選択ID集合、browserの版（lockfileのPlaywrightで決まる）、project、skip/retry/timeoutはすべて同じである。それ以外の検品（`static`、`site-browser`、`registry-install`、Skills、変更範囲限定の検品）は再利用しない。失敗の個別評価とEnvironmentの承認は同一run/attemptのものを用い、別runからの継承はしない。証明できない場合は必要な検品を新しい候補で実行する。

既存のv0.1.0公開日だけの例外は[公開判断の条件](../web/registry-gallery/quality-release.md#publication-decision-for-verification-findings)に従う別の経路であり、この文書の範囲選択だけで成立しない。既存の正式証拠を参照する場合も、固定基点、直接子、変更が日付だけであること、生成物差分、対象run/attemptを例外の判定コードで証明する。

旧方式の逐次7段階全件を、失敗するたびに繰り返す運用は終了する。移行時は次の順で行う。

1. 基準の旧 `--list` 原票と新台帳のID完全一致、scopeの実path fixture、選択の逆検査を固定し、独立PR候補のSHAを記録する。
2. 同じ候補で限定した1本のbrowser laneを実行し、選択ID、元の終了コード、生ログ、JSON、trace/画像、artifact digestと判定入力を確認する。パイロットを正式全件の合格として扱わない。
3. 判定スクリプトとworkflowの統合後、新しい正式候補を1回起動し、全laneのID完全性、raw outcome、run/attempt/SHAの同一性、静的・site・Registryの必要jobを確認する。移行前の判定経路と公開条件を確認し、保護Environmentの設定が成立していなければ失敗評価を成功にしない。
4. 切替を記録した後は新しい排他的laneとscope判定を通常入口にする。旧 `full-pair.sh` や旧CI全件の反復をCI成功のために追加しない。新経路の失敗は該当IDの限定再現と原因調査に進み、解決後の新SHAで必要な範囲を判定する。

ローカルの正式コマンドや公開判定を変更するときは、検品規約、workflow、判定スクリプト、文書の整合を同じ候補で確認する。移行の根拠が不足している間は、旧証跡を新判定の成功に見せず、未検証範囲を明示する。
