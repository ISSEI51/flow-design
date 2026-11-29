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
- 権限の確認中と、同じ利用者のまま権限を失った間は、入力を隠すだけで捨てない（同じ利用者のまま権限が戻った場合に続けられる）。最終の操作は、送信の直前に `decideAccess(access.latest(), …)` で確かめ、許可されなければ送らない。利用者と組織が変わった場合は、枠（`ReferencePreview`）が画面を作り直す。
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

新しい依存と、汎用の CSV・XLSX の解析は加えていない。CSV の解析は、既存の小さな処理（`preview/src/data/forms-workflows/import-data.ts` の `parseCsv`）をプレビューの側で使う。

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
| 権限の再確認の間の入力 | 入力（利用者が入力した値と、選んだ顧客）は表示したまま、最終の操作だけを止める（理由を示す）。権限を失ったら、入力を隠す（捨てない） | 組織の中の関係のない認可の変更（ほかのメンバーのロールの変更）でも認可の版は進む。そのたびに入力を隠すと画面が明滅する。表示しているのは、利用者が自分で入力し、すでに見た値だけで、新しい保護された情報を表示しない |
| 追加の席数のエラー | 入力の間から示す（Blur を待たない） | モバイルで、Blur でエラーが現れて配置がずれ、次に押した選択肢（契約期間）を外す問題を、検品で確かめた |
| 取り込みのファイルの読み込み | 選ぶとすぐに読み込む（「ファイルを読み込む」のボタンを置かない） | 読み込みは端末の中の解析で、サーバーへの送信と登録ではない。クリックを 1 つ減らす |
| 取り込みの検証 | 「データの検証」の手順に入ると、自動で検証する | 検証は登録をしない。手順に入った目的が検証であるため、ボタンを押させない |
| 取り込みのアップロードの進捗 | 示さない | 模擬の API にアップロードがない（端末の中で解析し、行を送る）。架空の進捗を示さない |
| 重複の扱いの「新しい顧客として登録する」 | 置かない | 共通の契約で、会社名は組織の中で重ならない（5 章）。サーバーが受け付けない選択肢を置かない |
| 空欄で既存の値を消す選択肢 | 置かない（空欄は常に既存の値を残す） | 共通の模擬のサービスが、空欄を消す更新を提供していない |
| 開始の照会で、始まっていたがジョブを示せない場合 | もう一度は始めさせない。「別のファイルを取り込む」だけを示す | 同じ取り込みを 2 回行わないため |
| 一部だけが再試行できる失敗 | `ImportResultSummary` の再処理のボタンを使わず、「再処理できる N件だけを再処理」と、ほかの件数を示す | Registry の部品のボタンの文は、失敗の件数（`result.failed`）を示す。再試行できない失敗が混じると、件数が事実と異なる |
| キャンセルした取り込みの結果 | 処理した行（`done`）だけを照合の対象にし、残りの行は「取り込んでいません」と示す | サーバーは処理した行だけの結果を返す。残りの行を「結果が不明」として示すと、事実と異なる |
| 結果の読み上げ | 処理中から終わった状態への変化は、結果の Alert（`ImportResultSummary`）だけが伝える。キャンセルの完了は、Job Status の読み上げの領域が伝える | 同じ変化を 2 回読み上げない |

## 未解決の事項

| 事項 | 状況 |
| --- | --- |
| 結果が不明な行の照会の API | 共通の模擬の API に、行ごとに処理されたかを照会する操作がない（`imports.get` は、結果が不明の行を「結果が不明」のまま返す）。「状態を確認」は、現在の認可で取り込みの結果を取得し直し、まだ確かめられない行の行番号を示し、顧客の一覧で確かめるよう案内する。行ごとの照会が必要かは、Orchestrator に報告した（共通の基盤の担当が判断する） |
| 取り込みの再処理の前の結果 | 再処理を始めると、表示するジョブは再処理のジョブになる（前の取り込みの結果は、通知から開ける）。複数の処理の履歴を 1 つの画面で示すことは、Job History（将来の対象）の範囲 |
| 引用符の中の改行を含む CSV | 既存の `parseCsv` が扱わない（行番号もずれる）。製品の CSV の解析の責務 |
| 実機、スクリーンリーダー、実際の IME、実際の表計算ソフトでの CSV の表示 | 未検証（公開前、Registry & Gallery） |
