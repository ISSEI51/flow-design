# Record Create

顧客の登録。最小限の必須の情報から始め、登録したら作成した顧客の詳細へ移る。

- 状態は **Pages v0.1 確定**。グループは [Data Management](data-management.md)。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- 実装：[`registry/pages/data-management/record-create.tsx`](../../../registry/pages/data-management/record-create.tsx)（`RecordCreate`、構成例 `RecordCreateSheet`）、[`customer-form.tsx`](../../../registry/pages/data-management/customer-form.tsx)・ プレビュー：`#/pages-record-create`、`#/pages-record-create-sheet`

## 目的と利用者

- 目的：新しい取引先を、重複させずに、短い手順で登録する。契約は別の手続き（Multi-step Registration）で登録する。
- 利用者：営業と管理者。一覧の「顧客を登録」から来る。

## 目的を達成するまでの流れ

1. 一覧の「顧客を登録」から開く。
2. 会社名と地域を入力する（会社名の重複は、入力が止まった後に知らせる）。担当者は、初期値を確かめる。
3. 必要な場合だけ、連絡先とメモを開いて入力する。
4. 「登録する」で登録し、作成した顧客の詳細で結果を確かめる。

## 使用条件

- 項目が少なく、判断が少ない登録に使う。契約の登録のように、段階と確認が必要な手続きは Multi-step Registration（04）を使う。
- 一括の登録は Import（04）を使う。

## 構成

| 順 | 項目 | 仕様 |
| --- | --- | --- |
| 1 | 会社名（必須） | 入力が止まってから重複を確かめる（`customers.checkName`。組織の中で一意）。確かめられなかった場合は保存できず、「もう一度確かめる」を示す |
| 2 | 地域（必須） | Select。電話番号から推定した地域は「地域を〇〇にする」を押したときだけ反映する（既存の値を黙って上書きしない） |
| 3 | 担当者（任意） | 初期値は製品が渡す（プレビューは登録する本人） |
| 4 | 連絡先とメモ（任意） | 「連絡先とメモを入力」で開く（段階的な開示）。開くと最初の入力欄へフォーカスを移す（利用者が別の要素へ移していたら移さない） |
| 5 | 保存できない理由と操作 | `SaveBlockerNotice`（「あと N 項目を入力すると登録できます」と項目への移動）、「キャンセル」「登録する」（Focusable Disabled） |

ID と登録日時はサーバーが決める。幅は 640px で、業務の画面の中では左寄せ。

## 状態

| 状態 | 表示 |
| --- | --- |
| 未入力 | エラーを示さない。登録できない理由を示す |
| 入力を終えた・Blur | 項目のエラー。最後の項目にフォーカスがあるままでも、正しい値になった時点で登録できる |
| IME の変換中 | 検証も登録もしない。理由は支援技術にだけ伝える |
| 会社名の重複の確認中 | 会社名の入力欄の中の末尾に Loading のアイコンを示す。入力欄の下に文を出し入れしない（地域と担当者の欄、開いている一覧を動かさない。[#66](https://github.com/ISSEI51/flow-design/issues/66)）。「同じ会社名の顧客がないかを確かめています」は、場所を取らない読み上げの領域（`role="status"`）で伝える |
| 会社名の重複・確かめられなかった | 配置を変えずに示す。ラベルの行の末尾に短い文（「登録済みの会社名です」「確かめられませんでした」）、入力欄の中の末尾にエラーのアイコン（重複）か確かめ直すボタン（確かめられなかった場合。アクセシブルな名前と Tooltip は「会社名をもう一度確かめる」）、赤い枠。全文は読み上げの領域で伝える（重複の短い文は原因だけを示す。[forms.md](../components/forms.md) のエラー）。登録できない理由は「修正が必要」「確かめられませんでした」 |
| 登録中 | ボタンの Loading。二重に送らない |
| サーバーの拒否 | 項目のエラー（重複など）か、フォームの上の Alert。入力は残す |
| 結果不明 | Alert（warning）と「登録されたかを確認」。照会するまで登録しない。登録されていた場合は詳細へ、届いていなかった場合は、同じ内容をもう一度登録できる（同じ冪等キー） |
| 権限がない、オフライン | 登録できない理由を示す。権限がない場合は Access State |
| 未保存の入力 | 離れる前に確かめる（`useUnsavedChanges`） |

## バリエーション

- 標準：専用のページ（`RecordCreate`）。
- 構成例：一覧の上のモーダルの Sheet（`RecordCreateSheet`）。同じ項目と検証。未保存の入力がある場合は、閉じる前に確かめる。連続の登録（「登録して次へ」）は置かない（必要な製品だけが加える）。

## レスポンシブ

- 幅 640px の 1 列。狭い画面では入力欄を全幅にする。保存の操作の領域は、広い画面では下に固定する（`FormActions` の `sticky`）。
- Sheet の構成例は、狭い画面では全幅になり、`SheetBody` だけがスクロールする。

## アクセシビリティ

- 必須の項目は「*」と凡例（「* は必須の項目です」）。印は支援技術に読ませず、入力欄の `required`（Select は `aria-required`）で伝える。
- 登録のボタンは Focusable Disabled。理由（`SaveBlockerNotice`）を `aria-describedby` で関連付け、理由の項目へ移動するボタンを置く。
- 会社名の重複の確認中と確認の結果（重複、確かめられなかった）は、常に置いた `sr-only` の FieldDescription（`role="status"`）の全文で伝える。会社名の入力欄の説明にもなり、結果では入力欄に `aria-invalid` が付く。入力欄の中のアイコンと、ラベルの行の短い文は `aria-hidden`。欄の名前（「会社名」）は変えず、フォーカスも移さない。
- Enter での送信は `submitOnEnter`（IME の確定、Textarea、Select では送信しない）。

## アンチパターン

| 避ける | 代わりに |
| --- | --- |
| すべての項目を最初から並べる | 必須の項目から始め、追加の情報を必要なときに開く |
| 推定した値を自動で入れる | 利用者が選んだときだけ反映する |
| 結果不明の登録をもう一度送る | 照会してから決める |
| 登録の完了の画面を挟む | 作成した顧客の詳細へ移り、Toast で知らせる |

## 製品の責務と接続の契約

`checkName`、`create`（`MutationOutcome`、応答が届かない場合は例外）、`confirmUnknown`（冪等キーで照会）、`suggestRegion`、`initialValues`、`ownerOptions`、`regionOptions`、`onCreated`、`onCancel`、`listLink`、認可の入力。

## 検品の例

`pages-data-management-forms.spec.ts` の「Record Create」、`pages-data-management-flow.spec.ts` の「create → detail → list」。
