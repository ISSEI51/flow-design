# Data Management

顧客（取引先の企業）を探し、確かめ、登録し、変更する 4 種類の Reference Pages。Data List、Record Detail、Record Create、Record Edit からなる。

- 状態：実装済み（2026-11-29。担当 02、ブランチ `feat/pages-data-management`）。Integration Review（08）の前で、v0.1 確定ではない
- 共通の契約：[reference-contract.md](reference-contract.md)。前提：[Data Browsing](../patterns/data-browsing.md)、[Forms & Workflows](../patterns/forms-and-workflows.md)、[Patterns Integration Review](../patterns/integration-review.md)

| Page | 資料 | route の ID | Registry（`registry/pages/data-management/`） | 幅 |
| --- | --- | --- | --- | --- |
| Data List | [data-list.md](data-list.md) | `data.list` | `data-list.tsx`（`DataList`） | 上限なし（`PageLayout width="full"`） |
| Record Detail | [record-detail.md](record-detail.md) | `data.detail` | `record-detail.tsx`（`RecordDetail`） | 960px（`standard`） |
| Record Create | [record-create.md](record-create.md) | `data.create` | `record-create.tsx`（`RecordCreate`、構成例 `RecordCreateSheet`） | 640px（`focused`、左寄せ） |
| Record Edit | [record-edit.md](record-edit.md) | `data.edit` | `record-edit.tsx`（`RecordEdit`） | 640px（`focused`、左寄せ） |

共有するファイル：`customer-data.ts`（型、表示、権限の判断の補助。React を使わない）、`customer-form.tsx`（登録と編集の項目の定義と入力欄）、`record-parts.tsx`（項目の一覧 `Facts`、`RecordBreadcrumb`）。

## 4 つの Page の構成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-data-management-structure-dark.svg">
  <img alt="4 つの Page の情報の順序。Data List：見出しと登録、検索と絞り込み、件数と操作、表（強調）、ページ送り、簡易の詳細。Record Detail：会社名と操作、状態（強調）、基本の情報、契約、業務の履歴。Record Create：会社名（強調。重複を確かめる）、地域、担当者、連絡先とメモ（必要なときに開く）、保存できない理由と操作。Record Edit：登録と同じ項目と順序、ほかの人の変更（強調。版で検出し、両方の値を示す）、保存できない理由と操作。" src="../../diagrams/pages-data-management-structure-light.svg">
</picture>

## 画面の間の移動

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-data-management-flow-dark.svg">
  <img alt="Data List から、行を選ぶと簡易の詳細（Sheet）、詳細を開くと Record Detail、登録で Record Create へ移る。Record Detail から編集で Record Edit、保存か戻るで Record Detail へ戻る。Record Create は、登録した顧客の Record Detail に置き換わる。Record Detail から戻ると、Data List の条件と位置を復元する。契約の登録と取り込みは、ほかの担当の画面で、未接続の間は検証用の表示になる。" src="../../diagrams/pages-data-management-flow-light.svg">
</picture>

| 移動 | 方法（プレビュー：`preview/src/reference/pages/data-management/screens.tsx`） |
| --- | --- |
| 一覧の条件（絞り込み、並び順、ページ、件数、`open`） | `router.replaceParams`。検索語は URL に入れず、`router.records` に持つ |
| 一覧 → 詳細、編集、登録、取り込み | `router.navigate`。離れる直前に `onRemember` で位置、ID の選択、列と行の高さ、取得したデータを記録する。簡易の詳細は閉じた状態で履歴に残す |
| 詳細・登録・編集の「顧客」（Breadcrumb） | 一覧から開いた場合は `router.back`（戻ると同じ。条件と位置を復元する）。直接開いた場合は新しい一覧 |
| 登録の成功 | 登録した顧客の詳細へ `replace`（登録の画面を履歴に残さない） |
| 編集の保存、キャンセル | `router.back(詳細)`。元の画面（詳細か一覧）へ戻る |
| 削除 | 一覧へ戻る（一覧から開いた場合は `router.back`） |
| 契約の登録、取り込み | `workflow.contract-registration`、`workflow.import`。このグループのプレビューでは未接続（枠の検証用の表示）。08 が接続する |

統合用の接続点：`screens.tsx` の `dataManagementRoutes`（4 つの route の描画）を、Reference Application の `ReferencePreview` の `routes` に加える。Registry の Page は、`backend`、`router`、`scope` を受け取らない。

## 使用した Components と Patterns

| 種類 | 使用したもの |
| --- | --- |
| Components | Data Table（`DataTable`、`DataTableSearch`、`DataTableAppliedFilters`、`DataTableSelectionBar`、`DataTableColumnOptions`、`DataTablePagination`、`DataTableRowTrigger`、`DataTableMessage`）、Table、Sheet、Drawer、Dropdown Menu、Popover、Select、Radio Group、Checkbox、Field、Input、Textarea、Button（Focusable Disabled）、Alert、Breadcrumb、Skeleton、Toast |
| Patterns | Page Layout、Page Header、Section Layout、Search & Filter（`useBrowseQuery`、`useFilterDraft`、`countActiveFilters`）、Data States（`useBrowseData`、`DataRegionError`、`LoadingReveal`）、List & Detail（`captureListPosition`、`useListPositionRestore`、`TableScrollArea`）、Bulk Actions（`useBulkSelection`、`useBulkAction`、`BulkRunStatus`、`BulkResultAlert`）、Confirmation（`ConfirmActionDialog`、`useUndoableAction`）、Create & Edit（`useFormState`、`submitOnEnter`）、Form Layout（`FormActions`、`SaveBlockerNotice`、`focusFormControl`）、Unsaved Changes（`useUnsavedChanges`、`DiscardChangesAlert`）、Import & Export（`escapeCsvCell`、`exportFileName`）、Permission States（`decideAccess`、`presentAction`、`resolveContentAccess`、`restrictionText`、`AccessState`）、System States（`getMutationAvailability`。プレビューは `useConnectivity`） |

Registry の既存の Components と Patterns は変更していない。

## データと処理の契約

- Page は、`customer-data.ts` の型（`CustomerRecord`、`CustomerFilters`、`CustomerListPage`、`CustomerDetail`、`ContractSummary`、`ActivityItem`、`DeletionImpact`、`CustomerValues`）と、コールバック（取得、変更、移動）を受け取る。地域、プラン、担当者の名前は、製品の選択肢（`Option`、`OwnerOption`）として受け取る。
- 契約から求める値（`standing`、`mrr`、`activeContracts`、`planIds`）と契約の一覧は、契約を閲覧する権限がない場合 `null` で受け取り、「確認できません」と表示する（0 や「契約なし」と同じにしない）。一覧では、その列と絞り込みを置かない（サーバーは、その条件の要求を 403 で拒否する）。
- 顧客の登録、変更、アーカイブ、削除は、契約と月額の集計を変えない。詳細の「契約」は、契約がない顧客に「顧客の登録だけでは、契約と月額の集計は変わりません」と示す。
- 変更の結果は `MutationOutcome`（`success`、`invalid`、`conflict`、`failed`）で受け取る。応答が届かない場合、製品のコールバックは例外を投げ、Page は結果が不明として扱う（再送信しない）。照会は `confirmUnknown` が `UnknownResolution`（`applied`、`rejected`、`not-received`）で返す。冪等キー（`operationId`）は製品が持つ（プレビューの `useOperation`：同じ内容の再送信では同じ値、結果が確定したら捨てる）。
- 一括操作は ID ごとの結果（`BulkItemResult`）を返す。検索結果の全件は、実行の時点で `fetchMatchingIds` で対象を固定し、確定した件数を返す。
- 権限は、製品の権限の ID を `DataManagementPermissions` で対応させる（Page は権限の ID を持たない）。表示は `permitOf`（`decideAccess` と接続）、実行の直前は `permitLatest`（`access.latest()`）で確かめる。閲覧は `viewAccessOf`（`resolveContentAccess`、確認中は表示しない）。

## 共通の基盤の引き継ぎ（19 章の 18 項目）への対応

| | 項目 | 対応 |
| --- | --- | --- |
| 1 | 基点とポート | `82545a4` から分岐。検品 5482、手動 5182 |
| 2 | import | プレビューは `preview/src/reference` と `adapter` だけから import |
| 3 | 作るファイル | 14 章の表のとおり。共有のファイルは編集していない |
| 4 | Registry の Page | 型付きのデータ、コールバック、状態だけ。`pages-foundation-registry.spec.ts` が成功 |
| 5 | プレビュー | `ReferencePreview` に 4 つの route を接続。ほかの担当の route は未接続 |
| 6 | スコープ | 要求は `RequestScope`、画面とフォームは `referenceScopeKey`、取得したデータは `referenceDataScopeKey` |
| 7 | 権限 | 閲覧は `resolveContentAccess`、操作は `decideAccess(access.latest())`。`null` を 0 と区別 |
| 8 | 変更の要求 | `operationId` は内容を決めた時点で 1 回。例外は結果不明。`operations.status` で照会 |
| 9 | 移動 | 上の「画面の間の移動」。`arrival` が `pop` のときだけ一覧の記録を復元 |
| 10 | 検品 | `control.hold`、`release`、`failNext` で順序と失敗を作る。固定の待機なし。`collectPageErrors` |
| 11 | 集計 | 値を固定で持たない（月額は応答の値） |
| 12 | 不足 | 共通の基盤への追加の依頼はなし（下の「未対応の事項」） |
| 13 | 枠が置き換えた画面 | 該当なし（06 の事項） |
| 14 | App Shell | `scrollElement` で `AppShellMain` の `mainRef` を渡せる。接続は 08 |
| 15 | 集計の単位 | 該当なし（01、03） |
| 16 | 未確定の事項 | Checklist は配置していない |
| 17 | ログアウト | 該当なし（枠と 05、08） |
| 18 | 結果が不明の後 | 照会まで保存と登録を止め、`operationId` を保持する（`not-received` だけ同じ値で再送信） |

## 独自に判断した事項

| 事項 | 判断 | 理由 |
| --- | --- | --- |
| Page が Registry の hook を持つ | `useBrowseData`、`useBulkSelection`、`useFormState` などを Page の中で使い、取得と変更はコールバックで受け取る | 製品がコピーしたときに、状態の管理の誤りやすい部分（古い応答、選択、結果不明）を Page が保つため。データ、API、ルーターは持たない |
| 詳細を Tabs にしない | 状態 → 基本の情報 → 契約 → 業務の履歴を、セクションで縦に並べる。route の `tab` は、開いたときに示すセクション（見出しへ移る） | 契約は顧客ごとに少数で、履歴は 5 件ずつ。Tabs で隠すと、関連の情報を確かめる操作が増える（原則 03、07）。通知から契約へ移る経路（`tab: "contracts"`）は保つ |
| Split View | Page のバリエーションにしない（[list-and-detail.md](../patterns/list-and-detail.md) の構成例を参照する） | 非モーダルの Sheet が、一覧の上での連続した確認を満たす。2 つの方式を Page に持たせると、同じ操作の入口が増える |
| 確認の Dialog の中の担当者の選択 | Select ではなく Radio | Alert Dialog の中の Select で選ぶと、Chromium で `ResizeObserver loop completed with undelivered notifications` が断続的に起きた（10 回中 7 回。一覧の Select では起きない）。Components の事象として記録し、Page では 1 回の操作で選べる Radio にした |
| 書き出しの形式 | 確認なしで、表示している列を、BOM 付きの UTF-8 の CSV（表計算ソフトで開く形式）で直接ダウンロードする。個人情報の列（連絡先の氏名、メールアドレス）を表示している場合だけ確かめる | import-and-export.md の「対象と形式が明確で、追加の設定が不要で、個人情報を含まない出力は、確認なしで直接ダウンロードしてよい」。独立した Export Page は作らない |
| 権限による制限の表示 | 操作ごとの理由の文は支援技術にだけ示し（各操作の `aria-describedby`）、画面には「この組織でのあなたの権限では、顧客の登録、書き出し、編集、アーカイブと削除はできません」と 1 行で示す | 閲覧者に、同じ形の文を 4 行並べない（原則 04）。接続の理由（オフライン）は、操作ごとの文を画面に示す |
| モバイルの一括操作 | 選択中だけ、一括操作のバーを画面の下に固定し、`--toast-offset-bottom` に高さを設定する | 狭い画面でバーが 3 行に広がり、選択で表が動いた。bulk-actions.md の確定した方式に合わせた |
| 競合の解決 | 編集を始めた値、入力した値、保存されている値の 3 つを比べ、両方が変えた項目だけを競合として示す。ほかの人だけが変えた項目は、保存されている値を残す | 2 つを比べるだけでは、利用者が変えていない項目を「入力した内容」として扱い、ほかの人の変更を古い値で上書きしていた（実装中の目視で検出した） |
| 地域の推定 | 電話番号の市外局番から地域を推定する規則は製品が渡す（`suggestRegion`）。推定は、利用者が「地域を〇〇にする」を押したときだけ反映する | 既存の値を黙って上書きしない。推定の規則は製品のデータ |
| 時刻の表示のタイムゾーン | プレビューは `REFERENCE_TIME_ZONE`（日本時間）を渡す | 組織のタイムゾーンを読む API（`settings.getOrganization`、`analytics.context`）は、Data Management の権限と異なる権限を必要とする。種付きの 2 つの組織は日本時間。組織の設定で変えた場合の表示は 08 で確かめる |

## 検品

| ファイル（`preview/tests/`） | 内容 |
| --- | --- |
| `pages-data-management-list.spec.ts` | 937 件と 25 件のページ、URL の条件とページ、範囲の外のページ（最後のページへ）、検索とページの件数（先頭の行を保つ）、Chip の重複の禁止、0 件、取得の失敗と再取得の失敗、列と行の高さ、Sheet の連続した切り替え、表示していない選択、ページと全件の選択、一括のアーカイブ、一部の失敗と結果不明の照会、担当者の一括変更、書き出しの範囲と個人情報の確認、閲覧者、閲覧の権限の喪失、組織の A → B → A、モバイルの条件の Drawer |
| `pages-data-management-flow.spec.ts` | 一覧 → Sheet → 詳細 → 編集 → 保存 → 一覧（条件、ページ、選択、フォーカスの復元と変更の反映）、条件の外へ変わった対象、モバイルの全幅の Sheet、登録 → 詳細 → 一覧（938 件、契約は増えない）、詳細のセクション、部分的な失敗、ほかの場所での削除、削除できない顧客とアーカイブの取り消し、削除、削除の結果不明、認可の確認中の名前の非表示 |
| `pages-data-management-forms.spec.ts` | 必須と保存の可否、最後の欄のまま保存できる、会社名の重複と確認の失敗、IME（Chromium の CDP）、地域の推定、登録の結果不明の照会と、届いていない要求の再送信（同じ `operationId`）、未保存の確認、オフライン、Sheet の構成例、変更のない編集、版の競合（3 つの値の比較）、サーバーの競合、編集の結果不明、権限の喪失、ブラウザの戻る |
| `pages-data-management-ssr.spec.ts` | 固定の props で 4 Page をサーバーで描画し、Hydration の不一致がないこと |
| `pages-data-management-screenshots.spec.ts` | Desktop 1280、1440、320、Pixel 7、WebKit（デスクトップ、iPhone 15）のスクリーンショット |

検品の結果、スクリーンショットの確認、独立レビューの記録は、下の「検品の記録」に書く。

## 未対応の事項

| 事項 | 状況 |
| --- | --- |
| Alert Dialog の中の Select と ResizeObserver | 上の「独自に判断した事項」。Components（Select、Alert Dialog）は変更していない。Orchestrator に報告する |
| 契約の登録と取り込みの接続 | 未接続（04 と 08） |
| 組織のタイムゾーンの表示 | 上の「独自に判断した事項」 |
| 実機（iOS Safari、Android）、VoiceOver、NVDA、実際の IME、実際の表計算ソフトでの CSV、Next.js App Router | 未検証（公開前の課題） |

## 検品の記録

（独立レビューと全件の検品の後に記入する）
