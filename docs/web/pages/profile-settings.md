# Profile Settings

利用者本人の設定（氏名、表示、パスワード）を確かめて変える。グループの構成、保存の単位、接続は [settings.md](settings.md) にある。

- 状態は **Pages v0.1 確定**。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/settings/profile-settings.tsx`](../../../registry/pages/settings/profile-settings.tsx)（`ProfileSettings`）
- route：`settings.profile`（条件 `item`）。必要な権限はない
- 個別のプレビュー：`#/pages-profile-settings`

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | ほかのメンバーに示す氏名、自分の画面の表示、ログインのパスワードを、自分だけに適用される設定として変える |
| 利用者 | ログインしているすべての利用者（ロールにかかわらない） |
| 目的までの流れ | Sidebar の「設定」かアカウントメニューの「プロフィール」→ 項目を変える（表示はすぐに保存。氏名は「プロフィールを保存」）→ 保存の状態を項目の近くで確かめる。パスワードは「パスワードを変更」→ Dialog で現在のパスワードと新しいパスワード → 「パスワードを変更しました」 |

## 構成

| まとまり | 内容 | 保存 |
| --- | --- | --- |
| カテゴリの見出し | 「プロフィール」。個人の設定であることは、ナビゲーションのグループ（「個人の設定（佐藤 花子）」）で示し、対象の文は置かない。製品が `scopeNote`（「すべての組織で共通です」など）を渡した場合だけ、見出しの下に示す | — |
| 氏名とメールアドレス | 氏名（Input、上限の文字数）、メールアドレス（`dl` で文字として示す。変更の操作は置かない） | 明示的な保存（「プロフィールを保存」） |
| 表示 | 製品が渡す項目（プレビューでは、表示言語、一覧の表示の密度、ログインの後に開く画面）。Select | 項目ごとの即時保存 |
| パスワード | 「パスワードを変更」→ Dialog（現在のパスワード、新しいパスワード、要件の一覧） | 1 回だけの操作 |

依存：`SettingsPage`（[settings.md](settings.md)）、Patterns の `useSettingsForm`、`useInstantSettings`、`SettingRow`、`SettingSaveStatus`、`Section`、`PasswordInput`、`DiscardChangesAlert`、`useUnsavedChanges`、Components の `Input`、`Field`、`Select`、`Dialog`、`Alert`、`Button`。

## props

| props | 内容 |
| --- | --- |
| `navigation`、`context` | 枠（[settings.md](settings.md)） |
| `userName?`、`scopeNote?` | `userName` は表示しない（以前の版との互換のために受け取る）。`scopeNote` は適用範囲の補足で、渡した場合だけ見出しの下に示す（組織を切り替えて使う製品で、ナビゲーションが個人の設定と組織の設定を分けていない場合。プロフィールを組織の設定の中に置く場合など）。プレビューは、ナビゲーションの区分（「個人の設定（佐藤 花子）」と「組織の設定（本社営業部）」）で分けているため、渡さない |
| `emailDescription?` | メールアドレスの用途 |
| `scopeKey` | 保存の単位のスコープ（利用者）。変わったら作り直す |
| `profile` | `SettingsLoad<{ name, email, version }>` |
| `saveProfile(values, { ifMatch })`、`verifyProfile({ signal })` | 氏名の保存と確認。`withVersion({ name }, 版)` を返す |
| `nameMaxLength` | 氏名の上限（既定 50）。超えた場合は送らない |
| `preferenceItems` | `{ key, label, description?, options }[]`（製品のデータ） |
| `preferences` | `SettingsLoad<{ values, versions }>` |
| `savePreference(key, value, { ifMatch })`、`verifyPreference(key, { signal })` | 項目ごとの保存と確認 |
| `password?` | `{ description?, pending?, requirements, change({ currentPassword, newPassword }), verify() }`。渡さない場合は、パスワードのまとまりを置かない。`pending` は、製品が照会の前の変更を保持している（照会の操作から始める） |
| `describeError?` | 入力の拒否の文（サーバーの検証の文） |

`password.change` は `changed`、`invalid-current`、`invalid`（要件）、`failed`、`unknown` を返す（例外を投げない）。`verify` は `changed`、`not-applied`（届いていない。もう一度変更できる）、`rejected`、`unknown` を返す。`operationId` の保持と照会は製品が行う（プレビュー：結果が不明の要求の `operationId` と内容を照会まで保持し、同じ内容の送り直しには同じ `operationId` を使う）。

## 状態

| 状態 | 表示 |
| --- | --- |
| 読み込み中、取得の失敗 | まとまりごとに Skeleton（200ms の後）、`DataRegionError`（もう一度読み込む）。Skeleton は読み込みの後と同じ部品と配置で置く（名前と補足は文字、入力欄、Select、ボタンは同じ大きさの Skeleton）。取得に失敗した場合も、まとまりは Skeleton と同じ大きさの場所を残し、その中の上に `DataRegionError` を示す（`SettingsLoadState` に `children` を渡したまとまり）。読み込みが終わっても、失敗で終わっても、下の「パスワードを変更」と表示の設定は動かない（v0.1.2） |
| 氏名：未保存、保存中、保存しました | 保存のボタンの下の `SettingSaveStatus`。変更がないまま保存を押すと「変更がないため、保存していません。」 |
| 氏名：確定した失敗、入力の拒否 | 入力を残し、理由を示す。入力の拒否は、サーバーの検証の文 |
| 氏名：結果が不明、競合 | 入力を残し「保存されたかを確認」。確認まで保存と取り消しを受け付けない |
| 表示：失敗 | 元の値へ戻し「保存できなかったため、元の設定に戻しました。」 |
| 表示：結果が不明、競合 | 戻さない。「保存されたかを確認」。結果が不明の間の変更は、最後に確認できた版で送る（サーバーで前の要求が処理されていれば、競合になる） |
| パスワード：要件を満たさない、現在のパスワードが違う | 入力欄の下に理由。要求を送らない（要件）、変更を送らない（現在のパスワード） |
| パスワード：結果が不明 | Dialog に Alert（`role="alert"`）と「変更されたかを確認」。もう一度の送信を止める。閉じた後も、行に「変更されたかを確認」を置き、「パスワードを変更」を置かない。ほかの画面へ移る前に確かめる（「保存して移動」は出さない）。戻った後も、照会の操作から始める |
| パスワード：照会の結果 | 変更されていた：「パスワードを変更しました」。届いていなかった、拒否されていた：「パスワードは変更されていませんでした。…」（Dialog を閉じている間は、行に示す） |
| パスワード：成功 | Dialog を閉じ、行に「パスワードを変更しました」。フォーカスは開いたボタンへ戻る。セキュリティの通知が作られる（サーバー） |

## レスポンシブとアクセシビリティ

- 狭い領域：一覧と個別のページ（[settings.md](settings.md)）。設定の行は、幅が足りない場合に操作を名前の下へ移す（`SettingRow`）。
- 保存の状態は常に置いた `role="status"` の領域に全文で示す。画面には、即時保存は設定の名前の行の終わり、氏名は保存のボタンの下に、原因だけの短い 1 行とアイコンで示す。結果が届いても、次の設定の一覧と操作を動かさない（Item 43。[settings.md](../patterns/settings.md) の保存の単位）。バリデーションで拒否された理由（`describeError`）は、状態の場所に収まらない場合、「使えない値です」から開く Popover と、操作の説明（氏名は保存のボタン）で伝える。即時保存の結果は、項目の名前を付けた文で、別の読み上げの領域（`preferences-live`）にも示す。
- 氏名の上限を超えた場合は `aria-invalid` と、入力欄に関連付けた理由。パスワードの要件は、入力欄の説明（`aria-describedby`）にし、満たしたかを文字（「（満たしています）」）でも示す。
- 入力したパスワードは、閉じたら消す。URL、要求の記録、ストレージに残さない（模擬のサービスの記録にも含まれないことを検品で確かめている）。

## アンチパターン

| 避ける | 代わりに |
| --- | --- |
| 氏名と表示の設定を 1 つの「保存」で扱う | 保存の単位ごとに状態を持つ（表示の保存は、氏名の未保存の入力を変えない） |
| 提供していないメールアドレスの変更、画像のアップロード、外部の認証のボタン | 置かない（製品が提供する場合だけ加える） |
| パスワードの変更の結果が不明なときに「失敗」と示して、もう一度送らせる | 照会する（同じ `operationId`） |
| パスワードの変更の確定のボタンを Destructive にする | 通常の Primary（取り消せない操作ではない） |

## 製品の責務

取得と保存の API、表示の設定の項目と選択肢、表示言語と密度の実際の反映、再認証の手順、パスワードの要件の最終的な判断、`operationId` と照会、移動の前の確認の接続（`UnsavedChangesProvider`）。

## 検品の例

`pages-settings-profile.spec.ts`（[settings.md の検品](settings.md#検品)）。
