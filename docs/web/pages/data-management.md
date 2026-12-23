# Data Management

顧客（取引先の企業）を探し、確かめ、登録し、変更する 4 種類の Reference Pages。Data List、Record Detail、Record Create、Record Edit からなる。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。担当 02、ブランチ `feat/pages-data-management`。[最終承認の記録](integration-review.md#11-オーナー最終承認)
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
| Components | Data Table（`DataTable`、`DataTableSearch`、`DataTableAppliedFilters`、`DataTableSelectionBar`、`DataTableColumnOptions`、`DataTablePagination`、`DataTableRowTrigger`、`DataTableMessage`）、Table、Sheet、Drawer、Dropdown Menu、Popover、Select、Checkbox、Field、Input、Textarea、Button（Focusable Disabled）、Alert、Breadcrumb、Skeleton、Toast |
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
| 確認の Dialog の中の担当者の選択 | Select を使う。単一選択（契約の状態、担当者、表示する顧客、行の高さ、地域、新しい担当者）はすべて Select で、Radio Group は使わない | Flow Design の規則は、単一選択に Select を優先し、選択肢の数だけを理由に Radio Group にしないと定めている（[forms.md](../components/forms.md#単一選択は-select-を優先する)、[radio-group.md](../components/radio-group.md)）。以前は、Alert Dialog の中の Select で Chromium の `ResizeObserver loop completed with undelivered notifications` が記録されたため、一時的な例外として Radio Group にしていた。15 回目と 16 回目の独立レビューの測定で、この記録は Select の一覧の開閉の動きと、外側の Overlay の開閉の動きが重なった場合に起きることを確かめた。測定した条件と回数：確認の Dialog を開いた直後（約 30ms）に Select を押した場合は Chromium で 10 回中 10 回、15 回中 15 回、6 回中 5 回、WebKit で 15 回中 1 回、10 回中 0 回。開いてから 120ms 後と 300ms 後は Chromium で各 6 回中 0 回。開く動きが終わってから押した場合は Chromium で 10 回中 0 回、15 回中 0 回。Popover の中の Select で選んだ直後に「適用」を押した場合は Chromium で 6 回中 3 回、WebKit で 6 回中 5 回。Enter で選んだ約 80ms 後に Escape を押した場合は WebKit で 6 回中 3 回、Chromium で 6 回中 0 回。[overlays.md](../components/overlays.md) の「7. 検品」→「ページの例外の記録」と「8. 残存するリスク」は、同じ記録を例外ではないブラウザの報告として扱っている。ただし、そこに書かれた条件は「Chromium、Dialog の中の Select で選んだ直後、一覧が閉じる途中で Dialog を閉じた場合」だけで、今回測った条件（WebKit、Popover、Dialog が開く途中に Select を開いた場合）はそれより広い。どの条件でも、値、確定のボタンの名前、フォーカスへの影響は観測していないため、Radio Group を選ぶ理由にならないと判断して Select に戻した。検品は利用者の操作の順序（外側の Overlay が開き終わってから Select を開き、一覧が閉じてから次の操作をする）で行う |
| 担当者の候補を取得できない間の担当者の選択 | 取得中は Select を無効にし、確認の Alert（`blockedReason`）に「担当者の候補を取得しています。取得が終わるまで選べません」を示す（Select の下には同じ文を重ねない）。取得できなかった場合は「未設定にする」だけを選べるようにし、Select の説明に理由を示す。取得中（「未設定にする」を選んでいた場合を含む）と、選んだ値が現在の候補にない場合（取得の失敗）は未選択として扱い、理由を示して実行しない | 理由を示さずに「未設定にする」だけを並べると、利用者は担当者を選べない理由がわからない（16 回目の独立レビューの M-1）。担当者を外す操作は候補の一覧に依存しないため、失敗しても選べるようにする。登録と編集のフォーム（`customer-form.tsx`）の担当者の欄は扱いが異なる：取得中と失敗のどちらも Select を無効にし、失敗の理由だけを示す。フォームでは担当者が任意の項目で、初期値のまま保存でき、後から設定できるため。確認の Dialog では、担当者を選ぶことが操作そのものであるため、外す操作だけは選べるようにする |
| 書き出しの形式 | 確認なしで、表示している列を、BOM 付きの UTF-8 の CSV（表計算ソフトで開く形式）で直接ダウンロードする。個人情報の列（連絡先の氏名、メールアドレス）を表示している場合だけ確かめる | import-and-export.md の「対象と形式が明確で、追加の設定が不要で、個人情報を含まない出力は、確認なしで直接ダウンロードしてよい」。独立した Export Page は作らない |
| 権限による制限の表示（一覧） | 操作ごとの理由の文は支援技術にだけ示し（各操作の `aria-describedby`）、画面には「この組織でのあなたの権限では、顧客の登録、エクスポート、編集、アーカイブと削除はできません」と 1 行で示す。Registry の `RestrictionNotice` は使わない | 閲覧者に、同じ形の文を 4 行並べない（原則 04）。`RestrictionNotice` は領域の全体の制限を Alert で示す部品で、一覧の上に置くと、閲覧はできる画面に注意の枠が常に出る。接続の理由（オフライン）は、画面の行にせず、止めた操作を押したときに示す（permission-states.md の「一時的な理由」）。編集の画面で入力の途中に権限を失った場合は `RestrictionNotice` を使う |
| 一括操作の権限がない利用者の行の選択 | 書き出し、編集、アーカイブのどれも権限でできない場合は、選択の列を置かない（接続の切断では外さない。表の配置が動くため） | bulk-actions.md「一括操作がない一覧には置かない」 |
| 担当者の一括変更の確認 | 新しい担当者を選ぶまで実行できない（既定で「未設定にする」にしない）。確定のボタンの名前に変更先を入れる（「2件の担当者を高橋 健に変更」） | 何も選ばずに確定すると、検索結果の全件の担当者が外れるおそれがあった（独立レビュー B の High） |
| 必須と任意の印 | 必須（2 項目）が任意（5 項目）より少ないため、必須に「*」を付け、フォームの上に凡例を置く | form-layout.md「少ない方に印を付け、凡例を置く」 |
| Page の作り直し | 4 つの Page は、スコープ（と対象の顧客）が変わると、中身を `key` で作り直す | 製品が Page を作り直さずにスコープや顧客の ID だけを変えた場合に、前の顧客の内容を表示・送信しないため（独立レビュー A の High） |
| モバイルの一括操作 | 選択中だけ、一括操作のバーを画面の下に固定し、`--toast-offset-bottom` に高さを設定する | 狭い画面でバーが 3 行に広がり、選択で表が動いた。bulk-actions.md の確定した方式に合わせた |
| 競合の解決 | 編集を始めた値、入力した値、保存されている値の 3 つを比べ、両方が変えた項目だけを競合として示す。ほかの人だけが変えた項目は、保存されている値を残す | 2 つを比べるだけでは、利用者が変えていない項目を「入力した内容」として扱い、ほかの人の変更を古い値で上書きしていた（実装中の目視で検出した） |
| 地域の推定 | 電話番号の市外局番から地域を推定する規則は製品が渡す（`suggestRegion`）。推定は、利用者が「地域を〇〇にする」を押したときだけ反映する | 既存の値を黙って上書きしない。推定の規則は製品のデータ |
| 時刻の表示のタイムゾーン | プレビューは `REFERENCE_TIME_ZONE`（日本時間）を渡す | 組織のタイムゾーンを読む API（`settings.getOrganization`、`analytics.context`）は、Data Management の権限と異なる権限を必要とする。種付きの 2 つの組織は日本時間。組織の設定で変えた場合の表示は 08 で確かめる |

## 検品

| ファイル（`preview/tests/`） | 内容 |
| --- | --- |
| `pages-data-management-list.spec.ts` | 937 件と 25 件のページ、URL の条件とページ、範囲の外のページ（最後のページへ）、検索とページの件数（先頭の行を保つ）、Chip の重複の禁止、0 件、取得の失敗と再取得の失敗、列と行の高さ、Sheet の連続した切り替え、表示していない選択、ページと全件の選択、一括のアーカイブ、一部の失敗と結果不明の照会、担当者の一括変更、書き出しの範囲と個人情報の確認、閲覧者、閲覧の権限の喪失、組織の A → B → A、モバイルの条件の Drawer |
| `pages-data-management-flow.spec.ts` | 一覧 → Sheet → 詳細 → 編集 → 保存 → 一覧（条件、ページ、選択、フォーカスの復元と変更の反映）、条件の外へ変わった対象、モバイルの全幅の Sheet、登録 → 詳細 → 一覧（938 件、契約は増えない）、詳細のセクション、部分的な失敗、ほかの場所での削除、削除できない顧客とアーカイブの取り消し、削除、削除の結果不明、認可の確認中の名前の非表示 |
| `pages-data-management-forms.spec.ts` | 必須と保存の可否、最後の欄のまま保存できる、会社名の重複と確認の失敗、IME（Chromium の CDP）、地域の推定、登録の結果不明の照会と、届いていない要求の再送信（同じ `operationId`）、未保存の確認、オフライン、Sheet の構成例、変更のない編集、版の競合（3 つの値の比較）、サーバーの競合、編集の結果不明、権限の喪失、ブラウザの戻る、会社名の確認が始まるとき、終わるとき、重複と確認の失敗の結果が届いたときに、開いている Select の一覧が動かず、押している候補が選ばれて保存される（#66。登録の Sheet と登録の画面の地域、編集の担当者。マウスと、Chromium のタッチ）、確認中・重複・確認の失敗・結果が消えたときに、どの欄も動かない（日本語と英語、各 project の幅と 768、390、320px）、結果を読み上げの領域で伝え、フォーカスを移さない、重複では保存を止める、会社名の規則のエラー（未入力、文字数）が Blur で現れても、押している地域の欄が動かず、一覧が開き、選んだ地域が保存される（Item 43。登録と編集、マウスと Chromium のタッチ）、英語の規則のエラーに日本語を混ぜない |
| `pages-data-management-ssr.spec.ts` | 固定の props で 4 Page をサーバーで描画し、Hydration の不一致がないこと |
| `pages-data-management-screenshots.spec.ts` | Desktop 1280、1440、320、Pixel 7、WebKit（デスクトップ、iPhone 15）のスクリーンショット |

検品の結果、スクリーンショットの確認、独立レビューの記録は、下の「検品の記録」に書く。

## 未対応の事項

この節は担当工程での引き継ぎ記録。統合時の判断と残課題は [Pages Integration Review](integration-review.md#6-引き継いだ事項の判断) を参照。

| 事項 | 状況 |
| --- | --- |
| Select と外側の Overlay の動きの重なり（ResizeObserver） | Select の一覧の開閉の動きと、Alert Dialog、Popover の開閉の動きが重なると、Chromium と WebKit で `ResizeObserver loop completed with undelivered notifications` が `window` の `error` として記録される（測定した条件と回数は「独自に判断した事項」の「確認の Dialog の中の担当者の選択」）。条件と行の高さの反映、確定のボタンの名前、フォーカスへの影響は観測していない。本番でエラーを監視する製品では記録される。[overlays.md](../components/overlays.md) に記録された条件はこれより狭いため、Integration Review（08）への報告に overlays.md の更新を含める。Components の事象で、Orchestrator の指示により 08 で共通の修正として扱う。この Page の担当では Components とその資料を変更していない |
| Data Table の並べ替えの読み上げ | 開発の描画（StrictMode）で、最初の表示に「並べ替えを解除しました」が読み上げの領域に入る（`data-table.tsx` の `firstSort`。独立レビュー B の Low。担当外のため変更していない） |
| 空の組織（顧客が 0 件）の一覧 | 個別のプレビューでは、種付きのデータに空の組織がないため、SSR の検品の画面（固定の props）で確かめる。実際の空の組織は、Initial Setup（06）で作った組織で 08 が確かめる |
| 一括操作の冪等キー | プレビューは一括操作の `operationId` を保持しない。結果不明の行は、顧客の現在の状態で照会する（アーカイブと担当者の変更は、状態を設定する操作で、二重に実行しても結果は同じ） |
| 一覧から開いた印 | プレビューの `openedFromList`（モジュールの変数）は、同じページの中の複数の `ReferencePreview` で共有される。08 で Reference Application に接続するときに、`router.records` か Context に移すかを判断する |
| 書き出しのファイル名の時刻 | 製品が渡す `now` を、利用者の環境のタイムゾーンで書く（組織のタイムゾーンではない） |
| 契約の登録と取り込みの接続 | 未接続（04 と 08） |
| 組織のタイムゾーンの表示 | 上の「独自に判断した事項」 |
| 実機（iOS Safari、Android）、VoiceOver、NVDA、実際の IME、実際の表計算ソフトでの CSV、Next.js App Router | 未検証（公開前の課題） |

## 検品の記録

### 独立レビュー

実装に関与していないレビュー担当（独立したサブエージェント）が、差分と指示・仕様の場所だけを受け取り、3 つの観点で確かめた。修正のたびに、新しいレビュー担当が修正と全体をもう一度確かめた（17 回。14 回目で Critical、High、Medium、Low は 0 件。15〜17 回目は単一選択を Select にした変更とその対処を確かめ、15 回目は Low 3 件、16 回目は Medium 1 件と Low 3 件、17 回目は Low 4 件）。

1 回目（対象：`82545a4..40cee3f`）

| 観点 | Critical | High | Medium | Low |
| --- | --- | --- | --- | --- |
| A 安全性と状態管理 | 0 | 1 | 7 | 7 |
| B UI/UX・アクセシビリティ | 0 | 2 | 10 | 6 |
| C Registry と品質 | 0 | 2 | 5 | 8 |

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| High（A） | Record Edit が、スコープと顧客の ID の変更で、最初に取得した顧客を持ち越す | 4 つの Page を `key` で作り直す |
| High（B） | 担当者の一括変更の既定が「未設定にする」で、選ばずに確定できる | 選ぶまで実行しない。ボタンの名前に変更先を入れる |
| High（B） | 競合の差分の表が、モバイルで値が切れる | 項目ごとの縦の並びにした |
| High（C）、Medium（A） | Sheet の構成例のキャンセルが、確認なしに入力と結果不明を捨てる | 閉じるすべての操作を同じ確認に通す。結果不明の文を示す。登録中は閉じない |
| High（C） | モバイルの検品が webkit-mobile で不安定（7 回中 2 回） | Drawer が閉じたこと、取得の完了、選択を待つ。修正の後、mobile と webkit-mobile で 20 回成功 |
| Medium（A） | 入力の途中で登録の権限を失うと、フォームが外れる | 入力か結果不明がある間は外さず、理由を示す |
| Medium（A、C） | 削除の結果不明を照会できない。照会の間も削除できる | `confirmRemoveUnknown`（同じ冪等キー）で照会する。確かめるまで削除とアーカイブを止める。`network-before` の検品を追加 |
| Medium（A） | 1 件のアーカイブの Toast が、認可の確認中も名前を出す | 取り消しのスコープに閲覧の確認の状態を含める |
| Medium（A） | 認可が変わった後も、閲覧できない顧客の名前を確認と結果に出す | 名前の対応を、取得したデータのスコープごとに持つ |
| Medium（A） | 再試行の権限の判断が操作と合わない。実行の直前に確かめない | 操作の種類の権限で置き、`permitLatest` で確かめる |
| Medium（A） | 照会の `applied` で値がない場合に、版を進めない | 取得し直した版を基準にする |
| Medium（C） | 描画の中で ref を書き換える | commit の後に更新する（`names`、`lastOpen`、一覧から開いた印の記録） |
| Medium（C） | 書き出しの範囲の名前を、`exportScopeLabel` を使わずに書いている | `exportScopeLabel` を使う |
| Medium（C） | 検品の漏れと弱さ | 再取得の失敗の検品を直す。スクロールの位置、オフライン（一覧）、表示していない選択の書き出し、権限の喪失（登録）、Sheet のキャンセル、MRR の不変を加えた |
| Medium（C） | 各 Page の資料に必須の項目が欠けている | 流れ、使用条件、バリエーション、レスポンシブ、アクセシビリティを加えた |
| Medium（B） | モバイルで判断に必要な列が最初の表示に入らない | モバイルでは地域を既定で隠し、会社名の列の最小幅を小さくした |
| Medium（B） | 一括操作の権限がない閲覧者にも選択を置く | 置かない |
| Medium（B） | 常に表示する絞り込みの選択肢の名前が長く折り返す | 一覧の中は値だけにした |
| Medium（B） | 0 件でもエクスポートでき、同じ範囲が 2 つ並ぶ | 0 件では止める。1 ページに収まる場合は表示中のページを置かない |
| Medium（B） | 簡易の詳細を開くと、最初のフォーカスが「編集」に移る | 見出しに移す |
| Medium（B） | 編集の権限を失ったことが、保存のバーの補足だけで伝わる | `RestrictionNotice` をフォームの中に置き、古い知らせを消す |
| Medium（B） | ほかの人だけが変えた値を示していない。理由の文が操作と合わない | 比較に含めて示す。理由の文を操作に合わせた |
| Medium（B） | 必須と任意の印の付け方が form-layout.md と異なる | 必須に印と凡例 |
| Medium（B） | 削除できない場合の確認で、同じ文が 3 回出て、押せない削除が残る | 「閉じる」と「代わりにアーカイブ」だけの確認にした |
| Low（主なもの） | 競合の表示中の Enter、照会の後の再登録、全件の一括操作の結果不明、書き出しのスコープ、確認中の Toast の名前、文言（記録、書き出し）、日付の形式、契約の月額の列名、検品の Enter の直後の確認、図の経路 | 対処した |
| Low（対処しない） | 検証の規則を props で差し替える（C）、使っていない型の項目（C）、`fetchStates` の `signal`（C）、プレビューの型の変換（C）、権限の確認中の文の 200ms（B）、詳細の見出しの補足の重なり（B）、フォームの見出しの階層（B）、Data Table の読み上げ（B。担当外） | 製品がコピーして変える箇所、または影響が小さいため。上の「未対応の事項」に記録した |

2 回目（対象：`40cee3f..ac2cf49` と全体。新しいレビュー担当が 3 つの観点で確かめた）：Critical 0、High 0、Medium 4、Low 6。1 回目の指摘は、すべて解消していると確認された。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | 詳細の取得し直しの一時的な失敗で、画面の全体がエラーに置き換わる（すべての失敗で前の内容を捨てていた） | 前の内容を捨てる失敗を、製品が `discardOnError` で判定する（プレビューは、サーバーが処理せずに拒否した失敗だけ）。通信の失敗では、前の内容と取得した時刻を示す。検品を追加 |
| Medium | 業務の履歴の「さらに表示」の失敗が表示されない | 取得できた分を残し、領域の中に理由と再試行を示す。検品を追加（初回の失敗も） |
| Medium | 編集の「最新の内容を読み込む」の失敗で、読み込み中のまま止まる | 失敗を示し、もう一度読み込めるようにする。検品を追加 |
| Medium | 320px で、競合の表示のボタンが画面の外へはみ出す | ボタンを全幅で縦に並べ、文字を折り返す。名前を短くした（「保存されている内容にする（入力を破棄）」）。320px の検品を追加 |
| Low | 削除の確認が、影響の取得の後に別の Dialog に入れ替わる | 影響を確かめ終えてから、どちらか 1 つを開く |
| Low | `conflictResolution` の説明が古い。担当者の名前がない場合に ID を示す。契約を閲覧できない利用者に、見えない絞り込みが残る。削除の Toast の名前 | 対処した |
| Low | 業務の履歴の失敗の検品の範囲 | 初回の失敗と「さらに表示」の失敗の両方を検品する |

3 回目（対象：`ac2cf49..6bcbb79` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 2、Low 6。2 回目の指摘のうち 6 件は解消、4 件は一部だけ解消と判定された（下の対処で解消した）。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | 編集で、サーバーが閲覧を確定した失敗（403）で拒否しても、顧客の名前と入力欄の値を表示し続ける（フォームは最初に取得した内容から作るため） | 拒否で内容を捨てた場合はフォームを外し、「この顧客を表示できません」と、入力が保存されていないことを示す。検品を追加 |
| Medium | 「さらに表示」の失敗の検品が、条件分岐のため実際には実行されていない | 業務の履歴が 9 件ある顧客（cus_0077）で、条件分岐なしに確かめる。再試行の後の件数も確かめる |
| Low | プレビューの判定が、サーバーの一時的な失敗でも内容を捨てる | 権限、認証、見つからない（`forbidden`、`unauthenticated`、`not-found`）だけを捨てる |
| Low | 削除の確認を 2 回目に開くと、前回の影響で確認が開く | 開くたびに影響を取得し直し、取得し終えてから開く |
| Low | 「さらに表示」の失敗で、フォーカスが `<body>` に落ちる | ボタンを残し、押すと取得し直す。理由は `role="alert"` の文で示す |
| Low | 背景の取得し直しの失敗を、利用者が読み込みを押す前に示す | 押した後の失敗だけを示す |
| Low | `discardOnError` を省略すると、403 の後も内容が残る | 既定を `defaultDiscardOnError`（例外の status が 401、403、404 なら捨てる）にした |
| Low | 担当者の選択肢の取得中にも「選べない値」と示す。修正した 2 件に検品がない | 取得中は「取得中」と示す。契約を閲覧できない利用者の Chip と、選択肢にない担当者の検品を追加 |

4 回目（対象：`6bcbb79..eb14cab` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 3、Low 4。3 回目の指摘のうち 6 件は解消、2 件は一部だけ解消と判定された（下の対処で解消した）。Medium の 3 件は、3 回目に加えた「サーバーの拒否でフォームを外す」判定から生じていたため、判定を設計し直した。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | 拒否で外したフォームが、取得し直しの読み込み中に、最初の内容で再び表示される | 閲覧できなくなった記録を持ち、次に取得に成功するまで解除しない。成功したら、その内容でフォームを作り直す。保留で再現する検品を追加 |
| Medium | 認可の変更の直後の一時的な失敗でも、入力を捨てて「権限がなくなった」と示す | 拒否の判定を失敗の種類（`discardOnError`）で行う。一時的な失敗では入力を残し、フォームの上に理由と再試行を示す。検品を追加 |
| Medium | 結果不明の保存の後に拒否されると、「保存されていません」と示す | 保存中と結果不明の間に外した場合は「保存されたかを確かめられていません」と示す。検品を追加 |
| Low | 担当者の選択肢の取得に失敗しても「取得中」と示す | `ownerOptionsFailed` を受け取り、「取得できませんでした」と示す |
| Low | フォームを外したときに、フォーカスが `<body>` に落ちる | 知らせの領域へフォーカスを移す |
| Low | 削除の影響の取得し直しと、外したフォームの未保存の確認の検品がない | 検品を追加 |
| Low | 資料とコメントの不備 | `discardOnError` と既定を資料に書いた。重複したコメントを消した |

5 回目（対象：`eb14cab..37a38e7` と全体。新しいレビュー担当が、編集の画面の状態の遷移を組み合わせで確かめた）：Critical 0、High 0、Medium 1、Low 4。4 回目の指摘のうち 6 件は解消、1 件は一部だけ解消と判定された。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | 拒否の後に認可の確認が入ると、フォームが作り直され、保存の結果の文が「保存されていません」に変わる | 外した時点の保存の状態を記録に固定する。記録がある間は、認可の確認中でもフォームを作らない。検品を追加（結果不明 → 拒否 → 認可の確認 → 回復） |
| Low | 最初の取得から拒否された場合も「なくなった」「入力は保存されていません」と示す | 入力がない場合は、その文を示さない |
| Low | 資料の追記の位置の誤り。状態の表に新しい挙動がない | 直した |
| Low | フォーカスの移動先に名前と役割がない | 知らせの見出しへフォーカスを移す（6 回目で、実際には囲みに移っていたことがわかり、直した） |
| Low | 保存中・結果不明の間に外れ、回復した後に、保存の結果を知らせない | 最新の内容を表示していることと、内容で保存の結果を確かめることを知らせる |

6 回目（対象：`37a38e7..e66a9a3` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 1、Low 5。5 回目の指摘は、Medium は解消、Low は 2 件解消、1 件一部だけ解消、1 件未解消（フォーカスの移動先。5 回目の記録の「見出しへ移す」は、実際には囲みの要素に移っていた）と判定された。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | Data List が、サーバーの 403 の後も前の行を表示し続ける | `discardOnError`（既定は `defaultDiscardOnError`）を受け取り、前の行を捨てて閲覧できないことを示す。取得できるようになると一覧に戻る。検品を追加 |
| Low | 入力していないフォームが外れても「入力した内容は保存されていません」と示す | 外した時点の入力の有無を記録し、入力がない場合は示さない。検品を追加 |
| Low | フォーカスが見出しではなく囲みの要素に移り、囲み全体に枠が出る | Access State の見出し（`role="heading"`）へ移す。`toBeFocused` の検品を追加 |
| Low | 回復の後のフォーカスと知らせ | 最初の入力欄へフォーカスを戻す。知らせの領域を常に置き、次の保存で消す |
| Low | 認可の確認のたびに、拒否の表示が確認中の文に入れ替わる | 拒否の知らせは保護された情報を含まないため、確認中も保つ |
| Low | 確認の Dialog を開いている間に外れると、Dialog が閉じた後にフォーカスが `<body>` に落ちる | 外した後の数フレームの間、フォーカスが `<body>` に落ちたら見出しへ移す |
| Low（対処しない） | 保存の要求が実行の前に保留されたまま回復し、その後に実行されると、取得し直しで「ほかの人の変更を反映しました」と示す | 版の照合で二重には適用されない。模擬の通信の保留（実行の前）でだけ起きる順序であり、知らせの文の違いにとどまる。製品の取得の結果に、変更した利用者を含める場合に区別できる（製品の責務）として記録する |

7 回目（対象：`e66a9a3..27a5801` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 1、Low 3。6 回目の指摘は、5 件が解消、1 件が一部だけ解消と判定された。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | 6 回目の修正による回帰：契約の列で並べ替えている利用者が契約の権限を失うと、閲覧できるのに「権限がありません」の全面の表示になり、抜け出せない | 全面の表示は、既定の条件（検索語、絞り込み、並べ替えがない）の拒否だけにする。条件による拒否は表の中の失敗として示し、「条件をリセット」で並べ替えも既定に戻す。検品を追加 |
| Low | 全面の拒否の間、取得し直すたびに一覧と拒否が入れ替わる。回復すると確認の Dialog と Sheet が開き直す。フォーカスが `<body>` に落ちる | 次に取得に成功するまで拒否を保つ。拒否にしたら確認、書き出しの確認、簡易の詳細を閉じる。見出しへフォーカスを移す。検品を追加 |
| Low | 回復の知らせの領域が、回復の時点で文と一緒に挿入される | 領域を分岐の外に常に置く |
| Low | Dialog の後のフォーカスの確認が、フレームの数で終わる（更新の頻度が高い画面では短い） | 時間（1 秒）で区切る（Data List の既存の `keepFocus` も同じにした） |

8 回目（対象：`27a5801..5ebf99f` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 0、Low 4。7 回目の指摘はすべて実装に入っており、回帰はないと判定された。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Low | 表の中の失敗として示す拒否では、開いている確認と簡易の詳細を閉じない | 前の行を捨てた失敗では、全面の表示かどうかにかかわらず閉じ、前の認可で取得した名前を捨てる。検品を追加 |
| Low | Record Detail の削除の確認が、拒否から回復すると開き直す | 顧客の内容を捨てたら閉じる |
| Low | Data List が全面の拒否から回復すると、フォーカスが `<body>` に落ちる | 検索欄へ戻す（`<body>` に落ちた場合だけ） |
| Low | 表の中の失敗の「条件をリセット」で、フォーカスが `<body>` に落ちる | 検索欄へ移す |

9 回目（対象：`5ebf99f..c2ef2f2` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 1、Low 3。8 回目の Low 4 件は解消し、回帰はないと判定された。Medium は、最初の実装からあり、これまでのレビューで見つかっていなかった不具合である。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | 簡易の詳細を開いたまま検索欄に入力すると、条件の変更で Sheet が閉じ、フォーカスが行のボタンへ移って、続けた入力が失われる | 条件を変えても、開いている簡易の詳細を保つ（新しい結果にない場合は Page が閉じる）。閉じるときは、利用者が Sheet の外へフォーカスを移していれば動かさない。検品を追加 |
| Low | 拒否で削除の確認が閉じると、フォーカスが `<body>` に落ちる（Record Detail） | 見出しへ移す（`<body>` に落ちた場合だけ） |
| Low | 表の中の失敗として示す拒否で Sheet が閉じた後と、「再試行」の後に、フォーカスが `<body>` に落ちる | 検索欄へ移す（`<body>` に落ちた場合だけ） |
| Low（記録のみ） | 全面の拒否から回復した後に検索欄へフォーカスを移すと、モバイルではソフトウェアキーボードが表示される場合がある（推測。実機では確かめていない） | 既知の挙動として記録する。実機での確認は公開前の課題 |

10 回目（対象：`c2ef2f2..2d91981` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 1、Low 4。9 回目の指摘はすべて解消し、回帰はないと判定された。Medium は以前からある不具合である。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium | ページ番号のボタンでページを移ると、取得の間に並びが消え、フォーカスが `<body>` に落ちる | 取得し直しの間は、前に取得した総件数で並びを保つ（無効にする）。利用者がページを移った場合は、取得の後に、フォーカスが `<body>` にあれば現在のページのボタンへ移す（一覧への復帰では働かない）。検品を追加 |
| Low | 開いている行が最後のページにないと、補正したページが URL に残らない | 簡易の詳細の開閉も、最新の条件から URL を作る |
| Low | 画面の側で閲覧の権限を失っても URL の `open` が残り、権限が戻ると Sheet が開き直す | 閲覧できなくなったら閉じ、`open` を外す |
| Low | プレビューの `openRef` の更新が passive effect | commit の時点で更新する |
| Low | 9 回目の Low 2 件に検品がない | 検品を追加（詳細の見出しへのフォーカス、「再試行」の後の検索欄へのフォーカス） |

11 回目（対象：`2d91981..4b234b3` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 3、Low 1。10 回目の指摘は解消したが、その修正による回帰が見つかった。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Medium（2 件） | 前の総件数でページの並びを保つ処理が、検索・絞り込み・並べ替えを変えた後にも働き、前の条件の件数を示して読み上げる。製品が条件を外から置き換える場合は、ページの補正で URL が書き換わる | 前の総件数を使うのは、表示中のデータの条件とページだけが異なる場合に限る。検品を追加 |
| Medium | 認可の確認中（最初の表示、ほかのメンバーの認可の変更）にも簡易の詳細を閉じるため、URL の `open` で開けない | 閲覧の権限がないと確かめた場合（denied）だけ閉じる。検品を追加 |
| Low | 範囲の外のページの補正でも、フォーカスがページ番号へ移る | ページの並びの利用者の操作（押下、キー、表示件数の選択）の後だけ移す。検品を追加 |

12 回目（対象：`4b234b3..e3bb988` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 0、Low 2。11 回目の Medium 3 件は解消、Low 1 件は一部だけ解消と判定された。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Low | ページの並びの操作の印が、ページを変えない操作（現在のページの押下、Tab での移動）の後に残り、後の範囲の外の補正でフォーカスがページ番号へ移る | 印を、ページの並びのクリック（キーの Enter と Space を含む）の処理の間だけ立てる。検品を追加 |
| Low（仕様として記録） | ほかのメンバーの認可の変更で、認可の確認中に簡易の詳細が一度閉じ、確認の後に開き直る（フォーカスは Sheet の見出しへ移る） | 確認中は保護された内容を描画しない規則（resolveContentAccess の `whileUnverified: "hide"`）と、URL の `open` を保つことの両方を満たす挙動として受け入れる。確認中も Sheet の枠を残して本文だけを隠す方法は、Integration Review（08）で App Shell と合わせて判断する |

13 回目（対象：`e3bb988..84ef40d` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 0、Low 1。12 回目の Low は解消し、回帰はないと判定された（マウス、Enter、Space、表示件数の Select、狭い領域の並び、WebKit で確かめた）。

| 重要度 | 指摘 | 対処 |
| --- | --- | --- |
| Low | 現在と同じ表示件数を選び直すと、移動の印が残り、後の範囲の外の補正でフォーカスがページ番号へ移る | ページか件数が実際に変わる場合だけ、移動として扱う。検品を追加 |

14 回目（対象：`84ef40d..bbf2a5e` と全体。新しいレビュー担当）：Critical 0、High 0、Medium 0、Low 0。13 回目の Low は解消し、10〜12 回目の対処にも回帰はないと判定された。記録だけの観察事項：表示件数をキーボードで選んだ場合は、取得の後に現在のページのボタンへ、マウスで選んだ場合は Select のトリガーへフォーカスがある（どちらも `<body>` には落ちない。以前からの挙動）。

15 回目（対象：`1539624..57b7490`。「表示する顧客」と「行の高さ」を Radio Group から Select にした変更。新しいレビュー担当）：Critical 0、High 0、Medium 0、Low 3。Popover、Drawer の中の Select の開閉、編集中の条件の適用と破棄、キーボードの操作、フォーカスに回帰はないと判定された（Chromium と WebKit、デスクトップとモバイル、手順ごとに 10 回）。

| 指摘 | 対処 |
| --- | --- |
| L-1 Radio Group の例外の理由（「Popover の中の Select では起きない」）が測定と合わない。Popover でも、選んだ直後に閉じると ResizeObserver の記録が起きる | 追加の測定で、Alert Dialog でも開き終わってから操作すれば起きないことを確かめ、担当者の選択を Select に戻した。「独自に判断した事項」と「未対応の事項」を測定の結果に合わせて書き直した |
| L-2 キーボードで選んですぐに閉じる操作で、Popover でも同じ記録が起きる | 機能への影響はない。Components の事象として「未対応の事項」に記録し、Integration Review（08）で扱う |
| L-3 変更したテストに `@webkit` がない。モバイルの Drawer の中の Select の検品がない | 「a visible filter is not repeated as a chip」に `@webkit` を付け、「a single choice in the drawer is a Select」を加えた |

16 回目（対象：`57b7490..51dd4c6`。担当者の選択を Select に戻した変更。新しいレビュー担当）：Critical 0、High 0、Medium 1、Low 3。担当者の Select の名前、未選択の表示、確定のボタンの理由と名前、Escape の 2 段階、開き直したときの未選択、「未設定にする」で `ownerId: null` を送ること、targetKey、モバイル幅は、Chromium と WebKit、デスクトップとモバイルで期待どおりと判定された。テストの待ち方は Components の `overlays.spec.ts` と同じ順序で、製品の不具合を隠していないと判定された。

| 指摘 | 対処 |
| --- | --- |
| M-1 担当者の候補が取得中、または取得に失敗したとき、確認の Select に「未設定にする」だけが表示され、理由が示されない（Radio Group のときからの挙動） | 取得中は Select を無効にして理由を示し、失敗のときは「未設定にする」だけを選べることを示した（「独自に判断した事項」）。検品「while the owner candidates load the Select is disabled with the reason」を加えた |
| L-1 変更した一括の担当者の変更のテストが Chromium のデスクトップだけで実行され、Escape の 2 段階、開き直し、「未設定にする」、キーボードの検品がない | 「bulk owner change」に `@webkit` を付け、「the owner Select works by keyboard, closes in two steps, starts unselected again, and can unassign」（`@webkit`）を加えた。モバイルの選択バーから開く場合は、同じ確認の部品のため加えていない |
| L-2 測定の記述（「待たない手順で 6 回中 1 回」）が条件と頻度を正しく表していない | Select を押した時刻とブラウザごとの回数で書き直した |
| L-3 参照した節の名前（「検品で記録している事象」）が overlays.md にない。「同じ条件」が overlays.md の記録と一致しない | 参照を「7. 検品」→「ページの例外の記録」に直し、overlays.md の条件より広いことを書いた。08 への報告に overlays.md の更新を含める |

17 回目（対象：`51dd4c6..eceab9b`。新しいレビュー担当）：Critical 0、High 0、Medium 0、Low 4。16 回目の M-1、L-2、L-3 は解消、L-1 は一部が残ると判定された。取得中から取得完了への変化、取得の失敗の後の「未設定にする」の実行、権限の理由の優先、targetKey、フォーカス、モバイルに回帰はないと判定された。測定の補足（事実）：開いた直後に Select を押す測定は、Playwright の `click({ force: true })`（要素の位置の安定を待たない）で再現する。通常の `click()` は位置の安定を待つため、押す時刻が開く動きの後になり、記録は起きない（6 回中 0 回）。

| 指摘 | 対処 |
| --- | --- |
| Low-1 取得中に「担当者の候補を取得しています」が、Select の説明と確認の Alert に 2 回表示される | 取得中は Select の説明を出さず、確認の Alert だけに「担当者の候補を取得しています。取得が終わるまで選べません」を示した |
| Low-2 「`customer-form.tsx` と同じ扱い」が実装と一致しない | 違いと理由を書いた（「独自に判断した事項」） |
| Low-3 開いたまま取得が終わって選べる流れ、失敗の後に「未設定にする」で実行する流れのテストがない。`@webkit` がない | 2 つのテスト（「while the owner candidates load …」「after the owner candidates fail …」）に分け、どちらも `@webkit` を付けて実行まで確かめた |
| Low-4 選んだ後に候補が取得し直しで null に戻ると、無効の Select と実行できるボタンが同時に表示される（プレビューでは起きない。コードからの推測） | 選んだ値が現在の候補にない場合と取得中は、未選択として扱う（`chosenOwner`）。確定のボタンは理由を示して実行できない |

18 回目（対象：`eceab9b..0c5f4a9`。新しいレビュー担当）：Critical 0、High 0、Medium 0、Low 1。17 回目の Low-1〜Low-4 は解消し、回帰はないと判定された（`tests/pages-data-management` は 151 件成功、失敗 0。担当者の検品を 10 回ずつ繰り返して失敗 0）。

| 指摘 | 対処 |
| --- | --- |
| Low-1 「未設定にする」（null）を選んだ後に候補が取得中へ戻ると、無効の Select と実行できるボタンが同時に表示され、理由が示されない。記録（Low-4 の対処）の「取得中は未選択として扱う」と一致しない（プレビューでは起きない。コードからの推測） | 取得中は「未設定にする」も未選択として扱い、確認の Alert に取得中の理由を示すようにした（`chosenOwner`）。Critical と High がないため、この対処は自グループの検品で確かめ、次のレビューは依頼していない |

5 回目のレビュー担当の実行で、webkit-mobile の `pages-data-management-forms.spec.ts` の「starts from the minimum」が 1 回失敗した（page-errors の記録は、WebKit の `elementsFromPoint` の座標が有限でない事象）。同じテストを webkit-mobile で 15 回続けて実行し、15 回とも成功した（再現しなかった。原因は特定していない）。


