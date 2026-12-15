# CI 検品の対象、証跡、失敗時の調査

この文書は Quality workflow の検品対象と証跡の読み方を定める。リポジトリ共通の[検品規約と検品失敗への対応](../web/pages/reference-contract.md#全件の検品)を適用する。正式判定の実行条件と成果物の形式は、統合された workflow と判定スクリプトが正本である。原因が不明な失敗を解消する目的で正式全件を繰り返さない。

## 台帳と実行 ID

`preview/test-ledger.json` は Preview の109個の spec ファイルにそれぞれ1つの所有区分を割り当てる正本である。実行 ID は Playwright が現在の checkout で列挙した **project・specファイル・完全なタイトル階層**の組で定義する。行番号は診断情報であり、IDには含めない。同じタイトルでも project またはファイルが違えば別のIDとなる。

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

Qualityのplan jobは `node scripts/quality/plan.mjs --event <event> --head <github.sha> --pr-head <PRのhead SHA> --before <pushのbefore>` で変更範囲を決める。`pull_request` では、checkoutしたmerge commit（`github.sha`）の第1親（merge commitを作った時点のbase branchのtip）から merge commit までを範囲にする。第2親がeventのPRのhead SHAと一致することを確かめる。eventの `pull_request.base.sha` は使わない（base branchが進んだ後も古いtipのまま残ることがあり、run 48326783209 では09aac78のままだった）。`push` では `github.event.before` から `github.sha` までを範囲にし、beforeが `github.sha` の祖先であることを確かめる。範囲を決められない場合（headが40桁のcommit SHAでない、headがcloneにない、`pull_request` でheadが親を2つ持つmerge commitでない、PRのhead SHAがないか40桁のSHAでない、第2親がPRのheadと違う、第1親がcloneにない（shallow fetch）、beforeがないか40桁のSHAでないか全桁0、beforeがcloneにない、beforeが祖先でない、`pull_request` と `push` 以外のevent）は、すべての検品を選び（`full=true`、全区分、`skills`、`skills_fixtures` も `true`、`base_sha` は空）、理由をJSONの `range.reason` とwarningの注釈に出す。beforeがcloneにない場合の理由は、cloneがshallowでなければ「fetchしたrefのどれからも到達できない（force pushの後など）」、shallowまたは判定できなければ「fetch depthとforce pushのどちらが原因か区別できない」と書く。ローカルでの比較には `node scripts/quality/plan.mjs <base-sha> [head]`（`<base>...<head>` の差分）も使える。どちらも `git diff --no-renames` の旧pathと新pathを対象にする。JSONと `GITHUB_OUTPUT` の `full`、`preview`、`site`、`registry`、`preview_groups`、`scoped_lanes`、`skills`、`skills_fixtures` を出力する。`preview_groups` は `Components,Patterns,Pages,SSR` の順に並ぶカンマ区切りである。複数の変更は必要な区分の和集合として扱う。`scoped_lanes` は `full=false` かつ `preview=true` のとき、`preview_groups` の各区分に属する全件の lane をすべて、全件の matrix と同じ順序で並べたJSON配列であり、それ以外は `[]` である（Components は `components-chromium`、`components-webkit`、Patterns は `patterns-chromium-desktop`、`patterns-chromium-mobile`、`patterns-webkit`、Pages は `pages-chromium-1`、`pages-chromium-2`、`pages-webkit`、SSR は `ssr`）。区分の一部だけの lane は作らない。

| 変更範囲 | Preview の区分 | Preview以外の検品 |
| --- | --- | --- |
| 登録済みの個別spec | そのspecの所有区分 | static |
| 個別のComponent表示 | Components、SSR | static |
| Patternの表示・データ、`registry/patterns/` | Patterns、Pages、SSR | static、Registry変更は配布・site |
| `preview/src/reference/pages/`、`registry/pages/` | Pages、SSR | static、Registry変更は配布・site |
| `preview/src/ssr/` | SSR | static |
| `docs/web/components/`、`patterns/`、`pages/` の通常文書 | 対応する区分 | site |
| 既知のsite表示、content、画像、siteテスト | なし | site、static |
| 既知の `skills/flow-design/` 本文と `docs/agent-skills/` | なし | Skillsパッケージ検査、fixtureを含む場合は専用検証。`site/content/agent-skills.json` はsiteも対象 |
| Preview・Registryの共通基盤、siteのPreview/Registry配布契約、主lockfile、CI/検品コード、未知path | 全区分、`full=true` | 既存の関連検品を省略しない |

siteの表示実装を変えただけならPreviewのブラウザ試験を選ばない。ただし `site/src/preview-contract.ts`、`site/scripts/postbuild.mjs` などPreviewやRegistry配布の契約に触れる変更は全区分を選ぶ。CI/workflowや検品判定を変えたPRは、そのPRにsite専用変更も含まれていても `full=true` である。未登録specは台帳監査で失敗し、所属を明示するまで通さない。計画の失敗や分類不能を対象外として扱わない。

## 正式の実行と判定

Qualityは静的検品を1回実行し、対象に応じてPreviewの排他的な区分とbrowser projectを実行する。Previewの正式な対象はSSRの4 projectと、Components・Patterns・PagesそれぞれのChromium系2 project（`desktop`、`mobile`）およびWebKit系2 project（`webkit`、`webkit-mobile`）である。Patterns Chromiumは`desktop`と`mobile`を別runnerに分け、Pages Chromiumはspec file単位で`pages-chromium-1`と`pages-chromium-2`の2つのrunnerに分け、合計9 laneとする。各laneのPlaywright workersは、`ssr`を3、他の8 lane（WebKitの3 lane `patterns-webkit`、`pages-webkit`、`components-webkit` と、Chromiumの5 lane `patterns-chromium-desktop`、`patterns-chromium-mobile`、`pages-chromium-1`、`pages-chromium-2`、`components-chromium`）を2とする。site-browserとregistry-installはそれぞれ独立した検品である。

workersの値は `scripts/quality/parallel-selection.mjs` の `LANES` の `workers` だけで定義する。`lane-start` は記録の `command.workers` にこの値を書き、`scripts/verify/parallel-lane.sh` は `node scripts/quality/parallel-selection.mjs workers <lane>` で読んだ値を `--workers` に渡す（読めない場合はbrowserの導入の前に終了コード2で終わる）。判定器（`aggregate`、`judge`、`scoped-judge`）は、laneの原票の `report.json` の `config.workers` と `config.argv` の `--workers`、`lane-start.json` と `lane-end.json` の `command.workers` をlaneの値と照合し、違う値の原票（`ssr` の2、他のlaneの3を含む）を判定の失敗とする。判定器が呼ぶsame-projectの列挙（`listLaneCheckout`）は原票を読まない。現在のcheckoutでPlaywrightの `--list` をlaneの値の `--workers` で実行し、その `--list` の出力について、終了コードが0であること、JSONであること、`stats.unexpected` が0であること、`config.version` が判定器のcheckoutの `@playwright/test` の版であること、`config.workers` がlaneの値であること、`config.projects` が全projectであること、`config.filteredProjects` がlaneのprojectであること、`config.argv` が列挙に渡した引数と同じであること、`errors` が空でsuiteの構造が正しいことを確かめる。どれかが違う場合は例外になり、判定は `decision: "error"` の失敗になる。変更範囲限定の検品（`preview-scoped-lane`）も同じ `parallel-lane.sh` と同じ照合を使うため、同じ名前のlaneは全件と同じworkersで実行する。workersの数は、1つのrunnerの中で同時に動くtestの数だけを変える。testのIDと選択、期待値、timeout（projectの30秒とtestごとの値）、retry（0）、skip、project、traceは変えない。

WebKitの3 laneを先に2にした根拠（2026-12-10）は次の測定である。いずれもGitHub-hosted runner（`ubuntu-24.04`、4 vCPU）での値である。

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

`pages-chromium-1` と `pages-chromium-2` の分け方は、spec file単位の固定の表（`scripts/quality/parallel-selection.mjs` の `PAGES_CHROMIUM_SHARDS`）である。1つのspec fileの `desktop` と `mobile` のtestは同じshardに入る。表は、診断run 48627620836の `pages-chromium` の4 jobで測ったworkers 2のspec fileごとの所要（statusがskippedでないtestの最初の結果の `duration` の、2 projectの和）の平均を重みにし、重みの大きいfileから順に、その時点で重みの和の小さいshardへ入れて作った。重みの和は、shard 1（22 file）が2,151.7秒、shard 2（19 file）が2,153.5秒である。表にないspec file（後から加えたfile）は、file名のSHA-256の先頭1 byteの偶奇で決める（`pagesChromiumLaneOf`）。Pagesの区分のSSRのfile（`pages-*-ssr.spec.ts`）は `ssr` laneに入り、表には含めない。表のfileの集合は、台帳（`preview/test-ledger.json`）のPages区分から `-ssr.spec.ts` のfileを除いた集合と一致させる。Pagesのspec fileを加えるPR、名前を変えるPR、消すPRは、同じPRで表も更新する（加えたfileは、表に加える前に `pagesChromiumLaneOf` がその名前に返すshard（file名のSHA-256の先頭1 byteの偶奇）、名前を変えたfileは前の名前のshardに入れ、消したfileは表から除く）。unit test（`scripts/quality/parallel-chromium-lanes.test.mjs`）が、この一致を確かめる。どちらの決め方もfile名だけで決まるため、同じcheckoutからは同じ分け方になる。`lane-start` の選択（`selectionFromListings`）は、Pagesの区分のChromiumの各IDを2つのshardのどちらか1つだけに入れ、2つの和集合は分ける前の `pages-chromium` の選択と同じになる。片方のshardが空になる列挙は `lane partition is incomplete` で失敗する。9 laneのtestの数の和が全件の列挙のtestの数と違う場合と、全件の列挙にあってどの区分の列挙にもないtestがある場合も、同じ `lane partition is incomplete` で失敗する（`lanePartitionProblem`）。どのlaneにも入らないtest、または2つのlaneに入ったtestがあると、和が変わる。比べるのは数だけなので、両方が同じ数だけある場合は和が変わらない。

各shardの所要の見込みは次のとおりである。

- 事実: 診断run 48627620836の `pages-chromium` の4 jobで、shardごとのworkers 2のtestの所要の和の比（shard 2 ÷ shard 1）は0.990–1.006だった。Qualityの14 runの `pages-chromium` のworkers 3の所要で同じ比を求めると1.002–1.020だった。分ける前の `pages-chromium` のjobの実測は1,708–2,828秒だった。
- 推測（計算）: 診断runの4 jobで、shardの所要の和をjobごとの並列の効率で割ったtestの部分の時間は、shard 1が1,027–1,175秒、shard 2が1,021–1,181秒である。Qualityの14 runで計算したjobの時間（checkout、依存の導入、browserの導入を含む）は、laneのS2/S3を使うとshard 1が956–1,590秒、shard 2が972–1,605秒、最大のjobのS2/S3を使うとshard 1が967–1,608秒、shard 2が983–1,623秒である。

jobの数と同時実行は次のとおりである（GitHub Actionsのjobの依存からの計算）。

- 全件のrun（`full=true`）のjobは、`plan`、`static`、`registry-install`、`site-browser`、9 laneの `preview-full-run1 (<lane>)`、`preview-full-run1`、`preview-full`、`quality-summary` の16件で、分ける前より1件多い。2026-12-14からは、これに `preview-full-reuse`（下の「全件の結果の再利用」）が加わって17件になる。前の全件の結果を再利用するrunでは、9 laneと `preview-full-run1` がskippedになり、実行するjobは `plan`、`static`、`registry-install`、`site-browser`、`preview-full-reuse`、`preview-full`、`quality-summary` の7件である。raw失敗のreviewが可能な場合の `preview-full-review`、planが選んだ場合の `skills-package` と `skills-fixtures` がこれに加わる。
- 同時に動くjobの最大は、9 laneと `site-browser`、`registry-install` の11件（分ける前は10件）である。2本の全件のrunが、両方の `site-browser` と `registry-install` も含めて同時に動くと22件（分ける前は20件）になる。片方のrunの `site-browser` と `registry-install` が終わった後に重なった場合は20件である。`skills-package` と `skills-fixtures` は `plan` だけを待つため、`static` より長く動いた場合はlaneと重なり、1本のrunで最大13件になる。
- accountのplanはFreeである（2026-12-11の時点）。GitHub-hosted runnerのstandard runnerの同時実行の上限は、Freeではaccountの全repositoryのjobの合計で20 jobである。1本の全件のrunの最大（11件、`skills-package` と `skills-fixtures` を含めて13件）は上限に達しない。2本の全件のrunが同時に始まって22件になると、2件のjobがqueuedで待ち、そのjobのrunは待った時間だけ長くなる（推測：待ちは動いているjobのどれかが終わるまで続く。最も短いjobの `registry-install` は、run 48604521668と48576827780で142秒と148秒だった）。3本の全件のrunのlaneが重なると、laneだけで27件になり、7件以上のlaneが他のlaneのどれかが終わるまで待つ（計算）。他のrepositoryのjobも同じ上限に数える。

測っていないことは次のとおりである（2026-12-14に、下の実測で更新した）。

- PR #55のtestでのworkers 2の失敗率。診断runのtestはee7c1f8のもので、PR #55の変更を含まない。上の失敗の数はee7c1f8のtestの値である。

分けた前の測定と計算の記録（2026-12-11）は次のとおりである。

- 分けた時点では、EPYC 7763のrunnerでの `pages-chromium` のworkers 2の所要を測っていなかった。診断runの `pages-chromium` の4 jobはEPYC 9V74とXeon 6975P-Cに当たった。Qualityで最長だった `pages-chromium` のjob（2,828秒、run 48604521668）はEPYC 7763だった。EPYC 7763での他のlaneのr（`components-chromium` 0.722、`patterns-chromium-mobile` 0.691）は、同じlaneの他のCPUの値を超えなかった（事実）。EPYC 7763での `pages-chromium` のrが0.8でも、計算の最大は2,846秒（47.4分）である（推測）。

分けた後のQualityの全件のrunでの所要（2026-12-14に測定）は次のとおりである。2026-12-07以降に作成されたrunの最新のattemptで、successだったlaneのjobの開始から終了までの時間を、GitHubのjobのAPIから求めた。CPUは各laneの `runner-info.json` の値である。

- 事実: `pages-chromium-1` は8 jobで1,027–1,264秒だった（Xeon 6975P-C 4 job、EPYC 9V74 3 job、EPYC 9V45 1 job）。
- 事実: `pages-chromium-2` は9 jobで1,057–1,529秒だった（Xeon 6975P-C 4 job、EPYC 7763 2 job、Xeon Platinum 8573C、EPYC 9V74、EPYC 9V45 各1 job）。EPYC 7763の2 jobは1,500秒（run 49190892273）と1,529秒（run 48754040873）で、9 jobの中で最も長かった。
- 事実: EPYC 7763での `pages-chromium-1` は、変更範囲限定のrun 49215379183（PR #68）の `preview-scoped (pages-chromium-1)` のjob 151405405611で1,518秒だった（Playwrightの実行1,427秒、557 testが合格、125 testがskipped）。変更範囲限定のlaneは、全件の同じlaneと同じ選択（682 test）、workers 2、traceで実行する。上の8 jobには全件のrunのjobだけを数えたため、このjobは含まない。
- どれも、上の計算（shard 1は956–1,608秒、shard 2は972–1,623秒）の範囲の中である。

traceは、3 laneの各1 projectだけを従来と変える。`patterns-chromium-desktop` laneの `desktop` project（desktop Chromium）、`patterns-webkit` laneと `pages-webkit` laneの `webkit` project（desktop WebKit）である。`scripts/verify/parallel-lane.sh` はこの3 laneに限って `PREVIEW_TRACE_PROFILE` を設定し（`patterns-chromium-desktop` は `chromium-desktop-noscreencast`、`patterns-webkit` と `pages-webkit` は `webkit-desktop-noscreencast`）、CLIの `--trace` を渡さない（CLIの `--trace` はprojectごとのtraceを文字列のmodeで置き換えるため）。`preview/playwright.config.ts` は値ごとに対象のprojectを1つだけ決め、そのprojectのtraceから画面フレーム（screencast）を外し、`retain-on-failure`、操作、DOMのスナップショット、ソース、添付を残し、失敗時の独立したPNG（`screenshot: "only-on-failure"`）を保存する。同じlaneの `webkit-mobile`、他の6 lane、Previewのlane以外のjob、ローカル実行は従来の完全なtrace（`--trace=retain-on-failure`）のままとする。profileはlaneの名前に対応し、全件と変更範囲限定の別を問わない。変更範囲限定の検品（`preview-scoped-lane`）も同じ `parallel-lane.sh` を使うため、`patterns-chromium-desktop`、`patterns-webkit`、`pages-webkit` laneは全件の同じ名前のlaneと同じprofileで実行し、判定器も同じ値で照合する。configは未知の値（空文字を含む）で読み込みに失敗し、`parallel-lane.sh` は呼び出し側から引き継いだ値を拒否する。判定はlaneごとに、記録の `command.trace`、`report.json` の `config.argv`（3 laneは `--trace` を含まず、他のlaneは `--trace=retain-on-failure` で終わる）と `config.metadata.previewTraceProfile`（3 laneだけに存在し、laneに対応する固定の値と一致する。別のlaneの値は拒否する）を照合する。テストID、timeout、workers、選択、期待値、retry、skipはこの設定で変えない。根拠はUbuntuでの限定実験だけである。fce0cc5の時点の `data-browsing.spec.ts:1412 [webkit]`（幅ごとに分割する前の1 test。run 48255405963は1 workerで各条件2回、run 48257265630は3 workerの同時3反復を各条件1回）では、画面フレームなしの合格は28.02–28.59秒で、30秒の期限までの余裕は2秒未満（1.41–1.98秒）だった。run 48279724570では、run 48263142177で期限を超えた fce0cc5の時点の `data-browsing.spec.ts:1412 [desktop]`（幅ごとに分割する前の1 test）、`pages-administration-screenshots.spec.ts:37 [webkit]`、`pages-authentication-layout.spec.ts:53 [webkit]` を、3 workerの同時3反復で各条件1回実行した。30秒までの残りは、完全なtraceで2.7–4.4秒、画面フレームなしで6.2–12.2秒だった。いずれも同じtestの同時実行であり、正式laneの負荷（別のtestと同時）とは異なる。profileは09aac78で `patterns-webkit` laneに採用し、f748dcbで3 laneに広げた。2026-12-10T09:04Zの時点で、checkoutがf748dcbを含むQualityの全件のrunは9件（48317807164、48326783209、48352859081、48373273440、48390005816、48410076678、48426530062、48434818013、48450755697）で、どれも3 laneをprofileで実行した（各laneの記録の `command.trace`）。これらのrunの `report.json` にはprofileでの各testの所要が残るが、laneの全件の選択を同じrunnerでprofileと完全なtraceの両方で実行して比べたrunはない（上の限定実験で比べたのは1–3 testである）。WebKitの3 laneをworkers 2で実行したQualityの全件のrun（`patterns-webkit` と `pages-webkit` はprofileを使う）は、同じ時点でrun 48450755697の1件だけである。画面フレームを外したprojectの失敗では、traceに画面の時系列が残らない。失敗の時点の画面は独立したPNG 1枚で、途中の画面の変化はDOMのスナップショットからだけ確認できる。

完全なtraceの所要（2026-12-14に測定）は次のとおりである。診断のrun 49218919972（branch `diag/trace-overhead-71450a7`。71450a7に診断のworkflowだけを加えたもので、mergeしない）の2つのjobが、それぞれ1つのrunnerで `pages-chromium-1` laneの選択（`lane-start` が作った `selection.txt`、projectは `desktop` と `mobile`、workers 2）を、完全なtrace（`--trace=retain-on-failure`）と `--trace=off` で1回ずつ続けて実行した。順序はjobごとに逆にした。`parallel-lane.sh` は使わず、`node node_modules/playwright/cli.js test` を同じ選択、project、workersで直接実行した。時間は、各実行の開始から終了までである。

| job | CPU | 1回目 | 2回目 |
| --- | --- | ---: | ---: |
| off→on | Xeon Platinum 8370C | off 975秒 | 完全なtrace 1,435秒 |
| on→off | EPYC 7763 | 完全なtrace 1,429秒 | off 973秒 |

- 事実: 4回とも終了コード0で、557 testが合格し、125 testがskippedだった。失敗はなく、残ったtraceもなかった（`test-results` は4回とも296 KB）。
- 事実: 実行の時間の比（off/完全なtrace）は、2 jobとも0.68だった。両方のmodeで合格した557 testの所要の合計の比は0.675と0.678だった。testごとの比は、中央値0.680と0.683、10パーセンタイル0.552と0.555、90パーセンタイル0.845と0.828で、testごとに異なる。
- 事実: 順序を逆にしても、同じmodeの時間の差は2–6秒だった。
- 計算: この選択では、完全なtraceで実行の時間が約1.47倍（1,435/975、1,429/973）になる。
- 事実: 診断のjobの実行以外のstep（checkout、`npm ci`、browserの導入、`lane-start`、upload）は、jobの時間（2,500秒と2,493秒）から2回の実行の時間を引いて、90秒と91秒だった。EPYC 7763でのQualityの `pages-chromium-1` のjobは、上の変更範囲限定のjob 151405405611で1,518秒だった。そのPlaywrightの実行（1,427秒）は、この診断のEPYC 7763の完全なtraceの実行（1,429秒）と2秒違う。Xeon Platinum 8370CでのQualityの `pages-chromium-1` のjobは測っていない。
- traceは変えない。理由: 完全なtraceは、失敗の時点までの操作、DOMのスナップショット、画面の時系列を残す失敗の証跡であり、`--trace=off` では失敗したtestのtraceが残らない。失敗したtestを再実行してtraceを取る方式は、retry 0の規則と合わず、最初の失敗のtraceも残らない。
- 所有者の判断が必要な選択肢: (a) 他のChromiumのlaneのprojectにも、画面フレームのないprofile（`chromium-desktop-noscreencast` と同じ方式）を使う。完全なtraceに対する短縮の量はこの選択では測っていない。失敗のtraceから画面の時系列がなくなる。(b) laneの選択を分ける数を増やす。runnerの数とjobの同時実行の数が増える。

正式判定は `scripts/quality/parallel-full-ci.mjs` の `lane-start`、`lane-end`、`aggregate`、`judge` が担当する。`lane-start` は現在のcheckoutで台帳とPlaywright JSON列挙を再計算し、9 laneの `selection.json` とPlaywright `--test-list` 用の `selection.txt` を生成する。各IDがちょうど1回だけ対応し、欠落・重複・余分なID・別projectのIDを許容しない。`aggregate` と `judge` は、laneごとの照合に加えて、全laneの保存した `selection.json` を合わせたものが判定するcheckoutの分割とちょうど一致することを確かめる（`fullCoverageProblems`）。2つのlaneが保存した同じID（たとえば `pages-chromium-1` と `pages-chromium-2` の両方にあるID）、どのlaneも保存していないID、分割の外のID、`selection.json` のないlaneは判定の失敗とする。jobの成功表示だけで判定せず、laneの元の終了コード、実行結果、skip、retry、flaky、中断、ログと証跡の完全性を確認する。生の失敗結果は保存したまま、失敗の評価は別の経路で行う。

実行時のannotationは次のとおりに判定する。testが実行中に加えるannotation（`test.info().annotations.push(...)` など）は、Playwrightの `--list` の選択には含まれない。判定器（`inspectLane`）は、列挙のannotationが実行結果のannotationの先頭に同じ順序のまま残っていることを確かめ、それより後に加わったannotationは、`scripts/quality/parallel-full-ci.mjs` の `RUNTIME_DIAGNOSTICS` に登録したtypeで、そのtypeのtestが書く形のdescriptionである場合だけ受け入れる（typeは文字列の完全一致で照合する）。登録していないtype、登録したtypeでも形の違うdescription、列挙のannotationの変更・削除・並べ替えは、`test annotations changed` で判定の失敗とする。skipとfixmeは、この登録ではなく実行時のskipの出所の確認で判定する。`preview/tests` に実行時のannotationのtypeを加えるPRは、同じPRで `RUNTIME_DIAGNOSTICS` にそのtypeを登録し、そのtestが書くdescriptionだけを受け入れることをunit testで確かめる。staticのjobが実行するunit test（`scripts/quality/parallel-full-ci.test.mjs` の「every runtime annotation type that preview/tests appends is registered」）は、`preview/tests` と `preview/playwright.config.ts` のsourceから `.annotations` への追加を集める。登録のないtypeがある場合と、typeを文字列のliteralまでたどれない場合（literal、`const`、条件式、同じfileの関数の引数で、その関数をexportせず、呼び出しにだけ使い、そのすべての呼び出しがliteralを渡す場合以外）は失敗するので、`.annotations` への `push` と `unshift` で加えるtypeの登録の漏れは、browserのlaneの前に止まる。このunit testは、`.annotations` を経由しない加え方（`const { annotations } = test.info()`、`test.info()["annotations"]`）、Playwrightが実行時に加えるannotation（`test.slow()`、`test.fail()`）、同じ名前の別の変数（blockの中の `let`、分割代入の引数、`catch` の引数）を指すtypeの名前を確かめない。これらで加えた登録のないtypeは、全件のrunの判定で `test annotations changed` になる。登録しないままでは、testがすべて合格しても全件のrunは判定で失敗する。run 48730528889（2026-12-11、PR #53のhead ba3e37f）では、PR #59の `intl-calls` とPR #60の `select-open`、`select-reopened`、`select-closing` の20件が、この理由で判定の失敗になった。

正式判定の入力と結果は、同一のQuality workflow、run ID、attempt、`github.sha`、checkout SHA/tree、lane識別子に結び付ける。PRの `head_sha` と検品したmerge refの `github.sha` は別のSHAになり得るため、後者を実際のcheckoutと照合する。PRのrunでは、merge commit（`github.sha`）が2つの親を持つcommitであり、第2親がPRのhead SHA、treeがcheckoutのtreeと一致することを確かめる。照合時点のPRのheadがrunのeventのheadと違う場合は受け入れない。PRの照合時点の `merge_commit_sha` との一致は求めない（GitHubがmerge commitを作り直した場合の段落を参照）。第1親はPRの `base.sha` と比べない（base branchが進んだ後も古いtipのまま残ることがあり、run 48326783209 では `base.sha` が09aac78、第1親が1a28c90だった）。代わりに、GitHubの `GET /git/ref/heads/<base.ref>` と `GET /compare/<older>...<newer>` で、`base.sha` が第1親の祖先または同一であり、第1親が照合時点のbase branchのtipの祖先または同一であることを確かめる。`base.ref` が英数字、`.`、`_`、`-`、`/` 以外の文字、`..`、`.` で始まる部分のいずれかを含む場合は、API のパスに入れず、判定をエラーにする。判定に必要なartifact、job、結果がskip・cancel・欠落・重複・破損している場合や、別run/attempt/SHAから持ち込まれた場合は成功にしない（例外は、下の「全件の結果の再利用」の条件をすべて満たし、`preview-full-reuse` が証明を残した場合だけである）。判定スクリプトが出すraw outcomeと最終verdictを区別して保管する。

### browserの導入

`npx playwright install --with-deps` の前に、`node scripts/verify/apt-sources.mjs prune` が、Ubuntu archive以外のapt sourceを `/etc/apt/sources.list.d.unused/` へ移す。9 laneと変更範囲限定のlaneでは `scripts/verify/parallel-lane.sh` が `browser-install-start` と `browser-install-end` の間で実行し、`registry-install` と `site-browser` では導入の直前のstepで実行する。

- 事実: GitHubの `ubuntu-24.04` のimageは、Ubuntu archive（`mirror+file:/etc/apt/apt-mirrors.txt`）と `packages.microsoft.com` の2つのsourceを持つ。`apt-get update` は1つのsourceの失敗で終了コード100になり、導入が失敗する。`packages.microsoft.com` のHTTP 403で、run 48795095397（2026-12-11）の `pages-chromium-1` と、run 49198518588（2026-12-14、v0.1.1の公開のpush）のattempt 1の `registry-install` が失敗した。
- 事実: run 48793556411、49190892273、49198518588（attempt 1）の33 jobのlogでは、`apt-get` が取得したpackageはすべてUbuntu archiveのhost（`azure.archive.ubuntu.com`、`us-east-1.ec2.archive.ubuntu.com`、`us-west-2.ec2.archive.ubuntu.com`）からで、`packages.microsoft.com` から取得したのは索引（`InRelease` と3つの `Packages`）だけだった（32 job、各4件。残る1 jobは403で失敗した `registry-install`）。
- scriptは、すべてのURIがUbuntu archive（mirror listのfile、または `archive`、`security`、`ports` の `ubuntu.com` のhost）である `sources.list.d` のfileを残し、他のURIを1つでも含むfileを移す。`/etc/apt/sources.list` は変えない。Ubuntu archiveのURIが1つも残らない場合は移さずに終了コード1で終わり、laneはbrowserの導入の失敗（`browser installation failed: exit 1`）になる。残したfileと移したfileとURIを、job logに1行のJSONで出す。`/etc/apt` がない環境（macOS）では何も変えない。
- 残る危険: Ubuntu archive自体の失敗や遅さは防げない。run 48793556411の `pages-webkit` では、Ubuntu archiveからのpackageの取得が「Fetched 138 MB in 7min 41s (300 kB/s)」で、導入に497.5秒かかった。

browserの導入をcacheしない。上の33 jobで、Playwrightのbrowserの取得（最初の `Downloading` から最後の `downloaded to` まで）は1 jobあたり3.2–11.9秒で、導入の全体は13.2–53.2秒（上の497.5秒の1 jobを除く）だった。残りはaptのpackageの更新と導入である。browserのcacheで減るのは取得の部分だけで、aptのpackageは減らない。cacheの復元にも時間がかかる（測っていない）。時間は、各jobのlogの `PHASE <lane> browser-install-start` と `browser-install-end`（`registry-install` と `site-browser` ではstepの境界）の時刻から求めた。

### 通常の証跡保存

各laneは成功時も失敗時も、run ID・attempt・lane識別子付きのartifactとして `selection.json`、`selection.txt`、`lane-start.json`、`lane-end.json`、`events.jsonl`、`heartbeat.jsonl`、`runtime-versions.json`、`raw.log`、`log-summary.json`、`run-exit-code`、`report.json` とPlaywrightの `test-results/` を保存する。`runtime-versions.json` はbrowser導入後に実際に起動したChromium/WebKitの版と導入済みPlaywright/Viteの版を記録する。`runner-info.json` は `lane-start` の最初（browser導入とtestの前）に取得したrunnerの実行環境で、CPUの型式（`lscpu`、`/proc/cpuinfo`、Nodeの `os.cpus()` の順）、論理CPU数と `nproc`、cgroupのCPU上限（`/sys/fs/cgroup/cpu.max`）、メモリ量（`/proc/meminfo`）、OS（`/etc/os-release`、kernel）、runnerの名前・OS・arch・image（`RUNNER_*`、`ImageOS`、`ImageVersion`）、DMIのvendorと製品名（`/sys/class/dmi/id`）、hostのproviderとregionを記録する。providerとregionは、runnerがjob logの冒頭に出す「Runner Image Provisioner」の `Cloud` と `Region` を、runnerのroot（`bin/Runner.Worker` の上のdirectory）の `.setup_info` から読む。GitHub-hosted runnerでは、Quality run 48390005816、48410076678、48426530062、48434818013、48450755697の各8 lane（当時の構成。計40 lane）で、このファイルからproviderとregionを読めた。読めない項目は `null` にし、`errors` に項目名と理由を残す。取得と書き込みの失敗で `lane-start` は失敗しない。環境変数は名前を指定して読み、全体は保存しない。後段の `aggregate` と `judge` は同一attemptのGitHub artifact ID、digest、取得したZIPの実バイトを照合してから展開する。uploadの失敗、必要ファイルの欠落、digest不一致、実測版と固定依存・browser metadataの不一致は判定の失敗とする。

- 対象のcheckout SHA/tree、前後のclean状態、workflow/run/attempt、job/lane、project、workers、コマンド、開始・終了時刻と元の終了コード。
- Playwrightの列挙と選択、機械可読の実行結果、標準出力と標準エラーの生ログ、判定に使ったID集合。consoleへの表示とファイルへの保存を両立し、ログ保存のために元の終了コードを変えない。
- Node.js、npm、Playwright、Vite、Chromium/WebKit、runner imageの版、lockfile、台帳、config等の入力digest。artifactのファイルdigest、GitHub artifact ID/digest、取得したZIPのdigest。
- 失敗時に生成されたtrace、screenshot、個別診断。存在しなかったものは欠落として記録し、生成されたことにしない。無進捗とjobのtimeoutを区別するため、最後のテスト進捗時刻とrunnerの診断を保存する。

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

PRのrunの途中でbase branchが進むと、GitHubはPRのmerge commit（`merge_commit_sha`）を新しいtipの上に作り直す。PRがbase branchと衝突するようになった場合は `merge_commit_sha` が `null` になる（PR #91は、main 2ecec6faの後に `mergeable` がfalse、`merge_commit_sha` が `null` だった）。runの再実行は元のeventと同じ `GITHUB_SHA` と `GITHUB_REF` を使い（GitHubの文書「Re-running workflows and jobs」）、判定のjobは `ref: ${{ github.sha }}` でcheckoutするので、判定器が照合するのは作り直される前のmerge commitである。範囲限定の判定（`preview-scoped`）、raw集約（`preview-full-run1`）、正式の判定（`preview-full`）は、runの `github.sha` がPRの照合時点の `merge_commit_sha` と違っても（`null` を含む）、ほかの照合がすべて通れば、そのrunのmerge commitを受け入れる（`preview-full-ci.mjs` の `checkoutIdentity`）。ほかの照合は、`github.sha` が2つの親を持つcommitであること、第2親がrunのeventのPRのhead SHAであること、treeがcheckoutのtreeと一致すること、第1親がPRの `base.sha` またはその子孫で、照合時点のbase branchのtipの祖先またはtipであること、run・attempt・lane・artifactの照合（従来どおり）である。それぞれ別の理由で `decision: "error"` になる（`second parent <sha> is not the PR head <sha>`、`tree <sha> differs from the checkout tree <sha>`、`is not in base branch`、`is not the PR base <sha> or a descendant of it`）。照合時点のPRのheadがrunのeventのheadと違う場合（runの途中でPRのheadにpushした場合）は、従来どおり受け入れない（`PR head <sha> is not the run's head <sha>: the PR head moved after the run started`。runの `pull_requests` のheadが進んでいれば、その前の `GitHub run does not identify this PR head and base` で止まる）。この変更の前は、`merge_commit_sha` が一致しない場合はすべて `PR merge checkout differs from the GitHub head, base or tree` で `decision: "error"` になり、再実行でも通らなかった（PR #91のrun 49449137442の `preview-full`）。判定の記録（`preview-full` と `preview-scoped` の `verdict.json`、`preview-full-run1` の `raw-verdict.json`）は、`pullRequestMerge` に、検品したmerge commit（`mergeCommit`。`sha` と同じ）、そのtree（`tree`）、第1親（`testedBase`。検品したbase）、第2親（`head`）、eventのPRのbase（`eventBase`）、照合時点のPRの `merge_commit_sha`（`currentMergeCommit`。40桁のSHAでない場合は `null`）、両者が違うか（`superseded`）を記録する。main pushのrunでは `null`、判定器が例外で中断した記録（`decision: "error"`）にはこのfieldがない。`superseded` が `true` の記録は、`testedBase` の上のPRのheadを検品した結果であり、PRの現在のmerge commitを検品した結果ではない。必須のcheckと `quality-summary` の意味は変わらない（`preview-full` のsuccessは、`pullRequestMerge` に記録したmerge commitを検品した結果である）。`superseded` が `true` の結果の全件の結果の再利用（PR #68の `full-reuse.mjs`。この変更の時点のmainにはない）は、同じtreeのrunにだけ行う。失敗したtestを保護されたEnvironmentの審査で合格にする経路（`parallel-review.mjs` の `parallelReviewProblems`）は変えていない。この経路は従来どおりPRの照合時点の `merge_commit_sha` との一致を求めるため、`superseded` のrunの失敗は審査で合格にならない（mainの `linux-full-failure-review` にはprotection ruleがなく、現在はどのrawの失敗も `preview-full` を失敗にする）。GitHubがmerge commitを作り直す時点は確認していない。

`aggregate` は9 laneの原票を検査し、`raw-verdict.json` に `schemaVersion: 2`、`decision: "raw"`、`verdict`、`reviewEligible`、`failedTests`、`lanes`、run ID・attempt・SHA・tree、`pullRequestMerge` を記録する。`aggregate`、`judge`、`scoped-judge` は、laneごとの `runner-info.json` の値（CPUの型式、論理CPU数、`nproc`、メモリ量、provider、region、runnerの名前、image）を `runnerEnvironments.lanes` に並べ、laneの間で2つ以上の値がある項目を `runnerEnvironments.differs`、値のないlaneを `runnerEnvironments.unknown` に記録し、同じ一覧を表にしてjob summaryに出す。表の「not captured」列は記録のあるlaneの `errors` の項目名、「record problems」列はlaneの `problems` で、記録のあるlaneの形式の不一致もここに出る。job summaryへの追記に失敗した場合はその旨を出力し、終了コードと判定は変えない。この一覧は合否の判定に使わない（`usedForVerdict: false`）。`runner-info.json` の欠落、JSONでない内容、形式の不一致は一覧の `problems` に記録し、判定の理由にはしない。`judge` は再取得した原票とGitHubのjob・承認記録を評価し、`verdict.json` に `decision: "raw-pass"`、`"evaluated-failures"`、`"raw-invalid"`、`"review-rejected"` または `"error"` を記録する。`rawOutcome` と最終 `verdict` は別の値であり得る。再実行のartifactは新しいattemptの証跡である。古いattemptのファイルを新しいattemptへ混ぜない。token、認証header、cookie、全環境変数、機密を含むtraceを無確認でartifactに載せない。

### 全件の結果の再利用（preview-full-reuse）

2026-12-14の所有者の規則により、内容と検品の条件が同一であることを証明できるcommitでは、全件の9 laneを実行せず、前に受理された全件の結果を再利用する。規則は次の3つである。

- 再利用には、製品のコード、依存、検品の条件が同一である証拠が必要である。git tree、lockfile、生成物、検品の設定を必要に応じて比べる。
- 振る舞いを変え得るものは、もう一度検品する。
- 検品の範囲を減らさない。出荷する状態は、同一であると示した条件で、一度は検品されている。

`plan` が `full=true` を選び、`date_only` でない場合、job `preview-full-reuse` が `static` と並行して動く（`scripts/quality/full-reuse.mjs` の `search`、`builds`、`decide`）。

再利用の元（source）は、次をすべて満たすrunの中で最も新しい1件である。

- このrepositoryのQuality workflow（`.github/workflows/quality.yml`）の、`main` へのpushまたはPR（forkのPRを除く）のrunで、状態がcompletedである。検索は、検索の時刻から30日以内（GitHubがrunの再実行を受け付ける期間）に作成されたrunを、状態を問わずに一覧する。GitHubの一覧は作成の時刻でだけ絞れ、作成の時刻の順に100件ずつのpageで返るため、`total_count` の件数をすべて読むまでpageを読む（最大10 page）。GitHubはpageを位置（何件目からか）で区切るため、pageを読む間にrunが作成されると後のpageが1件ずつずれ、1件のrunが2つのpageに入り、作成されたrunは読んだどのpageにも入らない。読んだrunの数が `total_count` に届かない場合は、最初のpageからもう一度だけ読む（2回目は同じGETもcacheを使わずに送る）。2回目も届かない場合は検索を止め、再利用しない。読んだ回数は記録（`window.readings`）に残す。一覧したrunのうち、最後の状態の変化（`updated_at`）が検索の時刻から7日以内（artifactの保存期間）のrunだけを、`updated_at` の新しい順に最大30件調べる。7日より前に作成され、その後に再実行されたrunも調べる。`updated_at` が7日より前のrunの数は記録（`window.outsideWindow`）に残す。2026-12-15の時点で、Quality workflowのrunは2026-12-03以降の203件（3 page）で、そのうち175件が7日以内に作成された。1日に約25件のまま30日分になると約750件（8 page）になる（計算）。`updated_at` はrunの再実行でも新しくなるため、前に作成されたrunの再実行の結果は、その後に作成されたrunの結果より先に調べる。completedでないrunは元にしないが、下の失敗の確認には使う。30件の上限は、APIを呼ばずに分かる条件（このrun自身、fork、別のworkflow、`main` へのpushとPR以外のevent）を満たすrunだけに数え、満たさないrunの数を記録（`window.skipped`）に残す。変更範囲限定のrun、取り消されたrun、completedでないrunは、jobやartifactを読まないと分からないため、30件に数える。
- 最新のattemptの `preview-full` jobがsuccessである。その判定のartifact `preview-full-<run>-<attempt>-verdict`（最新のattempt以下で番号の最も大きいもの。「Re-run failed jobs」のattemptは前のattemptの `preview-full` を引き継ぐ）を、GitHubのartifact IDとZIPのSHA-256で認証する。そのartifactの保存期限（`expires_at`）が検索の時刻から6時間以上先である（判定器と、`preview-full` だけの「Re-run failed jobs」が後で同じartifactを取得するため）。
- 判定が `verdict: "pass"`、`decision: "raw-pass"` である。9 laneのすべてのtestが合格したことを表し、失敗の個別評価（`evaluated-failures`）と再利用した結果（`reused-full`）は元にしない。9 laneの名前、laneごとの失敗0件、終了コード0、`tests` が `expected` と `skipped` の和であること、laneのartifactのIDとdigest、laneごとのrunner imageの記録を確かめる。
- 判定に記録されたcommit（pushではrunのhead、PRではmerge commitで、第2親がrunのhead）のtreeが、GitHubの `GET /commits/<sha>` でも判定のtreeと一致する。

検索は最後の状態の変化の新しい順にrunを調べるため、元より前に調べたrunは、元より後に状態が変わったrunである。元のrunは、`preview-full` の判定の後にも状態が変わる（`quality-summary` などの後のjobの終了、別のjobの再実行）。そのため、元を見つけた後も、元の判定のartifactの作成の時刻（`created_at`）より後に状態が変わったrunを、順序で元より後に来るものも含めてすべて調べる（30 runの上限は使わず、要求の上限は使う）。そこに合格以外の結果があれば再利用しない。調べたrunの数は `window.afterSource` に、各runは `inspected` に `no other result after the source` か `blocks reuse` で記録する。作成の時刻のない判定のartifactは元にしない。そのrunの中に、このrunと同じlaneの入力（同じtree、またはrelease metadataだけが違うtree）で合格以外の結果を報告したものがあれば、検索をそこで止め、再利用しない（9 laneを実行する）。同じ内容で後から合格以外の結果があるのに、前の合格を使わないためである。合格は、`verdict` が `pass` で、`failedTests`、`reasons`、`rawReasons` が空かないもの（`raw-pass`、`reused-full`、合格のraw集約）である。それ以外はすべて止める。失敗したtest（失敗を審査して合格にした `evaluated-failures` を含む）、失敗したtestのない `raw-invalid`（laneが0以外の終了コードで終わった場合）、`error`（laneのtimeoutやartifactの欠落など）を含む。ただし、再利用の判定器が合格しなかった判定（`decision: "reused-full"` で合格でないもの。GitHubのAPIの誤りなど）は結果に数えず、判定がないものとして読む（raw集約があれば、それを読む）。そのattemptではlaneを実行しておらず、その入力のtestの結果ではないためである。判定器（`aggregate`、`judge`、`scoped-judge`）は、`error` の記録にも、checkoutが `github.sha` のcleanなcheckoutであれば、そのcommitとtree（`sha`、`tree`）を記録する（`parallel-full-ci.mjs` の `errorInputs`）。completedでないrun（raw集約の失敗が審査を待っているrun、再実行の途中のrun）も、すでに報告した結果で検索を止める。結果は、そのrunの最新の判定（`preview-full` の `verdict.json`）で読む。判定がない、読めない、合格でなくtreeを持たない、または最新のraw集約より古い場合は、最新のraw集約（`preview-full-run1` の `raw-verdict.json`）も読む。変更範囲限定の判定（`preview-scoped` の `verdict.json`、artifact `preview-scoped-<run>-<attempt>-verdict`）の最新のものも読む。変更範囲限定のrunは計画した区分のlaneだけを検品するが、そこでの合格以外の結果も、同じ入力のtestの結果だからである。保存期限の過ぎた（`expired` の）artifactは、記録がないものとして扱う。Qualityは判定とraw集約のartifactをすべて同じ日数（`retention-days: 7`）保存するため、期限の過ぎた記録は、元にできる判定（期限が過ぎていないもの）より前にuploadされており、その結果は元の合格より前の結果である。treeは記録のtree、それがなければpushのrunのheadのtreeを使う。treeが分からないrun（記録にtreeのないPRのrun）は、入力が同じでないと示せないため止める。ただし、取り消され（runの `conclusion` が `cancelled`）、かつ同じeventとbranchのより新しいrunがあるrun（置き換えられたrun）は止めない。新しいpushで取り消されたPRのrunは、判定とraw集約に `error`（`GitHub run does not identify this PR head and base`）を記録する（run 49230445845。`errorInputs` の前の判定器はtreeを記録しなかった）。そのrunは古いheadを検品していた。取り消されていない置き換えられたrun（laneのtimeoutなど）は、同じtreeの新しいpushで置き換えられた場合があるため、treeが分からなければ止める。置き換えられたrunでも、treeのある記録が合格以外なら止める。元の条件のどこで元にならなかったrunでも、この確認はjobの結果に関係なくartifactの一覧から行う（判定のartifactをすでに読んだ場合は、もう一度downloadしない）。判定、raw集約、変更範囲限定の判定のいずれもないrun（raw集約の前に取り消されたrun）は、検索を止めない。一覧にある判定かraw集約をdownloadできないか、JSONとして読めない場合は、合格以外の結果の可能性があるため検索を止める。ただし、そのrunのtreeがrelease metadata以外で違うと分かる場合と、取り消されて置き換えられたrunでtreeが分からない場合は止めない。artifactの一覧の取得やtreeの比較で誤りが起きた場合も、検索を止める。

検索は、GitHubのAPIの要求を1回あたり150件まで送る（同じGETは1回だけ送り、artifactのdownloadも数える）。上限に達すると検索を止め、再利用しない。GitHubの文書では、`GITHUB_TOKEN` の要求はrepositoryごとに1時間1,000件までであり、実行中の他のQualityのrunの判定器（`parallel-full-ci.mjs`）と共有する。run 49235898519（2026-12-14）の検索では、`GET /rate_limit` が上限5,000件、検索の前の残り4,971件、後の残り4,896件を返し、検索は30 runを調べて85件の要求を送った（上限の値が文書と違う理由は確かめていない）。同じ検索では、runの一覧が最初のpageの100件だけだった（pageを読む前の版）。そのため、検索の前に `GET /rate_limit`（この要求は上限に数えない）で残りを読み、300件より少なければ検索せずに9 laneを実行する。残りの値（検索の前と後）と送った要求の数を `search.json` の `rateLimit` と `requests` に記録する。元がrelease metadataだけの違いの場合、元のtreeの再構成で送るblobの要求（違うpathの数）は上限に加える。元を見つけるまでに上限を使い切っても、再構成で元を失わないためである（`requests.limit` が150を超えることがある）。

次の条件のどれか1つでも成り立たなければ、再利用せずに9 laneを実行する。

1. treeの比較（`git ls-tree -r` と GitHubの `GET /git/trees/<tree>?recursive=1` のpath、mode、object IDの比較）が、次のどちらかである。
   - same-tree：元のtreeとこのrunのtreeが同じGit tree object IDである。treeは、製品のコード、試験、lockfile、Playwrightのconfig、台帳、workflow、CIのscriptをすべて含む。
   - release-metadata：違うpathが `registry/releases/manifest.json` と `registry/releases/v<版>-release-notes.md` だけである（公開日とrelease notesの変更）。公開済みの版のfolder（`registry/releases/v0.1.1/` など）を含め、ほかのpathはrelease metadataとして扱わない。このときは、次の3つも成り立つ必要がある。
     - 元のtreeの再構成：このrunのtreeを読んだ一時のindexで、違うpathを元のblob（GitHubの `GET /git/blobs/<sha>` で取得し、`git hash-object -w` でobject IDを確かめたもの）に置き換え、`git write-tree` で作ったtreeのIDが元のtreeのIDと一致する。違うbyteがどこかを、記録ではなくGitのobjectで確かめる。
     - 参照の検査：laneが実行するか読むfile（`preview/`、`registry/`（`registry/releases/` を除く）、`vendor/`、`package.json`、`scripts/verify/*`、`scripts/quality/parallel-*.mjs`、`scripts/quality/preview-*.mjs`、`scripts/quality/github-artifact.mjs`）に、releaseのpathを指す文字列（正規表現 `` registry/releases|releases/|release-notes|manifest\.json|["'`]releases["'`] ``）が0件である。staticの `full-reuse.test.mjs` は、このrepositoryのlaneの入力でこの件数が0件であることを確かめる。laneの入力にこの文字列（例: web app manifestの `manifest.json`）を加える変更はstaticで失敗する。その場合は、その入力の文字列を変えるか、release metadataの変更で常に9 laneを実行することを受け入れてこのtestを変える（実行時は、1件でもあればrelease-metadataで再利用しない）。
     - 生成物の比較：このrunのtreeと、元のblobを書き戻した作業treeで、Previewのproduction build（`vite build --config preview/vite.config.ts`）のfileごとのSHA-256の一覧が一致する。比較の後に作業treeを戻し、`git status` が空であることを確かめる。
   - 元の判定の `pullRequestMerge.superseded` が `true` の場合（PRのrunの途中でGitHubがPRのmerge commitを作り直し、判定器が作り直される前のmerge commitを検品した結果として受け入れた場合）は、same-treeだけを認め、release-metadataでは再利用しない。判定器は `pullRequestMerge` を、作り直されたmerge commitを受け入れる変更から記録する。それより前の判定にはこのfieldがない。fieldがある場合は、`null`（main push）か、`superseded` が真偽値で `mergeCommit` と `tree` が判定の `sha` と `tree` と同じobjectであることを求める。
2. runner image：元の9 laneのrunner imageの版（`ImageVersion`）が1つで、このrunの `preview-full-reuse` jobのrunnerの版と同じである。
3. attempt：このrunのattemptが1である。「Re-run all jobs」のattempt 2以降は、常に9 laneを実行する。

比べないものは次の4つで、記録（`conditions.notCompared`）にも書く。

- `playwright install --with-deps` が入れるaptのpackageの版
- runの日時
- runnerのCPU・メモリ・region
- release-metadataの場合、Viteのdev serverだけが実行するcode（`import.meta.env.DEV` の分岐など）と、laneのcodeが計算したpathやdirectoryの一覧で読むfile。laneはdev server（`preview/playwright.config.ts` の `webServer`）を検品し、生成物の比較はproduction buildだけを比べる。これらを調べるのは参照の検査（laneのinputの文字列の検索）だけである。

aptのpackageの版とrunnerのhardwareは、1つのrunのlaneの間でも異なり、9 laneを実行する場合もそろえていない。

合格以外の結果の確認が見ないものは次のとおりである。検索の時刻の30日前より前に作成されたrunは一覧に入らない（GitHubはそのrunの再実行を受け付けないため、新しい結果は出ない）。再利用の判定器（`preview-full` の `full-reuse.mjs judge`）は、元のrunを確かめた後に、元の判定のartifactの作成の時刻より後に状態が変わったrun（元のrunを含み、このrunを除く）の確認を、検索と同じ条件でもう一度行う（runの一覧をもう一度読み、要求の上限150件を検索とは別に使う。判定のartifactの取得で読むartifactの一覧も、この上限に数え、同じ一覧は1回だけ送る）。検索から判定器までの間（release-metadataで再利用したrun 49222033402では、検索のstepの終了（05:47:52Z）から `preview-full` の開始（05:49:32Z）まで100秒。`preview-full` は `static` の終了を待つ）や、`preview-full` だけを再実行する「Re-run failed jobs」までの間に、同じ入力の別のrunが合格以外の結果を出した場合、判定器は `verdict: "fail"` を記録し、`preview-full` は失敗する。runの一覧を2回読んでも読み切れない場合と、要求が上限に達した場合も、判定器は失敗する。確認したrunの数、確認の起点の時刻、送った要求の数は判定の `afterSource`（`runsChecked`、`since`、`requests`）に記録し、job summaryにも出す。判定器の確認より後に状態が変わったrunは見ない（判定器の確認から `quality-summary` の終了までの間に出た結果と、このrunの終了の後に出た結果は、このrunの結果を変えない）。その結果は、後の検索では元の条件と失敗の確認に使われる。`updated_at` が結果と関係なく新しくなる場合（GitHubが `updated_at` を変える操作の一覧は確認していない）は、そのrunを先に調べるだけで、失敗の確認は減らない。そのrunが元の条件を満たしても、元の判定より後に状態が変わったrunは、元を決める前に調べる（上記）。1つのrunのartifactが100を超える場合、artifactの一覧を1回の取得（`per_page=100`）で読み切れないため、そのrunは元にならず、検索を止める（`artifact list is incomplete`）。artifactの取得（`github-artifact.mjs` の `verifiedArtifact`）も同じ一覧を使うため、そのrun自身の判定器も同じ理由で失敗する。2026-11-15以降に作成されたQualityの207 runでは、attemptの最大は3（1 run）で、artifactを数えた4 runでは3〜15（全件の1 attemptのrun 49434521530で14）だった。100を超えるのは、全件のattemptを7回以上行ったrunである。日付だけの変更の継承（`date-only-ci.mjs`）の基点は、従来の1 runnerの7段階の記録（artifact `preview-full-<run>-<attempt>-run1`）を求める（`release-date-integration-fixture.mjs` の `verifyBaselineGithub`）。9 laneのrunはこのartifactを作らない（main pushのrun 49198518588のartifactは9 lane、`raw-verdict`、`verdict` などで、`run1` はない）ため、9 laneのrunも、再利用したrun（`reused-full`）も、この基点にならない。日付だけの変更（`registry/releases/manifest.json` だけの変更。planでは全件）は、基点を検証できない場合 `date_only` が `true` にならないため、全件の範囲でこの再利用の検索を行う（release metadataの再利用の対象である）。

`preview-full-reuse` は、調べたrunごとの結果と理由、選んだ元、比較の内容を `proof.json`（artifact `preview-reuse-<run>-<attempt>-proof`。`search.json`、`builds.json` も含む）とjob summaryの表に残す。各stepは `continue-on-error` で、検索の誤り、timeout、proofのuploadの失敗のどれでも出力 `reuse` は `false` になり、9 laneを実行する。stepの制限時間（検索6分、`npm ci` 5分、buildの比較5分、判断2分、proofのupload 2分、合計20分）はjobの制限時間（25分）より短く、遅いstepはjobのtimeoutではなく `reuse=false` で終わる。job自体が失敗または取消になった場合（checkout、setup-node、runnerの喪失、jobの制限時間）も、9 laneと `preview-full-run1` は実行する。このjobのsetup-nodeはnpmのcache（`cache: npm`）を使わない。`npm ci` はrelease-metadataの場合にだけ実行するため、cacheが復元されず `npm ci` も実行しない場合に、setup-nodeの後処理のstepが存在しないcacheのdirectoryを保存しようとしてjobを失敗にする可能性があるためである（GitHub上では確かめていない）。そのため、release-metadataの場合の `npm ci` はcacheなしでpackageを取得する。jobにはjobの単位の `continue-on-error: true` を付け、job自体の失敗でrunを失敗にしない。runの結果は9 laneと判定で決まる。9 laneを省くのは、jobがsuccessで出力 `reuse` が `true` の場合だけである。job自体が失敗した場合の `needs.preview-full-reuse.result` の値（`failure` か `success` か）と出力 `reuse` の値は、GitHub上では確かめていない。推測: 出力は式 `steps.ready.outputs.reuse || 'false'` で `false` になる。出力が空でも `true` ではないため、9 laneは実行する。`quality-summary` は、結果が `failure` なら9 laneの結果を求め、`success` なら出力が `true` か `false` であることも求める（空なら問題として記録し、runは失敗する）。

9 laneは `static` と `preview-full-reuse` の両方の終了を待つ。`preview-full-reuse` が `static` より長い場合、9 laneの開始はその差だけ遅れる。元が見つからなかったrun 49213283339（PR #68、2026-12-14）では、`preview-full-reuse` は59秒（検索は30 runで37秒）、`static` は149秒で、9 laneの開始は遅れていない。release-metadataで再利用したrun 49222033402（検証だけのPR #73、2026-12-14）では、`preview-full-reuse` は33秒（検索5秒、`npm ci` 7秒、buildの比較3秒）、`static` は116秒だった。この `npm ci` の7秒はnpmのcacheを使った時の値で、cacheを使わない `npm ci` の所要はCIで計測していない。buildが一致しない場合や、buildの比較の後に誤りで終わる場合の所要は、CIで計測していない（buildの比較までの所要は同じで、9 laneの開始は `static` より遅れないと推測する）。遅れの上限は、`preview-full-reuse` のjobの制限時間（25分）から `static` の所要を引いた時間である（計算）。stepが制限時間で終わる場合は、stepの制限時間の合計（20分）とcheckout・setup-nodeの時間（上の2 runで11秒と16秒）から `static` の所要を引いた時間になる。この遅れはrunの所要に加わる。

`reuse=true` の場合、9 lane、`preview-full-run1`、`preview-full-review` はskippedになり、`preview-full` は `full-reuse.mjs judge` を実行する。判定器はこのattemptのproofのartifactをartifact IDとZIPのSHA-256で認証し、proofのrun・attempt・SHA・treeが現在のcheckoutと一致することを確かめる。次に、元のrunの照合（proofに記録した元のattemptのjob、判定のartifact IDとdigest、判定の内容、commit、image、treeの比較）をもう一度行い、proofの値と一致することを確かめる。元のrunは、runの最新のattemptではなく、proofに記録したattempt（`GET /actions/runs/<run>/attempts/<attempt>`）で読む。検索の後に元のrunが再実行されても、そのattempt、その `preview-full` job、その判定のartifactは変わらないためである。再利用の判定器が失敗した場合（元のcommitやtreeを読めない、元の判定のartifactの保存期限が過ぎた、APIの誤りなど）は、「Re-run all jobs」で再実行する。attempt 2以降は再利用しないため、9 laneを実行する。「Re-run failed jobs」は `preview-full` だけを再実行し、`preview-full-reuse` の出力（`reuse=true`）と同じproofで同じ判定を繰り返すため、原因が続く場合は同じく失敗する。release-metadataでは、元のtreeの再構成と参照の検査ももう一度行い、buildの比較は認証したproofの値を使う。結果は `verdict.json`（`decision: "reused-full"`、元のrunとattempt、判定のartifact、lane、比較の内容、image、元の後に状態が変わったrunの確認（`afterSource`）、proofに記録した検索の内容（`search`））に記録し、同じ内容をjob summaryに出す。`quality-summary` は、`full=true` で `date_only` でない場合に `preview-full-reuse` の結果を確かめる。successなら出力 `reuse`（`true` か `false`）を求め、`true` なら9 lane、`preview-full-run1`、`preview-full-review` のskippedと `preview-full` のsuccessを求め、`false` なら従来どおり9 laneの結果を求める。failureかcancelledなら再利用はなく、従来どおり9 laneの結果を求める。全件以外の範囲と `date_only` では `preview-full-reuse` のskippedを求める。

再利用は全件の9 laneだけに行う。`static`、`site-browser`、`registry-install`、`skills-package`、`skills-fixtures`、変更範囲限定の `preview-scoped` は、再利用の有無にかかわらず毎回実行する。`static`、`site-browser`、`registry-install` はrelease metadataを読む（Registryのbuild、siteのchangelog、配布物の確認）ため、release-metadataの再利用でも新しい内容で検品される。Pagesの公開の条件（`publication-gate.mjs`）は、同一SHA・最新attemptの `plan`、`static`、`site-browser`、`registry-install` の成功のままで、この再利用で変わらない。

### 失敗と限定再現

失敗したIDと原ログを先に固定する。失敗位置、期待値、実際値、到達済みと未到達の操作を記録し、製品コード・試験コード・環境のどこに原因があるかを調べる。環境由来と判断するときも条件と影響範囲を実測する。原因不明のまま全件を再実行して成功を待たない。製品または試験を修正した場合は新しいSHAの候補として検品する。

限定再現では、失敗した project と完全なIDを指定した一時的なPlaywright `--test-list` を使う。形式は `[project] › <spec>.spec.ts › <describe> › <title>` で、必要なタイトル階層をすべて書く。共有ロックと空きポートを確認し、出力先を新しく作ってから、次の形で実行する。

```sh
PREVIEW_TEST_PORT=<空きポート> PLAYWRIGHT_JSON_OUTPUT_FILE=<出力先>/report.json \
  node node_modules/playwright/cli.js test -c preview/playwright.config.ts \
  --test-list=<一時選択ファイル> --project=<失敗したproject> --workers=<laneのworkers> \
  --reporter=list,json --output=<出力先>/test-results --trace=retain-on-failure
```

`<laneのworkers>` は失敗したlaneの値（`ssr` は3、他のlaneは2。`LANES` の `workers`）である。`patterns-chromium-desktop` laneの `desktop` projectの失敗を同じtraceの条件で再現するときは `PREVIEW_TRACE_PROFILE=chromium-desktop-noscreencast` を、`patterns-webkit` laneと `pages-webkit` laneの `webkit` projectのときは `PREVIEW_TRACE_PROFILE=webkit-desktop-noscreencast` を加え、`--trace=retain-on-failure` を外す。

候補のSHA、`.node-version` と実Node/Playwright/browser、config、worker数、環境変数、出力先を記録し、元のtimeout、retry、skip、期待値を保持する。限定実行の結果は原因調査の証拠であり、元の正式lane結果やverdictを置き換えない。

保護Environment `linux-full-failure-review` を使った個別評価は、[失敗記録の規約](linux-failure-review.md)に従う。必須レビュアーとして作成・実行に関与しないUserを登録し、self-reviewと管理者bypassを禁止する。承認は当該run/attempt、失敗ID、原因・製品影響、原票digestに対して行い、過去の承認を移植しない。Environment未設定、証拠不足、重大な製品問題、原因未確定の失敗は承認で成功に変えない。

承認コメントは `scripts/quality/parallel-review.mjs` が検証するJSONで、`schema: 2`、`repository`、`workflow`、`runId`、`attempt`、`sha`、`tree`、9件の `rawArtifacts`（lane、GitHub artifact ID、digest）、9件の `laneJobIds`、`aggregateJobId`、`reviewJobId`、全失敗を列挙した `failures` のみを含める。各失敗には判定が記録したhashの `id` と、`classification`、20文字以上の `cause` と `impact`、同じリポジトリの `evidence` リンク、条件に応じた `productProof` または `knownIssue` を含める。許容分類は `ci-environment`、`test-definition`、`minor-product` に限る。後二者にはそれぞれ独立した製品正常性の根拠、または同じリポジトリの既知Issueが必要である。コメントの形式と原票の照合に失敗した承認は正式成功にしない。

2026-12-09の所有者向け読取記録では、このEnvironmentには必須レビュアーが登録されておらず、管理者bypassが許可されていた。この状態で個別承認の経路は成立しない。リポジトリ所有者が独立したUserのアクセスと必須レビュアー登録、self-review禁止、bypass無効を設定し、判定前に保護ルールを再読取する。判定コードは承認者の権限APIが `read`、`write`、`admin` のいずれかを返すことを要求するが、この個人所有リポジトリへのcollaborator招待は実際には書き込み権限を付与するため、招待先と権限を所有者が確認する。GitHubのjob成功表示を独立した人の承認とみなさない。

## 証跡の再利用と旧全件反復の終了

同一SHAだけでは証跡の再利用を認めない。全件の9 laneの結果の再利用は、上の「全件の結果の再利用（preview-full-reuse）」の条件で、元のrun/attemptに結び付いた認証済みの判定と、treeの比較、release metadataの場合の再構成・参照の検査・生成物の比較を記録した場合だけ行う。treeが同じであれば、ソース、lockfile、Playwright/config、台帳と選択ID集合、browserの版（lockfileのPlaywrightで決まる）、project、skip/retry/timeoutはすべて同じである。それ以外の検品（`static`、`site-browser`、`registry-install`、Skills、変更範囲限定の検品）は再利用しない。失敗の個別評価とEnvironmentの承認は同一run/attemptのものを用い、別runからの継承はしない。証明できない場合は必要な検品を新しい候補で実行する。

既存のv0.1.0公開日だけの例外は[公開判断の条件](../web/registry-gallery/quality-release.md#publication-decision-for-verification-findings)に従う別の経路であり、この文書の範囲選択だけで成立しない。既存の正式証拠を参照する場合も、固定基点、直接子、変更が日付だけであること、生成物差分、対象run/attemptを例外の判定コードで証明する。

旧方式の逐次7段階全件を、失敗するたびに繰り返す運用は終了する。移行時は次の順で行う。

1. 基準の旧 `--list` 原票と新台帳のID完全一致、scopeの実path fixture、選択の逆検査を固定し、独立PR候補のSHAを記録する。
2. 同じ候補で限定した1本のbrowser laneを実行し、選択ID、元の終了コード、生ログ、JSON、trace/画像、artifact digestと判定入力を確認する。パイロットを正式全件の合格として扱わない。
3. 判定スクリプトとworkflowの統合後、新しい正式候補を1回起動し、全laneのID完全性、raw outcome、run/attempt/SHAの同一性、静的・site・Registryの必要jobを確認する。移行前の判定経路と公開条件を確認し、保護Environmentの設定が成立していなければ失敗評価を成功にしない。
4. 切替を記録した後は新しい排他的laneとscope判定を通常入口にする。旧 `full-pair.sh` や旧CI全件の反復をCI成功のために追加しない。新経路の失敗は該当IDの限定再現と原因調査に進み、解決後の新SHAで必要な範囲を判定する。

ローカルの正式コマンドや公開判定を変更するときは、検品規約、workflow、判定スクリプト、文書の整合を同じ候補で確認する。移行の根拠が不足している間は、旧証跡を新判定の成功に見せず、未検証範囲を明示する。
