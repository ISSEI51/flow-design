# Multi-step Registration

既存の顧客に、契約を登録する。顧客の選択 → 契約の内容 → 確認 → 登録。

- 状態は **Pages v0.1 確定**。初期実装は 2026-11-29。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- 実装：[`registry/pages/workflows/multi-step-registration.tsx`](../../../registry/pages/workflows/multi-step-registration.tsx)（`MultiStepRegistration`） ・ route：`workflow.contract-registration`（`customerId`） ・ プレビュー：`#/pages-contract-registration` ・ グループ：[Workflows](workflows.md)

## 目的と利用者

- 目的：顧客との契約（プラン、席数、契約期間、開始日）を、月額を確かめてから 1 回だけ登録する。
- 利用者：契約を扱う権限（`contracts.manage`）を持つ営業と管理者。多くの場合、顧客の詳細から開く。
- Record Create（顧客の登録）との違い：顧客の登録は 1 つのフォームで終わる。契約の登録は、対象の顧客を決める判断と、契約の条件を決める判断が別で、登録が集計（MRR、契約企業数）を変えるため、内容を確かめる手順を置く。

## 使用条件

- 対象の記録（顧客）を決める判断と、条件（プラン、期間）を決める判断が別で、登録が集計を変える業務。1 つの判断で終わる登録は、Record Create のフォームにする。
- 手順は 3〜5 にとどめる。分岐がない場合は、総数を示す。

## バリエーション

| 入口 | 表示 |
| --- | --- |
| 顧客の詳細から（`customerId`） | 顧客を選んだ状態で、契約の内容から始める。見出しの補足に顧客の名前 |
| 単独で開く | 顧客の検索から始める |
| 指定の顧客が見つからない | 顧客の手順から始め、理由を示す |

## 目的を達成するまでの流れ

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../diagrams/pages-workflows-registration-dark.svg">
  <img alt="契約の登録の手順の図。1 顧客（検索して有効な顧客を選ぶ。詳細から開くと完了済み）、2 契約の内容（プラン、追加の席数（任意）、契約期間、開始日、月額）、3 確認（重要な項目と「変更」。確認の Dialog を重ねない）、登録（handleSubmit で 1 回だけ。operationId と顧客の版）。次へと戻るの矢印。次へは手順の入力が完了したときだけ押せ、完了した手順へは Stepper から移る。プランを変えると追加の席数の上限を確かめ直す。登録の結果は、成功（顧客の詳細の契約へ移り、履歴を置き換える）、確定した失敗（入力：版の不一致は最新の顧客を示し、項目のエラーはその手順へ戻る）、確定した失敗（権限：送信の前に最新の認可で止め、入力は残る）、結果が不明（送り直さず「登録されたかを確認」）の 4 つ。結果が不明からは operations.status で、登録されていた（顧客の詳細へ移る）、届いていなかった（同じ内容は同じ operationId）、拒否されていた（理由を示し、入力は残る）に分かれる。下の文に、未保存の入力は移動の前に確かめ、権限の確認中と権限を失った間は入力を隠すだけで捨てず、組織や利用者が変わると画面を作り直す、とある。" src="../../diagrams/pages-workflows-registration-light.svg">
</picture>

1. 顧客：会社名で検索して選ぶ（サーバー側の検索。有効な顧客だけ）。顧客の詳細から開いた場合は、その顧客を選んだ状態で、契約の内容から始める（顧客の手順は完了。戻って変えられる）。
2. 契約の内容：プラン（月額の下限を添える）、追加の席数（任意。空欄は 0）、契約期間、開始日（今日。31 日前から 1 年後まで）。月額の見積もりを示す。
3. 確認：顧客と契約の内容を、項目名と値で示す。まとまりごとに「変更」で入力の手順へ戻る。確定のボタンは「契約を登録する」。確認の Dialog を重ねない。
4. 登録の後：顧客の詳細の契約のタブへ移る（履歴を置き換える。戻る操作で、終わった手続きに戻らない）。

## 構成

| 部分 | 部品 | 仕様 |
| --- | --- | --- |
| ページ | `PageLayout width="focused"`（640px）、`PageHeader` | 見出し「契約の登録」。補足に、選んでいる顧客の名前（すべての手順でどの顧客の契約かがわかる） |
| 手順 | `useStepFlow`、`Stepper`（`currentLabel="hidden"`、`aria-label`「契約の登録の手順」） | 狭い領域では「ステップ 2 / 3」と「すべての手順」。直後の h2 が手順の名前 |
| 入力と検証 | `useFormState`（すべての手順の値を 1 つのフォームで持つ） | 手順の完了は、その手順の項目の `blockers` で判断する |
| 顧客 | Combobox（`useComboboxSearch`、`filter={null}`、`ComboboxStatus`） | 選んだ顧客の補足（地域、担当者）を、欄の下に示す |
| プラン、契約期間 | Radio Group（`FieldSet`、`FieldItem`） | 選択肢は 3 つ以下で、比べて選ぶため、Select ではなく Radio Group |
| 追加の席数 | Input（`inputMode="numeric"`）、`FieldOptionalMark`（英語は "Optional" を渡す。既定の「任意」は日本語） | 上限は、選んだプランで決まる（「スタンダードは 12 席まで追加できます」） |
| 開始日 | Input（`type="date"`、`min`、`max`） | 範囲の外は、項目のエラー。ラベルの行の終わりに範囲（「2026/11/17〜2027/12/19」）、入力欄の中にエラーのアイコンを示し、全文は入力欄の説明にする（日付を変えた時点で出るため、入力欄の下に文を入れると、月額と次へが動く。Item 50） |
| 操作 | `FormActions`、`SaveBlockerNotice` | キャンセル（Ghost）、戻る（Secondary）、次へ／契約を登録する（Primary）。理由はボタンの近くに示し、`aria-describedby` でボタンの説明にする |
| 結果 | Alert | 確定した失敗は destructive、結果が不明は warning（`role="alert"`）と「登録されたかを確認」 |

## Registry の API

```tsx
<MultiStepRegistration
  access={{ status: "granted", restriction: null }}        // checking | error | forbidden | granted（restriction：登録を止める理由）
  initialCustomer={{ status: "ready", customer }}          // none | loading | ready | not-found | error
  searchCustomers={(query, signal) => api.searchCustomers(query, { signal })}
  plans={[{ id: "standard", name: "スタンダード", maxExtraSeats: 12 }]}
  terms={[{ id: "annual", label: "1年契約" }]}
  quote={(planId, extraSeats) => quoteFee(planId, extraSeats)} // 見積もり。登録の時点の月額はサーバーが決める
  formatFee={(fee) => yen(fee)}
  startDateRange={{ min: "2026-10-25", max: "2027-11-26" }}
  defaultStartDate="2026-11-25"
  onSubmit={async (input) => /* success | invalid | failed。例外は結果が不明 */}
  onCheckUnknown={async () => /* registered | not-registered | rejected。例外は結果が不明のまま */}
  onRegistered={({ customer }) => navigate(detailOf(customer.id), { replace: true })}
  onCancel={() => back()}
/>
```

| props | 内容 |
| --- | --- |
| `access` | 画面を使えるか。`granted` の `restriction` は、最終の登録と顧客の検索を止める理由（認可の確認中など。顧客の手順と確認の手順に示す。再確認に失敗した場合は、確認の手順では登録のボタンの説明に、ほかの手順では「権限を確かめ直す」の横に示す）。入力した値の表示と手順の移動は止めない。`onRetry` は、再確認に失敗した場合の「権限を確かめ直す」 |
| `initialCustomer` | 顧客の詳細から開いた場合の顧客。最初に決まった値でフォームを作り、その後に変わっても作り直さない |
| `RegistrationCustomer` | `id`、`name`、`detail`（補足）、`version`（選んだ時点の版。登録の要求で照合する） |
| `onSubmit(input)` | `ContractRegistrationInput`（顧客、プラン、追加の席数の数、契約期間、開始日）を受け取る。戻り値：`success`（`contractId`）、`invalid`（`fieldErrors`、`formError`、最新の `customer`）、`failed`（`formError`）。例外を投げた場合は、結果が不明 |
| `onCheckUnknown()` | 結果が不明の登録の照会。`registered`（`contractId` は、現在の権限で確かめられない場合は null）、`not-registered`、`rejected` |
| `onRegistered` | 登録が確定した後に呼ぶ。未保存の変更の登録が「なし」になった後に呼ぶ（移動の確認を出さない）。照会で登録されていたとわかり、送信の後に入力を変えていた場合は、登録された内容（送信した時点の値）を示し、「登録した契約を見る」を押したときに呼ぶ |

Page は、ルーター、模擬の API、`operationId` を持たない。製品（プレビュー）が、`operationId`、送信の直前の認可の確認、顧客の版の照合を行う。

## 状態

| 状態 | 表示 |
| --- | --- |
| 権限の確認中（最初） | Skeleton と、読み上げ用の「権限を確認しています」 |
| 権限の確認に失敗 | `DataRegionError`（再試行） |
| 権限がない | `AccessState`（「契約を登録する権限がありません」。`forbiddenTitle` で変えられる。`title` を変える製品は、`forbiddenTitle` も合わせて変える。戻る） |
| 権限の再確認中 | 入力（選んだ顧客を含む）は表示したまま。顧客の検索と登録を止め、確認の手順で「権限を確認しています。確認が終わると登録できます」と示す |
| 権限を失った（同じ利用者） | 入力を隠し（捨てない）、`AccessState` を示す。権限が戻ると、入力を表示する |
| 顧客の読み込み | Skeleton、失敗は `DataRegionError` |
| 指定された顧客が見つからない | 顧客の手順から始め、Alert（warning）で理由を示す |
| 入力の途中 | 次へは Focusable Disabled。「あと N 項目を入力すると次へ進めます」 |
| 上限を超えた席数 | 項目のエラー「ライトの追加の席数は 5 席までです。プランか席数を変えてください」。入力欄の中のエラーのアイコンと、入力欄の説明（全文）で示す。上限は入力欄の下の説明（「ライトは 5 席まで追加できます」）が示すため、ラベルの行に短い文を置かず、説明も置き換えない。整数でない値は、ラベルの行の終わりに「半角数字で入力」。値は消さない（Item 50） |
| 登録中 | ボタンの読み込み中。手順の移動、戻る、変更を止める（二重の送信を防ぐ） |
| 版の不一致 | 「顧客の情報が更新されました。内容を確かめて、もう一度登録してください。」と、最新の顧客を確認の表示に示す |
| アーカイブ済み、見つからない顧客 | 顧客の手順へ戻り、項目のエラーで理由を示す |
| 結果が不明 | warning の Alert と「登録されたかを確認」。登録のボタンは押せない（Enter も） |
| 照会の結果 | 登録されていた：顧客の詳細へ移る（送信の後に入力を変えていた場合は移らず、見出し「契約は登録されていました」、登録された内容、「送信の後に変えた内容は、登録されていません」、「登録した契約を見る」を示す。フォーカスが本文に落ちた場合は、見出しへ移す）。届いていなかった：「登録されていませんでした。内容を確かめて、もう一度登録できます。」。確認できなかった：結果が不明のまま |

## レスポンシブ

- 640px のフォームの幅を、狭い画面では画面の幅に合わせる。Stepper は、置かれた領域の幅で簡易の表示（「ステップ 2 / 3」と「すべての手順」）に切り替える。
- 確認の項目名と値は、狭い画面では縦に並べる（`sm:grid-cols-[10rem_…]`）。
- 操作のボタンは、フォームの末尾に置く（固定しない。モバイルで入力欄を覆わない）。幅 320px では折り返す。

## アクセシビリティ

- 手順を移ると、手順の見出し（h2、`tabindex="-1"`）へフォーカスを移す（最初の表示では移さない）。
- 次へと確定のボタンは、無効の間も Tab で移れ、`aria-describedby` で進めない理由を説明にする。
- 1 行の入力欄の Enter は、`submitOnEnter` で次へ（確認の手順では登録）を求める。完了していない場合は、その手順の項目だけエラーを示し、最初の問題の項目へフォーカスを移す。
- プランと契約期間は `fieldset` と `legend`（Radio Group）。プランの選択肢の名前に、月額の下限を含める。
- 照会が終わると「登録されたかを確認」のボタンはなくなるため、フォーカスを照会の結果の文へ移す。「契約を登録する」へは移さない（応答を待つ間にもう一度押した Enter で、登録を送るため）。
- 結果が不明は `role="alert"`、照会の結果は `role="status"`（届いていなかった）と `role="alert"`（確認できなかった）。

## アンチパターン

| 避ける | 理由 | 代わりに |
| --- | --- | --- |
| 顧客の登録と契約の登録を、同じフォームで行う | 顧客を登録しただけで契約が増えると誤解させ、集計の意味が変わる | 顧客は Record Create、契約はこの Page |
| プランを変えたときに、追加の席数を消す | 関係のない入力も失われる | 値を残し、上限を超えた理由を示す |
| 画面が計算した月額を送る | サーバーの料金と食い違う | プランと席数を送り、月額はサーバーが決める |
| 確認の手順の後に、確認の Dialog を重ねる | 同じ確認を 2 回させる | 確定のボタンだけ |
| 通信の例外の後に「登録できませんでした」と示し、もう一度押させる | 2 件の契約が登録される | 結果が不明として示し、照会するまで送らない |
| 結果を照会せずに、内容を変えて新しい要求を送る | 前の要求が処理されていれば、2 件になる | 照会の後に送る（届いていなければ、同じ内容は同じ `operationId`） |
| 権限の確認のたびに、フォームを作り直す | 関係のない認可の変更で、入力を失う | 入力を保ち、最終の操作だけを止める |

## 製品側の責務

- 契約の規則（プラン、席数の上限、契約期間、開始日の範囲、料金）と、その検証。サーバーで、顧客の存在、状態、版、権限、開始日を確かめ直す。
- 登録の API、冪等キー（`operationId`）、結果の照会、送信の直前の認可の確認。
- 顧客の検索（閲覧できる顧客だけを返す）。
- 登録の後の移動先と、通知（顧客の担当者への業務の通知は、共通の模擬のサービスが作る）。

## 接続の契約（プレビュー：`contract-registration-preview.tsx`）

| Page の props | 模擬の API と route |
| --- | --- |
| `access` | `useAccess`（`api.access.get`、`useAccessSignal`）。`contracts.manage` がなければ `forbidden` |
| `initialCustomer` | `api.customers.get`（`customerId`。取得したデータのスコープに認可の版を含める） |
| `searchCustomers` | `api.customers.list`（検索語、`status: "active"`、20 件） |
| `plans`、`terms`、`quote`、`formatFee` | `referencePlans`、`contractTerms` と `termLabels`、`quoteFee`、`yen` |
| `startDateRange`、`defaultStartDate` | 組織のタイムゾーン（`access.grants.workspace.timeZone`）と模擬の時計の今日から、31 日前と 366 日後 |
| `onSubmit` | `decideAccess(access.latest())` → `api.contracts.create`（`expectedCustomerVersion`、`operationId`）。拒否の理由を、項目のエラー（`planId`、`extraSeats`、`term` → `termId`、`startDate`）、顧客のエラー（`precondition`、`not-found`）、フォームのエラー（`conflict`、`forbidden`、`failed`）に対応させる |
| `onCheckUnknown` | `api.operations.status`（`not-found` の場合は、`operationId` を保持する） |
| `onRegistered` | `router.navigate(destination("data.detail", { customerId, tab: "contracts" }), { replace: true })` |
| `onCancel` | `router.back(customerId ? data.detail : data.list)` |

## 検品の例

- 顧客の詳細から開くと、契約の内容から始まる。ライトで追加の席数 8 は「5 席まで」のエラー、スタンダードに変えると消え、月額は 143,800円。登録すると契約が 1 件増え、月額は 143,800円、開始日は 2026-11-25（`pages-workflows-registration.spec.ts`）。
- 応答が届かない登録（`failNext("contracts.create", "network-after")`）：結果が不明。Enter でも送らない。照会すると登録されていて、契約は 1 件だけ増える。
- 届かなかった登録（`network-before`）：照会は「登録されていませんでした」。もう一度登録すると、同じ `operationId` で送る。
- 手続きの途中で顧客が変わる（`control.updateCustomer`）：版の不一致を示し、最新の顧客で登録し直せる。
