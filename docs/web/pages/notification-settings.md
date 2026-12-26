# Notification Settings

選んでいる組織で、どの通知をどのチャネルで受け取るかを、標準と固定を確かめながら決める。グループの構成、保存の単位、継承の図は [settings.md](settings.md) にある。

- 状態は **Pages v0.1 確定**。[最終承認の記録](integration-review.md#11-オーナー最終承認)
- Registry：[`registry/pages/settings/notification-settings.tsx`](../../../registry/pages/settings/notification-settings.tsx)（`NotificationSettings`）、[`notification-matrix.tsx`](../../../registry/pages/settings/notification-matrix.tsx)（`NotificationMatrix`。Organization Settings と共有）
- route：`settings.notifications`（条件 `item`）。必要な権限はない
- 個別のプレビュー：`#/pages-notification-settings`

## 目的と利用者

| | 内容 |
| --- | --- |
| 目的 | 通知の種類（業務、処理の完了、セキュリティ、システム、製品のお知らせ）ごとに、配信のチャネル（アプリ内、メール、プッシュ通知）を選び、受け取る量（まとめ、控える時間）を減らす |
| 利用者 | ログインしているすべての利用者。設定は利用者 × 組織の単位（組織を切り替えると、別の設定） |
| 目的までの流れ | アカウントメニューの「通知の設定」かカテゴリの一覧の「通知」→ 種類の行で Switch を変える（すぐに保存）→ 固定の理由と、標準との違いを行で確かめる → 必要なら「通知の受け取り方を標準に戻す」→ まとめと控える時間を変えて「受け取る量の設定を保存」 |

## 構成

| まとまり | 内容 | 保存 |
| --- | --- | --- |
| カテゴリの見出し | 「通知」と「本社営業部での通知に適用されます。」（個人の設定であることは、ナビゲーションのグループで示す。組織ごとに分かれることだけを示す） | — |
| 通知の種類と受け取り方 | 種類 × チャネルの表（種類の説明、固定の理由、標準との違い、保存の状態）。配信と既読の違い。端末の許可の状態。標準に戻す | 項目ごとの即時保存。標準に戻すは 1 つの要求 |
| 受け取る量を減らす | メールを 1 日 1 回にまとめる（Checkbox）、通知を控える時間（Checkbox と開始・終了の Select）。タイムゾーンと日付の境界 | 明示的な保存（「受け取る量の設定を保存」） |

項目が 15 あるため、Switch を並べた表（Matrix）にした（少数なら Switch の行）。依存：`SettingsPage`、`NotificationMatrix`、Patterns の `useInstantSettings`（`changeMany`、`partialSaveResult`）、`useSettingsForm`、`planReset`、`resolveDeliveryChannel`、`resolveDependent`、Components の `Switch`、`Checkbox`、`Select`、`Field`、`Button`。

## props

| props | 内容 |
| --- | --- |
| `navigation`、`context`、`workspaceName`、`userName?` | 枠と対象の文（`workspaceName` で「…での通知に適用されます。」）。`userName` は表示しない（以前の版との互換のために受け取る） |
| `scopeKey` | 利用者と組織。変わったら作り直す（前の組織の設定と保存の状態を残さない） |
| `types`、`channels` | 種類（`id`、`label`、`description`）とチャネル（`requiresDevicePermission` は端末の許可が必要なチャネル） |
| `settings` | `SettingsLoad<{ cells, schedule, scheduleVersion, timeZone, timeZoneLabel }>`。`cells[キー]` は `user`（個人の値。なければ `undefined`）、`standard` と `standardSource`、`enforced`（固定と理由）、`version` |
| `saveChannel(key, value, { ifMatch })`、`verifyChannel` | 1 項目。`value` が `null` は個人の値を外す |
| `saveChannels(values, { ifMatch })` | 標準に戻す。`partialSaveResult(saved, errors)` を返す（応答に値がない項目は、結果が不明になる） |
| `saveSchedule`、`verifySchedule` | まとめと控える時間 |
| `devicePermission?` | 端末の通知の許可（`granted`、`denied`、`default`、`unsupported`）。渡さない場合は示さない |
| `deliveryNote?` | 配信についての補足（プレビューは v0.1.2 から渡さない） |
| `readNote?` | 配信と既読の関係の説明（例：「メールやプッシュ通知で届いても、通知は既読になりません。既読になるのは、アプリ内で通知を開いたときです。」。プレビューは v0.1.1 から渡さない） |
| `timeOptions?` | 時刻の選択肢（既定は 30 分ごと） |
| `scheduleText?` | まとめと控える時間の名前と文（対象のチャネルと種類は製品が決める。渡さない場合は、チャネルと種類を特定しない文） |

## 状態

| 状態 | 表示 |
| --- | --- |
| 固定（製品の必須、組織のポリシー） | Switch は実際に適用される値で `readOnly`。理由を行に示し、Switch の説明にする。個人の値が異なる場合は「…のあなたの設定（受け取らない）は保持しており、固定が外れると使われます。」 |
| 個人の値が標準と異なる | 文を置かない。値は Switch で分かり、標準と異なる項目の数は「標準に戻す」で分かる（v0.1.1 までは「プッシュ通知は、あなたが選んだ設定です（標準：受け取らない）。」を行に示した） |
| 保存しました、失敗、権限不足、競合、結果が不明、確認中 | その Switch の下（狭い領域では左）に、アイコンと短い文（「保存に失敗」「結果が不明」）で示す（`SettingSaveStatus`）。行の高さを変えず、ほかの Switch を動かさない。領域が 16rem より狭い場合（幅 320px で文字を 200% にした場合など）だけは、名前と Switch の下の行に示し、短い文を文字の途中で折り返さない（この場合は、行の高さが変わる）。短い文を押すと、項目の名前を付けた全文（「処理の完了：メールの設定は、…」）を Popover で示す。全文は Switch の説明にもする。保存中と保存しましたは、読み上げの領域だけ。失敗は元の値へ戻す。競合と結果が不明は、アイコンの位置の「保存されたかを確認」で確かめる |
| 標準に戻す | 変わる件数を先に示す。結果（標準に戻しました、一部だけ、失敗、結果が不明、送らなかった）を `role="status"` で示す。すべて標準なら、ボタンを無効にし理由を示す（フォーカスは失わない：`focusableWhenDisabled`） |
| 端末の許可がない | 「この端末では、プッシュ通知が許可されていません。端末の許可は、ブラウザや OS の設定で変えます。」（設定がオンのまま保存されていることと、どの通知が届かないかは、許可がないこととスイッチで分かるため書かない。許可されている場合は示さない） |
| 控える時間をオフ | Checkbox のオフで示し、文を置かない（時刻の Select は表示したまま残る） |
| 控える時間が日付をまたぐ | 「22:00〜翌日の 07:00 は、メールとプッシュ通知を送りません。…」。英語は、起きることの文の終わりに時刻を入れる（"Email and push notifications are paused from 22:00 to 07:00 the next day. …"。v0.1.2 から）。タイムゾーンは節の説明で 1 回だけ示す |
| 開始と終了が同じ時刻 | 理由を `role="alert"` で示し、時刻の Select に `aria-invalid`。保存のボタンでも、移動の確認の「保存して移動」でも送らない |
| ほかの場所の変更 | 取得し直した値を、保存中でない項目に反映する（版が新しい項目だけ） |

## 通知センターとの関係

- アプリ内の配信が無効な種類の通知は、サーバーが作らない（共通の基盤の 10 章）。設定の変更は、次に発生する通知から反映される（すでにある通知は消さない）。
- 配信されたことと、既読になったことは別である。この画面に「メールやプッシュ通知で届いても、通知は既読になりません。」を示す。
- 共有の通知センター（App Shell）への接続は 08 が行う。この個別のプレビューでは、アプリ内の設定がオフの種類の通知が作られないことを、検品で確かめている。

## レスポンシブとアクセシビリティ

- 狭い領域（表の幅 36rem 未満）では、種類ごとに、チャネルの名前と Switch を縦に並べる。各 Switch の名前は「種類：チャネル」で、列の見出しは支援技術から隠す（名前と重ねない）。
- 種類の行は `role="group"`（名前は種類）。表全体も `role="group"`。
- 保存の結果は、常に置いた読み上げの領域（`notification-live`）に、項目の名前を付けて示す。

## アンチパターン

| 避ける | 代わりに |
| --- | --- |
| 必須の通知を、オフにできる Switch として置く | 固定し、理由を示す |
| 端末の許可がないことを理由に、個人の設定をオフにする | 設定は残し、届かないことだけを示す |
| 「すべての設定を初期化」 | 範囲（種類 × チャネル）を名前で示し、範囲の中だけを戻す |
| 時刻のタイムゾーンと日付の境界を示さない | 組織のタイムゾーンと「翌日の」を示す |
| 実際のメールやプッシュ通知を送る、OS の許可を求める | 送らない、求めない（模擬。製品が実装する） |

## 製品の責務

実際の配信（メール、プッシュ通知）、端末の許可の読み取りと要求、まとめと控える時間の実際の配信の制御、通知の種類と既定値の定義、組織のタイムゾーンの扱い。

## 検品の例

`pages-settings-notifications.spec.ts`（[settings.md の検品](settings.md#検品)）。
