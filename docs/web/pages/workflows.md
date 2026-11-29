# Workflows（Pages）

複数の判断と処理を順に行う業務の画面。初期の対象は、Multi-step Registration（契約の登録）と Import（顧客の取り込み）の 2 種類である。Export、Approval、Job History は将来の対象で、独立した Page として作らない（[overview.md](overview.md)）。

- 状態：実装済み（2026-11-29。担当：04 Workflows。ブランチ `feat/pages-workflows`）。v0.1 の確定は、Integration Review（08）の後に行う
- 前提：[共通の契約](reference-contract.md)、[Multi-step Workflow](../patterns/multi-step-workflow.md)、[Import & Export](../patterns/import-and-export.md)、[Create & Edit](../patterns/create-and-edit.md)、[Unsaved Changes](../patterns/unsaved-changes.md)、[Permission States](../patterns/permission-states.md)

| Page | 資料 | Registry | route の ID | 個別のプレビュー |
| --- | --- | --- | --- | --- |
| Multi-step Registration | [multi-step-registration.md](multi-step-registration.md) | `registry/pages/workflows/multi-step-registration.tsx`（`MultiStepRegistration`） | `workflow.contract-registration`（`customerId`） | `#/pages-contract-registration` |
| Import | [import.md](import.md) | `registry/pages/workflows/import.tsx`（`ImportPage`） | `workflow.import`（`jobId`） | `#/pages-import` |

## 2 つの Page の関係

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-workflows-recovery-dark.svg">
  <img alt="失敗と回復の図。1 開始と再処理の応答が届かない場合は、始められたかを確認できていないと示し、実行のボタンを止め、確認で operations.status を照会する。始まっていた場合はそのジョブの結果を示し、始まっていなかった場合は同じ内容を同じ operationId で送り、権限が変わって示せない場合はもう一度は始めさせない。2 行の結果は、確定した失敗のうちサーバーが再試行できるとした行だけを新しいジョブで再処理し、ファイルを直す失敗は再処理の対象にせず件数を分けて示し、結果が不明な行は再処理せず状態を確認して確かめられない行を示す。3 契約の登録は、登録されたかを確認できていない間は登録のボタンを止め（Enter も）、顧客が途中で変わった場合は版の不一致として最新の顧客を示し新しい operationId で登録し直し、権限を失った場合は送信の前に止めて入力を隠し、権限が戻れば続けられる。下の帯に、通信の例外と中止はサーバーで処理されなかったことを意味せず、結果が不明の処理は照会するまで送り直さない、接続が回復しても送り直さない、照会にも現在の認可が必要である、とある。" src="../../diagrams/pages-workflows-recovery-light.svg">
</picture>

| | Multi-step Registration | Import |
| --- | --- | --- |
| 対象の記録 | 契約（顧客に結び付く） | 顧客（契約は作らない） |
| 集計への影響 | 登録した契約が MRR、契約企業数に入る | なし（顧客の登録だけでは MRR は変わらない） |
| 処理の単位 | 1 回の要求（`contracts.create`） | ジョブ（`imports.start` → 模擬の時計で数行ずつ処理） |
| 結果が不明のとき | 照会（`operations.status`）するまで、登録を送らない | 開始の照会は `operations.status`。行の結果が不明な行は、再処理しない |
| 入口 | 顧客の詳細（`customerId`）、または単独 | 顧客の一覧の Page Header、通知（`jobId`） |
| 出口 | 顧客の詳細の契約のタブ（`data.detail`、`tab: "contracts"`。履歴を置き換える） | 顧客の一覧（`data.list`）、別のファイルの取り込み |

両方の Page が守ること：

- 1 つの保存の対象は 1 つの hook だけが持つ（契約の入力は `useFormState`、手順は `useStepFlow`、列の対応付けは `useColumnMapping`）。Page は保存済みの値を別の state に持たない。
- 最終の処理は、1 回の操作で 1 回だけ送る。通信の例外は結果が不明として扱い、照会が終わるまで送り直さない（[reference-contract.md の 6 章](reference-contract.md#6-要求の結果)）。照会で「届いていない」とわかった場合だけ、同じ内容を同じ `operationId` で送り直す。内容を変えた場合は、新しい `operationId` を作る（プレビューが、内容の指紋 `stableKey` で区別する）。
- 最初の権限の確認が終わるまでは、入力の画面を作らない（Skeleton）。その後の再確認の間は、利用者が入力した値（選んだ顧客、ファイル、対応付け）を表示したまま、最終の操作（登録、取り込みの開始、再処理、キャンセル）と、新しく取得する保護された情報（顧客の検索、ジョブの結果）を止める。同じ利用者のまま権限を失った間は、入力を隠すだけで捨てない（権限が戻った場合に続けられる）。最終の操作は、送信の直前に `decideAccess(access.latest(), …)` で確かめ、許可されなければ送らない。利用者と組織が変わった場合は、枠（`ReferencePreview`）が画面を作り直す。
- 非同期の応答を待つ処理は、マウント中の画面だけに結果を反映する。移動と URL の更新（`onRegistered`、`onStarted`）は、応答を受けた state から effect で呼ぶ（アンマウントの後に届いた応答で、作り直した画面を操作しない）。
- 移動は、製品が渡すコールバックで行う（Registry の Page はルーターに依存しない）。未保存の変更の確認は、`useUnsavedChanges` と、製品のルーターの `confirmNavigation` が行う。

## 使用した Components と Patterns

| 種類 | 部品 | 使う Page |
| --- | --- | --- |
| Patterns | `useStepFlow`、`Stepper`（`currentLabel="hidden"`） | 両方 |
| | `useFormState`、`submitOnEnter`、`FormActions`、`SaveBlockerNotice`、`focusFormControl` | Registration |
| | `useUnsavedChanges` | 両方 |
| | `PageLayout`（Registration は `focused` 640px、Import は `standard` 960px）、`PageHeader` | 両方 |
| | `AccessState`、`DataRegionError` | 両方 |
| | `createImportColumns`、`useColumnMapping`、`ColumnMappingList`、`ImportValidationSummary`、`ImportIssueTable`、`reconcileImportResult`、`ImportResultSummary` | Import |
| | `JobStatusList`、`JobStatusItem`、`displayJobState`、`isJobActive` | Import |
| | `escapeCsvCell`、`exportFileName`、`TableScrollArea` | Import |
| Components | Alert、Button、Combobox（`useComboboxSearch`、`ComboboxStatus`）、Field、Input、Radio Group、Skeleton | Registration |
| | Alert、Button、Field、File Upload、Radio Group、Skeleton、Table | Import |
| プレビューの接続 | `useAccess`、`decideAccess`、`restrictionText`、`useBrowseData`、`stableKey` | 両方（`preview/src/reference/pages/workflows/`） |

新しい依存と、汎用の CSV・XLSX の解析は加えていない。CSV の解析は、既存の小さな処理（`parseCsv`）をプレビューの側で使う。`parseCsv` は、この PR で、共通の基盤の入口（`preview/src/reference/index.ts`。実体は `preview/src/reference/csv.ts`）から提供する形にした（規則は変えていない。`preview/src/data/forms-workflows/import-data.ts` も同じ関数を再び export する）。

## ファイル

| 種類 | ファイル |
| --- | --- |
| Registry | `registry/pages/workflows/multi-step-registration.tsx`、`registry/pages/workflows/import.tsx` |
| 個別のプレビューと接続点 | `preview/src/reference/pages/workflows/contract-registration-preview.tsx`（`ContractRegistrationPreview`、`ContractRegistrationScreen`）、`import-preview.tsx`（`ImportPreview`、`ImportScreen`）、`catalog.ts` |
| 検品 | `preview/tests/pages-workflows-registration.spec.ts`、`pages-workflows-import.spec.ts`、`pages-workflows-ssr.spec.ts`、`pages-workflows-screenshots.spec.ts` |
| SSR | `preview/src/ssr/pages-workflows-fixture.tsx`、`pages-workflows-client.tsx` |
| 図 | `scripts/diagrams/gen_pages_workflows.py` → `docs/diagrams/pages-workflows-{registration,import,recovery}`（`.drawio`、ライト用とダーク用の SVG） |

Reference Application（08）は、`ContractRegistrationScreen` と `ImportScreen` を、route の描画（`"workflow.contract-registration"`、`"workflow.import"`）にそのまま渡す。2 つの画面は、渡された `backend`、`router`、`scope` だけを使い、個別のプレビューの状態を持たない。

## 検品

```sh
npx playwright test -c preview/playwright.config.ts tests/pages-workflows --workers=3   # このグループだけ（PREVIEW_TEST_PORT=5484）
```

| ファイル | 内容 |
| --- | --- |
| `pages-workflows-registration.spec.ts` | 顧客の詳細から開いた場合の手順、プランと追加の席数の上限、戻ると入力が残る、確認からの変更、登録の後の移動と履歴の置き換え、顧客の検索、担当者への通知、結果が不明（届いた・届かなかった）、二重の送信、顧客の版の不一致、アーカイブ済みの顧客、見つからない顧客、未保存の変更の確認、権限の確認中と喪失と回復、組織の切り替え |
| `pages-workflows-import.spec.ts` | 手順の全体、検証の件数と行番号、送った行と方式、実際の進捗、顧客の追加（契約は変わらない）、通知、対応付けとファイルの差し替え、古い検証の応答、すべて正常な場合だけの方式、上書き、一部失敗の再処理、結果が不明な行、件数の欠落、開始の結果が不明（届いた・届かなかった）、キャンセル、通知から開いた結果、権限、未保存の変更、ファイルの保存 |
| `pages-workflows-ssr.spec.ts` | サーバーでの描画（決定的）、Hydration の不一致がないこと、Hydration の後の操作 |
| `pages-workflows-screenshots.spec.ts` | Desktop 1280 と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）のスクリーンショット（`preview/screenshots/<project>/pages-workflows-*.png`） |

Import のプレビューは、模擬の時計を実時間に合わせて進める（`followRealTime`）。検品は `page.clock.setFixedTime` で `Date.now` を止め、時計が実時間で進まないようにして、ジョブの進行を `clock.advance` で決める。

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| 契約の登録の手順 | 顧客 → 契約の内容 → 確認 の 3 つ。登録は確認の手順のボタンで行う | 指示書の例（顧客選択 → 契約条件 → 確認 → 登録）と同じ。共通の契約（`contracts.create`）の入力は、顧客、プラン、追加の席数、契約期間、開始日だけで、支払いなどの手順はない |
| 契約の登録の分岐 | 手順の分岐を作らない（`stepsKnown` は常に true）。依存はプランと追加の席数の上限だけ | 共通の契約の規則に、手順が変わる条件がない。架空の分岐を作らない |
| 下書き | 置かない | 3 つの手順で短く、共通の基盤に下書きの保存先がない。ページのメモリに置くと、組織と利用者の境界を越えないための鍵の設計が必要になる。途中の離脱は、未保存の変更の確認で守る |
| 権限の再確認の間の入力 | 利用者が入力した値（選んだ顧客、ファイル、対応付け）は表示したまま、最終の操作と、顧客の検索、ジョブの結果の表示を止める（理由を示す）。権限を失ったら、入力を隠す（捨てない） | 組織の中の関係のない認可の変更（ほかのメンバーのロールの変更）でも認可の版は進む。そのたびに入力を隠すと画面が明滅する。新しく取得する保護された情報（検索の候補、ジョブの結果）は、確認が終わるまで表示しない（permission-states.md の `whileUnverified: "hide"` と同じ扱い） |
| 追加の席数のエラー | 入力の間から示す（Blur を待たない） | モバイルで、Blur でエラーが現れて配置がずれ、次に押した選択肢（契約期間）を外す問題を、検品で確かめた |
| 取り込みのファイルの読み込み | 選ぶとすぐに読み込む（「ファイルを読み込む」のボタンを置かない） | 読み込みは端末の中の解析で、サーバーへの送信と登録ではない。クリックを 1 つ減らす |
| 取り込みの検証 | 「データの検証」の手順に入ると、自動で検証する | 検証は登録をしない。手順に入った目的が検証であるため、ボタンを押させない |
| 取り込みのアップロードの進捗 | 示さない | 模擬の API にアップロードがない（端末の中で解析し、行を送る）。架空の進捗を示さない |
| 重複の扱いの「新しい顧客として登録する」 | 置かない | 共通の契約で、会社名は組織の中で重ならない（5 章）。サーバーが受け付けない選択肢を置かない |
| 空欄で既存の値を消す選択肢 | 置かない（空欄は常に既存の値を残す） | 共通の模擬のサービスが、空欄を消す更新を提供していない |
| 開始の照会で、始まっていたがジョブを示せない場合 | もう一度は始めさせない。「別のファイルを取り込む」だけを示す | 同じ取り込みを 2 回行わないため |
| 一部だけが再試行できる失敗 | `ImportResultSummary` の再処理のボタンを使わず、「再処理できる N件だけを再処理」と、ほかの件数を示す | Registry の部品のボタンの文は、失敗の件数（`result.failed`）を示す。再試行できない失敗が混じると、件数が事実と異なる |
| キャンセルした取り込みの結果 | 処理した行（`done`）だけを照合の対象にし、残りの行は「取り込んでいません」と示す | サーバーは処理した行だけの結果を返す。残りの行を「結果が不明」として示すと、事実と異なる |
| Import の文言 | 対象の記録の名前、ファイルの領域の見出し、重なる行の見出し、元の値を含む CSV の注意を `copy` で受け取る。既定は汎用の文（「データの取り込み」） | 重なりの判定（会社名）と項目（電話番号）は製品の規則であり、Registry の Page に固定しない |
| 非同期の処理の世代の管理 | `useScopeGuard` を使わず、マウント中の判定、`AbortController`、ジョブとファイルと対応付けのキーで、古い応答を捨てる | 画面は、スコープ（利用者と組織）ごとに枠が作り直す。同じ画面の中では、ファイル（`sourceKey`）、対応付け（`mapping.key`）、ジョブ（`jobId`）のキーで応答を照合している。同じ照合を `useScopeGuard` で重ねない |
| 一部の行だけが再試行できる、すべて正常な場合だけの方式のジョブ | 再処理を置かない（すべての失敗が再試行できる場合だけ置く）。方式がわからないジョブ（`imports.get` が方式を返さないジョブ）も同じに扱う（制約の強い側）。置かない理由を示す | 一部の行だけを再処理すると、行どうしの一括の登録が保てない。共通の模擬の API は、この PR から、方式を返し、atomic の一部の行だけの再処理をサーバーで拒否する（下の「共通の基盤の変更」） |
| 遅れて動くフォーカスの移動 | 押した要素がなくなり、フォーカスが本文（body）に落ちた場合だけ移す | 応答を待つ間に利用者が移したフォーカスを奪わない（Patterns Integration Review の 16 章） |
| 認可の再確認に失敗した状態 | 「権限を確認できませんでした」と「権限を確かめ直す」を示す（確認中の表示と分ける）。開始の結果が不明の「確認」は残す | 確認中と表示し続けると、利用者が回復できない |
| 検証の表の狭い画面 | Registry の `ImportIssueTable` に最小の幅（36rem）を与え、`TableScrollArea` で横にスクロールする | 列の幅は Pattern が決めている。Pages の側で別の表示（行ごとに縦に積む）を作ると、同じ機能を重ねて実装することになる。狭い画面の表示は、Patterns への提案として報告する |
| キャンセルの要求の応答が届かない | 送り直さない。ジョブの状態が変わったら（照会の代わり）、もう一度押せる | 結果が不明の処理は、照会するまで送り直さない。キャンセルの照会は、ジョブの状態の取得で代える |
| 照会で「登録されていた」とわかったが、送信の後に入力を変えていた（契約の登録） | 自動で移らず、登録された内容（送信した時点の値）と「送信の後に変えた内容は、登録されていません」を示す。入力は続けさせない。「登録した契約を見る」で移る（未保存の変更として確かめない） | 変えた値が登録されたと誤解させない。登録は終わっており、変えた値を同じ手続きで登録する手段はない |
| 契約の登録の拒否（`not-found`、`precondition`） | 顧客の項目のエラー（`invalid`）にし、顧客の手順へ戻す | 共通の契約の表では `not-found` は `failed` だが、利用者が直せるのは顧客の選び直しである。入力は残る |
| 失敗した行の CSV の形式 | `escapeCsvCell` の `"spreadsheet"`（表計算ソフトで開く形式）。画面に、先頭に「'」を付けることを示す | 利用者が表計算ソフトで開いて直すことを前提にした。`"raw"` は、表計算ソフトで開くと式として実行されるため既定にしない |
| 検証の応答の完全性 | 応答の行が、送った行と一致しない場合は、検証の失敗にする | 欠けた行を、件数と処理の対象から黙って外さない |
| 引用符が閉じていない CSV | 読み込みで拒否する（行番号を示す） | 既存の `parseCsv` は引用符の中の改行を扱わず、行が分かれて別の値として登録される |
| 結果の読み上げ | 処理中から終わった状態への変化は、結果の Alert（`ImportResultSummary`）だけが伝える。キャンセルの要求の受け付けと完了は、Job Status の読み上げの領域が伝える | 同じ変化を 2 回読み上げない |
| 認可を確かめた後も残る制限（取り込みの結果） | 再処理とキャンセルの操作を置かず、処理の結果の先頭に理由を 1 回示す（無効にしたボタンと、ボタンごとの理由にはしない） | 再処理とキャンセルは、条件によって現れる操作で、同じ理由で止まる。Permission States の「複数の操作が同じ理由で制限される場合は、セクションの先頭に 1 回示す」に合わせた。製品の接続（プレビュー）では、この状態は起きない |
| 確認の手順の「処理の対象」 | 残す（スキップする行を含む件数） | 結果の「処理の対象」と同じ件数で、結果を照合する基準になる（Import & Export の例の画面と同じ） |

## 共通の基盤の変更

Orchestrator の指示で、この PR の中で、共通の模擬の API と入口を次のとおり変えた（ほかの担当は、これらのファイルを編集しない）。契約は [reference-contract.md](reference-contract.md) の 1 章、5 章（サーバーが拒否する規則）、8 章（04 Workflows）。

| 変更 | 変更の前 | 変更の後 |
| --- | --- | --- |
| `imports.get` の方式 | 応答に方式を含めない | `ImportJobDetail.mode`（`"partial"`、`"atomic"`。入力が残っていない取り込みは `null`）を返す。Page は返された方式を使う。`null`（Page では `mode` の省略）は atomic と同じに扱う（制約の強い側を残す）。手順の中の結果は、返された方式がなければ、開始のときに選んだ方式を使う |
| atomic で止まった行の `retryable` | ほかの行のエラーのために止まった行も `true` | 入力を直す必要がある理由（検証のエラー、上書きできない行、始めた利用者の権限がない）で止まった場合は、すべての行が `false`。一時的な理由（ほかの処理との重なり）だけで止まった場合は、すべての行が `true`（同じ方式で全体を処理し直す） |
| `retryFailed` の atomic の検証 | 検証しない（画面の表示だけが守る） | atomic のジョブで、再試行できない失敗が 1 行でもある場合は拒否する（`precondition`、`atomic-partial-retry`）。成功した行、スキップした行、結果が不明の行は、従来どおり処理しない |
| `retryable` の値がない行 | `jobs.ts` は再試行できる行として扱う（Page は再試行できない） | `jobs.ts` も `retryable === true` の行だけを再試行できる行とする（`retryableRows` と `retryFailed`） |
| 再処理のジョブの名前 | 「〈元の名前〉の再試行」 | 「〈元の名前〉の再処理」（画面と Import & Export の Pattern の言葉） |
| `parseCsv` | `preview/src/data/forms-workflows/import-data.ts` だけにある（入口の外から import していた） | `preview/src/reference/csv.ts` に移し、入口（`index.ts`）から提供する。`import-data.ts` は同じ関数を再び export する（Forms & Workflows のプレビューは変更なし）。規則は変えていない |

検品：`pages-foundation-service.spec.ts` の「atomic mode registers nothing when one row fails」の期待値を、新しい契約（すべての行が `false`、`retryableRows` が 0、`retryFailed` は `not-retryable`、顧客は増えない）に改めた（期待値を緩めていない。拒否の検品を加えた）。次の検品を加えた：一時的な理由だけで止まった atomic のジョブの全体の再処理（方式、名前、行、二重の再処理の拒否）、`imports.get` の方式（partial、`null`）、値がない `retryable`（再試行しない）、行ごとに値が異なる atomic のジョブの拒否（`atomic-partial-retry`）、入口の `parseCsv`（Forms & Workflows のプレビューと同じ関数、既存の規則）。Page の検品（`pages-workflows-import.spec.ts`）：通知から開いた partial のジョブで、再試行できる行だけを再処理できること、方式を返さないジョブと、行ごとに値が異なる atomic のジョブで、一部の行だけの再処理を出さないこと、エラーの行で止まった atomic の取り込みで、再処理の操作を出さないこと。値がない `retryable` と、行ごとに値が異なる atomic の記録は、模擬の API が今は作らないため、検品だけが `control.data()` を書き換えて作る（以前の版の記録の再現）。

## 未解決の事項

| 事項 | 状況 |
| --- | --- |
| 結果が不明な行の照会の API | 共通の模擬の API に、行ごとに処理されたかを照会する操作がない（`imports.get` は、結果が不明の行を「結果が不明」のまま返す）。「状態を確認」は、現在の認可で取り込みの結果を取得し直し、まだ確かめられない行の行番号と会社名を示し、顧客の一覧で確かめるよう案内する。Orchestrator の判断で、Integration Review（08）に引き継ぐ |
| 権限の再確認の間の結果の表示 | 組織の中の関係のない認可の変更でも、ジョブの結果は再確認の間だけ隠れる（明滅する）。保護された情報を表示しない規則を優先した |
| 再処理の後のフォーカス | 再処理を受け付けた後、押したボタンが消える commit で見出しへフォーカスを移す。プレビューのルーター（`replaceParams`）は同期的に URL と表示を更新するため、確かめている。URL の更新が非同期のルーター（Next.js の `router.replace` など）では、ボタンが残っている間に移動の判定が終わり、フォーカスが本文に残る可能性がある（未検証）。製品は、表示するジョブを替えた後に見出しへフォーカスを移す |
| 検品のない経路 | 照会で「始まっていたが、現在の権限ではジョブを示せない」（`jobId` が null）の表示とフォーカス。処理の後に、照会した利用者の権限が処理した時点と異なる状態を、検品で作る必要がある。認可を確かめた後も残る制限（`verified` が true で `restriction` がある）の結果の表示と読み上げ（プレビューの接続では起きない）。再処理の操作を置けない間の「再処理できません」の注記。いずれも、コードの読解とレビューだけで確かめた |
| SSR の検品の範囲 | 固定の props は `granted` だけ。最初の描画の `checking` の状態は、個別のプレビューのブラウザの検品で確かめている（SSR では確かめていない） |
| 検品の環境の事象 | WebKit（iPhone 15）で、並列の実行中に 1 回、対応付けの Select の操作で検品が止まった（30 秒の上限。同時に、既知の座標が NaN のポインターのイベントを記録）。同じ検品を単独で 3 回、WebKit の 2 つの project で 3 回ずつ繰り返して、再現しなかった。原因は特定していない |
| 取り込みの再処理の前の結果 | 再処理を始めると、表示するジョブは再処理のジョブになる（前の取り込みの結果は、通知から開ける）。複数の処理の履歴を 1 つの画面で示すことは、Job History（将来の対象）の範囲 |
| 引用符の中の改行を含む CSV | 既存の `parseCsv` が扱わない（行番号もずれる）。製品の CSV の解析の責務 |
| 実機、スクリーンリーダー、実際の IME、実際の表計算ソフトでの CSV の表示 | 未検証（公開前、Registry & Gallery） |

## 独立レビューの記録

実装に関与していないレビュー担当（サブエージェント。3 つの観点）が、差分と、指示と仕様の場所だけを受け取って確かめた。A：安全性と状態管理、B：UI/UX とアクセシビリティ、C：Registry と品質。

| 回 | 対象 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- | --- |
| 1 回目 | `82545a4..0c0ccfc` | 0 | 3（A-1、B-1、B-2） | 17 | 23 |
| 2 回目 | `82545a4..780b845`（1 回目の修正の確認） | 0 | 1（A2-1） | 13 | 20 |
| 3 回目 | `780b845..51aff4e`（2 回目の修正の確認。3 つの観点を 1 つのレビュー担当が確かめた） | 0 | 0 | 6 | 8 |
| 4 回目 | `51aff4e..3d8a3f9`（3 回目の修正の確認） | 0 | 0 | 2 | 6 |
| 5 回目 | `3d8a3f9..a845aa2`（4 回目の修正の確認） | 0 | 0 | 1 | 7 |
| 6 回目 | `a845aa2..52db06d`（5 回目の修正の確認） | 0 | 0 | 0 | 5 |
| 7 回目 | `52db06d..3001e3b`（6 回目の修正の確認） | 0 | 0 | 0 | 5 |
| 8 回目 | `3001e3b..6ab321d`（7 回目の修正の確認） | 0 | 0 | 1 | 3 |
| 9 回目 | `6ab321d..4c6f4d8`（8 回目の修正の確認） | 0 | 0 | 1 | 2 |
| 10 回目 | `4c6f4d8..f8ac15c`（9 回目の修正の確認） | 0 | 0 | 1 | 4 |
| 11 回目 | `f8ac15c..c71801a`（10 回目の修正の確認） | 0 | 0 | 0 | 5 |

1 回目の High：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A-1 | 取り込みの開始の応答が、画面を作り直した後（組織の切り替え）に届くと、新しい画面の URL と入力を書き換える | 開始と再処理の送信と照会を 1 つの hook にまとめ、マウント中だけ結果を反映し、製品への知らせ（`onStarted`）を effect から呼ぶ。検品を追加 |
| B-1 | 幅 320px で、取り込みの実行のボタンの文の先頭が画面の外に出る | 狭い画面では折り返して 1 行を使う |
| B-2 | 幅 320px と WebKit のモバイルで、検証の表の「原因と直し方」が読めない | 表に最小の幅を与え、`TableScrollArea` で横にスクロールする |

2 回目の High：

| ID | 指摘 | 対応 |
| --- | --- | --- |
| A2-1 | 通知から開いた atomic のジョブで、一部の行だけを再処理できる（共通の API が方式を返さない） | 方式がわからないジョブを atomic と同じに扱う（制約の強い側）。共通の模擬のサービスの検証は、Orchestrator に報告する |

1 回目と 2 回目の Medium と Low の主な対応：取り込みのキャンセルの前の認可の確認と、応答が届かない場合に送り直さないこと。再確認の間はジョブの結果と顧客の検索を止め、確認に失敗した場合は「権限を確かめ直す」を示すこと。再処理のボタンを送信中も残すこと。遅れて動くフォーカスの移動を、本文に落ちた場合だけにすること。Import の文言を `copy` で受け取ること。再試行の判定を `retryable === true` にすること。検証の応答の完全性と、引用符が閉じていない CSV の拒否。結果が不明の行に会社名を示すこと。照会の後に入力を変えていた場合に、登録された内容を示すこと。検品の名前と内容を一致させ、MRR、上書きの権限、二重の開始、組織の切り替え、キャンセル、再確認、atomic の再処理、ジョブの ID の照合の検品を加えたこと。判断して残した事項は、上の「独自に判断した事項」と「未解決の事項」にある。

3 回目の Medium（6 件。すべて修正した）：結果が不明の間に押しても何もしない再処理のボタンを置かない（R3-1）。この画面で始めたジョブは、既知の方式で理由を示す（R3-2）。再処理を置かない場合は、表に「再処理できる」と示さず、ファイルを直す必要のない行に「ファイルを直して」と案内しない（R3-3）。登録された内容を示している間は、見出しの補足に登録された顧客の名前を示す（R3-4）。失敗した行の名前を 1 回だけ作る（R3-5）。認可の再確認の失敗の経路と、検索を止める経路の検品を追加した（R3-6）。Low は、確かめ直すボタンをボタンの説明の領域の外に置く、押した後に見出しへフォーカスを移す、権限がない場合の見出しを `forbiddenTitle` で受け取る、Pattern の定義どおりの `DataRegionError` の種類、実行のボタンの文、図を直した。R3-12（URL の更新が非同期のルーターで、再処理の後のフォーカスが本文に残る可能性）は、製品の責務として「未解決の事項」に記録した。

4 回目の Medium（2 件。どちらも 3 回目の修正による回帰。修正した）：再処理の応答が届かず、押したボタンがなくなるときに、フォーカスを「確認」へ移す（R4-1）。認可の再確認に失敗した間も、押せない実行と登録のボタンの説明（notice）に理由の文を置き、「権限を確かめ直す」だけを説明の外に置く（R4-2）。Low は、「再処理できる N件だけを再処理」を結果が不明の間は置かず、送信中は読み込み中で残す（R4-3）、方式がわからないジョブに次の操作を示す（R4-4）、検索を止める検品の期待値を戻す（R4-5）、図のラベルと代替テキスト（R4-6）、資料の記述（R4-7、R4-8）を直した。照会が「拒否されていた」場合のフォーカスも、次の操作へ移すようにした。

5 回目の Medium（1 件。4 回目の修正による回帰。修正した）：登録の結果が不明な間に認可の再確認に失敗すると、理由の文が表示されなかった（R5-1）。確認の手順では、理由を登録のボタンの説明（notice）に、ほかの手順では、「権限を確かめ直す」の横に示す（Import と同じ）。Low は、同じ変更で、押すことを止めない「次へ」の説明に登録の理由を入れないようにした（R5-7）ほか、制限と「始まっていたが示せない」の間は「再処理できる N件だけを再処理」を置かない（R5-2）、キャンセルしたジョブの文と CSV の注記（R5-3）、検品の名前と追加（R5-4、R5-5）、「始まっていたが示せない」場合のフォーカス（R5-6）、資料（R5-8）を直した。

6 回目は、Critical、High、Medium の指摘はなかった。Low（5 件）のうち、表の「再処理」の列を、再処理の操作を置ける間だけ示し、「ほかの N件は、ファイルを直して…」を操作がない間も残す（R6-1。列の条件は 9 回目で、注記の文は 8 回目で改めた）、結果が不明と再確認の失敗が重なる場合の検品（R6-3）、「権限を確かめ直す」の後のフォーカスの検品（R6-4）、記録の書き分け（R6-5）を直した。R6-2（検品の不足）は、検品を加えていない。照会で「始まっていたが示せない」（処理済みの応答を、現在の権限で返せない）状態は、検品で作る手順が共通の模擬の API の内部の条件に依存するため、未解決の事項に記録した。

7 回目は、Critical、High、Medium の指摘はなかった。Low（5 件）に対して、`6ab321d` で、表の「再処理」の列を一時的に操作を置けない間も残す方式に変え、ボタンも注記も出さない場合に空の領域を置かないようにした（R7-3）。この列の方式は、8 回目の指摘で改めた（下）。R7-4（この状態の検品）は加えていない。R7-5 は記述を直した。

8 回目（`3001e3b..6ab321d`）：Critical 0、High 0、Medium 1、Low 3（参考 1）。列を残す方式では、照会で「始まっていたが示せない」状態などで、すでに再処理のジョブの対象である行に「できる」と示す（R8-1）。`4c6f4d8` で、列を、操作を止める理由がある間と `lost` の間は示さない方式に戻し、結果が不明な行がある場合も示さない条件を加えた（R8-5、R7-2。再処理の結果が不明な間の条件は、9 回目で加えた）。注記の文は、ボタンに依存しない文にした（R7-1）。R8-2（操作を止める理由があり、結果を表示できる状態）は、列を示さない方式で解消した。R8-3、R8-4 は記録を直した。

9 回目（`6ab321d..4c6f4d8`）：Critical 0、High 0、Medium 1、Low 2（参考 1）。再処理の結果が不明な間と照会の間も、列に「できる」と示していた（R9-1。少なくとも `52db06d` からある不足）。`f8ac15c` で、列を再処理のボタンを置ける間だけに揃え、検品に、結果が不明の間は列がないことを加えた（R9-1）。注記も同じ条件にしたが、10 回目で改めた（R9-2）。R9-3 は記録を直した。参考の指摘（`verified` が true で操作を止める理由がある場合に、結果の手順に理由を示さない）は、製品の契約として import.md に書いた。

10 回目（`4c6f4d8..f8ac15c`）：Critical 0、High 0、Medium 1、Low 4。import.md に書いた製品の契約が実装と一部合わず、認可を確かめた後も残る制限（再処理やキャンセルの権限がないなど）を表す方法がなかった（R10-1）。`verified` が true で `restriction` がある場合は、結果を表示したまま、結果の手順の先頭に理由を示すようにし、型の説明と import.md を直した。「再処理できません」の注記は、「できる」とは書かないため、ボタンを置けない間も示す（R10-2）。記録の記述（R10-3）、検品（押す前に列と「できる」があること。R10-4）、条件の重複（R10-5）を直した。

11 回目（`f8ac15c..c71801a`）：Critical、High、Medium の指摘はなかった。Low（5 件）への対応：制限の理由の文を `role="status"` にした（R11-1）。操作を置かず先頭に理由を示す判断を「独自に判断した事項」に記録した（R11-2）。検品のない経路を「未解決の事項」に記録した（R11-3）。import.md の記述を直した（R11-4）。再処理のボタンと「再処理できません」の注記を、同じまとまり（間隔 8px）に戻した（R11-5）。参考の指摘のうち、`verified` が false で `restriction` が渡されない場合も、Page が既定の理由で開始、再処理、キャンセルを止めるようにした。11 回目の後の変更は Low だけのため、独立レビューは 11 回目までとし、自グループの検品（全 project）で確かめた。

